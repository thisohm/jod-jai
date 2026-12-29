import { categoryColor } from "../shared/colors";
import { formatBaht } from "../shared/money";
import { billTitle, type BudgetView, type DueBill } from "./bill-repo";
import { daysBetween, formatDate, formatMonth } from "./date";
import {
  bar,
  type Bubble,
  box,
  type Component,
  chip,
  color,
  flex,
  footer,
  header,
  openAction,
  pill,
  sayAction,
  separator,
  text as t,
  typeAction,
} from "./flex";
import type { LineMessage } from "./line";
import type { Summary, TxView } from "./repo";

/** สร้างลิงก์ไปหน้าเว็บใน LINE เป็น undefined เมื่อยังไม่ได้ตั้งค่า LIFF */
export type WebLink = (query: string) => string;

export const text = (value: string): LineMessage => ({ type: "text", text: value });

export const BODY = { paddingAll: "18px" } as const;
const typeLabel = (tx: TxView) => (tx.type === "income" ? "รายรับ" : "รายจ่าย");

// ---- วิธีใช้ ----

const example = (typed: string, result: string): Component =>
  box(
    "vertical",
    [
      box("vertical", [t(typed, { size: "sm", weight: "bold", wrap: true })], {
        backgroundColor: color.surface,
        cornerRadius: "8px",
        paddingAll: "10px",
      }),
      t(result, { size: "xs", color: color.muted, wrap: true }),
    ],
    { spacing: "xs" },
  );

const helpBubble = (eyebrow: string, title: string, examples: [string, string][], chips: Component[]): Bubble => ({
  type: "bubble",
  size: "kilo",
  header: header(eyebrow, title),
  body: box("vertical", examples.map(([typed, result]) => example(typed, result)), { ...BODY, spacing: "lg" }),
  footer: footer(...chips),
});

export const HELP: LineMessage = flex("วิธีใช้จดจ่าย: พิมพ์ชื่อรายการตามด้วยยอดเงิน เช่น กาแฟ 65", {
  type: "carousel",
  contents: [
    helpBubble(
      "1 จาก 4",
      "จดรายการ",
      [
        ["กาแฟ 65", "รายจ่าย ระบบเลือกหมวดให้"],
        ["+30000 เงินเดือน", "ใส่ + นำหน้าเป็นรายรับ"],
        ["กาแฟ 65, ข้าว 50, BTS 44", "หลายรายการในข้อความเดียว ขึ้นบรรทัดใหม่ก็ได้"],
        ["ค่าไฟ 1,200.50 เมื่อวาน", "ลงวันที่ย้อนหลัง หรือ กาแฟ 65 วันที่ 9/1"],
        ["ส่งรูปสลิป", "อ่านยอดให้ แล้วกดยืนยันก่อนจด"],
        ["ลบล่าสุด", "จดผิด ลบรายการล่าสุดได้"],
      ],
      [chip("จดเลย", typeAction("จดเลย"), true)],
    ),
    helpBubble(
      "2 จาก 4",
      "ดูยอดและงบ",
      [
        ["สรุป", "สรุปวันนี้ และ สรุปเดือนก่อน ก็ได้"],
        ["เหลือ", "ใช้ได้วันละเท่าไรจนถึงสิ้นเดือน"],
        ["เทียบเดือน", "เดือนก่อนจ่ายหมวดไหนเพิ่มหรือลด"],
        ["งบ อาหาร 5000", "ตั้งงบต่อเดือนของหมวด"],
        ["หมวด", "ดู เพิ่ม เปลี่ยนชื่อ และลบหมวด"],
      ],
      [chip("ดูสรุป", sayAction("ดูสรุป", "สรุป"), true), chip("ตั้งงบ", typeAction("ตั้งงบ", "งบ "))],
    ),
    helpBubble(
      "3 จาก 4",
      "บิลและรายรับประจำ",
      [
        ["เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 5", "เตือนก่อนครบกำหนด 3 วัน"],
        ["เพิ่มบิล ผ่อนมือถือ 1500 ทุกวันที่ 5 10 งวด", "ผ่อนจนครบแล้วหยุดเตือน"],
        ["เพิ่มบิล ประกันรถ 8000 15/3", "บิลครั้งเดียว"],
        ["รายรับประจำ เงินเดือน 30000 ทุกวันที่ 25", "ลงรายรับให้เองทุกเดือน"],
        ["เวลาเตือน 20:00", "เปลี่ยนเวลาเตือน"],
      ],
      [chip("เพิ่มบิล", typeAction("เพิ่มบิล", "เพิ่มบิล "), true), chip("ดูบิล", sayAction("ดูบิล", "บิล"))],
    ),
    helpBubble(
      "4 จาก 4",
      "ออมและยืมเงิน",
      [
        ["เป้า เที่ยวญี่ปุ่น 20000 6 เดือน", "ตั้งเป้าออม"],
        ["ออม เที่ยวญี่ปุ่น 1000", "เก็บเงินเข้าเป้า"],
        ["บอยยืม 500 15/1", "จดคนติดเรา และเตือนวันที่ 15/1"],
        ["ยืมแม่ 1000", "จดที่เราติดคนอื่น"],
        ["บอยคืน 200", "คืนบางส่วน ไม่ใส่ยอดคือคืนครบ"],
      ],
      [chip("ตั้งเป้า", typeAction("ตั้งเป้า", "เป้า "), true), chip("ดูยอดยืม", sayAction("ดูยอดยืม", "ยืม"))],
    ),
  ],
});

