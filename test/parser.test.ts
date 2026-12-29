import { describe, expect, it } from "vitest";
import { parseMessage } from "../src/worker/parser";

const entry = (type: "income" | "expense", amountSatang: number, note: string | null, dayOffset = 0) => ({
  kind: "entry",
  type,
  amountSatang,
  note,
  dayOffset,
});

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
    ["สวัสดี", { kind: "help" }],
    ["constructor", { kind: "help" }],
    ["กาแฟ 65\nข้าว 50", { kind: "multi-line" }],
  ])("คำสั่ง %s", (input, expected) => {
    expect(parseMessage(input)).toEqual(expected);
  });

  it.each(["กาแฟ 0", "กาแฟ 1.234", "กาแฟ 1,20", "โทร 0812345678", "x 100000000"])("ไม่จด %s", (input) => {
    expect(parseMessage(input)).toEqual({ kind: "invalid-amount" });
  });
});
