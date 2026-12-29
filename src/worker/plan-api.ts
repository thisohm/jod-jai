import { Hono } from "hono";
import type { PlanDto } from "../shared/api-types";
import { createBillRepo } from "./bill-repo";
import { bangkokDate } from "./date";
import { createMoneyRepo } from "./money-repo";
import { cleanText, isAmount, isDate, isDay, readBody } from "./validate";
import type { WebRepo } from "./web-repo";

const plan = new Hono<{ Bindings: Env; Variables: { userId: string; web: WebRepo } }>();

const AMOUNT = "ใส่ยอดเงินมากกว่า 0";
const NAME = "ใส่ชื่อ";
const GONE = "ไม่พบรายการนี้ อาจถูกลบไปแล้ว";
const today = () => bangkokDate(Date.now());
const eventId = () => `web:${crypto.randomUUID()}`;
/** วันที่ที่ไม่บังคับ คืน undefined ถ้ารูปแบบผิดหรือผ่านไปแล้ว */
const futureDate = (value: unknown): string | null | undefined =>
  value === null || value === "" || value === undefined ? null : isDate(value) && value >= today() ? value : undefined;
const PAST = "เลือกวันที่ตั้งแต่วันนี้เป็นต้นไป";

plan.get("/plan", async (c) => {
  const money = createMoneyRepo(c.env.DB);
  const id = c.var.userId;
  const [budgets, goals, loans, incomes] = await Promise.all([
    createBillRepo(c.env.DB).listBudgets(id, today()),
    money.goals(id),
    money.loans(id),
    money.incomes(id),
  ]);
  return c.json({ budgets, goals, loans, incomes } satisfies PlanDto);
});

// ---- งบ ----

plan.put("/budgets/:categoryId", async (c) => {
  const { amountSatang } = await readBody(c.req);
  const categoryId = c.req.param("categoryId");
  if (!isAmount(amountSatang)) return c.json({ error: AMOUNT }, 400);
  if (!(await c.var.web.categoryFits(categoryId, "expense"))) return c.json({ error: "เลือกหมวดใหม่ หมวดนี้ใช้ไม่ได้" }, 400);
  await createBillRepo(c.env.DB).setBudget(c.var.userId, categoryId, amountSatang);
  return c.body(null, 204);
});

plan.delete("/budgets/:categoryId", async (c) => {
  await createBillRepo(c.env.DB).deleteBudget(c.var.userId, c.req.param("categoryId"));
  return c.body(null, 204);
});

// ---- เป้าออม ----

function parseGoal(body: Record<string, unknown>) {
  const name = cleanText(body.name, 40);
  const dueDate = futureDate(body.dueDate);
  if (!name) return NAME;
  if (!isAmount(body.amountSatang)) return AMOUNT;
  if (dueDate === undefined) return PAST;
  return { name, target: body.amountSatang, dueDate };
}

plan.post("/goals", async (c) => {
  const goal = parseGoal(await readBody(c.req));
  if (typeof goal === "string") return c.json({ error: goal }, 400);
  return (await createMoneyRepo(c.env.DB).addGoal(c.var.userId, goal)) ? c.body(null, 201) : c.json({ error: "มีเป้าชื่อนี้อยู่แล้ว" }, 409);
});

plan.patch("/goals/:id", async (c) => {
  const money = createMoneyRepo(c.env.DB);
  const body = await readBody(c.req);
  const current = (await money.goals(c.var.userId)).find((g) => g.id === c.req.param("id"));
  if (!current) return c.json({ error: GONE }, 404);
  // กำหนดเดิมที่เลยมาแล้วเก็บไว้ได้ ไม่งั้นแก้ชื่ออย่างเดียวไม่ได้
  const keepDate = current.dueDate !== null && body.dueDate === current.dueDate;
  const goal = parseGoal(keepDate ? { ...body, dueDate: null } : body);
  if (typeof goal === "string") return c.json({ error: goal }, 400);
  const saved = await money.updateGoal(c.var.userId, current.id, keepDate ? { ...goal, dueDate: current.dueDate } : goal);
  return saved ? c.body(null, 204) : c.json({ error: "มีเป้าชื่อนี้อยู่แล้ว" }, 409);
});

plan.post("/goals/:id/entries", async (c) => {
  const money = createMoneyRepo(c.env.DB);
  const { amountSatang, withdraw } = await readBody(c.req);
  if (!isAmount(amountSatang)) return c.json({ error: AMOUNT }, 400);
  const goal = (await money.goals(c.var.userId)).find((g) => g.id === c.req.param("id"));
  if (!goal) return c.json({ error: GONE }, 404);
  if (withdraw === true && amountSatang > goal.saved) return c.json({ error: "ถอนได้ไม่เกินยอดที่ออมไว้" }, 400);
  await money.addToGoal(goal.id, withdraw === true ? -amountSatang : amountSatang, today(), eventId());
  return c.body(null, 204);
});

