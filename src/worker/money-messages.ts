import type { AllowanceDto } from "../shared/api-types";
import { formatBaht } from "../shared/money";
import { daysBetween, formatDate, formatMonth } from "./date";
import { bar, box, type Component, chip, color, flex, footer, header, sayAction, separator, text as t, typeAction } from "./flex";
import type { LineMessage } from "./line";
import { BODY, emptyMessage } from "./messages";
import type { Goal, Loan, RecurringIncome } from "./money-repo";
import type { Summary, TxView } from "./repo";

/** แถวป้ายซ้าย ตัวเลขขวา */
const line = (label: string, value: string, props: { bold?: boolean; color?: string } = {}): Component =>
  box("horizontal", [
    t(label, { size: "sm", color: props.color ?? color.muted, flex: 5, wrap: true }),
    t(value, {
      size: "sm",
      weight: props.bold ? "bold" : "regular",
      color: props.color ?? color.text,
      align: "end",
      flex: 4,
      adjustMode: "shrink-to-fit",
    }),
  ]);

// ---- ใช้ได้วันละเท่าไร ----

export function allowanceText(a: AllowanceDto): string {
  if (a.remaining < 0) return `เดือนนี้ขาดอีก ${formatBaht(-a.remaining)} บาท${a.bills > 0 ? " รวมบิลที่ยังไม่จ่าย" : ""}`;
  if (a.daysLeft === 1) return `วันนี้วันสุดท้ายของเดือน ใช้ได้อีก ${formatBaht(a.perDay)} บาท`;
  return `ใช้ได้วันละ ${formatBaht(a.perDay)} บาท จนถึงสิ้นเดือน`;
}

export function allowanceMessage(a: AllowanceDto | null, today: string): LineMessage {
  if (!a) {
    return emptyMessage("ใช้ได้วันละเท่าไร", "ยังไม่ได้จดรายรับ", "จดรายรับของเดือนนี้ก่อน เช่น +30000 เงินเดือน แล้วจะคำนวณให้", [
      chip("จดรายรับ", typeAction("จดรายรับ", "+"), true),
    ]);
  }
  const minus = (label: string, amount: number) => (amount === 0 ? [] : [line(label, `-${formatBaht(amount)}`)]);
  return flex(allowanceText(a), {
    type: "bubble",
    header: header(
      a.remaining < 0 ? "เดือนนี้เงินไม่พอ" : `อีก ${a.daysLeft} วันถึงสิ้นเดือน`,
      a.remaining < 0 ? `ขาด ${formatBaht(-a.remaining)} บาท` : `วันละ ${formatBaht(a.perDay)} บาท`,
    ),
    body: box(
      "vertical",
      [
        line(`รายรับ ${formatMonth(today)}`, `+${formatBaht(a.income)}`),
        ...minus("รายจ่าย", a.expense),
        ...minus("เก็บเข้าเป้าออม", a.saved),
        ...(a.lent < 0 ? [line("ยืมคนอื่นมา", `+${formatBaht(-a.lent)}`)] : minus("ให้คนอื่นยืม", a.lent)),
        ...minus("บิลที่ยังไม่จ่าย", a.bills),
        separator("md"),
        line("เหลือใช้ได้", formatBaht(a.remaining), { bold: true, color: a.remaining < 0 ? color.expense : color.income }),
        ...(a.variableBills > 0
          ? [t(`ยังไม่รวมบิลที่ยอดไม่คงที่ ${a.variableBills} บิล`, { size: "xs", color: color.warn, wrap: true })]
          : []),
      ],
      { ...BODY, spacing: "md" },
    ),
    footer: footer(chip("ดูสรุป", sayAction("ดูสรุป", "สรุป")), chip("ดูบิล", sayAction("ดูบิล", "บิล"))),
  });
}

// ---- หลายรายการในข้อความเดียว ----

