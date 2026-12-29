import type { TxType } from "../shared/api-types";
import { MAX_INSTALLMENTS } from "../shared/installments";
import { toSatang } from "../shared/money";

export type { TxType };

/** วันครบกำหนดตามที่ผู้ใช้พิมพ์ ยังไม่ได้เทียบกับวันนี้ */
export type Schedule =
  | { repeat: "monthly"; day: number }
  | { repeat: "once"; day: number; month?: number; year?: number };

export type ParsedMessage =
  | { kind: "add-bill"; name: string; amountSatang: number | null; schedule: Schedule; installments: { next: number; total: number } | null }
  | { kind: "add-bill-help" }
  | { kind: "delete-bill"; name: string }
  | { kind: "list-bills" }
  | { kind: "pay"; name: string; entry: ParsedMessage; fallback: ParsedMessage }
  | { kind: "list-budgets" }
  | { kind: "set-budget"; category: string; amountSatang: number }
  | { kind: "budget-help" }
  | { kind: "delete-budget"; category: string }
  | { kind: "settings" }
  | { kind: "set-remind-time"; time: string }
  | { kind: "remind-time-help" }
  | { kind: "set-remind-daily"; on: boolean }
  | { kind: "summary"; period: "day" | "month" | "last-month" }
  | { kind: "delete-last" }
  | { kind: "help" }
  | { kind: "unknown" }
  | { kind: "delete-account" }
  | { kind: "invalid-amount" }
  | Entry
  | { kind: "multi"; entries: Entry[] }
  | { kind: "multi-error"; line: string }
  | { kind: "allowance" }
  | { kind: "compare" }
  | { kind: "list-categories" }
  | { kind: "add-category"; name: string; type: TxType }
  | { kind: "rename-category"; from: string; to: string }
  | { kind: "delete-category"; name: string }
  | { kind: "category-help" }
  | { kind: "list-incomes" }
  | { kind: "add-income"; name: string; amountSatang: number; day: number }
  | { kind: "delete-income"; name: string }
  | { kind: "income-help" }
  | { kind: "list-goals" }
  | { kind: "add-goal"; name: string; amountSatang: number; due: GoalDue }
  | { kind: "save-goal"; name: string | null; amountSatang: number; withdraw: boolean }
  | { kind: "delete-goal"; name: string }
  | { kind: "goal-help" }
  | { kind: "list-loans" }
  | { kind: "add-loan"; person: string; direction: "lent" | "borrowed"; amountSatang: number; remind: DayMonth | null }
  | { kind: "repay"; person: string; amountSatang: number | null; fallback: ParsedMessage }
  | { kind: "delete-loan"; person: string }
  | { kind: "loan-help" };

export interface Entry {
  kind: "entry";
  type: TxType;
  amountSatang: number;
  note: string | null;
  dayOffset: number;
  /** ระบุวันเอง เช่น "วันที่ 9/1" ใช้แทน dayOffset */
  date?: DayMonth;
}

export interface DayMonth {
  day: number;
  month: number;
  year?: number;
}

export type GoalDue = { months: number } | DayMonth | null;