// ---- งบ ----

const usedPercent = (b: BudgetView) => Math.floor((b.spent * 100) / b.limit);

function budgetTone(b: BudgetView): { bar: string; text: string } {
  if (b.spent > b.limit) return { bar: color.expense, text: color.expense };
  if (b.spent * 100 >= b.limit * 80) return { bar: color.marigold, text: color.warn };
  return { bar: color.income, text: color.muted };
}

const budgetLeft = (b: BudgetView) =>
  b.spent > b.limit ? `เกิน ${formatBaht(b.spent - b.limit)}` : `เหลือ ${formatBaht(b.limit - b.spent)}`;

const budgetMeter = (b: BudgetView, title: string): Component => {
  const tone = budgetTone(b);
  return box("vertical", [
    box("horizontal", [
      t(title, { size: "sm", weight: "bold", flex: 3, wrap: true }),
      t(budgetLeft(b), { size: "sm", weight: "bold", color: tone.text, align: "end", flex: 2, adjustMode: "shrink-to-fit" }),
    ]),
    bar(usedPercent(b), tone.bar),
    t(`ใช้ ${formatBaht(b.spent)} จาก ${formatBaht(b.limit)} บาท (${usedPercent(b)}%)`, {
      size: "xs",
      color: color.muted,
      margin: "sm",
      wrap: true,
    }),
  ]);
};

export function budgetListMessage(budgets: BudgetView[], date: string): LineMessage {
  const setBudget = chip("ตั้งงบ", typeAction("ตั้งงบ", "งบ "), true);
  if (budgets.length === 0) {
    return emptyMessage("งบต่อเดือน", "ยังไม่ได้ตั้งงบ", "ตั้งแล้วจะเห็นยอดคงเหลือทุกครั้งที่จด เช่น งบ อาหาร 5000", [setBudget]);
  }
  return flex(`งบ ${formatMonth(date)}: ${budgets.map((b) => `${b.category} ${budgetLeft(b)}`).join(", ")}`, {
    type: "bubble",
    header: header("งบต่อเดือน", formatMonth(date)),
    body: box("vertical", budgets.map((b) => budgetMeter(b, b.category)), { ...BODY, spacing: "xl" }),
    footer: footer(setBudget, chip("ดูสรุป", sayAction("ดูสรุป", "สรุป"))),
  });
}