export function savedManyMessage(txs: TxView[], eventId: string, allowance: AllowanceDto | null): LineMessage {
  const sum = (type: TxView["type"]) => txs.reduce((n, tx) => (tx.type === type ? n + tx.amountSatang : n), 0);
  const expense = sum("expense");
  const income = sum("income");
  const totals = [
    ...(expense > 0 ? [`จ่าย ${formatBaht(expense)}`] : []),
    ...(income > 0 ? [`รับ ${formatBaht(income)}`] : []),
  ].join(" ");
  const sameDay = txs.every((tx) => tx.occurredOn === txs[0]!.occurredOn);
  return flex(`จดแล้ว ${txs.length} รายการ: ${totals} บาท`, {
    type: "bubble",
    header: header(sameDay ? `จดแล้ว ${txs.length} รายการ ${formatDate(txs[0]!.occurredOn)}` : `จดแล้ว ${txs.length} รายการ`, `${totals} บาท`),
    body: box(
      "vertical",
      [
        ...txs.map((tx) =>
          box("horizontal", [
            box(
              "vertical",
              [
                t(tx.note ?? (tx.type === "income" ? "รายรับ" : "รายจ่าย"), { size: "sm", weight: "bold", wrap: true }),
                t(`${tx.category ?? "ไม่มีหมวด"}${sameDay ? "" : `, ${formatDate(tx.occurredOn)}`}`, { size: "xs", color: color.muted }),
              ],
              { flex: 5 },
            ),
            t(`${tx.type === "income" ? "+" : "-"}${formatBaht(tx.amountSatang)}`, {
              weight: "bold",
              align: "end",
              flex: 3,
              color: tx.type === "income" ? color.income : color.expense,
              adjustMode: "shrink-to-fit",
            }),
          ]),
        ),
        ...(allowance ? [separator("md"), t(allowanceText(allowance), { size: "sm", weight: "bold", wrap: true })] : []),
      ],
      { ...BODY, spacing: "md" },
    ),
    footer: footer(
      chip("ลบทั้งหมด", {
        type: "postback",
        label: "ลบทั้งหมด",
        data: `action=delete-batch&id=${encodeURIComponent(eventId)}`,
        displayText: `ลบทั้ง ${txs.length} รายการ`,
      }),
      chip("จดต่อ", typeAction("จดต่อ"), true),
    ),
  });
}

// ---- เทียบเดือน ----

const MAX_CHANGES = 4;

export function compareMessage(
  current: { month: string; summary: Summary },
  previous: { month: string; summary: Summary },
): LineMessage {
  const title = `${formatMonth(current.month)} เทียบ ${formatMonth(previous.month)}`;
  const now = current.summary;
  const before = previous.summary;
  if (now.expense === 0 && now.income === 0) {
    return emptyMessage("เทียบเดือน", formatMonth(current.month), "เดือนก่อนไม่มีรายการ จึงยังเทียบไม่ได้", [chip("ดูสรุป", sayAction("ดูสรุป", "สรุป"))]);
  }
  const names = new Set([...now.expenseByCategory, ...before.expenseByCategory].map((c) => c.name));
  const of = (summary: Summary, name: string) => summary.expenseByCategory.find((c) => c.name === name)?.total ?? 0;
  const changes = [...names]
    .map((name) => ({ name, diff: of(now, name) - of(before, name), total: of(now, name) }))
    .filter((c) => c.diff !== 0)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
    .slice(0, MAX_CHANGES);
  const hasBefore = before.expense > 0 || before.income > 0;
  const diff = now.expense - before.expense;
  const headline = !hasBefore
    ? `จ่าย ${formatBaht(now.expense)} บาท`
    : diff === 0
      ? "จ่ายเท่าเดิม"
      : `จ่าย${diff > 0 ? "เพิ่ม" : "ลด"} ${formatBaht(Math.abs(diff))} บาท`;
  const row = (label: string, amount: number, was: number) => line(label, hasBefore ? `${formatBaht(was)} → ${formatBaht(amount)}` : formatBaht(amount));
  return flex(`${title}: ${headline}`, {
    type: "bubble",
    header: header(title, headline),
    body: box(
      "vertical",
      [
        row("รายรับ", now.income, before.income),
        row("รายจ่าย", now.expense, before.expense),
        row("คงเหลือ", now.income - now.expense, before.income - before.expense),
        ...(hasBefore && changes.length > 0
          ? [
              separator("md"),
              t("หมวดที่เปลี่ยนมากที่สุด", { size: "sm", weight: "bold" }),
              ...changes.map((c) =>
                line(c.name, `${c.diff > 0 ? "+" : "-"}${formatBaht(Math.abs(c.diff))}`, {
                  bold: true,
                  color: c.diff > 0 ? color.expense : color.income,
                }),
              ),
            ]
          : []),
        ...(hasBefore ? [] : [t(`${formatMonth(previous.month)} ไม่มีข้อมูลให้เทียบ`, { size: "xs", color: color.muted, wrap: true })]),
      ],
      { ...BODY, spacing: "md" },
    ),
  });
}

