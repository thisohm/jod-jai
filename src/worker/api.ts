import { Hono } from "hono";
import type { BillInput, DeletedTransaction, SettingsDto, TransactionInput } from "../shared/api-types";
import { lastMonth, MAX_INSTALLMENTS } from "../shared/installments";
import { createBillRepo } from "./bill-repo";
import { bangkokDate, monthlyDueDates } from "./date";
import { createRepo } from "./repo";
import plan from "./plan-api";
import { cleanText, isAmount, isDate, isDay, isMonth, isType, readBody } from "./validate";
import { createSession, readSession, verifyIdToken } from "./session";
import { createWebRepo, findUserByLineId } from "./web-repo";

type Variables = { userId: string; web: ReturnType<typeof createWebRepo> };

const api = new Hono<{ Bindings: Env; Variables: Variables }>();

function parseTransaction(body: Record<string, unknown>): TransactionInput | string {
  const { type, amountSatang, occurredOn, categoryId } = body;
  if (!isType(type)) return "เลือกรายรับหรือรายจ่าย";
  if (!isAmount(amountSatang)) return "ใส่ยอดเงินมากกว่า 0";
  if (!isDate(occurredOn)) return "เลือกวันที่";
  if (categoryId !== null && typeof categoryId !== "string") return "เลือกหมวด";
  return { type, amountSatang, occurredOn, categoryId, note: cleanText(body.note, 200) || null };
}

function parseCategory(body: Record<string, unknown>): { name: string; keywords: string[] } | string {
  const name = cleanText(body.name, 30);
  if (!name) return "ใส่ชื่อหมวด";
  const keywords = Array.isArray(body.keywords) ? body.keywords.map((k) => cleanText(k, 30)).filter(Boolean) : [];
  return { name, keywords: [...new Set(keywords)].slice(0, 30) };
}

function parseBill(body: Record<string, unknown>): BillInput | string {
  const name = cleanText(body.name, 40);
  const { amountSatang, categoryId, repeat, dueDay, dueDate } = body;
  if (!name) return "ใส่ชื่อบิล";
  if (amountSatang !== null && !isAmount(amountSatang)) return "ใส่ยอดเงินมากกว่า 0 หรือเว้นว่างถ้ายอดไม่คงที่";
  if (categoryId !== null && typeof categoryId !== "string") return "เลือกหมวด";
  if (repeat === "monthly") {
    if (!isDay(dueDay)) return "เลือกวันครบกำหนด";
  } else if (repeat !== "once" || !isDate(dueDate)) return "เลือกวันครบกำหนด";
  let installments: BillInput["installments"] = null;
  if (body.installments && repeat === "monthly") {
    const { next, total } = body.installments as Record<string, unknown>;
    const valid = Number.isInteger(next) && Number.isInteger(total) && (next as number) >= 1 && (total as number) >= (next as number);
    if (!valid || (total as number) > MAX_INSTALLMENTS) return `ใส่งวดถัดไปไม่เกินจำนวนงวดทั้งหมด (สูงสุด ${MAX_INSTALLMENTS})`;
    installments = { next: next as number, total: total as number };
  }
  return { installments, name, amountSatang, categoryId, repeat, dueDay: dueDay as number, dueDate: dueDate as string };
}

const BILL_TAKEN = "มีบิลชื่อนี้อยู่แล้ว";
const BILL_NOT_FOUND = "ไม่พบบิลนี้ อาจถูกลบหรือจ่ายไปแล้ว";
const BILL_PAST = "เลือกวันครบกำหนดตั้งแต่วันนี้เป็นต้นไป";
const BAD_CATEGORY = "เลือกหมวดใหม่ หมวดนี้ใช้ไม่ได้";
const CATEGORY_TAKEN = "มีหมวดชื่อนี้อยู่แล้ว";
const NOT_FOUND = "ไม่พบรายการนี้ อาจถูกลบไปแล้ว";

// LIFF ID ไม่ใช่ความลับ ส่วนหน้าก่อนขีดคือ channel ID ของ LINE Login
api.get("/config", (c) => c.json({ liffId: c.env.LIFF_ID }));

