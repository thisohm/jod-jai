import { describe, expect, it } from "vitest";
import { parseMessage } from "../src/worker/parser";

const entry = (type: "income" | "expense", amountSatang: number, note: string | null, dayOffset = 0) => ({
  kind: "entry",
  type,
  amountSatang,
  note,
  dayOffset,
});

const multi = (...entries: unknown[]) => ({ kind: "multi", entries });
const loan = (direction: string, person: string, remind: unknown = null) => ({ kind: "add-loan", person, direction, amountSatang: 50000, remind });

describe("parseMessage", () => {
  it.each([
    ["กาแฟ 65", entry("expense", 6500, "กาแฟ")],
    ["กาแฟ65", entry("expense", 6500, "กาแฟ")],
    ["+30000 เงินเดือน", entry("income", 3000000, "เงินเดือน")],
    ["ค่าไฟ 1,200.50 เมื่อวาน", entry("expense", 120050, "ค่าไฟ", -1)],
    ["เมื่อวานซืน ข้าว 50", entry("expense", 5000, "ข้าว", -2)],
    ["เมื่อวาน +500 ขายของ", entry("income", 50000, "ขายของ", -1)],
    ["น้ำ 2 ขวด 30", entry("expense", 3000, "น้ำ 2 ขวด")],
    ["ข้าว 50 บาท", entry("expense", 5000, "ข้าว")],
    ["กาแฟ ๖๕", entry("expense", 6500, "กาแฟ")],
    ["ขนม 19.5", entry("expense", 1950, "ขนม")],
    ["65", entry("expense", 6500, null)],
  ])("จด %s", (input, expected) => {
    expect(parseMessage(input)).toEqual(expected);
  });

  it.each([
    ["สรุป", { kind: "summary", period: "month" }],
    [" สรุป วันนี้ ", { kind: "summary", period: "day" }],
    ["ลบล่าสุด", { kind: "delete-last" }],
    ["สวัสดี", { kind: "unknown" }],
    ["constructor", { kind: "unknown" }],
    ["วิธีใช้", { kind: "help" }],
    ["กาแฟ 65\nข้าว 50", multi(entry("expense", 6500, "กาแฟ"), entry("expense", 5000, "ข้าว"))],
    ["กาแฟ 65, ข้าว 1,050,+20 ทอน", multi(entry("expense", 6500, "กาแฟ"), entry("expense", 105000, "ข้าว"), entry("income", 2000, "ทอน"))],
    ["เมื่อวาน\nกาแฟ 65\nข้าว 50", multi(entry("expense", 6500, "กาแฟ", -1), entry("expense", 5000, "ข้าว", -1))],
    ["ข้าว, ไข่ 50", entry("expense", 5000, "ข้าว, ไข่")],
    ["กาแฟ 65\nสวัสดี", { kind: "multi-error", line: "สวัสดี" }],
    ["กาแฟ 65, อะไรนะ, ข้าว 50", { kind: "multi-error", line: "อะไรนะ" }],
    ["กาแฟ 65, บอยยืม 500", { kind: "multi-error", line: "บอยยืม 500" }],
    ["บอยยืม 500, ข้าว 50", { kind: "multi-error", line: "บอยยืม 500" }],
    ["กาแฟ 65 วันที่ 9/1", { ...entry("expense", 6500, "กาแฟ"), date: { day: 9, month: 1 } }],
    ["ร้านกาแฟดี 1,250.50 วันที่ 9/1/2570", { ...entry("expense", 125050, "ร้านกาแฟดี"), date: { day: 9, month: 1, year: 2570 } }],
    ["วันที่ 9/1", { kind: "unknown" }],
    ["หมวด", { kind: "list-categories" }],
    ["เพิ่มหมวด สัตว์เลี้ยง", { kind: "add-category", name: "สัตว์เลี้ยง", type: "expense" }],
    ["เพิ่มหมวดรายรับ ค่าเช่า", { kind: "add-category", name: "ค่าเช่า", type: "income" }],
    ["เปลี่ยนหมวด ใช้จ่าย เป็น ของใช้", { kind: "rename-category", from: "ใช้จ่าย", to: "ของใช้" }],
    ["ลบหมวด บันเทิง", { kind: "delete-category", name: "บันเทิง" }],
    ["งบ เดินทาง/รถ 2000", { kind: "set-budget", category: "เดินทาง/รถ", amountSatang: 200000 }],
    ["เหลือเท่าไหร่", { kind: "allowance" }],
    ["รายรับประจำ เงินเดือน 30,000 ทุกวันที่ 25", { kind: "add-income", name: "เงินเดือน", amountSatang: 3000000, day: 25 }],
    ["รายรับประจำ เงินเดือน 30000", { kind: "income-help" }],
    ["เป้า เที่ยวญี่ปุ่น 20000 6 เดือน", { kind: "add-goal", name: "เที่ยวญี่ปุ่น", amountSatang: 2000000, due: { months: 6 } }],
    ["เป้า iPhone 15 30000 1/6", { kind: "add-goal", name: "iPhone 15", amountSatang: 3000000, due: { day: 1, month: 6 } }],
    ["ออม 500", { kind: "save-goal", name: null, amountSatang: 50000, withdraw: false }],
    ["ถอนออม รถ 500", { kind: "save-goal", name: "รถ", amountSatang: 50000, withdraw: true }],
    ["บอยยืม 500 15/1", loan("lent", "บอย", { day: 15, month: 1 })],
    ["ให้ยืม บอย 500", loan("lent", "บอย")],
    ["ให้บอยยืม 500", loan("lent", "บอย")],
    ["ยืมแม่ 500", loan("borrowed", "แม่")],
    ["ยืมจาก แม่ 500", loan("borrowed", "แม่")],
    ["แม่ให้ยืม 500", loan("borrowed", "แม่")],
    ["ค่ายืมหนังสือ 20", entry("expense", 2000, "ค่ายืมหนังสือ")],
  ])("คำสั่ง %s", (input, expected) => {
    expect(parseMessage(input)).toEqual(expected);
  });

  it.each([
    ["บอยคืน 200", "บอย", 20000],
    ["คืนบอย 200", "บอย", 20000],
    ["คืน บอย", "บอย", null],
    ["บอย คืน", "บอย", null],
  ])("คืนเงิน %s", (input, person, amountSatang) => {
    expect(parseMessage(input)).toMatchObject({ kind: "repay", person, amountSatang });
  });

  it.each(["กาแฟ 0", "กาแฟ 1.234", "กาแฟ 1,20", "โทร 0812345678", "x 100000000"])("ไม่จด %s", (input) => {
    expect(parseMessage(input)).toEqual({ kind: "invalid-amount" });
  });
});