export function budgetSetMessage(budget: BudgetView): LineMessage {
  return flex(`ตั้งงบ${budget.category} ${formatBaht(budget.limit)} บาทต่อเดือนแล้ว`, {
    type: "bubble",
    size: "kilo",
    body: box(
      "vertical",
      [t("ตั้งงบแล้ว", { size: "xs", color: color.muted }), budgetMeter(budget, budget.category)],
      { ...BODY, spacing: "md" },
    ),
  });
}

// ---- รายการ ----

export function savedMessage(tx: TxView, options: { budget?: BudgetView; hints?: string[]; web?: WebLink; allowance?: string } = {}): LineMessage {
  const { budget, hints = [], web, allowance } = options;
  const income = tx.type === "income";
  const amount = `${income ? "+" : "-"}${formatBaht(tx.amountSatang)}`;
  const title = tx.note ?? typeLabel(tx);
  const category = tx.category ?? "ไม่มีหมวด";
  return flex(`จดแล้ว: ${title} ${amount} บาท`, {
    type: "bubble",
    size: "kilo",
    body: box(
      "vertical",
      [
        box(
          "horizontal",
          [
            pill(typeLabel(tx), income ? color.income : color.text, income ? color.incomeSoft : color.surface),
            t(formatDate(tx.occurredOn), { size: "xs", color: color.muted, align: "end", gravity: "center" }),
          ],
          { alignItems: "center" },
        ),
        t(title, { size: "md", weight: "bold", wrap: true, margin: "lg" }),
        t(`${amount} บาท`, {
          size: "xxl",
          weight: "bold",
          color: income ? color.income : color.text,
          adjustMode: "shrink-to-fit",
        }),
        box(
          "horizontal",
          [
            box("vertical", [], {
              width: "10px",
              height: "10px",
              cornerRadius: "5px",
              backgroundColor: income ? color.income : categoryColor(tx.category),
            }),
            t(category, { size: "sm", color: color.muted, flex: 1 }),
            t("เปลี่ยนหมวด", { size: "sm", weight: "bold", color: color.link, flex: 0 }),
          ],
          {
            alignItems: "center",
            spacing: "md",
            margin: "sm",
            paddingTop: "6px",
            paddingBottom: "6px",
            action: { type: "postback", label: "เปลี่ยนหมวด", data: `action=pick-category&id=${tx.id}` },
          },
        ),
        ...(budget ? [separator(), box("vertical", [budgetMeter(budget, `งบ${budget.category}`)], { margin: "lg" })] : []),
        ...(allowance ? [separator(), t(allowance, { size: "sm", weight: "bold", wrap: true, margin: "lg" })] : []),
        ...hints.map((hint) =>
          box("vertical", [t(hint, { size: "xs", color: color.warn, wrap: true })], {
            backgroundColor: color.warnSoft,
            cornerRadius: "8px",
            paddingAll: "10px",
            margin: "lg",
          }),
        ),
      ],
      BODY,
    ),
    footer: footer(
      chip("ลบ", { type: "postback", label: "ลบ", data: `action=delete&id=${tx.id}`, displayText: "ลบรายการนี้" }),
      ...(web ? [chip("แก้ไข", openAction("แก้ไข", web(`tx=${tx.id}`)))] : []),
      chip("จดต่อ", typeAction("จดต่อ"), true),
    ),
  });
}

const undoChip = (undoId: string) =>
  chip("เลิกทำ", { type: "postback", label: "เลิกทำ", data: `action=undo&id=${encodeURIComponent(undoId)}`, displayText: "เลิกทำ" });

export const deletedManyMessage = (count: number, undoId: string): LineMessage =>
  emptyMessage("ลบแล้ว", `${count} รายการ`, "กดพลาดนำกลับมาได้ภายใน 1 วัน", [undoChip(undoId)]);

