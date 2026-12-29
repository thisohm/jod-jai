// ให้ตรงกับ migrations/ ซึ่งเป็นโครงสร้างจริง
import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  lineUserId: text("line_user_id").notNull().unique(),
  isFollowing: integer("is_following", { mode: "boolean" }).notNull().default(true),
  remindTime: text("remind_time").notNull().default("08:00"),
  remindDaily: integer("remind_daily", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
});

export const categories = sqliteTable("categories", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  name: text("name").notNull(),
  type: text("type", { enum: ["income", "expense"] }).notNull(),
  keywords: text("keywords", { mode: "json" }).$type<string[]>().notNull(),
  position: integer("position").notNull().default(100),
});

export const transactions = sqliteTable("transactions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  type: text("type", { enum: ["income", "expense"] }).notNull(),
  amountSatang: integer("amount_satang").notNull(),
  categoryId: text("category_id"),
  note: text("note"),
  occurredOn: text("occurred_on").notNull(),
  billOccurrenceId: text("bill_occurrence_id").unique(),
  webhookEventId: text("webhook_event_id").unique(),
  createdAt: text("created_at").notNull(),
});

export const processedEvents = sqliteTable("processed_events", {
  id: text("id").primaryKey(),
  createdAt: text("created_at").notNull(),
});

export const bills = sqliteTable("bills", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  categoryId: text("category_id"),
  name: text("name").notNull(),
  amountSatang: integer("amount_satang"),
  repeat: text("repeat", { enum: ["once", "monthly"] }).notNull(),
  firstDueDate: text("first_due_date").notNull(),
  dueDay: integer("due_day").notNull(),
  remindBefore: integer("remind_before").notNull().default(3),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdOn: text("created_on").notNull(),
  installmentsTotal: integer("installments_total"),
  lastMonth: text("last_month"),
});

export const billOccurrences = sqliteTable("bill_occurrences", {
  id: text("id").primaryKey(),
  billId: text("bill_id").notNull(),
  dueDate: text("due_date").notNull(),
  status: text("status", { enum: ["open", "paid", "skipped"] }).notNull().default("open"),
  paidAt: text("paid_at"),
});

export const budgets = sqliteTable(
  "budgets",
  {
    userId: text("user_id").notNull(),
    categoryId: text("category_id").notNull(),
    amountSatang: integer("amount_satang").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.categoryId] })],
);

export const reminderSends = sqliteTable(
  "reminder_sends",
  {
    userId: text("user_id").notNull(),
    sendDate: text("send_date").notNull(),
    // failed = ไม่ได้ push (โควตาไม่พอหรือ LINE ปฏิเสธ) จะแนบไปกับข้อความตอบกลับครั้งถัดไปแทน
    status: text("status", { enum: ["pending", "sent", "failed"] }).notNull(),
    retryKey: text("retry_key").notNull(),
    sentAt: text("sent_at"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.sendDate] })],
);

/** เฉพาะคอลัมน์ที่ใช้ผ่าน Drizzle ที่เหลืออยู่ใน money-repo.ts */
export const recurringIncomes = sqliteTable("recurring_incomes", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  categoryId: text("category_id"),
});