// ---- รายรับประจำ ----

export function incomeListMessage(incomes: RecurringIncome[], note?: string): LineMessage {
  const add = chip("เพิ่มรายรับประจำ", typeAction("เพิ่ม", "รายรับประจำ "), true);
  if (incomes.length === 0) {
    return emptyMessage("รายรับประจำ", "ยังไม่มี", "ตั้งไว้แล้วลงให้เองทุกเดือน เช่น รายรับประจำ เงินเดือน 30000 ทุกวันที่ 25", [add]);
  }
  const day = (i: RecurringIncome) => (i.dueDay === 31 ? "ทุกสิ้นเดือน" : `ทุกวันที่ ${i.dueDay}`);
  return flex(`รายรับประจำ: ${incomes.map((i) => `${i.name} ${formatBaht(i.amount)} ${day(i)}`).join(", ")}`, {
    type: "bubble",
    header: header("รายรับประจำ", `${formatBaht(incomes.reduce((n, i) => n + i.amount, 0))} บาทต่อเดือน`),
    body: box(
      "vertical",
      [
        ...incomes.map((i) =>
          box("horizontal", [
            box("vertical", [t(i.name, { weight: "bold", wrap: true }), t(day(i), { size: "xs", color: color.muted })], { flex: 5 }),
            t(`+${formatBaht(i.amount)}`, { weight: "bold", color: color.income, align: "end", flex: 3, adjustMode: "shrink-to-fit" }),
          ]),
        ),
        t(note ?? "ลบได้โดยพิมพ์ ลบรายรับประจำ ตามด้วยชื่อ", { size: "xs", color: color.muted, wrap: true }),
      ],
      { ...BODY, spacing: "lg" },
    ),
    footer: footer(add),
  });
}

// ---- เป้าออม ----

const monthsUntil = (today: string, due: string) =>
  Math.max(1, (Number(due.slice(0, 4)) - Number(today.slice(0, 4))) * 12 + Number(due.slice(5, 7)) - Number(today.slice(5, 7)));

function goalStatus(goal: Goal, today: string): string {
  const left = goal.target - goal.saved;
  if (left <= 0) return "ครบเป้าแล้ว";
  if (!goal.dueDate) return `เหลืออีก ${formatBaht(left)} บาท`;
  if (goal.dueDate < today) return `เลยกำหนด ${formatDate(goal.dueDate)} เหลืออีก ${formatBaht(left)} บาท`;
  const months = monthsUntil(today, goal.dueDate);
  const perMonth = Math.ceil(left / months / 100) * 100;
  return `เก็บเดือนละ ${formatBaht(perMonth)} บาท ครบใน ${formatDate(goal.dueDate)}`;
}

export function goalListMessage(goals: Goal[], today: string, eyebrow = "เป้าออม"): LineMessage {
  const add = chip("ตั้งเป้าใหม่", typeAction("ตั้งเป้าใหม่", "เป้า "));
  if (goals.length === 0) {
    return emptyMessage("เป้าออม", "ยังไม่มีเป้า", "ตั้งชื่อ ยอด และเวลา เช่น เป้า เที่ยวญี่ปุ่น 20000 6 เดือน", [
      chip("ตั้งเป้า", typeAction("ตั้งเป้า", "เป้า "), true),
    ]);
  }
  const single = goals.length === 1 ? goals[0]! : null;
  const percent = (g: Goal) => Math.max(0, Math.floor((g.saved * 100) / g.target));
  return flex(`${eyebrow}: ${goals.map((g) => `${g.name} ${percent(g)}%`).join(", ")}`, {
    type: "bubble",
    header: header(eyebrow, single ? single.name : `${goals.length} เป้า`),
    body: box(
      "vertical",
      goals.map((g) =>
        box(
          "vertical",
          [
            box("horizontal", [
              t(single ? `${formatBaht(g.saved)} บาท` : g.name, { weight: "bold", wrap: true, flex: 5 }),
              t(`${percent(g)}%`, { weight: "bold", align: "end", flex: 2, color: g.saved >= g.target ? color.income : color.text }),
            ]),
            bar(percent(g), g.saved >= g.target ? color.income : color.marigold),
            t(`${formatBaht(g.saved)} จาก ${formatBaht(g.target)} บาท`, { size: "xs", color: color.muted, margin: "sm" }),
            t(goalStatus(g, today), { size: "sm", wrap: true }),
          ],
          { spacing: "xs" },
        ),
      ),
      { ...BODY, spacing: "xl" },
    ),
    footer: footer(add, chip("ออมเพิ่ม", typeAction("ออมเพิ่ม", single ? `ออม ${single.name}`.slice(0, 40) + " " : "ออม "), true)),
  });
}

