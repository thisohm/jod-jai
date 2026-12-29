import { lastMonth } from "../shared/installments";
import { formatBaht } from "../shared/money";
import type { AllowanceDto } from "../shared/api-types";
import type { BillRepo } from "./bill-repo";
import { type Category, guessBillCategory, guessCategory, isOther } from "./categories";
import { bangkokDate, dateInMonth, formatDate, monthlyDueDates, resolveDate, resolvePastDate } from "./date";
import type { LineEvent, LineMessage, QuickReply } from "./line";
import {
  billListMessage,
  categoryListMessage,
  confirmDeleteAccountMessage,
  confirmDeleteCategoryMessage,
  pickCategoryMessage,
  slipMessage,
  unknownMessage,
  welcomeMessage,
  budgetListMessage,
  budgetSetMessage,
  deletedManyMessage,
  deletedMessage,
  HELP,
  noBillsMessage,
  savedMessage,
  settingsMessage,
  summaryMessage,
  text,
  type WebLink,
} from "./messages";
import {
  allowanceMessage,
  allowanceText,
  compareMessage,
  goalListMessage,
  incomeListMessage,
  LOAN_NOTE,
  loanListMessage,
  savedManyMessage,
} from "./money-messages";
import type { MoneyRepo } from "./money-repo";
import { type DayMonth, type Entry, type ParsedMessage, parseMessage, type Schedule } from "./parser";
import type { WebRepo } from "./web-repo";
import { dueMessages } from "./reminders";
import type { Repo, TxView } from "./repo";
import type { SlipReader } from "./slip";
import { MAX_SLIPS_PER_DAY, type SlipRepo } from "./slip-repo";

export interface Services {
  repo: Repo;
  bills: BillRepo;
  money: MoneyRepo;
  web?: WebLink;
  categoriesOf: (userId: string) => WebRepo;
  slips: SlipRepo;
  /** null เมื่อปิดการอ่านสลิป */
  readSlip: SlipReader | null;
  privacyUrl: string;
}

interface Context extends Services {
  userId: string;
  eventId: string;
  /** เวลาที่ผู้ใช้ส่ง ไม่ใช่เวลาที่ได้รับ เพราะ event อาจถูกส่งซ้ำข้ามวัน */
  timestamp: number;
  now: string;
  today: string;
}

/** แชต 1:1 เท่านั้น */
const isDirect = (event: LineEvent) => event.mode !== "standby" && event.source?.type === "user";

/** ประมวลผล event เดียว คืนข้อความที่จะตอบ หรือ [] ถ้าไม่ต้องตอบ */
export async function handleEvent(event: LineEvent, services: Services): Promise<LineMessage[]> {
  const { repo, bills, money } = services;
  const lineUserId = event.source?.userId;
  // MVP รองรับแชต 1:1 เท่านั้น
  if (!isDirect(event) || !lineUserId) return [];

  if (event.type === "unfollow") {
    await repo.markUnfollowed(lineUserId);
    return [];
  }
  if (!["follow", "message", "postback"].includes(event.type)) return [];

  const now = new Date(event.timestamp).toISOString();
  const userId = await repo.ensureUser(lineUserId, now);
  if (event.type === "follow") return [welcomeMessage(services.privacyUrl)];

  const today = bangkokDate(event.timestamp);
  const ctx: Context = { ...services, userId, eventId: event.webhookEventId, timestamp: event.timestamp, now, today };
  const message = await respond(event, ctx);
  if (!message) return [];
  if (!event.replyToken) return [message];

  // ทุกอย่างที่แนบไปกับการตอบกลับไม่นับโควตา push (LINE รับได้ไม่เกิน 5 ข้อความต่อครั้ง)
  const [notices, missed, recap, quickReply] = await Promise.all([
    money.takeNotices(userId),
    bills.takeMissedReminder(userId, today, now).then((due) => (due ? dueMessages(bills, money, userId, today) : [])),
    money.claimRecap(userId, today.slice(0, 7)).then((first) => (first ? monthlyRecap(ctx) : null)),
    quickReplies(ctx),
  ]);
  const messages: LineMessage[] = [
    message,
    ...(notices.length > 0 ? [text(notices.join("\n"))] : []),
    ...missed,
    ...(recap ? [recap] : []),
  ].slice(0, 5);
  // LINE แสดงปุ่มลัดของข้อความสุดท้ายเท่านั้น
  if (quickReply) messages[messages.length - 1] = { ...messages.at(-1)!, quickReply };
  return messages;
}