plan.delete("/goals/:id", async (c) => {
  await createMoneyRepo(c.env.DB).deleteById("goals", c.var.userId, c.req.param("id"));
  return c.body(null, 204);
});

// ---- ยืมเงิน ----

plan.post("/loans", async (c) => {
  const body = await readBody(c.req);
  const person = cleanText(body.person, 40);
  const { direction, amountSatang } = body;
  const remindOn = futureDate(body.remindOn);
  if (!person) return c.json({ error: "ใส่ชื่อคน" }, 400);
  if (direction !== "lent" && direction !== "borrowed") return c.json({ error: "เลือกว่าใครยืมใคร" }, 400);
  if (!isAmount(amountSatang)) return c.json({ error: AMOUNT }, 400);
  if (remindOn === undefined) return c.json({ error: PAST }, 400);
  const money = createMoneyRepo(c.env.DB);
  const opposite = (await money.loans(c.var.userId)).some((l) => l.person.toLowerCase() === person.toLowerCase() && l.direction !== direction);
  if (opposite) return c.json({ error: `ยังมียอดอีกทางกับ ${person} เคลียร์ยอดนั้นก่อน` }, 409);
  await money.addLoan(c.var.userId, { person, direction, amount: amountSatang, remindOn }, today(), eventId());
  return c.body(null, 201);
});

plan.patch("/loans/:id", async (c) => {
  const remindOn = futureDate((await readBody(c.req)).remindOn);
  if (remindOn === undefined) return c.json({ error: PAST }, 400);
  const ok = await createMoneyRepo(c.env.DB).setLoanReminder(c.var.userId, c.req.param("id"), remindOn);
  return ok ? c.body(null, 204) : c.json({ error: GONE }, 404);
});

plan.post("/loans/:id/repay", async (c) => {
  const money = createMoneyRepo(c.env.DB);
  const { amountSatang } = await readBody(c.req);
  if (!isAmount(amountSatang)) return c.json({ error: AMOUNT }, 400);
  const loan = (await money.loans(c.var.userId)).find((l) => l.id === c.req.param("id"));
  if (!loan) return c.json({ error: GONE }, 404);
  if (amountSatang > loan.remaining) return c.json({ error: "คืนได้ไม่เกินยอดที่ค้าง" }, 400);
  await money.repay(loan.id, amountSatang, today(), eventId());
  return c.body(null, 204);
});

plan.delete("/loans/:id", async (c) => {
  await createMoneyRepo(c.env.DB).deleteById("loans", c.var.userId, c.req.param("id"));
  return c.body(null, 204);
});

// ---- รายรับประจำ ----

async function parseIncome(body: Record<string, unknown>, web: WebRepo) {
  const name = cleanText(body.name, 40);
  const { amountSatang, dueDay } = body;
  const categoryId = typeof body.categoryId === "string" ? body.categoryId : null;
  if (!name) return NAME;
  if (!isAmount(amountSatang)) return AMOUNT;
  if (!isDay(dueDay)) return "เลือกวันที่เงินเข้า";
  if (!(await web.categoryFits(categoryId, "income"))) return "เลือกหมวดใหม่ หมวดนี้ใช้ไม่ได้";
  return { name, amount: amountSatang, dueDay, categoryId };
}

plan.post("/incomes", async (c) => {
  const income = await parseIncome(await readBody(c.req), c.var.web);
  if (typeof income === "string") return c.json({ error: income }, 400);
  const first = await createMoneyRepo(c.env.DB).addIncome(c.var.userId, income, today());
  return first ? c.body(null, 201) : c.json({ error: "มีรายรับประจำชื่อนี้อยู่แล้ว" }, 409);
});

plan.patch("/incomes/:id", async (c) => {
  const income = await parseIncome(await readBody(c.req), c.var.web);
  if (typeof income === "string") return c.json({ error: income }, 400);
  const result = await createMoneyRepo(c.env.DB).updateIncome(c.var.userId, c.req.param("id"), income);
  if (result === "not-found") return c.json({ error: GONE }, 404);
  return result === "taken" ? c.json({ error: "มีรายรับประจำชื่อนี้อยู่แล้ว" }, 409) : c.body(null, 204);
});

plan.delete("/incomes/:id", async (c) => {
  await createMoneyRepo(c.env.DB).deleteById("recurring_incomes", c.var.userId, c.req.param("id"));
  return c.body(null, 204);
});

export default plan;