api.post("/session", async (c) => {
  const { idToken } = await readBody(c.req);
  const channelId = c.env.LIFF_ID.split("-")[0];
  if (!channelId || typeof idToken !== "string") return c.json({ error: "ยังไม่ได้ตั้งค่า LIFF" }, 400);
  const lineUserId = await verifyIdToken(idToken, channelId);
  if (!lineUserId) return c.json({ error: "การเข้าสู่ระบบหมดอายุ" }, 401);
  // ไม่สร้างบัญชีใหม่ที่นี่ เพราะถ้าตั้ง channel ผิด Provider ผู้ใช้จะเห็นสมุดเปล่าโดยไม่รู้สาเหตุ
  const userId = await findUserByLineId(c.env.DB, lineUserId);
  if (!userId) return c.json({ error: "no-account" }, 403);
  return c.json({ token: await createSession(userId, c.env.LINE_CHANNEL_SECRET, Date.now()) });
});

/** ช่องที่ขึ้นต้นด้วย = + - @ จะถูก Excel อ่านเป็นสูตร */
const csvCell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

// ลิงก์เปิดในเบราว์เซอร์นอก LINE จึงใช้ token อายุ 5 นาทีใน URL แทน session
api.get("/export.csv", async (c) => {
  const userId = await readSession(c.req.query("token"), c.env.LINE_CHANNEL_SECRET, Date.now(), "export");
  if (!userId) return c.text("ลิงก์หมดอายุ กลับไปกดดาวน์โหลดใหม่", 401);
  const web = createWebRepo(c.env.DB, userId);
  const size = 1000;
  // BOM ให้ Excel อ่านภาษาไทยถูก
  const lines = ["\uFEFFวันที่,ประเภท,หมวด,รายการ,จำนวนเงิน"];
  for (let offset = 0; ; offset += size) {
    const rows = await web.exportPage(offset, size);
    for (const row of rows) {
      const income = row.type === "income";
      lines.push([row.occurredOn, income ? "รายรับ" : "รายจ่าย", csvCell(row.category ?? ""), csvCell(row.note ?? ""), ((income ? 1 : -1) * row.amountSatang / 100).toFixed(2)].join(","));
    }
    if (rows.length < size) break;
  }
  return c.body(`${lines.join("\r\n")}\r\n`, 200, {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="jod-jai-${bangkokDate(Date.now())}.csv"`,
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
  });
});

// ทุก route หลังจากนี้ต้องมี session
api.use(async (c, next) => {
  const token = c.req.header("authorization")?.replace(/^Bearer /, "");
  const userId = await readSession(token, c.env.LINE_CHANNEL_SECRET, Date.now());
  if (!userId) return c.json({ error: "การเข้าสู่ระบบหมดอายุ" }, 401);
  c.set("userId", userId);
  c.set("web", createWebRepo(c.env.DB, userId));
  c.header("cache-control", "no-store");
  await next();
});

api.get("/transactions", async (c) => {
  const { month, date, category, q, offset } = c.req.query();
  if ((month && !isMonth(month)) || (date && !isDate(date))) return c.json({ error: "เดือนหรือวันที่ไม่ถูกต้อง" }, 400);
  const start = Math.min(Math.max(Number.parseInt(offset ?? "0", 10) || 0, 0), 100_000);
  return c.json(await c.var.web.list({ month, date, categoryId: category, q: cleanText(q, 50), offset: start }));
});

api.get("/transactions/:id", async (c) => {
  const tx = await c.var.web.get(c.req.param("id"));
  return tx ? c.json(tx) : c.json({ error: NOT_FOUND }, 404);
});

api.post("/transactions", async (c) => {
  const input = parseTransaction(await readBody(c.req));
  if (typeof input === "string") return c.json({ error: input }, 400);
  const result = await c.var.web.create(input, new Date().toISOString());
  return result === "bad-category" ? c.json({ error: "เลือกหมวดใหม่ หมวดนี้ใช้ไม่ได้" }, 400) : c.json(result, 201);
});

api.patch("/transactions/:id", async (c) => {
  const input = parseTransaction(await readBody(c.req));
  if (typeof input === "string") return c.json({ error: input }, 400);
  const result = await c.var.web.update(c.req.param("id"), input);
  if (result === "not-found") return c.json({ error: NOT_FOUND }, 404);
  if (result === "bad-category") return c.json({ error: "เลือกหมวดใหม่ หมวดนี้ใช้ไม่ได้" }, 400);
  if (result === "bill-type") return c.json({ error: "รายการนี้มาจากบิล เปลี่ยนเป็นรายรับไม่ได้" }, 400);
  return c.json(result);
});

api.delete("/transactions/:id", async (c) => {
  // ใช้ตัวเดียวกับในแชต เพื่อให้บิลกลับมาค้างเมื่อลบรายจ่ายของบิล
  const id = c.req.param("id");
  const deleted = await c.var.web.snapshot(id);
  if (!deleted) return c.json({ error: NOT_FOUND }, 404);
  await createRepo(c.env.DB).deleteTransaction(c.var.userId, id);
  return c.json(deleted);
});

const isUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

api.post("/transactions/restore", async (c) => {
  const body = await readBody(c.req);
  const input = parseTransaction(body);
  if (typeof input === "string") return c.json({ error: input }, 400);
  const { id, billOccurrenceId, createdAt } = body;
  const validTime = typeof createdAt === "string" && /^20\d{2}-\d{2}-\d{2}T[\d:.]+Z$/.test(createdAt);
  if (!isUuid(id) || !validTime || (billOccurrenceId !== null && !isUuid(billOccurrenceId))) return c.json({ error: "คืนรายการนี้ไม่ได้" }, 400);
  const result = await c.var.web.restore({ ...input, id, billOccurrenceId, createdAt } satisfies DeletedTransaction);
  if (result === "bad-category") return c.json({ error: "คืนไม่ได้ เพราะหมวดถูกลบไปแล้ว" }, 400);
  if (result === "bill-paid") return c.json({ error: "คืนไม่ได้ เพราะบิลงวดนี้ถูกจ่ายหรือลบไปแล้ว" }, 409);
  return c.body(null, 204);
});

api.get("/months/:month", async (c) => {
  const month = c.req.param("month");
  return isMonth(month) ? c.json(await c.var.web.month(month, bangkokDate(Date.now()))) : c.json({ error: "เดือนไม่ถูกต้อง" }, 400);
});

api.get("/bills", async (c) => c.json(await createBillRepo(c.env.DB).liveBills(c.var.userId, bangkokDate(Date.now()))));

api.post("/bills", async (c) => {
  const input = parseBill(await readBody(c.req));
  if (typeof input === "string") return c.json({ error: input }, 400);
  if (!(await c.var.web.categoryFits(input.categoryId, "expense"))) return c.json({ error: BAD_CATEGORY }, 400);
  const today = bangkokDate(Date.now());
  const [thisMonth, nextMonth] = monthlyDueDates(today, input.dueDay || 1);
  const firstDueDate = input.repeat === "once" ? input.dueDate : thisMonth >= today ? thisMonth : nextMonth;
  if (firstDueDate < today) return c.json({ error: BILL_PAST }, 400);
  const { name, amountSatang, categoryId, repeat, installments } = input;
  const dueDay = repeat === "once" ? Number(firstDueDate.slice(8)) : input.dueDay;
  const id = crypto.randomUUID();
  const added = await createBillRepo(c.env.DB).addBill(
    { id, userId: c.var.userId, name, amountSatang, categoryId, repeat, dueDay, firstDueDate, createdOn: today,
      installmentsTotal: installments?.total ?? null,
      lastMonth: installments ? lastMonth(firstDueDate, installments.next, installments.total) : null },
    today,
  );
  return added ? c.json({ id }, 201) : c.json({ error: BILL_TAKEN }, 409);
});

api.patch("/bills/:id", async (c) => {
  const input = parseBill(await readBody(c.req));
  if (typeof input === "string") return c.json({ error: input }, 400);
  if (!(await c.var.web.categoryFits(input.categoryId, "expense"))) return c.json({ error: BAD_CATEGORY }, 400);
  const repo = createBillRepo(c.env.DB);
  const id = c.req.param("id");
  const today = bangkokDate(Date.now());
  // แก้ชนิดบิลไม่ได้ จึงต้องตรวจวันให้ตรงกับชนิดเดิม
  const current = (await repo.liveBills(c.var.userId, today)).find((b) => b.id === id);
  if (!current) return c.json({ error: BILL_NOT_FOUND }, 404);
  if (current.repeat !== input.repeat) return c.json({ error: "เปลี่ยนชนิดบิลไม่ได้ ให้ลบแล้วเพิ่มใหม่" }, 400);
  const result = await repo.updateBill(c.var.userId, id, input, today);
  if (result === "not-found") return c.json({ error: BILL_NOT_FOUND }, 404);
  if (result === "taken") return c.json({ error: BILL_TAKEN }, 409);
  if (result === "past") return c.json({ error: BILL_PAST }, 400);
  return c.body(null, 204);
});

api.delete("/bills/:id", async (c) =>
  (await createBillRepo(c.env.DB).deleteBillById(c.var.userId, c.req.param("id")))
    ? c.body(null, 204)
    : c.json({ error: BILL_NOT_FOUND }, 404),
);

api.post("/occurrences/:id/pay", async (c) => {
  const { amountSatang, occurredOn } = await readBody(c.req);
  if (!isAmount(amountSatang)) return c.json({ error: "ใส่ยอดที่จ่ายจริง" }, 400);
  if (!isDate(occurredOn)) return c.json({ error: "เลือกวันที่จ่าย" }, 400);
  const result = await createBillRepo(c.env.DB).pay({
    userId: c.var.userId,
    occurrenceId: c.req.param("id"),
    amountSatang,
    occurredOn,
    eventId: `web:${crypto.randomUUID()}`,
    now: new Date().toISOString(),
  });
  if (result === "not-found") return c.json({ error: BILL_NOT_FOUND }, 404);
  if (result === "already-paid") return c.json({ error: "งวดนี้จ่ายไปแล้ว" }, 409);
  return c.json({ finished: "tx" in result ? result.finished : null });
});

api.get("/categories", async (c) => c.json(await c.var.web.categories()));

api.post("/categories", async (c) => {
  const body = await readBody(c.req);
  const input = parseCategory(body);
  if (typeof input === "string") return c.json({ error: input }, 400);
  if (!isType(body.type)) return c.json({ error: "เลือกรายรับหรือรายจ่าย" }, 400);
  const result = await c.var.web.createCategory({ ...input, type: body.type });
  if (result === "taken") return c.json({ error: CATEGORY_TAKEN }, 409);
  if (result === "too-many") return c.json({ error: "มีหมวดได้ไม่เกิน 50 หมวด" }, 400);
  return c.json(result, 201);
});

api.patch("/categories/:id", async (c) => {
  const input = parseCategory(await readBody(c.req));
  if (typeof input === "string") return c.json({ error: input }, 400);
  const result = await c.var.web.updateCategory(c.req.param("id"), input);
  if (result === "taken") return c.json({ error: CATEGORY_TAKEN }, 409);
  if (result === "not-found") return c.json({ error: "ไม่พบหมวดนี้" }, 404);
  return c.json(result);
});

api.delete("/categories/:id", async (c) =>
  (await c.var.web.deleteCategory(c.req.param("id")))
    ? c.body(null, 204)
    : c.json({ error: "ไม่พบหมวดนี้ หรือเป็นหมวดอื่นๆ ที่ลบไม่ได้" }, 404),
);

// ---- ตั้งค่าและบัญชี ----

api.get("/me", async (c) => c.json((await createBillRepo(c.env.DB).getSettings(c.var.userId)) satisfies SettingsDto));

api.patch("/me", async (c) => {
  const { remindTime, remindDaily } = await readBody(c.req);
  if (typeof remindTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(remindTime) || typeof remindDaily !== "boolean") {
    return c.json({ error: "เลือกเวลาเตือน" }, 400);
  }
  await createBillRepo(c.env.DB).updateSettings(c.var.userId, { remindTime, remindDaily });
  return c.body(null, 204);
});

api.post("/export-link", async (c) =>
  c.json({ url: `${new URL(c.req.url).origin}/api/export.csv?token=${await createSession(c.var.userId, c.env.LINE_CHANNEL_SECRET, Date.now(), "export")}` }),
);

api.delete("/me", async (c) => {
  // กันเรียกโดยไม่ตั้งใจ หน้าเว็บให้พิมพ์คำนี้ก่อน
  if ((await readBody(c.req)).confirm !== "ลบบัญชี") return c.json({ error: "พิมพ์คำว่า ลบบัญชี เพื่อยืนยัน" }, 400);
  await createRepo(c.env.DB).deleteUser(c.var.userId);
  return c.body(null, 204);
});

api.route("/", plan);

export default api;