const COMMANDS = new Map<string, ParsedMessage>([
  ["สรุป", { kind: "summary", period: "month" }],
  ["สรุปเดือนนี้", { kind: "summary", period: "month" }],
  ["สรุปเดือนก่อน", { kind: "summary", period: "last-month" }],
  ["สรุปเดือนที่แล้ว", { kind: "summary", period: "last-month" }],
  ["สรุปวันนี้", { kind: "summary", period: "day" }],
  ["ลบล่าสุด", { kind: "delete-last" }],
  ["วิธีใช้", { kind: "help" }],
  ["ช่วยด้วย", { kind: "help" }],
  ["help", { kind: "help" }],
  ["ลบบัญชี", { kind: "delete-account" }],
  ["บิล", { kind: "list-bills" }],
  ["งบ", { kind: "list-budgets" }],
  ["เพิ่มบิล", { kind: "add-bill-help" }],
  ["เตือน", { kind: "settings" }],
  ["เวลาเตือน", { kind: "remind-time-help" }],
  ["เหลือ", { kind: "allowance" }],
  ["เหลือเท่าไร", { kind: "allowance" }],
  ["เหลือเท่าไหร่", { kind: "allowance" }],
  ["เทียบเดือน", { kind: "compare" }],
  ["เทียบเดือนก่อน", { kind: "compare" }],
  ["หมวด", { kind: "list-categories" }],
  ["หมวดหมู่", { kind: "list-categories" }],
  ["เพิ่มหมวด", { kind: "category-help" }],
  ["เปลี่ยนหมวด", { kind: "category-help" }],
  ["ลบหมวด", { kind: "category-help" }],
  ["รายรับประจำ", { kind: "list-incomes" }],
  ["เป้า", { kind: "list-goals" }],
  ["เป้าออม", { kind: "list-goals" }],
  ["ออม", { kind: "list-goals" }],
  ["ยืม", { kind: "list-loans" }],
  ["ให้ยืม", { kind: "loan-help" }],
  ["เตือนจดเปิด", { kind: "set-remind-daily", on: true }],
  ["เปิดเตือนจด", { kind: "set-remind-daily", on: true }],
  ["เตือนจดปิด", { kind: "set-remind-daily", on: false }],
  ["ปิดเตือนจด", { kind: "set-remind-daily", on: false }],
]);

// คำยาวต้องมาก่อน เพราะ "เมื่อวาน" เป็นส่วนหนึ่งของ "เมื่อวานซืน"
const DAY_WORDS: [string, number][] = [
  ["เมื่อวานซืน", -2],
  ["เมื่อวาน", -1],
  ["วันนี้", 0],
];

const MAX_NOTE = 200;
const MAX_BILL_NAME = 40;
const MAX_ENTRIES = 20;

/** ตัดยอดเงินท้ายข้อความ: amount เป็น undefined เมื่อไม่มี และ null เมื่อมีแต่อ่านไม่ได้ */
function splitTrailingAmount(text: string): { name: string; amount: number | null | undefined } {
  const match = /^(.*?)\s*(\d[\d,]*(?:\.\d+)*)\s*(?:บาท|฿|\.-)?$/.exec(text);
  if (!match) return { name: text.trim(), amount: undefined };
  return { name: match[1]!.trim(), amount: toSatang(match[2]!) };
}