// ---- ยืมเงิน ----

const MAX_LOANS = 10;

const shareUrl = (loan: Loan) =>
  `https://line.me/R/share?text=${encodeURIComponent(`${loan.person} เรื่องเงินที่ยืมไป ${formatBaht(loan.remaining)} บาท สะดวกคืนเมื่อไรบอกได้เลยนะ`)}`;

export function loanListMessage(eyebrow: string, loans: Loan[], today: string): LineMessage {
  const sum = (direction: Loan["direction"]) => loans.reduce((n, l) => (l.direction === direction ? n + l.remaining : n), 0);
  const lent = sum("lent");
  const borrowed = sum("borrowed");
  if (loans.length === 0) {
    return emptyMessage("ยืมเงิน", "ไม่มียอดค้าง", "จดได้ทั้งสองทาง เช่น บอยยืม 500 หรือ ยืมแม่ 1000 ใส่วันทวงต่อท้ายได้ เช่น 15/1", [
      chip("ให้ยืม", typeAction("ให้ยืม", "ให้ยืม "), true),
      chip("ยืมมา", typeAction("ยืมมา", "ยืมจาก ")),
    ]);
  }
  const title = [...(lent > 0 ? [`คนติดเรา ${formatBaht(lent)}`] : []), ...(borrowed > 0 ? [`เราติด ${formatBaht(borrowed)}`] : [])].join(" ");
  const remind = (loan: Loan) => {
    if (!loan.remindOn) return "ไม่ได้ตั้งวันเตือน";
    const days = daysBetween(today, loan.remindOn);
    return days === 0 ? "ครบกำหนดวันนี้" : days > 0 ? `เตือน ${formatDate(loan.remindOn)}` : `เลยวันที่ตกลงไว้ ${-days} วัน`;
  };
  const small = { paddingAll: "8px" };
  return flex(`${eyebrow}: ${title} บาท`, {
    type: "bubble",
    header: header(eyebrow, title),
    body: box(
      "vertical",
      [
      ...loans.slice(0, MAX_LOANS).flatMap((loan, i) => [
        ...(i === 0 ? [] : [separator()]),
        box(
          "vertical",
          [
            box("horizontal", [
              t(loan.direction === "lent" ? `${loan.person} ติดเรา` : `เราติด ${loan.person}`, { weight: "bold", wrap: true, flex: 5 }),
              t(formatBaht(loan.remaining), {
                weight: "bold",
                align: "end",
                flex: 3,
                color: loan.direction === "lent" ? color.income : color.expense,
                adjustMode: "shrink-to-fit",
              }),
            ]),
            t(remind(loan), { size: "xs", color: color.muted }),
            box(
              "horizontal",
              [
                ...(loan.direction === "lent"
                  ? [chip("ส่งข้อความทวง", { type: "uri", label: "ส่งข้อความทวง", uri: shareUrl(loan) }, false, small)]
                  : []),
                chip(
                  "คืนครบแล้ว",
                  { type: "postback", label: "คืนครบแล้ว", data: `action=repay&id=${loan.id}`, displayText: `${loan.person} คืนครบแล้ว` },
                  true,
                  small,
                ),
              ],
              { spacing: "md", margin: "md" },
            ),
          ],
          { spacing: "xs" },
        ),
      ]),
      ...(loans.length > MAX_LOANS
        ? [t(`และอีก ${loans.length - MAX_LOANS} คน`, { size: "xs", color: color.muted })]
        : []),
      ],
      { ...BODY, spacing: "lg" },
    ),
  });
}

export const LOAN_NOTE = "ไม่นับเป็นรายรับรายจ่าย แต่มีผลกับยอดที่ใช้ได้ต่อวัน";
