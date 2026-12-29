import { formatDate, formatMonth } from "./date";
import type { LineMessage } from "./line";
import type { Summary, TxView } from "./repo";

export function formatBaht(satang: number): string {
  const digits = satang % 100 === 0 ? 0 : 2;
  return (satang / 100).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export const text = (value: string): LineMessage => ({ type: "text", text: value });

const typeLabel = (tx: TxView) => (tx.type === "income" ? "รายรับ" : "รายจ่าย");

export const HELP = text(
  [
    "พิมพ์ชื่อรายการตามด้วยยอดเงินได้เลย",
    "",
    "กาแฟ 65 → รายจ่าย",
    "+30000 เงินเดือน → รายรับ",
    "ค่าไฟ 1,200.50 เมื่อวาน → ลงย้อนหลัง",
    "",
    "คำสั่ง: สรุป, สรุปวันนี้, ลบล่าสุด, วิธีใช้",
  ].join("\n"),
);

export function savedMessage(tx: TxView, hint?: string): LineMessage {
  const amount = `${tx.type === "income" ? "+" : "-"}${formatBaht(tx.amountSatang)} บาท`;
  const title = tx.note ?? typeLabel(tx);
  const line = (value: string, extra = {}) => ({ type: "text", text: value, wrap: true, ...extra });
  return {
    type: "flex",
    altText: `จดแล้ว: ${title} ${amount}`,
    contents: {
      type: "bubble",
      size: "kilo",
      body: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        contents: [
          line(`จด${typeLabel(tx)}แล้ว`, { size: "sm", color: "#6B7280" }),
          line(title, { weight: "bold" }),
          line(amount, { size: "xl", weight: "bold", color: tx.type === "income" ? "#15803D" : "#B91C1C" }),
          line(`${tx.category ?? "ไม่มีหมวด"} · ${formatDate(tx.occurredOn)}`, { size: "sm", color: "#6B7280" }),
          ...(hint ? [line(hint, { size: "xs", color: "#6B7280" })] : []),
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "button",
            height: "sm",
            action: { type: "postback", label: "ลบ", data: `action=delete&id=${tx.id}`, displayText: "ลบรายการนี้" },
          },
        ],
      },
    },
  };
}

export function deletedMessage(tx: TxView): LineMessage {
  return text(`ลบแล้ว: ${tx.note ?? typeLabel(tx)} ${formatBaht(tx.amountSatang)} บาท (${formatDate(tx.occurredOn)})`);
}

export function summaryMessage(summary: Summary, period: "day" | "month", today: string): LineMessage {
  const title = period === "day" ? formatDate(today) : formatMonth(today);
  if (summary.income === 0 && summary.expense === 0) return text(`สรุป ${title}\nยังไม่มีรายการ`);
  const lines = [
    `สรุป ${title}`,
    `รายรับ ${formatBaht(summary.income)} บาท`,
    `รายจ่าย ${formatBaht(summary.expense)} บาท`,
    `คงเหลือ ${formatBaht(summary.income - summary.expense)} บาท`,
  ];
  if (summary.expenseByCategory.length > 0) {
    lines.push("", "รายจ่ายตามหมวด");
    for (const c of summary.expenseByCategory) lines.push(`${c.name} ${formatBaht(c.total)}`);
  }
  return text(lines.join("\n"));
}
