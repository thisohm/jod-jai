import { and, asc, desc, eq, gte, isNull, lte, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { CategoryDto, DeletedTransaction, MonthDto, TransactionDto, TransactionInput, TransactionPage, TxType } from "../shared/api-types";
import { installmentLabel } from "../shared/installments";
import { isOther, learnKey } from "./categories";
import { loadCategories } from "./category-repo";
import { dateInMonth } from "./date";
import { createMoneyRepo } from "./money-repo";
import { billOccurrences, bills, categories, recurringIncomes, transactions, users } from "./schema";

const PAGE_SIZE = 100;

const columns = {
  id: transactions.id,
  type: transactions.type,
  amountSatang: transactions.amountSatang,
  note: transactions.note,
  occurredOn: transactions.occurredOn,
  categoryId: transactions.categoryId,
  category: categories.name,
  billOccurrenceId: transactions.billOccurrenceId,
};

type Row = Omit<TransactionDto, "fromBill"> & { billOccurrenceId: string | null };
const toDto = ({ billOccurrenceId, ...row }: Row): TransactionDto => ({ ...row, fromBill: billOccurrenceId !== null });

const shiftMonth = (month: string, by: number) =>
  dateInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)) + by, 1).slice(0, 7);

/** query ของหน้าเว็บ ทุกตัวกรองด้วย userId ที่ได้จาก session เท่านั้น */
export function createWebRepo(d1: D1Database, userId: string) {
  const db = drizzle(d1);
  const mine = eq(transactions.userId, userId);
  const visible = eq(categories.userId, userId);

  const get = async (id: string): Promise<TransactionDto | null> => {
    const [row] = await db
      .select(columns)
      .from(transactions)
      .leftJoin(categories, eq(categories.id, transactions.categoryId))
      .where(and(mine, eq(transactions.id, id)));
    return row ? toDto(row) : null;
  };

  /** หมวดต้องเป็นของผู้ใช้ และเป็นประเภทเดียวกับรายการ */
  const categoryFits = async (categoryId: string | null, type: TxType) => {
    if (categoryId === null) return true;
    const [row] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.type, type), visible));
    return row !== undefined;
  };

  const nameTaken = async (name: string, type: TxType, exceptId = "") => {
    const [row] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(and(visible, eq(categories.type, type), ne(categories.id, exceptId), sql`lower(${categories.name}) = lower(${name})`));
    return row !== undefined;
  };

  const learn = async (note: string | null, type: TxType, categoryId: string) => {
    if (!note) return;
    await d1
      .prepare(
        `INSERT INTO learned_categories (user_id, type, note, category_id) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, type, note) DO UPDATE SET category_id = excluded.category_id`,
      )
      .bind(userId, type, learnKey(note), categoryId)
      .run();
  };

  return {
    categoryFits,

    /** ข้อมูลครบพอให้กด เลิกทำ หลังลบได้ */
    async snapshot(id: string): Promise<DeletedTransaction | null> {
      const [row] = await db
        .select({
          id: transactions.id,
          type: transactions.type,
          amountSatang: transactions.amountSatang,
          note: transactions.note,
          occurredOn: transactions.occurredOn,
          categoryId: transactions.categoryId,
          billOccurrenceId: transactions.billOccurrenceId,
          createdAt: transactions.createdAt,
        })
        .from(transactions)
        .where(and(mine, eq(transactions.id, id)));
      return row ?? null;
    },

    /** คืนรายการที่เพิ่งลบ ถ้ามาจากบิลต้องปิดงวดนั้นอีกครั้ง */
    async restore(tx: DeletedTransaction & { webhookEventId?: string | null }): Promise<"ok" | "bad-category" | "bill-paid"> {
      if (!(await categoryFits(tx.categoryId, tx.type))) return "bad-category";
      const insert = db.insert(transactions).values({ ...tx, userId }).onConflictDoNothing();
      if (!tx.billOccurrenceId) {
        await insert;
        return "ok";
      }
      const [open] = await db
        .select({ id: billOccurrences.id })
        .from(billOccurrences)
        .innerJoin(bills, eq(bills.id, billOccurrences.billId))
        .where(and(eq(bills.userId, userId), eq(billOccurrences.id, tx.billOccurrenceId), eq(billOccurrences.status, "open")));
      if (!open) return "bill-paid";
      await db.batch([insert, db.update(billOccurrences).set({ status: "paid", paidAt: tx.createdAt }).where(eq(billOccurrences.id, open.id))]);
      return "ok";
    },

    /** ทุกรายการสำหรับ CSV ทีละหน้า */
    async exportPage(offset: number, limit: number) {
      return db
        .select({ occurredOn: transactions.occurredOn, type: transactions.type, category: categories.name, note: transactions.note, amountSatang: transactions.amountSatang })
        .from(transactions)
        .leftJoin(categories, eq(categories.id, transactions.categoryId))
        .where(mine)
        .orderBy(asc(transactions.occurredOn), asc(transactions.createdAt), asc(transactions.id))
        .limit(limit)
        .offset(offset);
    },

    async list(filter: { month?: string; date?: string; categoryId?: string; q?: string; offset: number }): Promise<TransactionPage> {
      const like = `%${(filter.q ?? "").replace(/[\\%_]/g, "\\$&")}%`;
      const rows = await db
        .select(columns)
        .from(transactions)
        .leftJoin(categories, eq(categories.id, transactions.categoryId))
        .where(
          and(
            mine,
            filter.month ? and(gte(transactions.occurredOn, `${filter.month}-01`), lte(transactions.occurredOn, `${filter.month}-31`)) : undefined,
            filter.date ? eq(transactions.occurredOn, filter.date) : undefined,
            filter.categoryId === "none" ? isNull(transactions.categoryId) : undefined,
            filter.categoryId && filter.categoryId !== "none" ? eq(transactions.categoryId, filter.categoryId) : undefined,
            filter.q ? sql`(${transactions.note} LIKE ${like} ESCAPE '\\' OR ${categories.name} LIKE ${like} ESCAPE '\\')` : undefined,
          ),
        )
        .orderBy(desc(transactions.occurredOn), desc(transactions.createdAt), desc(transactions.id))
        .limit(PAGE_SIZE + 1)
        .offset(filter.offset);
      return { items: rows.slice(0, PAGE_SIZE).map(toDto), hasMore: rows.length > PAGE_SIZE };
    },

    get,

    async create(input: TransactionInput, now: string): Promise<TransactionDto | "bad-category"> {
      if (!(await categoryFits(input.categoryId, input.type))) return "bad-category";
      const id = crypto.randomUUID();
      await db.insert(transactions).values({ ...input, id, userId, createdAt: now });
      return (await get(id))!;
    },

    async update(id: string, input: TransactionInput): Promise<TransactionDto | "not-found" | "bad-category" | "bill-type"> {
      const current = await get(id);
      if (!current) return "not-found";
      if (current.fromBill && input.type !== "expense") return "bill-type";
      if (!(await categoryFits(input.categoryId, input.type))) return "bad-category";
      await db.update(transactions).set(input).where(and(mine, eq(transactions.id, id)));
      // แก้หมวดเอง = สอนให้ครั้งหน้าลงหมวดนี้ ยกเว้นรายจ่ายจากบิล เพราะชื่อเปลี่ยนตามงวด
      if (input.categoryId && input.categoryId !== current.categoryId && !current.fromBill) await learn(input.note, input.type, input.categoryId);
      return (await get(id))!;
    },

    async month(month: string, today: string): Promise<MonthDto> {
      const from = `${month}-01`;
      const to = `${month}-31`;
      const firstTrend = shiftMonth(month, -5);
      const monthOf = sql<string>`substr(${transactions.occurredOn}, 1, 7)`;
      const total = sql<number>`sum(${transactions.amountSatang})`;
      const inMonth = and(mine, gte(transactions.occurredOn, from), lte(transactions.occurredOn, to));
      const [byCategory, byDay, byMonth, due] = await db.batch([
        db
          .select({ type: transactions.type, categoryId: transactions.categoryId, name: sql<string | null>`${categories.name}`.as("category_name"), total: total.as("total") })
          .from(transactions)
          .leftJoin(categories, eq(categories.id, transactions.categoryId))
          .where(inMonth)
          .groupBy(transactions.type, transactions.categoryId)
          .orderBy(desc(total)),
        db
          .select({ date: transactions.occurredOn, type: transactions.type, total: total.as("total") })
          .from(transactions)
          .where(inMonth)
          .groupBy(transactions.occurredOn, transactions.type)
          .orderBy(asc(transactions.occurredOn)),
        db
          .select({ month: monthOf.as("month"), type: transactions.type, total: total.as("total") })
          .from(transactions)
          .where(and(mine, gte(transactions.occurredOn, `${firstTrend}-01`), lte(transactions.occurredOn, to)))
          .groupBy(monthOf, transactions.type),
        db
          .select({ id: billOccurrences.id, name: bills.name, amountSatang: bills.amountSatang, dueDate: billOccurrences.dueDate, status: billOccurrences.status, total: bills.installmentsTotal, last: bills.lastMonth })
          .from(billOccurrences)
          .innerJoin(bills, eq(bills.id, billOccurrences.billId))
          .where(and(eq(bills.userId, userId), gte(billOccurrences.dueDate, from), lte(billOccurrences.dueDate, to)))
          .orderBy(asc(billOccurrences.dueDate), asc(bills.name)),
      ]);

      const categoryTotals = (type: TxType) =>
        byCategory.filter((r) => r.type === type).map((r) => ({ categoryId: r.categoryId, name: r.name ?? "ไม่มีหมวด", total: r.total }));
      const days = new Map<string, { date: string; income: number; expense: number }>();
      for (const row of byDay) {
        const day = days.get(row.date) ?? { date: row.date, income: 0, expense: 0 };
        day[row.type] = row.total;
        days.set(row.date, day);
      }
      const trend = Array.from({ length: 6 }, (_, i) => {
        const m = shiftMonth(firstTrend, i);
        const of = (type: TxType) => byMonth.find((r) => r.month === m && r.type === type)?.total ?? 0;
        return { month: m, income: of("income"), expense: of("expense") };
      });
      return {
        month,
        income: trend.at(-1)!.income,
        expense: trend.at(-1)!.expense,
        expenseByCategory: categoryTotals("expense"),
        incomeByCategory: categoryTotals("income"),
        allowance: today.startsWith(month) ? await createMoneyRepo(d1).allowance(userId, today) : null,
        days: [...days.values()],
        trend,
        bills: due.map(({ status, total, last, ...bill }) => ({
          ...bill,
          paid: status === "paid",
          installment: installmentLabel(total, last, bill.dueDate),
        })),
      };
    },

    async categories(): Promise<CategoryDto[]> {
      return (await loadCategories(d1, userId)).map((c) => ({ ...c, removable: !isOther(c.id) }));
    },

    async createCategory(input: { name: string; type: TxType; keywords: string[] }): Promise<CategoryDto | "taken" | "too-many"> {
      if (await nameTaken(input.name, input.type)) return "taken";
      const [count] = await db.select({ n: sql<number>`count(*)` }).from(categories).where(eq(categories.userId, userId));
      if (count!.n >= 50) return "too-many";
      const id = crypto.randomUUID();
      await db.insert(categories).values({ ...input, id, userId });
      return { ...input, id, learned: [], removable: true };
    },

    async updateCategory(id: string, input: { name: string; keywords: string[] }): Promise<CategoryDto | "taken" | "not-found"> {
      const own = and(eq(categories.id, id), eq(categories.userId, userId));
      const [current] = await db.select().from(categories).where(own);
      if (!current) return "not-found";
      if (await nameTaken(input.name, current.type, id)) return "taken";
      await db.update(categories).set(input).where(own);
      const saved = (await this.categories()).find((c) => c.id === id)!;
      return saved;
    },

    /** ย้ายรายการและบิลในหมวดนี้ไป "อื่นๆ" ก่อนลบ ส่วนงบของหมวดถูกลบตาม */
    async deleteCategory(id: string): Promise<boolean> {
      const own = and(eq(categories.id, id), eq(categories.userId, userId));
      const [current] = await db.select().from(categories).where(own);
      if (!current || isOther(id)) return false;
      const fallback = `${userId}:${current.type === "income" ? "inc-other" : "exp-other"}`;
      await db.batch([
        db.update(transactions).set({ categoryId: fallback }).where(and(mine, eq(transactions.categoryId, id))),
        db.update(bills).set({ categoryId: fallback }).where(and(eq(bills.userId, userId), eq(bills.categoryId, id))),
        db.update(recurringIncomes).set({ categoryId: fallback }).where(and(eq(recurringIncomes.userId, userId), eq(recurringIncomes.categoryId, id))),
        db.delete(categories).where(own),
      ]);
      return true;
    },
  };
}

export type WebRepo = ReturnType<typeof createWebRepo>;

export async function findUserByLineId(d1: D1Database, lineUserId: string): Promise<string | null> {
  const [row] = await drizzle(d1).select({ id: users.id }).from(users).where(eq(users.lineUserId, lineUserId));
  return row?.id ?? null;
}