function parseSchedule(text: string): { rest: string; schedule: Schedule } | null {
  let m = /^(.*?)\s*ทุก(?:เดือน)?\s*วันที่\s*(\d{1,2})(?:\s*ของเดือน)?$/.exec(text);
  if (m) return { rest: m[1]!, schedule: { repeat: "monthly", day: Number(m[2]) } };
  m = /^(.*?)\s*ทุก(?:วัน)?สิ้นเดือน$/.exec(text);
  if (m) return { rest: m[1]!, schedule: { repeat: "monthly", day: 31 } };
  m = /^(.*?)\s*(?:วันที่\s*|\s)(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(text);
  if (m) {
    const year = m[4] ? { year: Number(m[4]) } : {};
    return { rest: m[1]!, schedule: { repeat: "once", day: Number(m[2]), month: Number(m[3]), ...year } };
  }
  m = /^(.*?)\s*วันที่\s*(\d{1,2})$/.exec(text);
  return m && { rest: m[1]!, schedule: { repeat: "once", day: Number(m[2]) } };
}

/** ท้ายข้อความ "5 งวด" หรือ "งวด 4/5" (งวดถัดไปคืองวดที่ 4) */
function parseInstallments(text: string): { rest: string; next: number; total: number } | null {
  let m = /^(.*?)\s*งวด(?:ที่)?\s*(\d{1,3})\s*\/\s*(\d{1,3})$/.exec(text);
  if (m) return { rest: m[1]!, next: Number(m[2]), total: Number(m[3]) };
  m = /^(.*\S)\s+(?:จำนวน\s*)?(\d{1,3})\s*งวด$/.exec(text);
  return m && { rest: m[1]!, next: 1, total: Number(m[2]) };
}

function parseAddBill(text: string): ParsedMessage {
  const installments = parseInstallments(text);
  const parsed = parseSchedule(installments?.rest ?? text);
  if (!parsed || parsed.schedule.day < 1 || parsed.schedule.day > 31) return { kind: "add-bill-help" };
  if (installments) {
    const { next, total } = installments;
    if (parsed.schedule.repeat !== "monthly" || next < 1 || total < next || total > MAX_INSTALLMENTS) return { kind: "add-bill-help" };
  }
  const { name, amount } = splitTrailingAmount(parsed.rest);
  if (amount === null) return { kind: "invalid-amount" };
  if (!name || name.length > MAX_BILL_NAME) return { kind: "add-bill-help" };
  return { kind: "add-bill", name, amountSatang: amount ?? null, schedule: parsed.schedule, installments: installments && { next: installments.next, total: installments.total } };
}

/** แยก "ข้อความ 15/3" หรือ "ข้อความ 15/3/2570" ออกเป็นข้อความกับวันที่ */
function splitTrailingDate(text: string): { rest: string; date: DayMonth | null } {
  const m = /^(.*\S)\s+(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(text);
  if (!m) return { rest: text, date: null };
  return { rest: m[1]!, date: { day: Number(m[2]), month: Number(m[3]), ...(m[4] ? { year: Number(m[4]) } : {}) } };
}

function parseIncome(text: string): ParsedMessage {
  const parsed = parseSchedule(text);
  if (parsed?.schedule.repeat !== "monthly" || parsed.schedule.day < 1 || parsed.schedule.day > 31) return { kind: "income-help" };
  const { name, amount } = splitTrailingAmount(parsed.rest);
  if (!name || name.length > MAX_BILL_NAME || !amount) return { kind: "income-help" };
  return { kind: "add-income", name, amountSatang: amount, day: parsed.schedule.day };
}

function parseGoal(text: string): ParsedMessage {
  const months = /^(.*\S)\s+(\d{1,3})\s*เดือน$/.exec(text);
  const { rest, date } = months ? { rest: months[1]!, date: null } : splitTrailingDate(text);
  const { name, amount } = splitTrailingAmount(rest);
  if (!name || name.length > MAX_BILL_NAME || !amount || (months && Number(months[2]) < 1)) return { kind: "goal-help" };
  return { kind: "add-goal", name, amountSatang: amount, due: months ? { months: Number(months[2]) } : date };
}

function parseSaving(text: string, withdraw: boolean): ParsedMessage {
  const { name, amount } = splitTrailingAmount(text);
  return amount ? { kind: "save-goal", name: name || null, amountSatang: amount, withdraw } : { kind: "goal-help" };
}

/** รับทั้ง "ให้ยืม บอย 500", "ให้บอยยืม 500", "บอยยืม 500" และ "ยืมแม่ 1000", "แม่ให้ยืม 1000" */
function parseLoan(text: string): ParsedMessage | null {
  const forms: [RegExp, "lent" | "borrowed"][] = [
    [/^ให้ยืม\s*(.+)$/, "lent"],
    [/^(.+?)\s*ให้ยืม\s+(\d.*)$/, "borrowed"],
    [/^ยืม\s*(?:จาก)?\s*(.+)$/, "borrowed"],
    [/^ให้\s*(.+?)\s*ยืม\s+(\d.*)$/, "lent"],
    [/^(?!ค่า)(\D+?)\s*ยืม\s+(\d.*)$/, "lent"],
  ];
  for (const [pattern, direction] of forms) {
    const m = pattern.exec(text);
    if (!m) continue;
    const { rest, date } = splitTrailingDate(m[2] ? `${m[1]} ${m[2]}` : m[1]!);
    const { name, amount } = splitTrailingAmount(rest);
    if (!name || name.length > MAX_BILL_NAME || !amount) return { kind: "loan-help" };
    return { kind: "add-loan", person: name, direction, amountSatang: amount, remind: date };
  }
  return null;
}

function parseRepay(text: string): ParsedMessage | null {
  const m = /^คืน\s*(.+)$/.exec(text) ?? /^(\D+?)\s*คืน(?:\s+(\d.*))?$/.exec(text);
  if (!m) return null;
  const { name, amount } = splitTrailingAmount(m[2] ? `${m[1]} ${m[2]}` : m[1]!);
  if (amount === null) return { kind: "invalid-amount" };
  return name ? { kind: "repay", person: name, amountSatang: amount ?? null, fallback: parseEntry(text) } : null;
}

const dayWord = (text: string) => DAY_WORDS.find(([word]) => word === text)?.[1];

/** หลายรายการ คั่นด้วยบรรทัดใหม่หรือจุลภาค บรรทัดที่มีแค่ "เมื่อวาน" ใช้กับทุกรายการหลังจากนั้น */
function parseMulti(text: string): ParsedMessage | null {
  // "1,200" ไม่ใช่ตัวคั่น เพราะหลังจุลภาคเป็นตัวเลขติดกัน
  const parts = text.split(/[\r\n]+|,\s+|,(?=\D)/).map((p) => p.trim()).filter(Boolean);
  const byLine = /[\r\n]/.test(text);
  if (parts.length < 2) return null;
  const entries: Entry[] = [];
  let day = 0;
  // มียอดอยู่ก่อนส่วนสุดท้าย แปลว่าตั้งใจจดหลายรายการ ถ้าจดเป็นรายการเดียวยอดนั้นจะหายไปเงียบๆ
  const isList = byLine || parts.slice(0, -1).some((p) => dayWord(p) === undefined && (parsePrefixed(p) ?? parseEntry(p)).kind !== "unknown");
  for (const part of parts) {
    const word = dayWord(part);
    if (word !== undefined) {
      day = word;
      continue;
    }
    const parsed = parsePrefixed(part) ?? parseEntry(part);
    const entry = parsed.kind === "pay" || parsed.kind === "repay" ? parseEntry(part) : parsed;
    if (entry.kind !== "entry") {
      // จุลภาคอาจเป็นส่วนหนึ่งของชื่อ เช่น "ข้าว, ไข่ 50"
      return isList ? { kind: "multi-error", line: part } : null;
    }
    entries.push(entry.dayOffset === 0 && !entry.date ? { ...entry, dayOffset: day } : entry);
  }
  if (entries.length > MAX_ENTRIES) return { kind: "multi-error", line: `เกิน ${MAX_ENTRIES} รายการ` };
  if (entries.length === 1) return entries[0]!;
  return entries.length > 0 ? { kind: "multi", entries } : null;
}

// คำสั่งพวกนี้มีจุลภาคในชื่อได้ จึงไม่แยกเป็นหลายรายการ
const MANAGE = /^(?:เพิ่มบิล|ลบบิล|ลบงบ|งบ\s|เวลาเตือน|รายรับประจำ|ลบรายรับประจำ|เป้า\s|ลบเป้า|ลบยืม|(?:เพิ่ม|เปลี่ยน|ลบ)หมวด)/;

function parsePrefixed(text: string): ParsedMessage | null {
  const after = (pattern: RegExp) => pattern.exec(text)?.[1]?.trim();

  const bill = after(/^เพิ่มบิล\s*(.+)$/);
  if (bill) return parseAddBill(bill);

  const removedBill = after(/^ลบบิล\s*(.+)$/);
  if (removedBill) return { kind: "delete-bill", name: removedBill };

  const removedBudget = after(/^ลบงบ\s*(.+)$/);
  if (removedBudget) return { kind: "delete-budget", category: removedBudget };

  // ต้องเว้นวรรค ไม่งั้น "งบทริป 500" จะถูกอ่านเป็นการตั้งงบ
  const budget = after(/^งบ\s+(.+)$/);
  if (budget) {
    const { name, amount } = splitTrailingAmount(budget);
    return name && amount ? { kind: "set-budget", category: name, amountSatang: amount } : { kind: "budget-help" };
  }

  const time = after(/^เวลาเตือน\s*(.+)$/);
  if (time) {
    const m = /^([01]?\d|2[0-3])[:.]([0-5]\d)(?:\s*น\.?)?$/.exec(time);
    return m ? { kind: "set-remind-time", time: `${m[1]!.padStart(2, "0")}:${m[2]}` } : { kind: "remind-time-help" };
  }

  const addedIncomeCategory = after(/^เพิ่มหมวดรายรับ\s*(.+)$/);
  if (addedIncomeCategory) return { kind: "add-category", name: addedIncomeCategory, type: "income" };
  const addedCategory = after(/^เพิ่มหมวด(?:รายจ่าย)?\s*(.+)$/);
  if (addedCategory) return { kind: "add-category", name: addedCategory, type: "expense" };
  const renamed = /^เปลี่ยนหมวด\s*(.+?)\s*เป็น\s*(.+)$/.exec(text);
  if (renamed) return { kind: "rename-category", from: renamed[1]!, to: renamed[2]! };
  if (text.startsWith("เปลี่ยนหมวด")) return { kind: "category-help" };
  const removedCategory = after(/^ลบหมวด\s*(.+)$/);
  if (removedCategory) return { kind: "delete-category", name: removedCategory };

  const income = after(/^รายรับประจำ\s*(.+)$/);
  if (income) return parseIncome(income);
  const removedIncome = after(/^ลบรายรับประจำ\s*(.+)$/);
  if (removedIncome) return { kind: "delete-income", name: removedIncome };

  const goal = after(/^เป้า(?:ออม)?\s+(.+)$/);
  if (goal) return parseGoal(goal);
  const removedGoal = after(/^ลบเป้า\s*(.+)$/);
  if (removedGoal) return { kind: "delete-goal", name: removedGoal };
  const saving = after(/^ออม\s+(.+)$/);
  if (saving) return parseSaving(saving, false);
  const withdraw = after(/^ถอนออม\s*(.+)$/);
  if (withdraw) return parseSaving(withdraw, true);

  const removedLoan = after(/^ลบยืม\s*(.+)$/);
  if (removedLoan) return { kind: "delete-loan", person: removedLoan };

  const pay = after(/^จ่าย\s*(.+)$/);
  if (pay) return { kind: "pay", name: pay, entry: parseEntry(pay), fallback: parseEntry(text) };

  return parseLoan(text) ?? parseRepay(text);
}

export function parseMessage(input: string): ParsedMessage {
  const text = input.trim().replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50));
  const command = COMMANDS.get(text.replace(/\s+/g, ""));
  if (command) return command;
  if (/[\r\n]/.test(text) || !MANAGE.test(text)) {
    const multi = parseMulti(text);
    if (multi) return multi;
  }
  return parsePrefixed(text) ?? parseEntry(text);
}

