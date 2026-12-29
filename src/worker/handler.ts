import { lastMonth } from "../shared/installments";
import { formatBaht } from "../shared/money";
import type { BillRepo } from "./bill-repo";
import { guessCategory } from "./categories";
import { bangkokDate, dateInMonth, monthlyDueDates, resolveDate } from "./date";
import type { LineEvent, LineMessage } from "./line";
import {
  billListMessage,
  budgetListMessage,
  budgetSetMessage,
  deletedMessage,
  HELP,
  noBillsMessage,
  savedMessage,
  settingsMessage,
  summaryMessage,
  text,
  type WebLink,
} from "./messages";
import { type ParsedMessage, parseMessage, type Schedule } from "./parser";
import type { Repo, TxView } from "./repo";

interface Context {
  repo: Repo;
  bills: BillRepo;
  userId: string;
  eventId: string;
  /** เวลาที่ผู้ใช้ส่ง ไม่ใช่เวลาที่ได้รับ เพราะ event อาจถูกส่งซ้ำข้ามวัน */
  timestamp: number;
  now: string;
  today: string;
  web?: WebLink;
}

/** ประมวลผล event เดียว คืนข้อความที่จะตอบ หรือ [] ถ้าไม่ต้องตอบ */
export async function handleEvent(event: LineEvent, repo: Repo, bills: BillRepo, web?: WebLink): Promise<LineMessage[]> {
  const lineUserId = event.source?.userId;
  // MVP รองรับแชต 1:1 เท่านั้น
  if (event.mode === "standby" || event.source?.type !== "user" || !lineUserId) return [];

  if (event.type === "unfollow") {
    await repo.markUnfollowed(lineUserId);
    return [];
  }
  if (!["follow", "message", "postback"].includes(event.type)) return [];

  const now = new Date(event.timestamp).toISOString();
  const userId = await repo.ensureUser(lineUserId, now);
  if (event.type === "follow") return [HELP];

  const today = bangkokDate(event.timestamp);
  const ctx: Context = { repo, bills, userId, eventId: event.webhookEventId, timestamp: event.timestamp, now, today, web };
  const message = await respond(event, ctx);
  if (!message) return [];
  if (!event.replyToken) return [message];

  const missed = await bills.takeMissedReminder(userId, today, now);
  return missed.length > 0 ? [message, billListMessage("เตือนจ่ายบิล", missed, today)] : [message];
}

async function respond(event: LineEvent, ctx: Context): Promise<LineMessage | null> {
  if (event.type === "postback") {
    const data = new URLSearchParams(event.postback?.data);
    const time = event.postback?.params?.time;
    if (data.get("action") === "remind-time" && time) return run({ kind: "set-remind-time", time }, ctx);
    const id = data.get("id");
    if (!id) return null;
    if (data.get("action") === "delete") {
      return text((await ctx.repo.deleteTransaction(ctx.userId, id)) ? "ลบรายการแล้ว" : "รายการนี้ถูกลบไปแล้ว");
    }
    if (data.get("action") === "pay") return payBill(ctx, id, null, ctx.today);
    return null;
  }
  if (event.message?.type !== "text" || !event.message.text) {
    return text("ตอนนี้อ่านได้เฉพาะข้อความ ลองพิมพ์ เช่น กาแฟ 65");
  }
  return run(parseMessage(event.message.text), ctx);
}

