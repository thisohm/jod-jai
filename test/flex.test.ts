import { describe, expect, it } from "vitest";
import {
  billListMessage, categoryListMessage, confirmDeleteAccountMessage, confirmDeleteCategoryMessage, pickCategoryMessage, slipMessage, unknownMessage, welcomeMessage, budgetListMessage, budgetSetMessage, deletedManyMessage, deletedMessage, HELP, logNudgeMessage, noBillsMessage,
  savedMessage, settingsMessage, summaryMessage,
} from "../src/worker/messages";
import {
  allowanceMessage, compareMessage, goalListMessage, incomeListMessage, loanListMessage, savedManyMessage,
} from "../src/worker/money-messages";

const long = "ชื่อยาวมาก".repeat(20);
const tx = { id: crypto.randomUUID(), type: "expense" as const, amountSatang: 9_999_999_999, note: long, occurredOn: "2027-01-15", category: null };
const budget = { categoryId: "c", category: "อาหาร", limit: 1, spent: 9_999_999_999 };
const bills = Array.from({ length: 14 }, (_, i) => ({
  occurrenceId: crypto.randomUUID(), billId: `${i}`, name: long.slice(0, 40), amountSatang: i % 2 ? null : 59900, dueDate: `2027-01-${10 + i}`, installment: i % 3 ? null : "4/5",
}));
const categories = Array.from({ length: 20 }, (_, i) => ({ name: `หมวด${i}`, total: 100 }));

const web = (query: string) => `https://liff.line.me/1234567890-abcdefgh?${query}`;

const amount = 9_999_999_999;
const goals = Array.from({ length: 6 }, (_, i) => ({ id: `${i}`, name: long.slice(0, 40), target: amount, saved: i ? amount : -1, dueDate: i % 2 ? null : "2027-06-15" }));
const loans = Array.from({ length: 12 }, (_, i) => ({
  id: crypto.randomUUID(), person: long.slice(0, 40), direction: i % 2 ? ("lent" as const) : ("borrowed" as const), remaining: amount, remindOn: i % 3 ? "2027-01-10" : null,
}));
const allowance = { income: amount, expense: 1, saved: 1, lent: -1, bills: 1, variableBills: 2, remaining: amount, daysLeft: 9, perDay: 100 };
const month = (expense: number) => ({ month: "2027-01-01", summary: { income: 1, expense, expenseByCategory: expense ? categories : [] } });

const messages = {
  pickCategory: pickCategoryMessage({ id: crypto.randomUUID(), note: long, categoryId: "x" }, Array.from({ length: 50 }, (_, i) => ({ id: `${crypto.randomUUID()}:exp-transport${i}`, name: long.slice(0, 30) }))),
  slip: slipMessage({ id: crypto.randomUUID(), amountSatang: 9_999_999_999, occurredOn: "2027-01-15", note: long }, "อาหาร", { today: "2027-01-16", duplicate: false, same: { note: long }, unsureDate: true }),
  slipBare: slipMessage({ id: "x", amountSatang: 1, occurredOn: "2027-01-15", note: null }, null, { today: "2027-01-15", duplicate: true, same: null, unsureDate: false }),
  welcome: welcomeMessage("https://x.test/privacy.html"),
  unknown: unknownMessage(),
  deleteAccount: confirmDeleteAccountMessage(crypto.randomUUID()),
  categories: categoryListMessage(`เปลี่ยน ${long.slice(0, 30)} เป็น x แล้ว`, Array.from({ length: 50 }, (_, i) => ({ name: long.slice(0, 30), type: i % 2 ? "income" : "expense" })), web),
  confirmDelete: confirmDeleteCategoryMessage({ id: `${crypto.randomUUID()}:exp-food`, name: long.slice(0, 30) }),
  allowance: allowanceMessage(allowance, "2027-01-15"),
  allowanceShort: allowanceMessage({ ...allowance, remaining: -100, lent: 1 }, "2027-01-15"),
  allowanceEmpty: allowanceMessage(null, "2027-01-15"),
  many: savedManyMessage(Array.from({ length: 20 }, () => tx), "e".repeat(40), allowance),
  compare: compareMessage(month(2000), month(0)),
  compareEmpty: compareMessage({ ...month(0), summary: { income: 0, expense: 0, expenseByCategory: [] } }, month(1)),
  incomes: incomeListMessage([{ id: "1", name: long.slice(0, 40), amount, dueDay: 31, categoryId: null }], "หมายเหตุ"),
  incomesEmpty: incomeListMessage([]),
  goals: goalListMessage(goals, "2027-01-15"),
  goalOne: goalListMessage(goals.slice(0, 1), "2027-01-15"),
  goalsEmpty: goalListMessage([], "2027-01-15"),
  loans: loanListMessage("ยืมเงิน", loans, "2027-01-15"),
  loansEmpty: loanListMessage("ยืมเงิน", [], "2027-01-15"),
  HELP,
  saved: savedMessage(tx, { budget, hints: ["ก", "ข"], web }),
  savedNoNote: savedMessage({ ...tx, type: "income", note: null }),
  deleted: deletedMessage(tx, "e".repeat(40)),
  deletedMany: deletedManyMessage(20, "e".repeat(40)),
  summary: summaryMessage({ income: 1, expense: 2000, expenseByCategory: categories }, "month", "2027-01-15", web),
  summaryIncomeOnly: summaryMessage({ income: 1, expense: 0, expenseByCategory: [] }, "day", "2027-01-15"),
  summaryEmpty: summaryMessage({ income: 0, expense: 0, expenseByCategory: [] }, "day", "2027-01-15"),
  budgets: budgetListMessage([budget, { ...budget, spent: 0 }], "2027-01-15"),
  budgetsEmpty: budgetListMessage([], "2027-01-15"),
  budgetSet: budgetSetMessage(budget),
  bills: billListMessage("เตือนจ่ายบิล", bills, "2027-01-12", "หมายเหตุ", web),
  noBills: noBillsMessage(),
  nudge: logNudgeMessage(),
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
    expect((node.action.uri ?? "").length, path).toBeLessThanOrEqual(1000);
    expect((node.action.fillInText ?? "").length, path).toBeLessThanOrEqual(300);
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