const monthBefore = (date: string, by: number) => dateInMonth(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - by, 1);

async function compareLastMonth(ctx: Context) {
  const of = async (date: string) => {
    const month = date.slice(0, 7);
    return { month: date, summary: await ctx.repo.summarize(ctx.userId, `${month}-01`, `${month}-31`) };
  };
  return Promise.all([of(monthBefore(ctx.today, 1)), of(monthBefore(ctx.today, 2))]);
}

/** ข้อความแรกของเดือน: เดือนก่อนเทียบกับเดือนก่อนหน้า ไม่ส่งถ้าเดือนก่อนไม่ได้จดอะไร */
async function monthlyRecap(ctx: Context): Promise<LineMessage | null> {
  const [current, previous] = await compareLastMonth(ctx);
  return current.summary.income + current.summary.expense > 0 ? compareMessage(current, previous) : null;
}

/** ปุ่มจดซ้ำจากรายการที่จดบ่อยใน 60 วัน */
async function quickReplies(ctx: Context): Promise<QuickReply | null> {
  const items = (await ctx.money.frequentEntries(ctx.userId, ctx.today))
    .map((entry) => ({ entry, message: `${entry.type === "income" ? "+" : ""}${entry.note} ${formatBaht(entry.amountSatang)}` }))
    // ส่งกลับมาแล้วต้องอ่านได้รายการเดิม เช่น ชื่อที่ชนกับคำสั่งต้องไม่ขึ้นเป็นปุ่ม
    .filter(({ entry, message }) => {
      const parsed = parseMessage(message);
      const same = parsed.kind === "entry" ? parsed : null;
      return (
        same?.note === entry.note && same.type === entry.type && same.amountSatang === entry.amountSatang && same.dayOffset === 0 && !same.date
      );
    })
    .slice(0, 6)
    .map(({ message }) => ({
      type: "action" as const,
      action: { type: "message" as const, label: message.length > 20 ? `${message.slice(0, 19)}…` : message, text: message },
    }));
  return items.length > 0 ? { items } : null;
}

async function respond(event: LineEvent, ctx: Context): Promise<LineMessage | null> {
  if (event.type === "postback") {
    const data = new URLSearchParams(event.postback?.data);
    const time = event.postback?.params?.time;
    if (data.get("action") === "remind-time" && time) return run({ kind: "set-remind-time", time }, ctx);
    const id = data.get("id");
    if (!id) return null;
    if (data.get("action") === "delete") {
      const tx = await ctx.categoriesOf(ctx.userId).get(id);
      if (!tx || (await ctx.repo.deleteToTrash(ctx.userId, id, ctx.eventId, ctx.now)) === 0) return text(TX_GONE);
      return deletedMessage(tx, ctx.eventId);
    }
    if (data.get("action") === "pick-category") {
      const web = ctx.categoriesOf(ctx.userId);
      const [tx, all] = await Promise.all([web.get(id), web.categories()]);
      return tx ? pickCategoryMessage(tx, all.filter((c) => c.type === tx.type)) : text(TX_GONE);
    }
    if (data.get("action") === "set-category") return setCategory(ctx, id, data.get("category") ?? "");
    if (data.get("action") === "slip-save") return saveSlip(ctx, id, data.get("type") === "income" ? "income" : "expense");
    if (data.get("action") === "slip-skip") {
      await ctx.slips.remove(ctx.userId, id);
      return text("ไม่จดสลิปนี้");
    }
    if (data.get("action") === "delete-account") {
      // id ต้องตรงกับบัญชีปัจจุบัน ปุ่มเก่าจากบัญชีที่ลบไปแล้วจึงลบบัญชีใหม่ไม่ได้
      if (id !== ctx.userId) return text("ปุ่มนี้หมดอายุแล้ว");
      await ctx.repo.deleteUser(ctx.userId);
      return text("ลบบัญชีและข้อมูลทั้งหมดแล้ว ถ้าพิมพ์จดอีกครั้ง จะเริ่มสมุดใหม่");
    }
    if (data.get("action") === "delete-category") {
      return text((await ctx.categoriesOf(ctx.userId).deleteCategory(id)) ? "ลบหมวดแล้ว รายการเดิมย้ายไปหมวดอื่นๆ" : "หมวดนี้ถูกลบไปแล้ว");
    }
    if (data.get("action") === "delete-batch") {
      const count = await ctx.repo.deleteBatch(ctx.userId, id, ctx.eventId, ctx.now);
      return count > 0 ? deletedManyMessage(count, ctx.eventId) : text("รายการชุดนี้ถูกลบไปแล้ว");
    }
    if (data.get("action") === "undo") return undoDelete(ctx, id);
    if (data.get("action") === "repay") {
      const loan = (await ctx.money.loans(ctx.userId)).find((l) => l.id === id);
      return loan ? repayLoan(ctx, loan.person, null) : text("ยอดนี้เคลียร์ไปแล้ว");
    }
    if (data.get("action") === "pay") return payBill(ctx, id, null, ctx.today);
    return null;
  }
  if (event.message?.type !== "text" || !event.message.text) {
    return text(`อ่านได้เฉพาะข้อความ${ctx.readSlip ? "และรูปสลิป" : ""} ลองพิมพ์ เช่น กาแฟ 65`);
  }
  return run(parseMessage(event.message.text), ctx);
}

