import type { BudgetView, DueBill } from "./bill-repo";
import { daysBetween, formatDate, formatMonth } from "./date";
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
    "บิล",
    "เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 5",
    "เพิ่มบิล ประกันรถ 8000 15/3",
    "จ่าย ค่าเน็ต",
    "",
    "งบต่อเดือน",
    "งบ อาหาร 5000",
    "",
    "คำสั่ง: สรุป, สรุปวันนี้, ลบล่าสุด, บิล, งบ, เตือน, วิธีใช้",
  ].join("\n"),
);

export function savedMessage(tx: TxView, hints: string[] = []): LineMessage {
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
          ...hints.map((hint) => line(hint, { size: "xs", color: "#6B7280" })),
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

function dueLabel(dueDate: string, today: string): string {
  const days = daysBetween(today, dueDate);
  if (days === 0) return "ครบกำหนดวันนี้";
  return days > 0 ? `อีก ${days} วัน (${formatDate(dueDate)})` : `เลยกำหนด ${-days} วัน (${formatDate(dueDate)})`;
}

const billAmount = (bill: DueBill) => (bill.amountSatang === null ? "ยอดไม่คงที่" : `${formatBaht(bill.amountSatang)} บาท`);

const MAX_BILL_ROWS = 10;

/** รายการบิลพร้อมปุ่ม จ่ายแล้ว ใช้ทั้งคำสั่ง บิล และข้อความเตือน */
export function billListMessage(title: string, bills: DueBill[], today: string, footer?: string): LineMessage {
  const shown = bills.slice(0, MAX_BILL_ROWS);
  const rows = shown.map((bill) => ({
    type: "box",
    layout: "horizontal",
    alignItems: "center",
    contents: [
      {
        type: "box",
        layout: "vertical",
        flex: 3,
        contents: [
          { type: "text", text: bill.name, weight: "bold", wrap: true },
          { type: "text", text: billAmount(bill), size: "sm" },
          {
            type: "text",
            text: dueLabel(bill.dueDate, today),
            size: "xs",
            wrap: true,
            color: bill.dueDate <= today ? "#B91C1C" : "#6B7280",
          },
        ],
      },
      {
        type: "button",
        flex: 2,
        height: "sm",
        style: "secondary",
        action: {
          type: "postback",
          label: "จ่ายแล้ว",
          data: `action=pay&id=${bill.occurrenceId}`,
          displayText: `จ่าย ${bill.name} แล้ว`,
        },
      },
    ],
  }));
  const notes = [
    ...(bills.length > shown.length ? [`และอีก ${bills.length - shown.length} บิล`] : []),
    ...(footer ? [footer] : []),
  ];
  return {
    type: "flex",
    altText: `${title}: ${shown.map((b) => `${b.name} ${billAmount(b)}`).join(", ")}`.slice(0, 300),
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        spacing: "lg",
        contents: [
          { type: "text", text: title, weight: "bold", size: "lg" },
          ...rows,
          ...notes.map((note) => ({ type: "text", text: note, size: "xs", wrap: true, color: "#6B7280" })),
        ],
      },
    },
  };
}

const LOG_NUDGE = "24 ชั่วโมงที่ผ่านมายังไม่มีรายการ ใช้อะไรไปบ้าง พิมพ์ เช่น กาแฟ 65";

export function reminderMessage(bills: DueBill[], today: string): LineMessage {
  return bills.length > 0 ? billListMessage("เตือนจ่ายบิล", bills, today) : text(LOG_NUDGE);
}

export function budgetHint(budget: BudgetView | undefined): string | null {
  if (!budget || budget.spent * 100 < budget.limit * 80) return null;
  const usage = `${formatBaht(budget.spent)} / ${formatBaht(budget.limit)} บาท`;
  return budget.spent > budget.limit
    ? `⚠️ งบ${budget.category}เกินแล้ว ${formatBaht(budget.spent - budget.limit)} บาท (${usage})`
    : `งบ${budget.category}ใช้ไป ${Math.floor((budget.spent * 100) / budget.limit)}% (${usage})`;
}

export function budgetListMessage(budgets: BudgetView[], date: string): LineMessage {
  if (budgets.length === 0) return text("ยังไม่ได้ตั้งงบ พิมพ์ เช่น งบ อาหาร 5000");
  const lines = budgets.map((b) => {
    const left = b.limit - b.spent;
    const status = left >= 0 ? `เหลือ ${formatBaht(left)}` : `เกิน ${formatBaht(-left)}`;
    return `${b.category} ${formatBaht(b.spent)} / ${formatBaht(b.limit)} (${status})`;
  });
  return text([`งบ ${formatMonth(date)}`, ...lines].join("\n"));
}

export function settingsMessage(settings: { remindTime: string; remindDaily: boolean }): LineMessage {
  return text(
    [
      `เวลาเตือน ${settings.remindTime} น.`,
      `เตือนให้จดเมื่อไม่มีรายการใน 24 ชั่วโมง: ${settings.remindDaily ? "เปิด" : "ปิด"}`,
      "",
      "เปลี่ยนได้โดยพิมพ์ เวลาเตือน 20:00 หรือ เตือนจด เปิด / เตือนจด ปิด",
    ].join("\n"),
  );
}
