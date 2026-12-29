// เฉพาะตารางที่ใช้ในช่วงที่ 1 ส่วนโครงสร้างจริงทั้งหมดอยู่ใน migrations/
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  lineUserId: text("line_user_id").notNull().unique(),
  isFollowing: integer("is_following", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
});

export const categories = sqliteTable("categories", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  name: text("name").notNull(),
  type: text("type", { enum: ["income", "expense"] }).notNull(),
  keywords: text("keywords", { mode: "json" }).$type<string[]>().notNull(),
});

export const transactions = sqliteTable("transactions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  type: text("type", { enum: ["income", "expense"] }).notNull(),
  amountSatang: integer("amount_satang").notNull(),
  categoryId: text("category_id"),
  note: text("note"),
  occurredOn: text("occurred_on").notNull(),
  webhookEventId: text("webhook_event_id").unique(),
  createdAt: text("created_at").notNull(),
});

export const processedEvents = sqliteTable("processed_events", {
  id: text("id").primaryKey(),
  createdAt: text("created_at").notNull(),
});
