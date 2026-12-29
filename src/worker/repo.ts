import { and, desc, eq, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { TxType } from "./parser";
import { billOccurrences, categories, processedEvents, transactions, users } from "./schema";
import type { DeletedTransaction } from "../shared/api-types";
import { loadCategories } from "./category-repo";

export interface TxView {
  id: string;
  type: TxType;
  amountSatang: number;
  note: string | null;
  occurredOn: string;
  category: string | null;
}

export interface Summary {
  income: number;
  expense: number;
  expenseByCategory: { name: string; total: number }[];
}

export const txColumns = {
  id: transactions.id,
  type: transactions.type,
  amountSatang: transactions.amountSatang,
  note: transactions.note,
  occurredOn: transactions.occurredOn,
  category: categories.name,
};

/** รายการที่ id ขึ้นต้นด้วย "<eventId>#" ($ คือตัวอักษรถัดจาก # ใช้เป็นขอบบน) */
const batchOf = (eventId: string) =>
  and(gte(transactions.webhookEventId, `${eventId}#`), lt(transactions.webhookEventId, `${eventId}$`));

/** ลบรายการที่มาจากการจ่ายบิล ต้องเปิดงวดนั้นกลับมาด้วย ต้องอยู่ก่อนคำสั่ง delete ใน batch */
const reopenOccurrence = (db: ReturnType<typeof drizzle>, userId: string, txId: string) =>
  db
    .update(billOccurrences)
    .set({ status: "open", paidAt: null })
    .where(
      inArray(
        billOccurrences.id,
        db
          .select({ id: sql<string>`${transactions.billOccurrenceId}` })
          .from(transactions)
          .where(and(eq(transactions.id, txId), eq(transactions.userId, userId))),
      ),
    );

export type TrashedTransaction = DeletedTransaction & { webhookEventId: string | null };

/** ทุก query ที่แตะรายการต้องกรองด้วย userId เสมอ */
export function createRepo(d1: D1Database) {
  const db = drizzle(d1);

  /** where ต้องเป็นค่าคงที่ในโค้ดเท่านั้น ค่าจากผู้ใช้ส่งผ่าน params */
  const removeToTrash = async (
    userId: string,
    where: string,
    params: string[],
    eventId: string,
    now: string,
    before: D1PreparedStatement[] = [],
  ): Promise<number> => {
    const matching = `FROM transactions WHERE user_id = ? AND ${where}`;
    const results = await d1.batch([
      ...before,
      d1
        .prepare(
          `INSERT INTO trash (id, user_id, data, created_at)
           SELECT ?, ?, json_group_array(json_object('id', id, 'type', type, 'amountSatang', amount_satang, 'note', note,
             'occurredOn', occurred_on, 'categoryId', category_id, 'billOccurrenceId', bill_occurrence_id,
             'webhookEventId', webhook_event_id, 'createdAt', created_at)), ?
           ${matching} HAVING count(*) > 0`,
        )
        .bind(eventId, userId, now, userId, ...params),
      // ลบรายจ่ายที่มาจากบิล ต้องเปิดงวดนั้นกลับมาด้วย
      d1
        .prepare(`UPDATE bill_occurrences SET status = 'open', paid_at = NULL WHERE id IN (SELECT bill_occurrence_id ${matching})`)
        .bind(userId, ...params),
      d1.prepare(`DELETE ${matching}`).bind(userId, ...params),
    ]);
    return results.at(-1)!.meta.changes;
  };

  return {
    async ensureUser(lineUserId: string, now: string): Promise<string> {
      const [row] = await d1.batch<{ id: string }>([
        d1
          .prepare(
            `INSERT INTO users (id, line_user_id, created_at) VALUES (?, ?, ?)
             ON CONFLICT (line_user_id) DO UPDATE SET is_following = 1 RETURNING id`,
          )
          .bind(crypto.randomUUID(), lineUserId, now),
        // ผู้ใช้ใหม่ได้หมวดเริ่มต้นเป็นของตัวเอง
        d1
          .prepare(
            `INSERT INTO categories (id, user_id, name, type, keywords, position)
             SELECT u.id || ':' || c.id, u.id, c.name, c.type, c.keywords, c.position
             FROM users u CROSS JOIN categories c
             WHERE u.line_user_id = ? AND c.user_id IS NULL
               AND NOT EXISTS (SELECT 1 FROM categories mine WHERE mine.user_id = u.id)`,
          )
          .bind(lineUserId),
      ]);
      return row!.results[0]!.id;
    },

    async markUnfollowed(lineUserId: string) {
      await db.update(users).set({ isFollowing: false }).where(eq(users.lineUserId, lineUserId));
    },

    listCategories: (userId: string) => loadCategories(d1, userId),

    /** event เดิมที่ส่งซ้ำจะได้รายการเดิมกลับไป ไม่สร้างใหม่ */
    async addTransaction(tx: typeof transactions.$inferInsert & { webhookEventId: string }): Promise<TxView> {
      await db.insert(transactions).values(tx).onConflictDoNothing({ target: transactions.webhookEventId });
      const [row] = await db
        .select(txColumns)
        .from(transactions)
        .leftJoin(categories, eq(categories.id, transactions.categoryId))
        .where(and(eq(transactions.webhookEventId, tx.webhookEventId), eq(transactions.userId, tx.userId)));
      if (!row) throw new Error("transaction missing after insert");
      return row;
    },

    /** ลบผู้ใช้และข้อมูลทั้งหมด ตารางอื่นลบตามด้วย ON DELETE CASCADE */
    async deleteUser(userId: string) {
      await db.delete(users).where(eq(users.id, userId));
    },

    /** หลายรายการจากข้อความเดียว แต่ละรายการใช้ event id ต่อท้ายด้วยลำดับ จึงส่งซ้ำแล้วไม่เพิ่ม */
    async addTransactions(txs: (typeof transactions.$inferInsert & { webhookEventId: string })[], eventId: string): Promise<TxView[]> {
      const [first, ...rest] = txs.map((tx) => db.insert(transactions).values(tx).onConflictDoNothing({ target: transactions.webhookEventId }));
      await db.batch([first!, ...rest]);
      const rows = await db
        .select({ ...txColumns, event: transactions.webhookEventId })
        .from(transactions)
        .leftJoin(categories, eq(categories.id, transactions.categoryId))
        .where(and(eq(transactions.userId, txs[0]!.userId), batchOf(eventId)));
      const order = new Map(txs.map((tx, i) => [tx.webhookEventId, i]));
      return rows.sort((a, b) => order.get(a.event!)! - order.get(b.event!)!).map(({ event, ...tx }) => tx);
    },

    /** ลบรายการจากแชต คืนจำนวนที่ลบ กด เลิกทำ ได้ด้วย eventId */
    deleteToTrash: (userId: string, id: string, eventId: string, now: string) => removeToTrash(userId, "id = ?", [id], eventId, now),

    deleteBatch: (userId: string, batchEventId: string, eventId: string, now: string) =>
      // ขอบเขตเดียวกับ batchOf
      removeToTrash(userId, "webhook_event_id >= ? AND webhook_event_id < ?", [`${batchEventId}#`, `${batchEventId}$`], eventId, now),

    async getTrash(userId: string, id: string): Promise<TrashedTransaction[] | null> {
      const data = await d1.prepare("SELECT data FROM trash WHERE id = ? AND user_id = ?").bind(id, userId).first<string>("data");
      return data ? JSON.parse(data) : null;
    },

    async emptyTrash(userId: string, id: string) {
      await d1.prepare("DELETE FROM trash WHERE id = ? AND user_id = ?").bind(id, userId).run();
    },

    /** cron: พ้น 1 วันแล้วลบถาวร */
    async cleanTrash(now: number) {
      await d1.prepare("DELETE FROM trash WHERE created_at < ?").bind(new Date(now - 86_400_000).toISOString()).run();
    },

    async deleteTransaction(userId: string, id: string): Promise<boolean> {
      const [, rows] = await db.batch([
        reopenOccurrence(db, userId, id),
        db
          .delete(transactions)
          .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
          .returning({ id: transactions.id }),
      ]);
      return rows.length > 0;
    },

    /** คืน "duplicate" เมื่อ event นี้เคยลบไปแล้ว */
    async deleteLatest(userId: string, eventId: string, now: string): Promise<TxView | "duplicate" | null> {
      const [seen] = await db.select().from(processedEvents).where(eq(processedEvents.id, eventId));
      if (seen) return "duplicate";
      const [latest] = await db
        .select(txColumns)
        .from(transactions)
        .leftJoin(categories, eq(categories.id, transactions.categoryId))
        .where(eq(transactions.userId, userId))
        .orderBy(desc(transactions.createdAt), desc(sql`${transactions}.rowid`))
        .limit(1);
      if (!latest) return null;
      // batch เป็น transaction เดียว: ถ้า event ซ้ำเข้ามาพร้อมกัน insert จะชน PK และไม่มีอะไรถูกลบ
      await removeToTrash(userId, "id = ?", [latest.id], eventId, now, [
        d1.prepare("INSERT INTO processed_events (id, created_at) VALUES (?, ?)").bind(eventId, now),
      ]);
      return latest;
    },

    async summarize(userId: string, from: string, to: string): Promise<Summary> {
      const total = sql<number>`sum(${transactions.amountSatang})`;
      const rows = await db
        .select({ type: transactions.type, name: categories.name, total })
        .from(transactions)
        .leftJoin(categories, eq(categories.id, transactions.categoryId))
        .where(
          and(eq(transactions.userId, userId), gte(transactions.occurredOn, from), lte(transactions.occurredOn, to)),
        )
        .groupBy(transactions.type, transactions.categoryId)
        .orderBy(desc(total));
      const sum = (type: TxType) => rows.reduce((n, r) => (r.type === type ? n + r.total : n), 0);
      return {
        income: sum("income"),
        expense: sum("expense"),
        expenseByCategory: rows
          .filter((r) => r.type === "expense")
          .map((r) => ({ name: r.name ?? "ไม่มีหมวด", total: r.total })),
      };
    },
  };
}

export type Repo = ReturnType<typeof createRepo>;
