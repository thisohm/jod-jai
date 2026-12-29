import type { SlipReading } from "./slip";

export interface Slip {
  id: string;
  amountSatang: number;
  occurredOn: string;
  note: string | null;
}

/** กันใช้โควตาฟรีหมดเพราะคนเดียว */
export const MAX_SLIPS_PER_DAY = 30;

export function createSlipRepo(d1: D1Database) {
  return {
    /** true ถ้า event นี้เคยอ่านแล้ว */
    async seen(eventId: string): Promise<boolean> {
      return (await d1.prepare("SELECT 1 FROM slips WHERE event_id = ?").bind(eventId).first()) !== null;
    },

    async countSince(userId: string, since: string): Promise<number> {
      return (await d1.prepare("SELECT count(*) AS n FROM slips WHERE user_id = ? AND created_at >= ?").bind(userId, since).first<number>("n"))!;
    },

    async add(userId: string, slip: SlipReading & { occurredOn: string }, eventId: string, now: string): Promise<Slip> {
      const id = crypto.randomUUID();
      await d1
        .prepare(
          `INSERT INTO slips (id, user_id, amount_satang, occurred_on, note, ref, event_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        )
        .bind(id, userId, slip.amountSatang, slip.occurredOn, slip.note, slip.ref, eventId, now)
        .run();
      return { id, amountSatang: slip.amountSatang, occurredOn: slip.occurredOn, note: slip.note };
    },

    /** สลิปเลขอ้างอิงเดียวกันที่จดไปแล้ว */
    async alreadySaved(userId: string, ref: string | null): Promise<boolean> {
      if (!ref) return false;
      const row = await d1
        .prepare("SELECT 1 FROM slips s JOIN transactions t ON t.webhook_event_id = 'slip:' || s.id WHERE s.user_id = ? AND s.ref = ?")
        .bind(userId, ref)
        .first();
      return row !== null;
    },

    /** รายการยอดเดียวกันในวันเดียวกัน อาจพิมพ์จดไปก่อนแล้ว */
    async sameAmount(userId: string, amountSatang: number, date: string): Promise<{ note: string | null } | null> {
      return d1
        .prepare("SELECT note FROM transactions WHERE user_id = ? AND amount_satang = ? AND occurred_on = ? LIMIT 1")
        .bind(userId, amountSatang, date)
        .first<{ note: string | null }>();
    },

    async get(userId: string, id: string): Promise<Slip | null> {
      return d1
        .prepare("SELECT id, amount_satang AS amountSatang, occurred_on AS occurredOn, note FROM slips WHERE id = ? AND user_id = ?")
        .bind(id, userId)
        .first<Slip>();
    },

    async remove(userId: string, id: string) {
      await d1.prepare("DELETE FROM slips WHERE id = ? AND user_id = ?").bind(id, userId).run();
    },

    /** ที่ไม่ได้จดเก็บ 7 วัน ที่จดแล้วเก็บเลขอ้างอิงไว้กันซ้ำ 90 วัน */
    async cleanUp(now: number) {
      const before = (days: number) => new Date(now - days * 86_400_000).toISOString();
      await d1
        .prepare(
          `DELETE FROM slips WHERE created_at < ?1 OR (created_at < ?2
             AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.webhook_event_id = 'slip:' || slips.id))`,
        )
        .bind(before(90), before(7))
        .run();
    },
  };
}

export type SlipRepo = ReturnType<typeof createSlipRepo>;