async function run(parsed: ParsedMessage, ctx: Context): Promise<LineMessage | null> {
  const { repo, bills, userId, today, now } = ctx;
  switch (parsed.kind) {
    case "help":
      return HELP;
    case "unknown":
      return unknownMessage();
    case "delete-account":
      return confirmDeleteAccountMessage(userId);
    case "multi-error":
      return text(`ยังไม่ได้จดสักรายการ อ่านส่วนนี้ไม่ได้: ${parsed.line.slice(0, 100)}\n\nแต่ละบรรทัดต้องมีชื่อและยอด เช่น กาแฟ 65 ส่วนคำสั่งอื่นให้พิมพ์แยก`);
    case "invalid-amount":
      return text("ยังไม่ได้บันทึก อ่านยอดเงินไม่ได้ ลองพิมพ์ เช่น ค่าไฟ 1,200.50");
    case "summary": {
      if (parsed.period === "day") return summaryMessage(await repo.summarize(userId, today, today), "day", today, ctx.web);
      const isCurrent = parsed.period === "month";
      const date = isCurrent ? today : monthBefore(today, 1);
      const month = date.slice(0, 7);
      const [summary, allowance] = await Promise.all([
        repo.summarize(userId, `${month}-01`, `${month}-31`),
        isCurrent ? ctx.money.allowance(userId, today) : null,
      ]);
      return summaryMessage(summary, "month", date, ctx.web, allowance ? allowanceText(allowance) : undefined);
    }
    case "delete-last": {
      const deleted = await repo.deleteLatest(userId, ctx.eventId, now);
      if (deleted === "duplicate") return null;
      return deleted ? deletedMessage(deleted, ctx.eventId) : text("ไม่มีรายการให้ลบ");
    }
    case "entry":
      return addEntry(ctx, parsed);
    case "multi":
      return addEntries(ctx, parsed.entries);
    case "allowance":
      return allowanceMessage(await ctx.money.allowance(userId, today), today);
    case "compare": {
      const [current, previous] = await compareLastMonth(ctx);
      return compareMessage(current, previous);
    }

    case "category-help":
      return text("พิมพ์แบบนี้\n\nเพิ่มหมวด สัตว์เลี้ยง\nเพิ่มหมวดรายรับ ค่าเช่าห้อง\nเปลี่ยนหมวด ใช้จ่าย เป็น ของใช้\nลบหมวด สัตว์เลี้ยง");
    case "list-categories":
      return categoryListMessage("หมวดของคุณ", await repo.listCategories(userId), ctx.web);
    case "add-category":
    case "rename-category":
    case "delete-category":
      return manageCategory(ctx, parsed);

    case "income-help":
      return text("ยังไม่ได้ตั้งรายรับประจำ พิมพ์ชื่อ ยอด และวันที่ เช่น\n\nรายรับประจำ เงินเดือน 30000 ทุกวันที่ 25\nรายรับประจำ ค่าเช่า 6000 ทุกสิ้นเดือน");
    case "list-incomes":
      return incomeListMessage(await ctx.money.incomes(userId));
    case "add-income": {
      const { name, amountSatang, day } = parsed;
      const categoryId = guessCategory(name, "income", await repo.listCategories(userId))?.id ?? null;
      const first = await ctx.money.addIncome(userId, { name, amount: amountSatang, dueDay: day, categoryId }, today);
      if (!first) return text(`มีรายรับประจำชื่อ ${name} อยู่แล้ว ถ้าจะแก้ ให้พิมพ์ ลบรายรับประจำ ${name} แล้วเพิ่มใหม่`);
      return incomeListMessage(
        await ctx.money.incomes(userId),
        `${name} จะลงครั้งแรก ${formatDate(first)} เดือนไหนจดชื่อเดียวกันเองแล้ว จะไม่ลงซ้ำ`,
      );
    }
    case "delete-income":
      return text(
        (await ctx.money.deleteIncome(userId, parsed.name))
          ? `ลบรายรับประจำ ${parsed.name} แล้ว รายรับที่ลงไปแล้วยังอยู่`
          : `ไม่พบรายรับประจำชื่อ ${parsed.name} พิมพ์ รายรับประจำ เพื่อดูรายชื่อ`,
      );

    case "goal-help":
      return text("ยังไม่ได้บันทึก พิมพ์แบบนี้\n\nตั้งเป้า: เป้า เที่ยวญี่ปุ่น 20000 6 เดือน\nเก็บเงิน: ออม เที่ยวญี่ปุ่น 1000\nถอน: ถอนออม เที่ยวญี่ปุ่น 500");
    case "list-goals":
      return goalListMessage(await ctx.money.goals(userId), today);
    case "add-goal":
      return addGoal(ctx, parsed);
    case "save-goal":
      return saveToGoal(ctx, parsed);
    case "delete-goal":
      return text(
        (await ctx.money.deleteGoal(userId, parsed.name))
          ? `ลบเป้า ${parsed.name} พร้อมยอดที่ออมไว้แล้ว`
          : `ไม่พบเป้าชื่อ ${parsed.name} พิมพ์ เป้า เพื่อดูรายชื่อ`,
      );

    case "loan-help":
      return text("ยังไม่ได้บันทึก พิมพ์ชื่อและยอด เช่น\n\nบอยยืม 500\nบอยยืม 500 15/1 (เตือนวันที่ 15 ม.ค.)\nยืมแม่ 1000\nบอยคืน 200");
    case "list-loans":
      return loanListMessage("ยืมเงิน", await ctx.money.loans(userId), today);
    case "add-loan":
      return addLoan(ctx, parsed);
    case "repay":
      return (await repayLoan(ctx, parsed.person, parsed.amountSatang)) ?? (parsed.fallback.kind === "unknown" ? text(`ไม่มียอดยืมค้างกับ ${parsed.person} พิมพ์ ยืม เพื่อดูทั้งหมด`) : run(parsed.fallback, ctx));
    case "delete-loan":
      return text(
        (await ctx.money.deleteLoan(userId, parsed.person))
          ? `ลบประวัติยืมกับ ${parsed.person} แล้ว`
          : `ไม่พบยอดยืมกับ ${parsed.person} พิมพ์ ยืม เพื่อดูทั้งหมด`,
      );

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
          const paidOn = entryDate(ctx, entry);
          return paidOn ? payBill(ctx, bill.occurrenceId, entry.amountSatang, paidOn) : text(NO_SUCH_DATE);
        }
      }
      return parsed.fallback.kind === "unknown"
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
      const category = findCategory(expense, parsed.category);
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
  const [budgets, allowance] = await Promise.all([
    tx.type === "expense" ? ctx.bills.listBudgets(ctx.userId, tx.occurredOn) : [],
    currentAllowance(ctx, [tx]),
  ]);
  return savedMessage(tx, {
    budget: budgets.find((b) => b.category === tx.category),
    hints,
    web: ctx.web,
    allowance: allowance ? allowanceText(allowance) : undefined,
  });
}

