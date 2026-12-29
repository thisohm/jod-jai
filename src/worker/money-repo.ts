import type { AllowanceDto, GoalDto, IncomeDto, LoanDto, TxType } from "../shared/api-types";
import { addDays, dateInMonth, daysBetween, formatDate } from "./date";
import { formatBaht } from "../shared/money";

export type Goal = GoalDto;
export type Loan = LoanDto;
export type RecurringIncome = IncomeDto;

export interface FrequentEntry {
  type: TxType;
  amountSatang: number;
  note: string;
}

const monthEnd = (date: string) => dateInMonth(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 31);
const isDuplicateEvent = (error: unknown) => {
  const text = error instanceof Error ? `${error.message} ${String(error.cause ?? "")}` : "";
  return /UNIQUE constraint failed: \w+\.event_id/.test(text);
};

/** รายรับประจำ, เป้าออม, ยืมเงิน และตัวเลขที่คำนวณจากหลายตาราง */
export function createMoneyRepo(d1: D1Database) {
  const GOALS = `SELECT g.id, g.name, g.target_satang AS target, g.due_date AS dueDate,
      coalesce((SELECT sum(amount_satang) FROM goal_entries WHERE goal_id = g.id), 0) AS saved
    FROM goals g WHERE g.user_id = ?1`;
  const LOANS = `SELECT * FROM (
      SELECT l.id, l.person, l.direction, l.remind_on AS remindOn,
        coalesce((SELECT sum(amount_satang) FROM loan_entries WHERE loan_id = l.id), 0) AS remaining
      FROM loans l WHERE l.user_id = ?1) WHERE remaining > 0`;

  const goals = async (userId: string) =>
    (await d1.prepare(`${GOALS} ORDER BY g.due_date IS NULL, g.due_date, g.name`).bind(userId).all<Goal>()).results;
  const loans = async (userId: string) =>
    (await d1.prepare(`${LOANS} ORDER BY direction DESC, person`).bind(userId).all<Loan>()).results;

  /** บันทึกครั้งเดียวต่อ event ถ้า LINE ส่งซ้ำจะไม่เพิ่มยอดอีก */
  const once = async (statements: D1PreparedStatement[]) => {
    try {
      await d1.batch(statements);
    } catch (error) {
      if (!isDuplicateEvent(error)) throw error;
    }
  };

  return {
    /** รายละเอียดลบตามด้วย ON DELETE CASCADE */
    async deleteById(table: "goals" | "loans" | "recurring_incomes", userId: string, id: string) {
      await d1.prepare(`DELETE FROM ${table} WHERE id = ? AND user_id = ?`).bind(id, userId).run();
    },

    // ---- ใช้ได้วันละเท่าไร ----

    /** null เมื่อเดือนนี้ยังไม่ได้จดรายรับ เพราะคำนวณไปก็ไม่มีความหมาย */
    async allowance(userId: string, today: string): Promise<AllowanceDto | null> {
      const from = `${today.slice(0, 7)}-01`;
      const to = monthEnd(today);
      const row = (await d1
        .prepare(
          `SELECT
             (SELECT coalesce(sum(amount_satang), 0) FROM transactions
               WHERE user_id = ?1 AND type = 'income' AND occurred_on BETWEEN ?2 AND ?3) AS income,
             (SELECT coalesce(sum(amount_satang), 0) FROM transactions
               WHERE user_id = ?1 AND type = 'expense' AND occurred_on BETWEEN ?2 AND ?3) AS expense,
             (SELECT coalesce(sum(e.amount_satang), 0) FROM goal_entries e JOIN goals g ON g.id = e.goal_id
               WHERE g.user_id = ?1 AND e.occurred_on BETWEEN ?2 AND ?3) AS saved,
             (SELECT coalesce(sum(CASE l.direction WHEN 'lent' THEN e.amount_satang ELSE -e.amount_satang END), 0)
               FROM loan_entries e JOIN loans l ON l.id = e.loan_id
               WHERE l.user_id = ?1 AND e.occurred_on BETWEEN ?2 AND ?3) AS lent,
             (SELECT coalesce(sum(b.amount_satang), 0) FROM bill_occurrences o JOIN bills b ON b.id = o.bill_id
               WHERE b.user_id = ?1 AND o.status = 'open' AND o.due_date <= ?3) AS bills,
             (SELECT count(*) FROM bill_occurrences o JOIN bills b ON b.id = o.bill_id
               WHERE b.user_id = ?1 AND o.status = 'open' AND o.due_date <= ?3 AND b.amount_satang IS NULL) AS variableBills`,
        )
        .bind(userId, from, to)
        .first<Omit<AllowanceDto, "remaining" | "daysLeft" | "perDay">>())!;
      if (row.income === 0) return null;
      const remaining = row.income - row.expense - row.saved - row.lent - row.bills;
      const daysLeft = daysBetween(today, to) + 1;
      // ปัดลงเป็นบาทเต็ม
      const perDay = remaining > 0 ? Math.floor(remaining / daysLeft / 100) * 100 : 0;
      return { ...row, remaining, daysLeft, perDay };
    },

    // ---- ปุ่มจดซ้ำ ----

    async frequentEntries(userId: string, today: string): Promise<FrequentEntry[]> {
      const { results } = await d1
        .prepare(
          `SELECT type, amount_satang AS amountSatang, note FROM transactions
           WHERE user_id = ?1 AND note IS NOT NULL AND bill_occurrence_id IS NULL AND occurred_on >= ?2
             AND coalesce(webhook_event_id, '') NOT LIKE 'income:%'
           GROUP BY type, amount_satang, note HAVING count(*) >= 2
           ORDER BY count(*) DESC, max(created_at) DESC LIMIT 10`,
        )
        .bind(userId, addDays(today, -60))
        .all<FrequentEntry>();
      return results;
    },

    // ---- ข้อความที่แนบกับการตอบกลับ ----

    async takeNotices(userId: string): Promise<string[]> {
      const { results } = await d1
        .prepare("DELETE FROM notices WHERE user_id = ? RETURNING text, created_at")
        .bind(userId)
        .all<{ text: string; created_at: string }>();
      return results.sort((a, b) => a.created_at.localeCompare(b.created_at)).map((n) => n.text);
    },

    /** true ครั้งแรกของแต่ละเดือนเท่านั้น */
    async claimRecap(userId: string, month: string): Promise<boolean> {
      const { meta } = await d1
        .prepare("UPDATE users SET recap_month = ?2 WHERE id = ?1 AND recap_month IS NOT ?2")
        .bind(userId, month)
        .run();
      return meta.changes > 0;
    },

    // ---- รายรับประจำ ----

    async incomes(userId: string): Promise<RecurringIncome[]> {
      return (
        await d1
          .prepare("SELECT id, name, amount_satang AS amount, due_day AS dueDay, category_id AS categoryId FROM recurring_incomes WHERE user_id = ? ORDER BY due_day, name")
          .bind(userId)
          .all<RecurringIncome>()
      ).results;
    },

    /** คืนวันที่จะลงครั้งแรก หรือ null ถ้ามีชื่อนี้แล้ว */
    async addIncome(
      userId: string,
      income: { name: string; amount: number; dueDay: number; categoryId: string | null },
      today: string,
    ): Promise<string | null> {
      const year = Number(today.slice(0, 4));
      const month = Number(today.slice(5, 7));
      const thisMonth = dateInMonth(year, month, income.dueDay);
      const first = thisMonth >= today ? thisMonth : dateInMonth(year, month + 1, income.dueDay);
      // เดือนก่อนหน้าเดือนแรกที่ต้องลง
      const doneMonth = dateInMonth(Number(first.slice(0, 4)), Number(first.slice(5, 7)) - 1, 1).slice(0, 7);
      const { meta } = await d1
        .prepare(
          `INSERT INTO recurring_incomes (id, user_id, category_id, name, amount_satang, due_day, done_month)
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
           WHERE NOT EXISTS (SELECT 1 FROM recurring_incomes WHERE user_id = ?2 AND lower(name) = lower(?4))`,
        )
        .bind(crypto.randomUUID(), userId, income.categoryId, income.name, income.amount, income.dueDay, doneMonth)
        .run();
      return meta.changes > 0 ? first : null;
    },

    async updateIncome(
      userId: string,
      id: string,
      income: { name: string; amount: number; dueDay: number; categoryId: string | null },
    ): Promise<"ok" | "taken" | "not-found"> {
      const all = await this.incomes(userId);
      if (!all.some((i) => i.id === id)) return "not-found";
      if (all.some((i) => i.id !== id && i.name.toLowerCase() === income.name.toLowerCase())) return "taken";
      await d1
        .prepare("UPDATE recurring_incomes SET name = ?, amount_satang = ?, due_day = ?, category_id = ? WHERE id = ? AND user_id = ?")
        .bind(income.name, income.amount, income.dueDay, income.categoryId, id, userId)
        .run();
      return "ok";
    },

    async deleteIncome(userId: string, name: string): Promise<boolean> {
      const { meta } = await d1
        .prepare("DELETE FROM recurring_incomes WHERE user_id = ? AND lower(name) = lower(?)")
        .bind(userId, name)
        .run();
      return meta.changes > 0;
    },

    /** cron: ลงรายรับที่ถึงวันแล้ว เดือนละครั้ง ข้ามถ้าผู้ใช้จดชื่อเดียวกันเองในเดือนนั้น */
    async postDueIncomes(today: string, now: string) {
      const month = today.slice(0, 7);
      const { results } = await d1
        // จำกัดต่อรอบ ที่เหลือรอรอบถัดไปใน 15 นาที
        .prepare("SELECT * FROM recurring_incomes WHERE done_month < ?1 AND (due_day <= ?2 OR ?3) ORDER BY done_month LIMIT 100")
        .bind(month, Number(today.slice(8)), today === monthEnd(today) ? 1 : 0)
        .all<{ id: string; user_id: string; category_id: string | null; name: string; amount_satang: number; due_day: number }>();
      for (const income of results) {
        const date = dateInMonth(Number(month.slice(0, 4)), Number(month.slice(5)), income.due_day);
        const manual = await d1
          .prepare(
            `SELECT 1 FROM transactions WHERE user_id = ? AND type = 'income' AND lower(note) = lower(?)
               AND occurred_on BETWEEN ? AND ?`,
          )
          .bind(income.user_id, income.name, `${month}-01`, monthEnd(today))
          .first();
        const done = d1.prepare("UPDATE recurring_incomes SET done_month = ? WHERE id = ?").bind(month, income.id);
        if (manual) {
          await done.run();
          continue;
        }
        const amount = formatBaht(income.amount_satang);
        const eventId = `income:${income.id}:${month}`;
        // batch เดียว และ id ตายตัวต่อเดือน cron ซ้อนกันจึงลงซ้ำไม่ได้
        await d1.batch([
          d1
            .prepare(
              `INSERT INTO transactions (id, user_id, type, amount_satang, category_id, note, occurred_on, webhook_event_id, created_at)
               VALUES (?, ?, 'income', ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
            )
            .bind(crypto.randomUUID(), income.user_id, income.amount_satang, income.category_id, income.name, date, eventId, now),
          d1
            .prepare("INSERT INTO notices (id, user_id, text, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
            .bind(eventId, income.user_id, `ลงรายรับประจำให้แล้ว: ${income.name} ${amount} บาท (${formatDate(date)})`, now),
          done,
        ]);
      }
    },

    // ---- เป้าออม ----

    goals,

    async addGoal(userId: string, goal: { name: string; target: number; dueDate: string | null }): Promise<boolean> {
      const { meta } = await d1
        .prepare(
          `INSERT INTO goals (id, user_id, name, target_satang, due_date) SELECT ?1, ?2, ?3, ?4, ?5
           WHERE NOT EXISTS (SELECT 1 FROM goals WHERE user_id = ?2 AND lower(name) = lower(?3))`,
        )
        .bind(crypto.randomUUID(), userId, goal.name, goal.target, goal.dueDate)
        .run();
      return meta.changes > 0;
    },

    /** false เมื่อชื่อซ้ำกับเป้าอื่น */
    async updateGoal(userId: string, id: string, goal: { name: string; target: number; dueDate: string | null }): Promise<boolean> {
      if ((await goals(userId)).some((g) => g.id !== id && g.name.toLowerCase() === goal.name.toLowerCase())) return false;
      await d1
        .prepare("UPDATE goals SET name = ?, target_satang = ?, due_date = ? WHERE id = ? AND user_id = ?")
        .bind(goal.name, goal.target, goal.dueDate, id, userId)
        .run();
      return true;
    },

    async addToGoal(goalId: string, amount: number, date: string, eventId: string) {
      await once([
        d1
          .prepare("INSERT INTO goal_entries (id, goal_id, amount_satang, occurred_on, event_id) VALUES (?, ?, ?, ?, ?)")
          .bind(crypto.randomUUID(), goalId, amount, date, eventId),
      ]);
    },

    async deleteGoal(userId: string, name: string): Promise<boolean> {
      const { meta } = await d1.prepare("DELETE FROM goals WHERE user_id = ? AND lower(name) = lower(?)").bind(userId, name).run();
      return meta.changes > 0;
    },

    /** event นี้เคยบันทึกในเป้าหรือยืมเงินแล้วหรือยัง */
    async seen(eventId: string): Promise<boolean> {
      const row = await d1
        .prepare("SELECT 1 FROM goal_entries WHERE event_id = ?1 UNION ALL SELECT 1 FROM loan_entries WHERE event_id = ?1")
        .bind(eventId)
        .first();
      return row !== null;
    },

    // ---- ยืมเงิน ----

    loans,

    async addLoan(
      userId: string,
      loan: { person: string; direction: Loan["direction"]; amount: number; remindOn: string | null },
      date: string,
      eventId: string,
    ) {
      const open = (await loans(userId)).find(
        (l) => l.direction === loan.direction && l.person.toLowerCase() === loan.person.toLowerCase(),
      );
      const id = open?.id ?? crypto.randomUUID();
      const entry = d1
        .prepare("INSERT INTO loan_entries (id, loan_id, amount_satang, occurred_on, event_id) VALUES (?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), id, loan.amount, date, eventId);
      await once([
        open
          ? d1.prepare("UPDATE loans SET remind_on = coalesce(?, remind_on) WHERE id = ?").bind(loan.remindOn, id)
          : d1
              .prepare("INSERT INTO loans (id, user_id, person, direction, remind_on) VALUES (?, ?, ?, ?, ?)")
              .bind(id, userId, loan.person, loan.direction, loan.remindOn),
        entry,
      ]);
    },

    async repay(loanId: string, amount: number, date: string, eventId: string) {
      await once([
        d1
          .prepare("INSERT INTO loan_entries (id, loan_id, amount_satang, occurred_on, event_id) VALUES (?, ?, ?, ?, ?)")
          .bind(crypto.randomUUID(), loanId, -amount, date, eventId),
      ]);
    },

    async setLoanReminder(userId: string, id: string, remindOn: string | null): Promise<boolean> {
      const { meta } = await d1.prepare("UPDATE loans SET remind_on = ? WHERE id = ? AND user_id = ?").bind(remindOn, id, userId).run();
      return meta.changes > 0;
    },

    async deleteLoan(userId: string, person: string): Promise<boolean> {
      const { meta } = await d1.prepare("DELETE FROM loans WHERE user_id = ? AND lower(person) = lower(?)").bind(userId, person).run();
      return meta.changes > 0;
    },

    async loansToRemind(userId: string, today: string): Promise<Loan[]> {
      return (await loans(userId)).filter((l) => l.remindOn === today);
    },
  };
}

export type MoneyRepo = ReturnType<typeof createMoneyRepo>;