export function deletedMessage(tx: TxView, undoId: string): LineMessage {
  const title = tx.note ?? typeLabel(tx);
  return flex(`ลบแล้ว: ${title} ${formatBaht(tx.amountSatang)} บาท`, {
    type: "bubble",
    size: "kilo",
    body: box(
      "vertical",
      [
        t("ลบแล้ว", { size: "xs", color: color.muted }),
        box("horizontal", [
          t(title, { weight: "bold", color: color.muted, decoration: "line-through", wrap: true, flex: 3 }),
          t(formatBaht(tx.amountSatang), {
            weight: "bold",
            color: color.muted,
            decoration: "line-through",
            align: "end",
            flex: 2,
            adjustMode: "shrink-to-fit",
          }),
        ]),
        t(formatDate(tx.occurredOn), { size: "xs", color: color.muted }),
      ],
      { ...BODY, spacing: "sm" },
    ),
    footer: footer(undoChip(undoId), chip("จดใหม่", typeAction("จดใหม่"), true)),
  });
}

// ---- สรุป ----

const MAX_CATEGORY_ROWS = 8;

export function summaryMessage(summary: Summary, period: "day" | "month", today: string, web?: WebLink, allowance?: string): LineMessage {
  const isDay = period === "day";
  const title = isDay ? formatDate(today) : formatMonth(today);
  const other = isDay ? sayAction("ดูทั้งเดือน", "สรุป") : sayAction("ดูวันนี้", "สรุปวันนี้");
  const chips = [
    chip(other.label!, other),
    web
      ? chip("ปฏิทิน", openAction("ปฏิทิน", web(`view=calendar&month=${today.slice(0, 7)}`)), true)
      : chip("จดเพิ่ม", typeAction("จดเพิ่ม"), true),
  ];
  if (summary.income === 0 && summary.expense === 0) {
    return emptyMessage(isDay ? "สรุปวันนี้" : "สรุปเดือนนี้", title, "ยังไม่มีรายการ พิมพ์ เช่น กาแฟ 65", chips);
  }

  const balance = summary.income - summary.expense;
  const total = (label: string, amount: number, foreground: string, background: string): Component =>
    box(
      "vertical",
      [
        t(label, { size: "xs", color: foreground }),
        t(formatBaht(amount), { size: "lg", weight: "bold", color: foreground, adjustMode: "shrink-to-fit" }),
      ],
      { backgroundColor: background, cornerRadius: "10px", paddingAll: "12px", flex: 1 },
    );

  const shown = summary.expenseByCategory.slice(0, MAX_CATEGORY_ROWS);
  const rows = shown.map((c) => {
    const share = (c.total * 100) / summary.expense;
    return box("vertical", [
      box("horizontal", [
        t(c.name, { size: "sm", flex: 4, wrap: true }),
        t(`${Math.round(share)}%`, { size: "xs", color: color.muted, align: "end", gravity: "center", flex: 2 }),
        t(formatBaht(c.total), { size: "sm", weight: "bold", align: "end", flex: 4, adjustMode: "shrink-to-fit" }),
      ]),
      bar(share, categoryColor(c.name)),
    ]);
  });

  return flex(
    `สรุป ${title}: รับ ${formatBaht(summary.income)} จ่าย ${formatBaht(summary.expense)} คงเหลือ ${formatBaht(balance)} บาท`,
    {
      type: "bubble",
      header: header(`สรุป ${title}`, `${formatBaht(balance)} บาท`, [
        t(balance >= 0 ? "คงเหลือจากรายรับ" : "จ่ายมากกว่ารับ", { size: "sm", color: balance >= 0 ? color.inkSoft : color.marigold }),
      ]),
      body: box(
        "vertical",
        [
          box(
            "horizontal",
            [
              total("รายรับ", summary.income, color.income, color.incomeSoft),
              total("รายจ่าย", summary.expense, color.text, color.surface),
            ],
            { spacing: "md" },
          ),
          ...(rows.length > 0 ? [t("จ่ายไปกับอะไร", { size: "sm", weight: "bold", margin: "xl" })] : []),
          ...rows,
          ...(summary.expenseByCategory.length > shown.length
            ? [t(`และอีก ${summary.expenseByCategory.length - shown.length} หมวด`, { size: "xs", color: color.muted })]
            : []),
          ...(allowance ? [separator(), t(allowance, { size: "sm", weight: "bold", wrap: true })] : []),
        ],
        { ...BODY, spacing: "lg" },
      ),
      footer: footer(...chips),
    },
  );
}

