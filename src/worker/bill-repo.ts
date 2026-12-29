import { and, asc, eq, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { installmentLabel, installmentNo, lastMonth } from "../shared/installments";
import { dateInMonth, monthlyDueDates } from "./date";
import type { BillDto, BillInput } from "../shared/api-types";
import { type TxView, txColumns } from "./repo";
import { billOccurrences, bills, budgets, categories, reminderSends, transactions, users } from "./schema";

export interface DueBill {
  occurrenceId: string;
  billId: string;
  name: string;
  amountSatang: number | null;
  dueDate: string;
  /** เช่น "4/5" */
  installment: string | null;
}

export interface BudgetView {
  categoryId: string;
  category: string;
  limit: number;
  spent: number;
}

export interface ReminderTarget {
  userId: string;
  lineUserId: string;
  dueToday: boolean;
  hasBills: boolean;
  hasLoans: boolean;
}

const dueColumns = {
  occurrenceId: billOccurrences.id,
  billId: bills.id,
  name: bills.name,
  amountSatang: bills.amountSatang,
  dueDate: billOccurrences.dueDate,
  total: bills.installmentsTotal,
  last: bills.lastMonth,
};

type DueRow = Omit<DueBill, "installment"> & { total: number | null; last: string | null };
const toDue = ({ total, last, ...row }: DueRow): DueBill => ({ ...row, installment: installmentLabel(total, last, row.dueDate) });

/** ชื่อพร้อมเลขงวด ใช้ทั้งในข้อความเตือนและชื่อรายจ่าย */
export const billTitle = (bill: { name: string; installment: string | null }) =>
  bill.installment ? `${bill.name} งวด ${bill.installment}` : bill.name;

const withinLast = (date: string, last: string | null | undefined) => !last || date.slice(0, 7) <= last;
const monthRange = (date: string) => [`${date.slice(0, 7)}-01`, `${date.slice(0, 7)}-31`] as const;

// เตือนล่วงหน้า, วันครบกำหนด และเลย 1 วัน แต่ไม่เตือนในวันที่เพิ่งเพิ่มบิล
const remindsOn = (today: string) => sql`(
  ${billOccurrences.status} = 'open' AND ${bills.createdOn} < ${today} AND (
    ${billOccurrences.dueDate} IN (${today}, date(${today}, '-1 day'))
    OR ${billOccurrences.dueDate} = date(${today}, '+' || ${bills.remindBefore} || ' days')
  )
)`;

export function createBillRepo(d1: D1Database) {
  const db = drizzle(d1);

  const openBills = async (userId: string): Promise<DueBill[]> => {
    const rows = await db
      .select(dueColumns)
      .from(billOccurrences)
      .innerJoin(bills, eq(bills.id, billOccurrences.billId))
      .where(and(eq(bills.userId, userId), eq(billOccurrences.status, "open")))
      .orderBy(asc(billOccurrences.dueDate), asc(bills.name));
    return rows.map(toDue);
  };

  const transactionBy = async (userId: string, where: ReturnType<typeof eq>): Promise<TxView | undefined> => {
    const [row] = await db
      .select(txColumns)
      .from(transactions)
      .leftJoin(categories, eq(categories.id, transactions.categoryId))
      .where(and(eq(transactions.userId, userId), where));
    return row;
  };

  /** บิลที่ยังใช้อยู่: มีงวดค้าง หรือเป็นรายเดือนที่ยังมีงวดต้องสร้างอีก */
  const isLive = sql`(
    EXISTS (SELECT 1 FROM bill_occurrences o WHERE o.bill_id = ${bills.id} AND o.status = 'open')
    OR (${bills.repeat} = 'monthly' AND (${bills.lastMonth} IS NULL OR ${bills.lastMonth} > coalesce(
      (SELECT max(substr(o.due_date, 1, 7)) FROM bill_occurrences o WHERE o.bill_id = ${bills.id}), ''))))`;

  const nameTaken = async (userId: string, name: string, exceptId = "") => {
    const [row] = await db
      .select({ id: bills.id })
      .from(bills)
      .where(and(eq(bills.userId, userId), ne(bills.id, exceptId), sql`lower(${bills.name}) = lower(${name})`, isLive));
    return row !== undefined;
  };

  return {
    /** คืน false ถ้ามีบิลชื่อนี้ที่ยังใช้อยู่ */
    async addBill(bill: typeof bills.$inferInsert, today: string): Promise<boolean> {
      if (await nameTaken(bill.userId, bill.name)) return false;
      const dates =
        bill.repeat === "once"
          ? [bill.firstDueDate]
          : monthlyDueDates(today, bill.dueDay).filter((d) => d >= bill.firstDueDate && withinLast(d, bill.lastMonth));
      await db.batch([
        db.insert(bills).values(bill),
        db
          .insert(billOccurrences)
          .values(dates.map((dueDate) => ({ id: crypto.randomUUID(), billId: bill.id, dueDate }))),
      ]);
      return true;
    },

    async liveBills(userId: string, today: string): Promise<BillDto[]> {
      const [rows, open] = await Promise.all([
        db
          .select({
            id: bills.id,
            name: bills.name,
            amountSatang: bills.amountSatang,
            categoryId: bills.categoryId,
            category: sql<string | null>`${categories.name}`.as("category_name"),
            repeat: bills.repeat,
            dueDay: bills.dueDay,
            total: bills.installmentsTotal,
            last: bills.lastMonth,
            latest: sql<string>`(SELECT max(o.due_date) FROM bill_occurrences o WHERE o.bill_id = ${bills.id})`.as("latest"),
          })
          .from(bills)
          .leftJoin(categories, eq(categories.id, bills.categoryId))
          .where(and(eq(bills.userId, userId), isLive)),
        openBills(userId),
      ]);
      return rows
        .map(({ total, last, latest, ...bill }) => {
          const mine = open.filter((o) => o.billId === bill.id);
          const first = mine[0];
          // จ่ายล่วงหน้าหมดแล้ว งวดถัดไปคือเดือนหลังงวดล่าสุด
          const upcoming = first ? installmentNo(total ?? 0, last ?? "0000-01", first.dueDate) : installmentNo(total ?? 0, last ?? "0000-01", latest) + 1;
          return {
            ...bill,
            next: first ? { occurrenceId: first.occurrenceId, dueDate: first.dueDate } : null,
            overdue: mine.filter((o) => o.dueDate < today).length,
            installments: total && last ? { next: upcoming, total } : null,
          };
        })
        .sort((a, b) => (a.next?.dueDate ?? "9").localeCompare(b.next?.dueDate ?? "9") || a.name.localeCompare(b.name, "th"));
    },

    /** เปลี่ยนวันครบกำหนดมีผลกับเดือนนี้และเดือนหน้าที่ยังไม่จ่าย งวดค้างของเดือนก่อน ๆ และงวดที่จ่ายแล้วคงเดิม */
    async updateBill(userId: string, id: string, input: BillInput, today: string): Promise<"ok" | "not-found" | "taken" | "past"> {
      const own = and(eq(bills.id, id), eq(bills.userId, userId));
      const [bill] = await db.select().from(bills).where(and(own, isLive));
      if (!bill) return "not-found";
      if (await nameTaken(userId, input.name, id)) return "taken";
      const fields = { name: input.name, amountSatang: input.amountSatang, categoryId: input.categoryId };

      if (bill.repeat === "once") {
        if (input.dueDate !== bill.firstDueDate && input.dueDate < today) return "past";
        await db.batch([
          db.update(bills).set({ ...fields, firstDueDate: input.dueDate, dueDay: Number(input.dueDate.slice(8)) }).where(own),
          db
            .update(billOccurrences)
            .set({ dueDate: input.dueDate })
            .where(and(eq(billOccurrences.billId, id), eq(billOccurrences.status, "open"))),
        ]);
        return "ok";
      }
      const [thisMonth, nextMonth] = monthlyDueDates(today, input.dueDay);
      const monthOf = (date: string) => date.slice(0, 7);
      const all = await db.select().from(billOccurrences).where(eq(billOccurrences.billId, id)).orderBy(asc(billOccurrences.dueDate));
      const inMonth = (date: string) => all.find((o) => monthOf(o.dueDate) === monthOf(date));
      // เดือนนี้: มีงวดอยู่แล้วให้เลื่อนวัน ยังไม่มีให้สร้างเฉพาะเมื่อวันยังไม่ผ่าน ส่วนงวดที่จ่ายแล้วไม่แตะ
      const candidates = [thisMonth, nextMonth].filter((date) => {
        const existing = inMonth(date);
        return existing ? existing.status === "open" : date === nextMonth || date >= today;
      });

      // งวดเก่าที่สุดที่ยังไม่จ่าย คืองวดที่ผู้ใช้ระบุเลขมา
      const oldest = all.find((o) => o.status === "open" && monthOf(o.dueDate) < monthOf(thisMonth))?.dueDate ?? candidates[0];
      const afterAll = dateInMonth(Number(nextMonth.slice(0, 4)), Number(nextMonth.slice(5, 7)) + 1, input.dueDay);
      const last = input.installments
        ? lastMonth(monthOf(oldest ?? afterAll), input.installments.next, input.installments.total)
        : null;
      const dates = candidates.filter((date) => withinLast(date, last));
      const extra = all.filter((o) => o.status === "open" && !withinLast(o.dueDate, last)).map((o) => o.id);

      await db.batch([
        db
          .update(bills)
          .set({
            ...fields,
            dueDay: input.dueDay,
            // กัน cron สร้างงวดของเดือนที่จ่ายไปแล้วซ้ำด้วยวันใหม่
            firstDueDate: dates[0] ?? afterAll,
            installmentsTotal: input.installments?.total ?? null,
            lastMonth: last,
          })
          .where(own),
        ...dates.map((dueDate) => {
          const existing = inMonth(dueDate);
          return existing
            ? db.update(billOccurrences).set({ dueDate }).where(eq(billOccurrences.id, existing.id))
            : db.insert(billOccurrences).values({ id: crypto.randomUUID(), billId: id, dueDate });
        }),
        ...extra.map((occurrenceId) => db.delete(billOccurrences).where(eq(billOccurrences.id, occurrenceId))),
      ]);
      return "ok";
    },

    async deleteBillById(userId: string, id: string): Promise<boolean> {
      const rows = await db.delete(bills).where(and(eq(bills.id, id), eq(bills.userId, userId))).returning({ id: bills.id });
      return rows.length > 0;
    },

    async deleteBill(userId: string, name: string): Promise<boolean> {
      const rows = await db
        .delete(bills)
        .where(and(eq(bills.userId, userId), sql`lower(${bills.name}) = lower(${name})`))
        .returning({ id: bills.id });
      return rows.length > 0;
    },

    /** งวดที่ค้างทั้งหมด และงวดถัดไปของแต่ละบิล */
    async listBills(userId: string, today: string): Promise<DueBill[]> {
      const upcoming = new Set<string>();
      return (await openBills(userId)).filter((b) => {
        if (b.dueDate < today) return true;
        if (upcoming.has(b.billId)) return false;
        upcoming.add(b.billId);
        return true;
      });
    },

    /** งวดเก่าที่สุดที่ยังไม่จ่ายของบิลชื่อนี้ */
    async findOpenBill(userId: string, name: string): Promise<DueBill | undefined> {
      return (await openBills(userId)).find((b) => b.name.toLowerCase() === name.trim().toLowerCase());
    },

    getTransactionByEvent: (userId: string, eventId: string) =>
      transactionBy(userId, eq(transactions.webhookEventId, eventId)),

    /** ปิดงวดและลงรายจ่ายใน batch เดียว กดซ้ำจะได้ "already-paid" */
    async pay(input: {
      userId: string;
      occurrenceId: string;
      amountSatang: number | null;
      occurredOn: string;
      eventId: string;
      now: string;
    }): Promise<{ tx: TxView; finished: number | null } | "not-found" | "already-paid" | { needsAmount: string }> {
      const find = async () => {
        const [row] = await db
          .select({ ...dueColumns, status: billOccurrences.status, categoryId: bills.categoryId })
          .from(billOccurrences)
          .innerJoin(bills, eq(bills.id, billOccurrences.billId))
          .where(and(eq(billOccurrences.id, input.occurrenceId), eq(bills.userId, input.userId)));
        return row;
      };
      const bill = await find();
      if (!bill) return "not-found";
      if (bill.status !== "open") return "already-paid";
      const amountSatang = input.amountSatang ?? bill.amountSatang;
      if (amountSatang === null) return { needsAmount: bill.name };

      const id = crypto.randomUUID();
      try {
        await db.batch([
          db.insert(transactions).values({
            id,
            userId: input.userId,
            type: "expense",
            amountSatang,
            categoryId: bill.categoryId,
            note: billTitle(toDue(bill)),
            occurredOn: input.occurredOn,
            billOccurrenceId: bill.occurrenceId,
            webhookEventId: input.eventId,
            createdAt: input.now,
          }),
          db
            .update(billOccurrences)
            .set({ status: "paid", paidAt: input.now })
            .where(eq(billOccurrences.id, bill.occurrenceId)),
        ]);
      } catch (error) {
        // กดพร้อมกันสองครั้ง: UNIQUE กันรายการที่สองไว้แล้ว
        if ((await find())?.status === "paid") return "already-paid";
        throw error;
      }
      const tx = (await transactionBy(input.userId, eq(transactions.id, id)))!;
      if (!bill.total) return { tx, finished: null };
      const [live] = await db.select({ id: bills.id }).from(bills).where(and(eq(bills.id, bill.billId), isLive));
      return { tx, finished: live ? null : bill.total };
    },

    async setBudget(userId: string, categoryId: string, amountSatang: number) {
      await db
        .insert(budgets)
        .values({ userId, categoryId, amountSatang })
        .onConflictDoUpdate({ target: [budgets.userId, budgets.categoryId], set: { amountSatang } });
    },

    async deleteBudget(userId: string, categoryId: string): Promise<boolean> {
      const rows = await db
        .delete(budgets)
        .where(and(eq(budgets.userId, userId), eq(budgets.categoryId, categoryId)))
        .returning({ id: budgets.categoryId });
      return rows.length > 0;
    },

    /** งบทุกหมวดพร้อมยอดใช้ในเดือนของ date */
    async listBudgets(userId: string, date: string): Promise<BudgetView[]> {
      const [from, to] = monthRange(date);
      return db
        .select({
          categoryId: budgets.categoryId,
          category: categories.name,
          limit: budgets.amountSatang,
          spent: sql<number>`coalesce((
            SELECT sum(t.amount_satang) FROM transactions t
            WHERE t.user_id = ${userId} AND t.type = 'expense' AND t.category_id = ${budgets.categoryId}
              AND t.occurred_on BETWEEN ${from} AND ${to}), 0)`,
        })
        .from(budgets)
        .innerJoin(categories, eq(categories.id, budgets.categoryId))
        .where(eq(budgets.userId, userId))
        .orderBy(asc(categories.name));
    },

    async getSettings(userId: string) {
      const [row] = await db
        .select({ remindTime: users.remindTime, remindDaily: users.remindDaily })
        .from(users)
        .where(eq(users.id, userId));
      return row!;
    },

    async updateSettings(userId: string, set: { remindTime?: string; remindDaily?: boolean }) {
      await db.update(users).set(set).where(eq(users.id, userId));
    },

    // ---- การเตือน ----

    /** สร้างงวดของเดือนนี้และเดือนหน้าให้บิลรายเดือนที่ยังไม่มี */
    async createUpcomingOccurrences(today: string) {
      const [nextMonth] = monthRange(monthlyDueDates(today, 1)[1]);
      const missing = await db
        .select({ id: bills.id, dueDay: bills.dueDay, firstDueDate: bills.firstDueDate, last: bills.lastMonth })
        .from(bills)
        .where(
          and(
            eq(bills.repeat, "monthly"),
            eq(bills.isActive, true),
            sql`(${bills.lastMonth} IS NULL OR ${bills.lastMonth} >= ${today.slice(0, 7)})`,
            sql`NOT EXISTS (SELECT 1 FROM bill_occurrences o WHERE o.bill_id = ${bills.id} AND o.due_date >= ${nextMonth})`,
          ),
        )
        .limit(200);
      const rows = missing.flatMap((bill) =>
        monthlyDueDates(today, bill.dueDay)
          .filter((dueDate) => dueDate >= bill.firstDueDate && withinLast(dueDate, bill.last))
          .map((dueDate) => ({ id: crypto.randomUUID(), billId: bill.id, dueDate })),
      );
      // D1 รับ parameter ได้ 100 ตัวต่อ query
      for (let i = 0; i < rows.length; i += 20) {
        await db.insert(billOccurrences).values(rows.slice(i, i + 20)).onConflictDoNothing();
      }
    },

    /** ผู้ใช้ที่ถึงเวลาเตือนและวันนี้ยังไม่ได้จัดการ บิลที่ครบวันนี้มาก่อน */
    async listReminderTargets(today: string, time: string, limit: number): Promise<ReminderTarget[]> {
      // SQL ตรง ๆ เพราะ Drizzle ตัดชื่อตารางออกจาก subquery ใน select ทำให้คอลัมน์กำกวม
      // เงื่อนไขบิลต้องตรงกับ remindsOn
      const { results } = await d1
        .prepare(
          `WITH due AS (
             SELECT b.user_id, max(o.due_date = ?1) AS due_today
             FROM bill_occurrences o JOIN bills b ON b.id = o.bill_id
             WHERE o.status = 'open' AND b.created_on < ?1 AND (
               o.due_date IN (?1, date(?1, '-1 day'))
               OR o.due_date = date(?1, '+' || b.remind_before || ' days'))
             GROUP BY b.user_id
           ), owed AS (
             SELECT DISTINCT l.user_id FROM loans l
             WHERE l.remind_on = ?1 AND (SELECT sum(amount_satang) FROM loan_entries WHERE loan_id = l.id) > 0
           )
           SELECT u.id, u.line_user_id, due.due_today, owed.user_id IS NOT NULL AS has_loans
           FROM users u LEFT JOIN due ON due.user_id = u.id LEFT JOIN owed ON owed.user_id = u.id
           WHERE u.is_following = 1 AND u.remind_time <= ?2
             AND NOT EXISTS (
               SELECT 1 FROM reminder_sends r
               WHERE r.user_id = u.id AND r.send_date = ?1 AND r.status <> 'pending')
             AND (due.user_id IS NOT NULL OR owed.user_id IS NOT NULL OR (u.remind_daily = 1 AND NOT EXISTS (
               -- นับ 24 ชั่วโมงย้อนจากเวลาเตือนของวันนี้ (-7 ชั่วโมงเป็น UTC) ไม่ใช่จากตอนที่ cron รัน
               SELECT 1 FROM transactions t
               WHERE t.user_id = u.id
                 AND t.created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', ?1 || ' ' || u.remind_time, '-31 hours'))))
           ORDER BY max(coalesce(due.due_today, -1), CASE WHEN owed.user_id IS NULL THEN -1 ELSE 1 END) DESC
           LIMIT ?3`,
        )
        .bind(today, time, limit)
        .all<{ id: string; line_user_id: string; due_today: number | null; has_loans: number }>();
      return results.map((r) => ({
        userId: r.id,
        lineUserId: r.line_user_id,
        // วันทวงเงินเตือนครั้งเดียว จึงสำคัญเท่าบิลที่ครบวันนี้
        dueToday: r.due_today === 1 || r.has_loans === 1,
        hasBills: r.due_today !== null,
        hasLoans: r.has_loans === 1,
      }));
    },

    async billsToRemind(userId: string, today: string): Promise<DueBill[]> {
      const rows = await db
        .select(dueColumns)
        .from(billOccurrences)
        .innerJoin(bills, eq(bills.id, billOccurrences.billId))
        .where(and(eq(bills.userId, userId), remindsOn(today)))
        .orderBy(asc(billOccurrences.dueDate), asc(bills.name));
      return rows.map(toDue);
    },

    /** จองสิทธิ์ส่งของวันนี้ คืน retry key เดิมถ้าเคยจองแล้ว */
    async claimReminder(userId: string, today: string): Promise<string> {
      await db
        .insert(reminderSends)
        .values({ userId, sendDate: today, status: "pending", retryKey: crypto.randomUUID() })
        .onConflictDoNothing();
      const [row] = await db
        .select({ retryKey: reminderSends.retryKey })
        .from(reminderSends)
        .where(and(eq(reminderSends.userId, userId), eq(reminderSends.sendDate, today)));
      return row!.retryKey;
    },

    async finishReminder(userId: string, today: string, status: "sent" | "failed", now: string) {
      await db
        .update(reminderSends)
        .set({ status, sentAt: status === "sent" ? now : null })
        .where(and(eq(reminderSends.userId, userId), eq(reminderSends.sendDate, today)));
    },

    /** true ครั้งเดียว เมื่อวันนี้ push ไม่ได้และต้องแนบคำเตือนกับข้อความตอบกลับแทน */
    async takeMissedReminder(userId: string, today: string, now: string): Promise<boolean> {
      const rows = await db
        .update(reminderSends)
        .set({ status: "sent", sentAt: now })
        .where(
          and(
            eq(reminderSends.userId, userId),
            eq(reminderSends.sendDate, today),
            eq(reminderSends.status, "failed"),
          ),
        )
        .returning({ userId: reminderSends.userId });
      return rows.length > 0;
    },
  };
}

export type BillRepo = ReturnType<typeof createBillRepo>;
