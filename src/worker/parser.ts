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
  | { kind: "multi-line" }
  | { kind: "invalid-amount" }
  | { kind: "entry"; type: TxType; amountSatang: number; note: string | null; dayOffset: number };

const COMMANDS = new Map<string, ParsedMessage>([
  ["สรุป", { kind: "summary", period: "month" }],
  ["สรุปเดือนนี้", { kind: "summary", period: "month" }],
  ["สรุปเดือนก่อน", { kind: "summary", period: "last-month" }],
  ["สรุปเดือนที่แล้ว", { kind: "summary", period: "last-month" }],
  ["สรุปวันนี้", { kind: "summary", period: "day" }],
  ["ลบล่าสุด", { kind: "delete-last" }],
  ["วิธีใช้", { kind: "help" }],
  ["บิล", { kind: "list-bills" }],
  ["งบ", { kind: "list-budgets" }],
  ["เพิ่มบิล", { kind: "add-bill-help" }],
  ["เตือน", { kind: "settings" }],
  ["เวลาเตือน", { kind: "remind-time-help" }],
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

  const pay = after(/^จ่าย\s*(.+)$/);
  if (pay) return { kind: "pay", name: pay, entry: parseEntry(pay), fallback: parseEntry(text) };

  return null;
}

export function parseMessage(input: string): ParsedMessage {
  const text = input.trim().replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50));
  const command = COMMANDS.get(text.replace(/\s+/g, ""));
  if (command) return command;
  // จดได้ทีละรายการ ถ้ารับหลายบรรทัดจะเก็บแค่ยอดสุดท้ายโดยผู้ใช้ไม่รู้ตัว
  if (/[\r\n]/.test(text)) return { kind: "multi-line" };
  return parsePrefixed(text) ?? parseEntry(text);
}

function parseEntry(input: string): ParsedMessage {
  let text = input;
  let dayOffset = 0;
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
  if (!last) return { kind: "help" };
  const amountSatang = toSatang(last[0].replace(/,+$/, ""));
  if (amountSatang === null) return { kind: "invalid-amount" };

  const before = text.slice(0, last.index).replace(/฿\s*$/, "");
  const after = text.slice(last.index + last[0].length).replace(/^\s*(?:บาท|฿|\.-)/, "");
  const note = `${before} ${after}`.replace(/\s+/g, " ").trim().slice(0, MAX_NOTE);
  return { kind: "entry", type, amountSatang, note: note || null, dayOffset };
}