/** แสดงเฉพาะเมื่อรายการอยู่ในเดือนนี้ เพราะเดือนอื่นไม่กระทบยอดที่ใช้ได้ */
async function currentAllowance(ctx: Context, txs: TxView[]): Promise<AllowanceDto | null> {
  const month = ctx.today.slice(0, 7);
  return txs.some((tx) => tx.occurredOn.startsWith(month)) ? ctx.money.allowance(ctx.userId, ctx.today) : null;
}

const NO_SUCH_DATE = "ยังไม่ได้จด ไม่มีวันที่นี้ในปฏิทิน พิมพ์แบบ กาแฟ 65 วันที่ 9/1";

/** วันของรายการ คืน null ถ้าผู้ใช้พิมพ์วันที่ที่ไม่มีจริง เช่น 31/2 */
const entryDate = (ctx: Context, entry: Entry): string | null =>
  entry.date ? resolvePastDate(ctx.today, entry.date.day, entry.date.month, entry.date.year) : bangkokDate(ctx.timestamp, entry.dayOffset);

async function undoDelete(ctx: Context, trashId: string): Promise<LineMessage> {
  const deleted = await ctx.repo.getTrash(ctx.userId, trashId);
  if (!deleted) return text("เลิกทำไปแล้ว หรือลบไว้นานเกิน 1 วัน");
  const web = ctx.categoriesOf(ctx.userId);
  for (const tx of deleted) {
    let result = await web.restore(tx);
    // หมวดถูกลบไปหลังจากนั้น ให้ลงหมวดอื่นๆ ดีกว่าคืนไม่ได้
    if (result === "bad-category") {
      result = await web.restore({ ...tx, categoryId: `${ctx.userId}:${tx.type === "income" ? "inc-other" : "exp-other"}` });
    }
    if (result === "bill-paid") return text("นำกลับมาไม่ได้ เพราะบิลงวดนี้ถูกจ่ายหรือลบไปแล้ว");
  }
  await ctx.repo.emptyTrash(ctx.userId, trashId);
  const only = deleted.length === 1 ? await web.get(deleted[0]!.id) : null;
  return only ? saved(ctx, only, ["นำรายการกลับมาแล้ว"]) : text(`นำกลับมาแล้ว ${deleted.length} รายการ`);
}