// ---- บิล ----

function dueState(dueDate: string, today: string): { label: string; foreground: string; background: string } {
  const days = daysBetween(today, dueDate);
  if (days < 0) return { label: `เลย ${-days} วัน`, foreground: color.expense, background: color.expenseSoft };
  if (days === 0) return { label: "ครบวันนี้", foreground: color.expense, background: color.expenseSoft };
  if (days <= 3) return { label: `อีก ${days} วัน`, foreground: color.warn, background: color.warnSoft };
  return { label: `อีก ${days} วัน`, foreground: color.muted, background: color.surface };
}

const billAmount = (bill: DueBill) => (bill.amountSatang === null ? "ยอดไม่คงที่" : `${formatBaht(bill.amountSatang)} บาท`);

const MAX_BILL_ROWS = 10;

function billRow(bill: DueBill, today: string): Component {
  const state = dueState(bill.dueDate, today);
  return box("vertical", [
    box("horizontal", [
      t(billTitle(bill), { weight: "bold", wrap: true, flex: 3 }),
      t(billAmount(bill), { weight: "bold", align: "end", flex: 3, adjustMode: "shrink-to-fit" }),
    ]),
    box(
      "horizontal",
      [
        pill(state.label, state.foreground, state.background),
        t(formatDate(bill.dueDate), { size: "xs", color: color.muted, gravity: "center", flex: 1 }),
        chip(
          "จ่ายแล้ว",
          {
            type: "postback",
            label: "จ่ายแล้ว",
            data: `action=pay&id=${bill.occurrenceId}`,
            displayText: `จ่าย ${bill.name} แล้ว`,
          },
          true,
          { flex: 0, paddingAll: "8px", paddingStart: "14px", paddingEnd: "14px" },
        ),
      ],
      { alignItems: "center", spacing: "md", margin: "md" },
    ),
  ]);
}

/** รายการบิลพร้อมปุ่ม จ่ายแล้ว ใช้ทั้งคำสั่ง บิล และข้อความเตือน */
export function billListMessage(eyebrow: string, bills: DueBill[], today: string, note?: string, web?: WebLink): LineMessage {
  const shown = bills.slice(0, MAX_BILL_ROWS);
  const fixed = bills.reduce((sum, b) => sum + (b.amountSatang ?? 0), 0);
  const variable = bills.filter((b) => b.amountSatang === null).length;
  const title = fixed > 0 ? `${formatBaht(fixed)} บาท` : `${bills.length} บิล`;
  const count = [
    ...(fixed > 0 ? [`รวม ${bills.length} บิล`] : []),
    ...(variable > 0 ? [`ยอดไม่คงที่ ${variable} บิล`] : []),
  ].join(" · ");
  const notes = [...(bills.length > shown.length ? [`และอีก ${bills.length - shown.length} บิล`] : []), ...(note ? [note] : [])];
  return flex(`${eyebrow}: ${shown.map((b) => `${billTitle(b)} ${billAmount(b)}`).join(", ")}`, {
    type: "bubble",
    header: header(eyebrow, title, count ? [t(count, { size: "sm", color: color.inkSoft })] : []),
    body: box(
      "vertical",
      [
        ...shown.flatMap((bill, i) => (i === 0 ? [billRow(bill, today)] : [separator(), billRow(bill, today)])),
        ...notes.map((n) => t(n, { size: "xs", color: color.muted, wrap: true })),
      ],
      { ...BODY, spacing: "lg" },
    ),
    ...(web ? { footer: footer(chip("แก้ไขบิล", openAction("แก้ไขบิล", web("view=bills")))) } : {}),
  });
}

