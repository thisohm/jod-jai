export type TxType = "income" | "expense";

export type ParsedMessage =
  | { kind: "summary"; period: "day" | "month" }
  | { kind: "delete-last" }
  | { kind: "help" }
  | { kind: "multi-line" }
  | { kind: "invalid-amount" }
  | { kind: "entry"; type: TxType; amountSatang: number; note: string | null; dayOffset: number };

const COMMANDS = new Map<string, ParsedMessage>([
  ["สรุป", { kind: "summary", period: "month" }],
  ["สรุปเดือนนี้", { kind: "summary", period: "month" }],
  ["สรุปวันนี้", { kind: "summary", period: "day" }],
  ["ลบล่าสุด", { kind: "delete-last" }],
  ["วิธีใช้", { kind: "help" }],
]);

// คำยาวต้องมาก่อน เพราะ "เมื่อวาน" เป็นส่วนหนึ่งของ "เมื่อวานซืน"
const DAY_WORDS: [string, number][] = [
  ["เมื่อวานซืน", -2],
  ["เมื่อวาน", -1],
  ["วันนี้", 0],
];

const MAX_SATANG = 9_999_999_999; // 99,999,999.99 บาท
const MAX_NOTE = 200;
const AMOUNT = /^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,2})?$/;

function toSatang(raw: string): number | null {
  if (!AMOUNT.test(raw)) return null;
  const [baht = "0", fraction = ""] = raw.replaceAll(",", "").split(".");
  const satang = Number(baht) * 100 + Number(fraction.padEnd(2, "0"));
  return satang > 0 && satang <= MAX_SATANG ? satang : null;
}

export function parseMessage(input: string): ParsedMessage {
  let text = input
    .trim()
    .replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50));

  const command = COMMANDS.get(text.replace(/\s+/g, ""));
  if (command) return command;
  // จดได้ทีละรายการ ถ้ารับหลายบรรทัดจะเก็บแค่ยอดสุดท้ายโดยผู้ใช้ไม่รู้ตัว
  if (/[\r\n]/.test(text)) return { kind: "multi-line" };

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