async function addEntry(ctx: Context, entry: Extract<ParsedMessage, { kind: "entry" }>): Promise<LineMessage> {
  const occurredOn = entryDate(ctx, entry);
  if (!occurredOn) return text(NO_SUCH_DATE);
  const all = await ctx.repo.listCategories(ctx.userId);
  const tx = await ctx.repo.addTransaction({
    id: crypto.randomUUID(),
    userId: ctx.userId,
    type: entry.type,
    amountSatang: entry.amountSatang,
    categoryId: guessCategory(entry.note, entry.type, all)?.id ?? null,
    note: entry.note,
    occurredOn,
    webhookEventId: ctx.eventId,
    createdAt: ctx.now,
  });
  const hints: string[] = [];
  if (entry.type === "expense") {
    // "เงินเดือน 30000" ไม่มี + จึงเป็นรายจ่ายตามกติกา แต่น่าจะเป็นการลืมใส่
    if (guessCategory(entry.note, "income", all)?.id.endsWith(":inc-salary")) {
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
  const added = await ctx.bills.addBill(
    {
      id: crypto.randomUUID(),
      userId: ctx.userId,
      categoryId: guessBillCategory(bill.name, all)?.id ?? null,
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

async function addEntries(ctx: Context, entries: Entry[]): Promise<LineMessage> {
  const open = new Set((await ctx.bills.listBills(ctx.userId, ctx.today)).map((b) => `จ่าย${b.name}`.toLowerCase()));
  const bill = entries.find((e) => e.note && open.has(e.note.replace(/^จ่าย\s*/, "จ่าย").toLowerCase()));
  if (bill) return text(`ยังไม่ได้จดสักรายการ "${bill.note}" คือการจ่ายบิล ให้พิมพ์แยกเป็นข้อความเดียว บิลจะได้ปิดด้วย`);
  const dates = entries.map((entry) => entryDate(ctx, entry));
  if (dates.includes(null)) return text(NO_SUCH_DATE);
  const all = await ctx.repo.listCategories(ctx.userId);
  const txs = await ctx.repo.addTransactions(
    entries.map((entry, i) => ({
      id: crypto.randomUUID(),
      userId: ctx.userId,
      type: entry.type,
      amountSatang: entry.amountSatang,
      categoryId: guessCategory(entry.note, entry.type, all)?.id ?? null,
      note: entry.note,
      occurredOn: dates[i]!,
      webhookEventId: `${ctx.eventId}#${i}`,
      createdAt: ctx.now,
    })),
    ctx.eventId,
  );
  return savedManyMessage(txs, ctx.eventId, await currentAllowance(ctx, txs));
}

/** วันในอนาคตที่ผู้ใช้พิมพ์แบบ 15/3 คืน null ถ้าไม่มีวันนั้นหรือผ่านไปแล้ว */
function futureDate(today: string, date: DayMonth): string | null {
  const resolved = resolveDate(today, date.day, date.month, date.year);
  return resolved && resolved >= today ? resolved : null;
}

const BAD_DATE = "ยังไม่ได้บันทึก ไม่มีวันที่นี้ในปฏิทิน หรือผ่านไปแล้ว";

async function addGoal(ctx: Context, goal: Extract<ParsedMessage, { kind: "add-goal" }>): Promise<LineMessage> {
  const { today, userId, money } = ctx;
  let dueDate: string | null = null;
  if (goal.due) {
    dueDate =
      "months" in goal.due
        ? dateInMonth(Number(today.slice(0, 4)), Number(today.slice(5, 7)) + goal.due.months, Number(today.slice(8)))
        : futureDate(today, goal.due);
    if (!dueDate) return text(BAD_DATE);
  }
  if (!(await money.addGoal(userId, { name: goal.name, target: goal.amountSatang, dueDate }))) {
    return text(`มีเป้าชื่อ ${goal.name} อยู่แล้ว ถ้าจะแก้ ให้พิมพ์ ลบเป้า ${goal.name} แล้วตั้งใหม่`);
  }
  const added = (await money.goals(userId)).filter((g) => g.name === goal.name);
  return goalListMessage(added, today, "ตั้งเป้าแล้ว");
}

async function saveToGoal(ctx: Context, saving: Extract<ParsedMessage, { kind: "save-goal" }>): Promise<LineMessage> {
  const { today, userId, money } = ctx;
  const goals = await money.goals(userId);
  if (goals.length === 0) return goalListMessage([], today);
  const name = saving.name?.toLowerCase();
  const goal = name ? goals.find((g) => g.name.toLowerCase() === name) : goals.length === 1 ? goals[0] : undefined;
  if (!goal) {
    const list = goals.map((g) => g.name).join(", ");
    return text(`ยังไม่ได้บันทึก ${saving.name ? `ไม่มีเป้าชื่อ ${saving.name}` : "มีหลายเป้า ระบุชื่อด้วย"}\nเป้าที่มี: ${list}`);
  }
  if (saving.withdraw && saving.amountSatang > goal.saved && !(await money.seen(ctx.eventId))) {
    return text(`ถอนไม่ได้ ${goal.name} มียอดออม ${formatBaht(goal.saved)} บาท`);
  }
  await money.addToGoal(goal.id, saving.withdraw ? -saving.amountSatang : saving.amountSatang, today, ctx.eventId);
  const updated = (await money.goals(userId)).filter((g) => g.id === goal.id);
  const verb = saving.withdraw ? "ถอนแล้ว" : "ออมแล้ว";
  return goalListMessage(updated, today, `${verb} ${formatBaht(saving.amountSatang)} บาท`);
}

async function addLoan(ctx: Context, loan: Extract<ParsedMessage, { kind: "add-loan" }>): Promise<LineMessage> {
  const { today, userId, money } = ctx;
  const remindOn = loan.remind ? futureDate(today, loan.remind) : null;
  if (loan.remind && !remindOn) return text(BAD_DATE);
  const same = (person: string) => person.toLowerCase() === loan.person.toLowerCase();
  const opposite = (await money.loans(userId)).find((l) => same(l.person) && l.direction !== loan.direction);
  if (opposite) {
    const who = opposite.direction === "lent" ? `${opposite.person} ยังติดเรา` : `เรายังติด ${opposite.person}`;
    return text(`ยังไม่ได้บันทึก ${who} ${formatBaht(opposite.remaining)} บาท เคลียร์ยอดนั้นก่อนโดยพิมพ์ คืน ${opposite.person} ตามด้วยยอด`);
  }
  await money.addLoan(userId, { person: loan.person, direction: loan.direction, amount: loan.amountSatang, remindOn }, today, ctx.eventId);
  const updated = (await money.loans(userId)).filter((l) => same(l.person));
  return loanListMessage(`จดแล้ว ${LOAN_NOTE}`, updated, today);
}

/** คืน null ถ้าไม่มียอดค้างกับคนนี้ */
async function repayLoan(ctx: Context, person: string, amountSatang: number | null): Promise<LineMessage | null> {
  const { today, userId, money } = ctx;
  if (await money.seen(ctx.eventId)) return loanListMessage("ยืมเงิน", await money.loans(userId), today);
  const find = async () => (await money.loans(userId)).find((l) => l.person.toLowerCase() === person.toLowerCase());
  const loan = await find();
  if (!loan) return null;
  const amount = amountSatang ?? loan.remaining;
  if (amount > loan.remaining) return text(`ยังไม่ได้บันทึก ยอดค้างกับ ${loan.person} เหลือ ${formatBaht(loan.remaining)} บาท`);
  await money.repay(loan.id, amount, today, ctx.eventId);
  const left = await find();
  const who = loan.direction === "lent" ? `${loan.person} คืนเรา` : `เราคืน ${loan.person}`;
  return left ? loanListMessage(`${who} ${formatBaht(amount)} บาท`, [left], today) : text(`${who} ${formatBaht(amount)} บาท ครบแล้ว`);
}

/** ชื่อตรงกันก่อน ถ้าไม่มีให้ใช้บางส่วนของชื่อได้เมื่อตรงหมวดเดียว เช่น "รถ" คือ เดินทาง/รถ */
function findCategory<T extends Category>(all: T[], name: string): T | undefined {
  const wanted = name.toLowerCase();
  const partial = all.filter((c) => c.name.toLowerCase().includes(wanted));
  return all.find((c) => c.name.toLowerCase() === wanted) ?? (partial.length === 1 ? partial[0] : undefined);
}

const MAX_CATEGORY_NAME = 30;

async function manageCategory(
  ctx: Context,
  parsed: Extract<ParsedMessage, { kind: "add-category" | "rename-category" | "delete-category" }>,
): Promise<LineMessage> {
  const web = ctx.categoriesOf(ctx.userId);
  const all = await ctx.repo.listCategories(ctx.userId);
  const list = async (title: string) => categoryListMessage(title, await ctx.repo.listCategories(ctx.userId), ctx.web);
  const name = parsed.kind === "rename-category" ? parsed.to : parsed.name;
  if (parsed.kind !== "delete-category" && name.length > MAX_CATEGORY_NAME) return text(`ชื่อหมวดยาวได้ไม่เกิน ${MAX_CATEGORY_NAME} ตัวอักษร`);

  if (parsed.kind === "add-category") {
    const result = await web.createCategory({ name, type: parsed.type, keywords: [] });
    if (result === "taken") return text(`มีหมวด ${name} อยู่แล้ว`);
    if (result === "too-many") return text("มีหมวดได้ไม่เกิน 50 หมวด");
    return list(`เพิ่มหมวด ${name} แล้ว`);
  }
  const wanted = parsed.kind === "rename-category" ? parsed.from : parsed.name;
  const category = findCategory(all, wanted);
  if (!category) return text(`ไม่มีหมวด ${wanted} หรือมีหลายหมวดที่คล้ายกัน พิมพ์ หมวด เพื่อดูชื่อเต็ม`);
  if (parsed.kind === "rename-category") {
    const result = await web.updateCategory(category.id, { name, keywords: category.keywords });
    if (result === "taken") return text(`มีหมวด ${name} อยู่แล้ว`);
    return list(`เปลี่ยน ${category.name} เป็น ${name} แล้ว`);
  }
  if (isOther(category.id)) return text(`ลบหมวด ${category.name} ไม่ได้ เพราะใช้เก็บรายการที่เดาหมวดไม่ออก แต่เปลี่ยนชื่อได้`);
  return confirmDeleteCategoryMessage(category);
}

const TX_GONE = "รายการนี้ถูกลบไปแล้ว";

async function setCategory(ctx: Context, id: string, categoryId: string): Promise<LineMessage> {
  const web = ctx.categoriesOf(ctx.userId);
  const tx = await web.get(id);
  if (!tx) return text(TX_GONE);
  const { type, amountSatang, note, occurredOn } = tx;
  const updated = await web.update(id, { type, amountSatang, note, occurredOn, categoryId });
  if (typeof updated === "string") return text("เปลี่ยนไม่ได้ หมวดนี้ถูกลบไปแล้ว พิมพ์ หมวด เพื่อดูหมวดที่มี");
  const learned = note && !tx.fromBill && tx.categoryId !== categoryId;
  return saved(ctx, updated, learned ? [`ครั้งหน้า ${note} จะลงหมวด ${updated.category} ให้เอง`] : []);
}

// ---- สลิป ----

/**
 * อ่านรูปแล้วคืนการ์ดให้ยืนยัน ยังไม่จดจนกว่าผู้ใช้จะกด เพราะโมเดลอ่านยอดผิดได้
 * เรียกหลังตอบ 200 ให้ LINE ไปแล้ว เพราะใช้เวลาหลายวินาที
 */
export async function handleSlip(event: LineEvent, userId: string, services: Services): Promise<LineMessage[]> {
  const { slips, readSlip } = services;
  if (!readSlip || !event.message?.id) return [];
  if (await slips.seen(event.webhookEventId)) return [];
  const now = new Date(event.timestamp).toISOString();
  const today = bangkokDate(event.timestamp);
  const startOfDay = new Date(Date.parse(`${today}T00:00:00+07:00`)).toISOString();
  if ((await slips.countSince(userId, startOfDay)) >= MAX_SLIPS_PER_DAY) {
    return [text(`วันนี้อ่านสลิปครบ ${MAX_SLIPS_PER_DAY} ใบแล้ว พิมพ์จดเองได้ เช่น กาแฟ 65`)];
  }
  const reading = await readSlip(event.message.id, today);
  if (reading === "not-a-slip") return [text("อ่านยอดจากรูปนี้ไม่ได้ ลองส่งภาพสลิปที่ชัดและเห็นยอดเต็ม หรือพิมพ์เอง เช่น กาแฟ 65")];
  if (reading === "quota") return [text("โควตาอ่านสลิปฟรีของวันนี้หมดแล้ว ใช้ได้อีกครั้งหลัง 07:00 น. ตอนนี้พิมพ์จดเองได้ เช่น กาแฟ 65")];
  if (reading === "failed") return [text("ตอนนี้อ่านรูปไม่ได้ ลองส่งใหม่อีกครั้ง หรือพิมพ์เอง เช่น กาแฟ 65")];
  const occurredOn = reading.occurredOn ?? today;
  const [duplicate, same, slip] = await Promise.all([
    slips.alreadySaved(userId, reading.ref),
    slips.sameAmount(userId, reading.amountSatang, occurredOn),
    slips.add(userId, { ...reading, occurredOn }, event.webhookEventId, now),
  ]);
  const category = guessCategory(slip.note, "expense", await services.repo.listCategories(userId))?.name ?? null;
  return [slipMessage(slip, category, { today, duplicate, same, unsureDate: reading.occurredOn === null })];
}

/** ผู้ใช้ที่ส่งรูปในแชต 1:1 เมื่อเปิดการอ่านสลิปไว้ */
export async function slipSender(event: LineEvent, services: Services): Promise<string | null> {
  const lineUserId = event.source?.userId;
  if (!services.readSlip || event.type !== "message" || event.message?.type !== "image" || !isDirect(event) || !lineUserId) return null;
  return services.repo.ensureUser(lineUserId, new Date(event.timestamp).toISOString());
}

async function saveSlip(ctx: Context, id: string, type: "income" | "expense"): Promise<LineMessage> {
  const slip = await ctx.slips.get(ctx.userId, id);
  if (!slip) return text("สลิปนี้หมดอายุหรือถูกข้ามไปแล้ว ส่งรูปใหม่ได้");
  const all = await ctx.repo.listCategories(ctx.userId);
  const tx = await ctx.repo.addTransaction({
    id: crypto.randomUUID(),
    userId: ctx.userId,
    type,
    amountSatang: slip.amountSatang,
    categoryId: guessCategory(slip.note, type, all)?.id ?? null,
    note: slip.note,
    occurredOn: slip.occurredOn,
    webhookEventId: `slip:${slip.id}`,
    createdAt: ctx.now,
  });
  return saved(ctx, tx);
}