export const noBillsMessage = (): LineMessage =>
  emptyMessage("บิลที่ยังไม่จ่าย", "ไม่มีบิลค้าง", "เพิ่มบิลไว้ แล้วจะเตือนก่อนครบกำหนด เช่น เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 5", [
    chip("เพิ่มบิล", typeAction("เพิ่มบิล", "เพิ่มบิล "), true),
  ]);

export const logNudgeMessage = (): LineMessage =>
  emptyMessage("เตือนให้จด", "วันนี้ใช้อะไรไปบ้าง", "24 ชั่วโมงที่ผ่านมายังไม่มีรายการ พิมพ์ เช่น กาแฟ 65", [
    chip("จดเลย", typeAction("จดเลย"), true),
  ]);

// ---- ตั้งค่า ----

export function settingsMessage(settings: { remindTime: string; remindDaily: boolean }): LineMessage {
  const row = (title: string, detail: string, control: Component): Component =>
    box(
      "horizontal",
      [
        box("vertical", [t(title, { weight: "bold", size: "sm" }), t(detail, { size: "xs", color: color.muted, wrap: true })], {
          flex: 1,
          spacing: "xs",
        }),
        control,
      ],
      { alignItems: "center", spacing: "md" },
    );
  const small = { flex: 0, paddingAll: "8px", paddingStart: "14px", paddingEnd: "14px" };
  const next = settings.remindDaily ? "ปิด" : "เปิด";
  return flex(`เวลาเตือน ${settings.remindTime} น. เตือนให้จด: ${settings.remindDaily ? "เปิด" : "ปิด"}`, {
    type: "bubble",
    header: header("ตั้งเตือน", `${settings.remindTime} น.`),
    body: box(
      "vertical",
      [
        row(
          "เวลาเตือนบิล",
          "ล่วงหน้า 3 วัน, วันครบกำหนด และเลย 1 วัน",
          chip(
            "เปลี่ยน",
            { type: "datetimepicker", label: "เปลี่ยน", data: "action=remind-time", mode: "time", initial: settings.remindTime },
            true,
            small,
          ),
        ),
        separator(),
        row(
          `เตือนให้จด: ${settings.remindDaily ? "เปิด" : "ปิด"}`,
          "เมื่อไม่มีรายการใน 24 ชั่วโมง",
          chip(next, sayAction(next, `เตือนจด ${next}`), !settings.remindDaily, small),
        ),
      ],
      { ...BODY, spacing: "lg" },
    ),
  });
}

export function emptyMessage(eyebrow: string, title: string, detail: string, chips: Component[]): LineMessage {
  return flex(`${eyebrow}: ${title}`, {
    type: "bubble",
    size: "kilo",
    header: header(eyebrow, title),
    body: box("vertical", [t(detail, { size: "sm", color: color.muted, wrap: true })], BODY),
    footer: footer(...chips),
  });
}

// ---- หมวด ----