async function run(parsed: ParsedMessage, ctx: Context): Promise<LineMessage | null> {
  const { repo, bills, userId, today, now } = ctx;
  switch (parsed.kind) {
    case "help":
      return HELP;
    case "multi-line":
      return text("ยังไม่ได้จด กรุณาส่งทีละรายการ เช่น กาแฟ 65");
    case "invalid-amount":
      return text("ยังไม่ได้บันทึก อ่านยอดเงินไม่ได้ ลองพิมพ์ เช่น ค่าไฟ 1,200.50");
    case "summary": {
      if (parsed.period === "day") return summaryMessage(await repo.summarize(userId, today, today), "day", today, ctx.web);
      const date =
        parsed.period === "month" ? today : dateInMonth(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, 1);
      const month = date.slice(0, 7);
      return summaryMessage(await repo.summarize(userId, `${month}-01`, `${month}-31`), "month", date, ctx.web);
    }
    case "delete-last": {
      const deleted = await repo.deleteLatest(userId, ctx.eventId, now);
      if (deleted === "duplicate") return null;
      return deleted ? deletedMessage(deleted) : text("ไม่มีรายการให้ลบ");
    }
    case "entry":
      return addEntry(ctx, parsed);

    case "add-bill-help":
      return text(
        "ยังไม่ได้เพิ่มบิล พิมพ์ชื่อ ยอด และวันครบกำหนด เช่น\n\nเพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 5\nเพิ่มบิล ค่าเช่า 6000 ทุกสิ้นเดือน\nเพิ่มบิล ประกันรถ 8000 15/3\nเพิ่มบิล ผ่อนมือถือ 1500 ทุกวันที่ 5 10 งวด\n\nผ่อนไปแล้วบางส่วน ใส่งวดถัดไป เช่น งวด 4/10\nถ้ายอดไม่คงที่ ไม่ต้องใส่ยอด เช่น\nเพิ่มบิล ค่าไฟ ทุกวันที่ 20",
      );
    case "add-bill":
      return addBill(ctx, parsed);
    case "delete-bill":
      return text(
        (await bills.deleteBill(userId, parsed.name))
          ? `ลบบิล ${parsed.name} แล้ว รายจ่ายที่เคยจดไว้ยังอยู่`
          : `ไม่พบบิลชื่อ ${parsed.name} พิมพ์ บิล เพื่อดูรายชื่อ`,
      );
    case "list-bills": {
      const list = await bills.listBills(userId, today);
      return list.length > 0
        ? billListMessage("บิลที่ยังไม่จ่าย", list, today, ctx.web ? undefined : "ลบบิลได้โดยพิมพ์ ลบบิล ตามด้วยชื่อ", ctx.web)
        : noBillsMessage();
    }
    case "pay": {
      // ข้อความเดิมส่งซ้ำต้องไม่ไปปิดงวดถัดไป
      const done = await bills.getTransactionByEvent(userId, ctx.eventId);
      if (done) return saved(ctx, done);
      // ชื่อบิลอาจลงท้ายด้วยตัวเลข จึงลองทั้งข้อความก่อน
      const byName = await bills.findOpenBill(userId, parsed.name);
      if (byName) return payBill(ctx, byName.occurrenceId, null, today);
      const { entry } = parsed;
      if (entry.kind === "entry" && entry.note) {
        const bill = await bills.findOpenBill(userId, entry.note);
        if (bill) {
          return payBill(ctx, bill.occurrenceId, entry.amountSatang, bangkokDate(ctx.timestamp, entry.dayOffset));
        }
      }
      return parsed.fallback.kind === "help"
        ? text(`ไม่พบบิลค้างจ่ายชื่อ ${parsed.name} พิมพ์ บิล เพื่อดูรายชื่อ`)
        : run(parsed.fallback, ctx);
    }

    case "budget-help":
      return text("ยังไม่ได้ตั้งงบ พิมพ์ชื่อหมวดและยอดต่อเดือน เช่น งบ อาหาร 5000");
    case "list-budgets":
      return budgetListMessage(await bills.listBudgets(userId, today), today);
    case "set-budget":
    case "delete-budget": {
      const expense = (await repo.listCategories(userId)).filter((c) => c.type === "expense");
      const wanted = parsed.category.toLowerCase();
      const category = expense.find((c) => c.name.toLowerCase() === wanted);
      if (!category) {
        return text(`ไม่มีหมวด ${parsed.category}\nหมวดที่มี: ${expense.map((c) => c.name).join(", ")}`);
      }
      if (parsed.kind === "delete-budget") {
        return text(
          (await bills.deleteBudget(userId, category.id)) ? `ลบงบ${category.name}แล้ว` : `หมวด${category.name}ยังไม่ได้ตั้งงบ`,
        );
      }
      await bills.setBudget(userId, category.id, parsed.amountSatang);
      const budget = (await bills.listBudgets(userId, today)).find((b) => b.categoryId === category.id);
      return budgetSetMessage(budget!);
    }

    case "remind-time-help":
      return text("พิมพ์เวลาแบบ 24 ชั่วโมง เช่น เวลาเตือน 20:00");
    case "set-remind-time":
      await bills.updateSettings(userId, { remindTime: parsed.time });
      return settingsMessage(await bills.getSettings(userId));
    case "set-remind-daily":
      await bills.updateSettings(userId, { remindDaily: parsed.on });
      return settingsMessage(await bills.getSettings(userId));
    case "settings":
      return settingsMessage(await bills.getSettings(userId));
  }
}

/** ข้อความยืนยันพร้อมสถานะงบของเดือนที่รายการนั้นอยู่ */
async function saved(ctx: Context, tx: TxView, hints: string[] = []): Promise<LineMessage> {
  const budgets = tx.type === "expense" ? await ctx.bills.listBudgets(ctx.userId, tx.occurredOn) : [];
  return savedMessage(tx, { budget: budgets.find((b) => b.category === tx.category), hints, web: ctx.web });
}