function parseEntry(input: string): ParsedMessage {
  let text = input;
  let dayOffset = 0;
  let date: DayMonth | undefined;
  const explicit = /(?:^|\s)วันที่\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?=\s|$)/.exec(text);
  if (explicit) {
    date = { day: Number(explicit[1]), month: Number(explicit[2]), ...(explicit[3] ? { year: Number(explicit[3]) } : {}) };
    text = text.replace(explicit[0], " ").trim();
  }
  for (const [word, offset] of DAY_WORDS) {
    if (text.includes(word)) {
      dayOffset = offset;
      text = text.replace(word, " ").trim();
      break;
    }
  }

  const type: TxType = text.startsWith("+") ? "income" : "expense";
  if (type === "income") text = text.slice(1);

  const last = [...text.matchAll(/\d[\d,]*(?:\.\d+)*/g)].at(-1);
  if (!last) return { kind: "unknown" };
  const amountSatang = toSatang(last[0].replace(/,+$/, ""));
  if (amountSatang === null) return { kind: "invalid-amount" };

  const before = text.slice(0, last.index).replace(/฿\s*$/, "");
  const after = text.slice(last.index + last[0].length).replace(/^\s*(?:บาท|฿|\.-)/, "");
  const note = `${before} ${after}`.replace(/\s+/g, " ").trim().slice(0, MAX_NOTE);
  return { kind: "entry", type, amountSatang, note: note || null, dayOffset, ...(date ? { date } : {}) };
}