export function categoryListMessage(title: string, categories: { name: string; type: string }[], web?: WebLink): LineMessage {
  const group = (label: string, type: string) => {
    const names = categories.filter((c) => c.type === type).map((c) => c.name);
    return box(
      "vertical",
      [
        t(label, { size: "sm", weight: "bold" }),
        ...names.map((name) =>
          box(
            "horizontal",
            [
              box("vertical", [], { width: "10px", height: "10px", cornerRadius: "5px", flex: 0, backgroundColor: type === "income" ? color.income : categoryColor(name) }),
              t(name, { size: "sm", wrap: true }),
            ],
            { spacing: "md", alignItems: "center" },
          ),
        ),
      ],
      { spacing: "sm" },
    );
  };
  return flex(`${title}: ${categories.map((c) => c.name).join(", ")}`, {
    type: "bubble",
    header: header("หมวด", title),
    body: box(
      "vertical",
      [
        group("รายจ่าย", "expense"),
        separator(),
        group("รายรับ", "income"),
        t("เปลี่ยนชื่อหรือลบ: เปลี่ยนหมวด ใช้จ่าย เป็น ของใช้ หรือ ลบหมวด บันเทิง", { size: "xs", color: color.muted, wrap: true }),
      ],
      { ...BODY, spacing: "lg" },
    ),
    footer: footer(
      ...(web ? [chip("แก้ในหน้าเว็บ", openAction("แก้ในหน้าเว็บ", web("view=categories")))] : []),
      chip("เพิ่มหมวด", typeAction("เพิ่มหมวด", "เพิ่มหมวด "), true),
    ),
  });
}

export const confirmDeleteCategoryMessage = (category: { id: string; name: string }): LineMessage =>
  emptyMessage("ลบหมวด", category.name, "รายการในหมวดนี้จะย้ายไปหมวดอื่นๆ และงบของหมวดนี้จะถูกลบ", [
    chip(
      "ยืนยันลบ",
      { type: "postback", label: "ยืนยันลบ", data: `action=delete-category&id=${encodeURIComponent(category.id)}`, displayText: `ลบหมวด ${category.name}` },
    ),
  ]);

/** LINE แสดงการ์ดใหญ่เกินไปถ้าปุ่มเยอะ ที่เหลือเลือกในหน้าเว็บ */
const MAX_PICK = 24;

export function pickCategoryMessage(tx: { id: string; note: string | null; categoryId: string | null }, categories: { id: string; name: string }[]): LineMessage {
  const buttons = categories.slice(0, MAX_PICK).map((c) =>
    chip(
      c.name,
      {
        type: "postback",
        label: c.name.slice(0, 20),
        data: `action=set-category&id=${tx.id}&category=${encodeURIComponent(c.id)}`,
        displayText: `หมวด ${c.name}`,
      },
      c.id === tx.categoryId,
      { flex: 1 },
    ),
  );
  const rows = Array.from({ length: Math.ceil(buttons.length / 2) }, (_, i) => box("horizontal", buttons.slice(i * 2, i * 2 + 2), { spacing: "sm" }));
  return flex("เลือกหมวดใหม่", {
    type: "bubble",
    size: "kilo",
    header: header("เปลี่ยนหมวด", tx.note ?? "รายการนี้"),
    body: box("vertical", rows, { ...BODY, spacing: "sm" }),
  });
}

// ---- สลิป ----