async function addEntry(ctx: Context, entry: Extract<ParsedMessage, { kind: "entry" }>): Promise<LineMessage> {
  const all = await ctx.repo.listCategories(ctx.userId);
  const tx = await ctx.repo.addTransaction({
    id: crypto.randomUUID(),
    userId: ctx.userId,
    type: entry.type,
    amountSatang: entry.amountSatang,
    categoryId: guessCategory(entry.note, entry.type, all)?.id ?? null,
    note: entry.note,
    occurredOn: bangkokDate(ctx.timestamp, entry.dayOffset),
    webhookEventId: ctx.eventId,
    createdAt: ctx.now,
  });
  const hints: string[] = [];
  if (entry.type === "expense") {
    // "เงินเดือน 30000" ไม่มี + จึงเป็นรายจ่ายตามกติกา แต่น่าจะเป็นการลืมใส่
    if (guessCategory(entry.note, "income", all)?.id === "inc-salary") {
      hints.push("ถ้าเป็นรายรับ กดลบแล้วพิมพ์ใหม่โดยใส่ + นำหน้า");
    }
    // จดเองแล้วกด จ่ายแล้ว ทีหลัง ยอดจะซ้ำ
    if (entry.note && (await ctx.bills.findOpenBill(ctx.userId, entry.note))) {
      hints.push(`บิล ${entry.note} ยังค้างอยู่ ถ้านี่คือการจ่ายบิล กดลบแล้วพิมพ์ จ่าย ${entry.note} ${formatBaht(entry.amountSatang)}`);
    }
  }
  return saved(ctx, tx, hints);
}

function firstDueDate(schedule: Schedule, today: string): string | null {
  if (schedule.repeat === "monthly") {
    const [current, next] = monthlyDueDates(today, schedule.day);
    return current >= today ? current : next;
  }
  if (schedule.month !== undefined) return resolveDate(today, schedule.day, schedule.month, schedule.year);
  const month = Number(today.slice(5, 7));
  const year = Number(today.slice(0, 4));
  const current = resolveDate(today, schedule.day, month, year);
  if (current && current >= today) return current;
  return month === 12
    ? resolveDate(today, schedule.day, 1, year + 1)
    : resolveDate(today, schedule.day, month + 1, year);
}

async function addBill(ctx: Context, bill: Extract<ParsedMessage, { kind: "add-bill" }>): Promise<LineMessage> {
  const due = firstDueDate(bill.schedule, ctx.today);
  if (!due) return text("ยังไม่ได้เพิ่มบิล ไม่มีวันที่นี้ในปฏิทิน");
  if (due < ctx.today) return text("ยังไม่ได้เพิ่มบิล วันครบกำหนดผ่านไปแล้ว");
  const all = await ctx.repo.listCategories(ctx.userId);
  const guessed = guessCategory(bill.name, "expense", all);
  const added = await ctx.bills.addBill(
    {
      id: crypto.randomUUID(),
      userId: ctx.userId,
      // เดาไม่ออกให้ลงหมวดบิล ดีกว่าอื่นๆ
      categoryId: guessed && guessed.id !== "exp-other" ? guessed.id : "exp-home",
      name: bill.name,
      amountSatang: bill.amountSatang,
      repeat: bill.schedule.repeat,
      firstDueDate: due,
      dueDay: bill.schedule.day,
      createdOn: ctx.today,
      installmentsTotal: bill.installments?.total ?? null,
      lastMonth: bill.installments ? lastMonth(due, bill.installments.next, bill.installments.total) : null,
    },
    ctx.today,
  );
  if (!added) return text(`มีบิลชื่อ ${bill.name} อยู่แล้ว ถ้าจะแก้ ให้พิมพ์ ลบบิล ${bill.name} แล้วเพิ่มใหม่`);
  const list = await ctx.bills.listBills(ctx.userId, ctx.today);
  const { remindTime } = await ctx.bills.getSettings(ctx.userId);
  return billListMessage(
    bill.schedule.repeat === "monthly" ? "เพิ่มบิลรายเดือนแล้ว" : "เพิ่มบิลแล้ว",
    list.filter((b) => b.name === bill.name),
    ctx.today,
    `จะเตือนล่วงหน้า 3 วัน, วันครบกำหนด และเลย 1 วัน เวลา ${remindTime} น.`,
    ctx.web,
  );
}

async function payBill(
  ctx: Context,
  occurrenceId: string,
  amountSatang: number | null,
  occurredOn: string,
): Promise<LineMessage> {
  const { userId, eventId, now } = ctx;
  const result = await ctx.bills.pay({ userId, occurrenceId, amountSatang, occurredOn, eventId, now });
  if (result === "not-found") return text("ไม่พบบิลนี้ อาจถูกลบไปแล้ว");
  if (result === "already-paid") return text("บิลงวดนี้จ่ายไปแล้ว");
  if ("needsAmount" in result) {
    return text(`บิลนี้ยอดไม่คงที่ พิมพ์ยอดที่จ่ายจริง เช่น จ่าย ${result.needsAmount} 1250`);
  }
  const { tx, finished } = result;
  return saved(ctx, tx, finished ? [`จ่ายครบ ${finished} งวดแล้ว บิลนี้จะไม่เตือนอีก`] : []);
}
