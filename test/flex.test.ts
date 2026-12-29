import { describe, expect, it } from "vitest";
import {
  billListMessage, budgetListMessage, budgetSetMessage, deletedMessage, HELP, noBillsMessage, reminderMessage,
  savedMessage, settingsMessage, summaryMessage,
} from "../src/worker/messages";

const long = "ชื่อยาวมาก".repeat(20);
const tx = { id: crypto.randomUUID(), type: "expense" as const, amountSatang: 9_999_999_999, note: long, occurredOn: "2027-01-15", category: null };
const budget = { categoryId: "c", category: "อาหาร", limit: 1, spent: 9_999_999_999 };
const bills = Array.from({ length: 14 }, (_, i) => ({
  occurrenceId: crypto.randomUUID(), billId: `${i}`, name: long.slice(0, 40), amountSatang: i % 2 ? null : 59900, dueDate: `2027-01-${10 + i}`, installment: i % 3 ? null : "4/5",
}));
const categories = Array.from({ length: 20 }, (_, i) => ({ name: `หมวด${i}`, total: 100 }));

const web = (query: string) => `https://liff.line.me/1234567890-abcdefgh?${query}`;

const messages = {
  HELP,
  saved: savedMessage(tx, { budget, hints: ["ก", "ข"], web }),
  savedNoNote: savedMessage({ ...tx, type: "income", note: null }),
  deleted: deletedMessage(tx),
  summary: summaryMessage({ income: 1, expense: 2000, expenseByCategory: categories }, "month", "2027-01-15", web),
  summaryIncomeOnly: summaryMessage({ income: 1, expense: 0, expenseByCategory: [] }, "day", "2027-01-15"),
  summaryEmpty: summaryMessage({ income: 0, expense: 0, expenseByCategory: [] }, "day", "2027-01-15"),
  budgets: budgetListMessage([budget, { ...budget, spent: 0 }], "2027-01-15"),
  budgetsEmpty: budgetListMessage([], "2027-01-15"),
  budgetSet: budgetSetMessage(budget),
  bills: billListMessage("เตือนจ่ายบิล", bills, "2027-01-12", "หมายเหตุ", web),
  noBills: noBillsMessage(),
  nudge: reminderMessage([], "2027-01-12"),
  settings: settingsMessage({ remindTime: "08:00", remindDaily: true }),
};

/** ข้อจำกัดของ LINE ที่ type ตรวจให้ไม่ได้ ผิดข้อเดียว LINE จะไม่ส่งทั้งข้อความ */
function check(node: any, path: string) {
  if (Array.isArray(node)) return node.forEach((n, i) => check(n, `${path}[${i}]`));
  if (!node || typeof node !== "object") return;
  if (node.type === "text") expect(node.text, path).toBeTruthy();
  if (node.type === "box" && node.layout === "baseline") {
    for (const c of node.contents) expect(["text", "icon", "filler"], path).toContain(c.type);
  }
  if (node.action) {
    expect(node.action.label.length, path).toBeLessThanOrEqual(20);
    expect((node.action.data ?? "").length, path).toBeLessThanOrEqual(300);
    expect((node.action.displayText ?? "").length, path).toBeLessThanOrEqual(300);
  }
  for (const [key, value] of Object.entries(node)) {
    expect(value, `${path}.${key}`).not.toBeUndefined();
    check(value, `${path}.${key}`);
  }
}

describe("Flex message", () => {
  it.each(Object.entries(messages))("%s อยู่ในข้อจำกัดของ LINE", (name, message: any) => {
    expect(message.altText.length).toBeGreaterThan(0);
    expect(message.altText.length).toBeLessThanOrEqual(400);
    const bubbles = message.contents.type === "carousel" ? message.contents.contents : [message.contents];
    for (const bubble of bubbles) expect(new TextEncoder().encode(JSON.stringify(bubble)).length).toBeLessThan(30_000);
    check(message.contents, name);
  });
});