export function slipMessage(
  slip: { id: string; amountSatang: number; occurredOn: string; note: string | null },
  category: string | null,
  context: { today: string; duplicate: boolean; same: { note: string | null } | null; unsureDate: boolean },
): LineMessage {
  const [, month, day] = slip.occurredOn.split("-").map(Number);
  // เติมข้อความให้แก้เฉพาะส่วนที่ผิด ส่งแล้วจดเป็นรายการปกติ
  const draft = [slip.note, formatBaht(slip.amountSatang), slip.occurredOn === context.today ? null : `วันที่ ${day}/${month}`].filter(Boolean).join(" ");
  const save = (type: "income" | "expense", label: string, primary: boolean) =>
    chip(label, { type: "postback", label, data: `action=slip-save&type=${type}&id=${slip.id}`, displayText: label }, primary);
  const warnings = [
    ...(context.duplicate
      ? ["สลิปนี้เคยจดไปแล้ว ถ้าจดอีกครั้งยอดจะซ้ำ"]
      : context.same
        ? [`วันเดียวกันมีรายการยอดนี้แล้ว: ${context.same.note ?? "ไม่มีชื่อ"} ตรวจก่อนว่าไม่ซ้ำ`]
        : []),
    ...(context.unsureDate ? ["อ่านวันที่ไม่ชัด จึงใช้วันนี้"] : []),
  ];
  return flex(`อ่านสลิปได้ ${formatBaht(slip.amountSatang)} บาท กดยืนยันเพื่อจด`, {
    type: "bubble",
    size: "kilo",
    header: header("ตรวจยอดก่อนจด", `${formatBaht(slip.amountSatang)} บาท`),
    body: box(
      "vertical",
      [
        t(slip.note ?? "ไม่มีชื่อรายการ", { size: "md", weight: "bold", wrap: true }),
        t(`${formatDate(slip.occurredOn)}${category ? `, หมวด ${category}` : ""}`, { size: "sm", color: color.muted, wrap: true }),
        ...warnings.map((warning) => t(warning, { size: "sm", color: color.warn, wrap: true })),
        t("ถ้าไม่ตรง กดแก้ไข แล้วแก้ข้อความก่อนส่ง", { size: "xs", color: color.muted, wrap: true }),
      ],
      { ...BODY, spacing: "sm" },
    ),
    footer: box(
      "vertical",
      [
        save("expense", "จดเป็นรายจ่าย", true),
        box(
          "horizontal",
          [
            chip("แก้ไข", typeAction("แก้ไข", draft)),
            save("income", "รายรับ", false),
            chip("ไม่จด", { type: "postback", label: "ไม่จด", data: `action=slip-skip&id=${slip.id}`, displayText: "ไม่จดสลิปนี้" }),
          ],
          { spacing: "md" },
        ),
      ],
      { spacing: "md", paddingTop: "0px", paddingBottom: "18px", paddingStart: "18px", paddingEnd: "18px" },
    ),
  });
}

// ---- เริ่มต้นและบัญชี ----

export const welcomeMessage = (privacyUrl: string): LineMessage =>
  flex("ยินดีต้อนรับสู่จดจ่าย ลองพิมพ์ กาแฟ 65", {
    type: "bubble",
    size: "kilo",
    header: header("ยินดีต้อนรับสู่จดจ่าย", "ลองจดรายการแรก"),
    body: box(
      "vertical",
      [
        t("พิมพ์ชื่อกับยอด เช่น กาแฟ 65 แล้วระบบเลือกหมวดให้ จดผิดก็ลบได้", { size: "sm", wrap: true }),
        t("เราเก็บข้อมูลอะไรบ้าง", { size: "xs", color: color.link, action: openAction("นโยบายข้อมูล", privacyUrl) }),
      ],
      { ...BODY, spacing: "md" },
    ),
    footer: footer(chip("วิธีใช้", sayAction("วิธีใช้")), chip("ลองจด", typeAction("ลองจด", "กาแฟ 65"), true)),
  });

export const unknownMessage = (): LineMessage =>
  emptyMessage("ยังไม่ได้จด", "ไม่พบยอดเงิน", "พิมพ์ชื่อตามด้วยยอด เช่น กาแฟ 65 หรือดูคำสั่งทั้งหมดในวิธีใช้", [
    chip("วิธีใช้", sayAction("วิธีใช้")),
    chip("จดเลย", typeAction("จดเลย"), true),
  ]);

export const confirmDeleteAccountMessage = (userId: string): LineMessage =>
  emptyMessage("ลบบัญชี", "ลบข้อมูลทั้งหมด", "รายการ บิล งบ เป้าออม และยอดยืมทั้งหมดจะถูกลบ และเรียกคืนเองไม่ได้ ถ้าอยากเก็บไว้ ดาวน์โหลดข้อมูลในหน้าเว็บก่อน", [
    chip("ยืนยันลบทั้งหมด", { type: "postback", label: "ยืนยันลบทั้งหมด", data: `action=delete-account&id=${userId}`, displayText: "ยืนยันลบบัญชี" }),
  ]);
