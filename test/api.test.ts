import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BillDto, CategoryDto, MonthDto, PlanDto, TransactionDto, TransactionPage } from "../src/shared/api-types";
import worker from "../src/worker/index";
import { createSession, readSession } from "../src/worker/session";
import { at, chatAs, cron, mockLine, post } from "./helpers";

const bindings = { ...env, LIFF_ID: "1234567890-abcdefgh" } as unknown as Env;
const me = chatAs("Ume");
const other = chatAs("Uother");
let token = "";
let otherToken = "";

async function call<T = any>(method: string, path: string, body?: unknown, auth = token): Promise<{ status: number; body: T }> {
  const request = new Request(`https://bot.test/api${path}`, {
    method,
    headers: auth ? { authorization: `Bearer ${auth}` } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await worker.fetch(request, bindings, {} as ExecutionContext);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const userId = async (line: string) =>
  (await env.DB.prepare("SELECT id FROM users WHERE line_user_id = ?").bind(line).first<string>("id"))!;

const cat = async (id: string, line = "Ume") => `${await userId(line)}:${id}`;

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM users")]);
  mockLine();
  await post([
    me.say("กาแฟ 65", at("2027-01-10T12:00")),
    me.say("+30000 เงินเดือน", at("2027-01-01T12:00")),
    me.say("ข้าว 50", at("2026-12-31T12:00")),
    other.say("ชานม 45", at("2027-01-10T12:00")),
  ]);
  token = await createSession(await userId("Ume"), "test-secret", Date.now());
  otherToken = await createSession(await userId("Uother"), "test-secret", Date.now());
});
afterEach(() => vi.restoreAllMocks());

const january = () => call<TransactionPage>("GET", "/transactions?month=2027-01");
const input = (extra = {}) => ({ type: "expense", amountSatang: 100, note: "x", occurredOn: "2027-01-05", categoryId: null, ...extra });

describe("session", () => {
  it("ปฏิเสธเมื่อไม่มี token, token ปลอม หรือหมดอายุ", async () => {
    const id = await userId("Ume");
    const expired = await createSession(id, "test-secret", Date.now() - 13 * 3600_000);
    const wrongKey = await createSession(id, "another", Date.now());
    const swapped = token.replace(id, await userId("Uother"));
    for (const bad of ["", "x", "a.b.c", expired, wrongKey, swapped]) {
      expect((await call("GET", "/transactions", undefined, bad)).status).toBe(401);
    }
    expect(await readSession(token, "test-secret", Date.now())).toBe(id);
  });

  it("แลก ID token ที่ LINE รับรองเท่านั้น", async () => {
    const verify = (body: object, status = 200) =>
      vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(body, { status }));
    const login = () => call("POST", "/session", { idToken: "t" }, "");

    verify({ sub: "Ume", aud: "1234567890" });
    const ok = await login();
    expect(await readSession(ok.body.token, "test-secret", Date.now())).toBe(await userId("Ume"));

    verify({ sub: "Ume", aud: "999" });
    expect((await login()).status).toBe(401);
    verify({}, 400);
    expect((await login()).status).toBe(401);
    verify({ sub: "Unew", aud: "1234567890" });
    expect(await login()).toMatchObject({ status: 403, body: { error: "no-account" } });
  });
});

describe("transactions", () => {
  it("แยกตามเดือน วัน หมวด และค้นหาข้ามเดือน", async () => {
    expect((await january()).body.items.map((t) => t.note)).toEqual(["กาแฟ", "เงินเดือน"]);
    const get = async (query: string) => (await call<TransactionPage>("GET", `/transactions?${query}`)).body.items.map((t) => t.note);
    expect(await get("date=2027-01-10")).toEqual(["กาแฟ"]);
    expect(await get(`category=${await cat("exp-food")}`)).toEqual(["กาแฟ", "ข้าว"]);
    expect(await get(`q=${encodeURIComponent("อาหาร")}`)).toEqual(["กาแฟ", "ข้าว"]);
    expect(await get(`q=${encodeURIComponent("%")}`)).toEqual([]);
    expect((await call("GET", "/transactions?month=2027-13")).status).toBe(400);
  });

  it("แก้ไขแล้วยอดสรุปตรงกัน", async () => {
    const [tx] = (await january()).body.items as [TransactionDto];
    const res = await call<TransactionDto>("PATCH", `/transactions/${tx.id}`, input({ amountSatang: 7050, note: " ลาเต้  ร้อน ", categoryId: await cat("exp-fun") }));
    expect(res.body).toMatchObject({ amountSatang: 7050, note: "ลาเต้ ร้อน", category: "บันเทิง", occurredOn: "2027-01-05" });
    const month = (await call<MonthDto>("GET", "/months/2027-01")).body;
    expect(month).toMatchObject({ income: 3000000, expense: 7050, expenseByCategory: [{ name: "บันเทิง", total: 7050 }] });
    expect(month.days).toEqual([
      { date: "2027-01-01", income: 3000000, expense: 0 },
      { date: "2027-01-05", income: 0, expense: 7050 },
    ]);
    expect(month.trend.map((t) => [t.month, t.expense])).toEqual([
      ["2026-08", 0], ["2026-09", 0], ["2026-10", 0], ["2026-11", 0], ["2026-12", 5000], ["2027-01", 7050],
    ]);
  });

  it("ผู้ใช้อื่นดู แก้ หรือลบไม่ได้", async () => {
    const [tx] = (await january()).body.items as [TransactionDto];
    expect((await call("GET", `/transactions/${tx.id}`, undefined, otherToken)).status).toBe(404);
    expect((await call("PATCH", `/transactions/${tx.id}`, input(), otherToken)).status).toBe(404);
    await call("DELETE", `/transactions/${tx.id}`, undefined, otherToken);
    expect((await january()).body.items).toHaveLength(2);
    expect((await call<TransactionPage>("GET", "/transactions", undefined, otherToken)).body.items.map((t) => t.note)).toEqual(["ชานม"]);
  });

  it.each([
    { type: "x" }, { amountSatang: 0 }, { amountSatang: 1.5 }, { amountSatang: "100" }, { amountSatang: 1e12 },
    { occurredOn: "2027-02-30" }, { occurredOn: "" }, { categoryId: 5 }, { categoryId: "inc-salary" }, { categoryId: "nope" },
  ])("ไม่รับข้อมูลผิด %j", async (bad) => {
    expect((await call("POST", "/transactions", input(bad))).status).toBe(400);
  });

  it("รายจ่ายจากบิลเปลี่ยนเป็นรายรับไม่ได้ และลบแล้วบิลกลับมาค้าง", async () => {
    await post([me.say("เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 15", at("2027-01-10T12:00")), me.say("จ่าย ค่าเน็ต", at("2027-01-12T12:00"))]);
    const [tx] = (await january()).body.items as [TransactionDto];
    expect(tx).toMatchObject({ note: "ค่าเน็ต", fromBill: true });
    expect((await call("PATCH", `/transactions/${tx.id}`, input({ type: "income" }))).status).toBe(400);
    const paid = async () => (await call<MonthDto>("GET", "/months/2027-01")).body.bills.map((b) => [b.name, b.dueDate, b.paid]);
    expect(await paid()).toEqual([["ค่าเน็ต", "2027-01-15", true]]);
    await call("DELETE", `/transactions/${tx.id}`);
    expect(await paid()).toEqual([["ค่าเน็ต", "2027-01-15", false]]);
  });
});

describe("categories", () => {
  const add = (name: string, keywords: string[] = [], auth = token) =>
    call<CategoryDto>("POST", "/categories", { name, type: "expense", keywords }, auth);

  it("หมวดที่เพิ่มเองใช้เดาในแชตได้ และชนะหมวดเริ่มต้นเมื่อคำยาวเท่ากัน", async () => {
    const pet = (await add("สัตว์เลี้ยง", ["อาหารแมว", "กาแฟ"])).body;
    await post([me.say("อาหารแมว 300", at("2027-01-11T12:00")), me.say("กาแฟ 70", at("2027-01-11T12:01"))]);
    const items = (await call<TransactionPage>("GET", "/transactions?date=2027-01-11")).body.items;
    expect(items.map((t) => t.categoryId)).toEqual([pet.id, pet.id]);
    await post([other.say("อาหารแมว 300", at("2027-01-11T12:00"))]);
    expect((await call<TransactionPage>("GET", "/transactions?date=2027-01-11", undefined, otherToken)).body.items[0]!.category).toBe("อาหาร");
  });

  it("ชื่อซ้ำไม่ได้ และแก้หรือลบหมวดของคนอื่นและแม่แบบไม่ได้", async () => {
    expect((await add("อาหาร")).status).toBe(409);
    expect((await add("  ")).status).toBe(400);
    const mine = (await add("สัตว์เลี้ยง")).body;
    expect((await add("สัตว์เลี้ยง", [], otherToken)).status).toBe(201);
    for (const [id, auth] of [["exp-food", token], [mine.id, otherToken]] as const) {
      expect((await call("PATCH", `/categories/${id}`, { name: "y", keywords: [] }, auth)).status).toBe(404);
      expect((await call("DELETE", `/categories/${id}`, undefined, auth)).status).toBe(404);
    }
    expect((await call("POST", "/transactions", input({ categoryId: mine.id }), otherToken)).status).toBe(400);
  });

  it("หมวดเริ่มต้นเปลี่ยนชื่อและลบได้ มีผลเฉพาะเจ้าของ ยกเว้นอื่นๆ ที่ลบไม่ได้", async () => {
    const names = async (auth = token) => (await call<CategoryDto[]>("GET", "/categories", undefined, auth)).body.filter((c) => c.type === "expense").map((c) => c.name);
    const defaults = ["อาหาร", "ช้อปปิ้ง", "จ่ายบิล", "เดินทาง/รถ", "บันเทิง", "ใช้จ่าย", "อื่นๆ"];
    expect(await names()).toEqual(defaults);
    expect((await call("PATCH", `/categories/${await cat("exp-food")}`, { name: "ของกิน", keywords: ["กาแฟ"] })).status).toBe(200);
    expect((await call("DELETE", `/categories/${await cat("exp-home")}`)).status).toBe(204);
    expect((await call("DELETE", `/categories/${await cat("exp-other")}`)).status).toBe(404);
    // ข้อความใหม่ต้องไม่สร้างหมวดที่ลบไปแล้วกลับมา
    await post([me.say("กาแฟ 70", at("2027-01-11T12:01")), me.say("เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 15", at("2027-01-11T12:02"))]);
    expect(await names()).toEqual(["ของกิน", "ช้อปปิ้ง", "เดินทาง/รถ", "บันเทิง", "ใช้จ่าย", "อื่นๆ"]);
    expect((await call<TransactionPage>("GET", "/transactions?date=2027-01-11")).body.items[0]!.category).toBe("ของกิน");
    expect((await call<BillDto[]>("GET", "/bills")).body[0]!.categoryId).toBe(await cat("exp-other"));
    expect(await names(otherToken)).toEqual(defaults);
  });

  it("ลบหมวดแล้วรายการย้ายไปอื่นๆ", async () => {
    const pet = (await add("สัตว์เลี้ยง")).body;
    await call("POST", "/transactions", input({ categoryId: pet.id }));
    await call("DELETE", `/categories/${pet.id}`);
    expect((await call<TransactionPage>("GET", "/transactions?date=2027-01-05")).body.items[0]).toMatchObject({ category: "อื่นๆ" });
  });
});

describe("bills", () => {
  const bill = (extra = {}) => ({ name: "ค่าเน็ต", amountSatang: 59900, categoryId: null as string | null, repeat: "monthly", dueDay: 20, dueDate: "", installments: null, ...extra });
  const list = async (auth = token) => (await call<BillDto[]>("GET", "/bills", undefined, auth)).body;
  const dates = async () =>
    (await env.DB.prepare("SELECT due_date, status FROM bill_occurrences ORDER BY due_date").all<any>()).results.map((o) => `${o.due_date} ${o.status}`);
  const pay = (id: string, auth = token) => call("POST", `/occurrences/${id}/pay`, { amountSatang: 61000, occurredOn: "2027-01-10" }, auth);
  const goto = (time: string) => vi.setSystemTime(at(time));

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    goto("2027-01-10T12:00");
    token = await createSession(await userId("Ume"), "test-secret", Date.now());
    otherToken = await createSession(await userId("Uother"), "test-secret", Date.now());
  });
  afterEach(() => vi.useRealTimers());

  it("เพิ่ม แก้ชื่อยอดหมวด และเลื่อนวันครบกำหนด", async () => {
    expect((await call("POST", "/bills", bill())).status).toBe(201);
    expect((await call("POST", "/bills", bill({ name: "ค่าเน็ต " }))).status).toBe(409);
    const [b] = (await list()) as [BillDto];
    expect((await call("PATCH", `/bills/${b.id}`, bill({ name: "เน็ตบ้าน", amountSatang: null, categoryId: await cat("exp-fun") }))).status).toBe(204);
    expect(await list()).toMatchObject([{ name: "เน็ตบ้าน", amountSatang: null, category: "บันเทิง", next: { dueDate: "2027-01-20" } }]);
    expect(await dates()).toEqual(["2027-01-20 open", "2027-02-20 open"]);
    await call("PATCH", `/bills/${b.id}`, bill({ dueDay: 31 }));
    expect(await dates()).toEqual(["2027-01-31 open", "2027-02-28 open"]);
  });

  it("เลื่อนวันหลังจ่ายเดือนนี้แล้ว ไม่สร้างงวดเดือนนี้ซ้ำ แม้ cron รัน", async () => {
    await call("POST", "/bills", bill());
    const [b] = (await list()) as [BillDto];
    expect((await pay(b.next!.occurrenceId)).status).toBe(200);
    expect((await pay(b.next!.occurrenceId)).status).toBe(409);
    await call("PATCH", `/bills/${b.id}`, bill({ dueDay: 25 }));
    await cron(at("2027-01-11T00:00"));
    expect(await dates()).toEqual(["2027-01-20 paid", "2027-02-25 open"]);
    await cron(at("2027-02-01T00:00"));
    expect(await dates()).toEqual(["2027-01-20 paid", "2027-02-25 open", "2027-03-25 open"]);
    expect((await call<TransactionPage>("GET", "/transactions?date=2027-01-10&q=" + encodeURIComponent("เน็ต"))).body.items).toMatchObject([{ amountSatang: 61000, fromBill: true }]);
  });

  it("ผ่อนเริ่มงวดกลาง แก้จำนวนงวดได้ และจบเมื่อครบ", async () => {
    await call("POST", "/bills", bill({ installments: { next: 4, total: 5 } }));
    let [b] = (await list()) as [BillDto];
    expect(b.installments).toEqual({ next: 4, total: 5 });
    await cron(at("2027-02-01T00:00"));
    expect(await dates()).toEqual(["2027-01-20 open", "2027-02-20 open"]);

    await call("PATCH", `/bills/${b.id}`, bill({ installments: { next: 4, total: 4 } }));
    expect(await dates()).toEqual(["2027-01-20 open"]);
    await call("PATCH", `/bills/${b.id}`, bill({ dueDay: 25, installments: { next: 4, total: 5 } }));
    expect(await dates()).toEqual(["2027-01-25 open", "2027-02-25 open"]);

    [b] = (await list()) as [BillDto];
    expect((await pay(b.next!.occurrenceId)).body).toEqual({ finished: null });
    [b] = (await list()) as [BillDto];
    expect(b.installments).toEqual({ next: 5, total: 5 });
    expect((await pay(b.next!.occurrenceId)).body).toEqual({ finished: 5 });
    expect(await list()).toEqual([]);
    await cron(at("2027-03-01T00:00"));
    expect(await dates()).toHaveLength(2);
    expect((await call<TransactionPage>("GET", `/transactions?q=${encodeURIComponent("งวด")}`)).body.items.map((t) => t.note).sort()).toEqual(["ค่าเน็ต งวด 4/5", "ค่าเน็ต งวด 5/5"]);
  });

  it("จ่ายล่วงหน้าหมดแต่ยังไม่ครบงวด บิลต้องไม่หาย", async () => {
    await call("POST", "/bills", bill({ installments: { next: 1, total: 4 } }));
    for (let i = 0; i < 2; i++) await pay(((await list()) as [BillDto])[0].next!.occurrenceId);
    expect(await list()).toMatchObject([{ next: null, installments: { next: 3, total: 4 } }]);
    await cron(at("2027-02-01T00:00"));
    expect((await list())[0]).toMatchObject({ next: { dueDate: "2027-03-20" }, installments: { next: 3, total: 4 } });
  });

  it("งวดค้างของเดือนก่อนยังอยู่เมื่อเลื่อนวัน", async () => {
    await call("POST", "/bills", bill());
    goto("2027-02-22T12:00");
    const session = await createSession(await userId("Ume"), "test-secret", Date.now());
    await cron(at("2027-02-22T00:00"));
    const [b] = (await list(session)) as [BillDto];
    expect(b.overdue).toBe(2);
    await call("PATCH", `/bills/${b.id}`, bill({ dueDay: 5 }), session);
    expect(await dates()).toEqual(["2027-01-20 open", "2027-02-05 open", "2027-03-05 open"]);
  });

  it("บิลครั้งเดียว: เลื่อนวันได้ ย้อนไปอดีตไม่ได้ จ่ายแล้วหายจากรายการ", async () => {
    const once = (dueDate: string) => bill({ repeat: "once", dueDate });
    expect((await call("POST", "/bills", once("2027-01-09"))).status).toBe(400);
    await call("POST", "/bills", once("2027-01-15"));
    const [b] = (await list()) as [BillDto];
    expect((await call("PATCH", `/bills/${b.id}`, once("2027-01-01"))).status).toBe(400);
    expect((await call("PATCH", `/bills/${b.id}`, bill())).status).toBe(400);
    await call("PATCH", `/bills/${b.id}`, once("2027-01-18"));
    expect(await dates()).toEqual(["2027-01-18 open"]);
    await pay(b.next!.occurrenceId);
    expect(await list()).toEqual([]);
  });

  it("ผู้ใช้อื่นดู แก้ จ่าย หรือลบไม่ได้ และตรวจข้อมูลผิด", async () => {
    await call("POST", "/bills", bill());
    const [b] = (await list()) as [BillDto];
    expect(await list(otherToken)).toEqual([]);
    expect((await call("PATCH", `/bills/${b.id}`, bill(), otherToken)).status).toBe(404);
    expect((await call("DELETE", `/bills/${b.id}`, undefined, otherToken)).status).toBe(404);
    expect((await pay(b.next!.occurrenceId, otherToken)).status).toBe(404);
    for (const bad of [{ name: "" }, { amountSatang: 0 }, { dueDay: 32 }, { repeat: "x" }, { repeat: "once", dueDate: "2027-02-30" }, { installments: { next: 6, total: 5 } }, { installments: { next: 1 } }, { categoryId: "inc-salary" }]) {
      expect((await call("POST", "/bills", bill({ name: "ใหม่", ...bad }))).status).toBe(400);
    }
    expect((await call("DELETE", `/bills/${b.id}`)).status).toBe(204);
    expect(await dates()).toEqual([]);
  });
});

it("สรุปเดือนก่อนในแชต", async () => {
  const line = mockLine();
  await post([me.say("สรุปเดือนก่อน", at("2027-01-12T12:00"))]);
  expect((line.replies[0]![0] as any).altText).toBe("สรุป ธ.ค. 2569: รับ 0 จ่าย 50 คงเหลือ -50 บาท");
});

describe("เลิกทำ, จำหมวด, CSV และบัญชี", () => {
  it("ลบแล้วเลิกทำได้ รวมถึงรายจ่ายจากบิล", async () => {
    await post([me.say("เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 15", at("2027-01-12T12:00")), me.say("จ่าย ค่าเน็ต", at("2027-01-12T12:01"))]);
    const list = async () => (await call<TransactionPage>("GET", "/transactions?date=2027-01-12")).body.items;
    const [tx] = await list();
    const deleted = await call("DELETE", `/transactions/${tx!.id}`);
    expect(await list()).toEqual([]);
    expect((await call("POST", "/transactions/restore", deleted.body, otherToken)).status).not.toBe(204);
    expect((await call("POST", "/transactions/restore", deleted.body)).status).toBe(204);
    expect(await list()).toEqual([tx]);
    expect((await call("POST", "/transactions/restore", deleted.body)).status).toBe(409);
    expect((await call("DELETE", `/transactions/${tx!.id}`, undefined, otherToken)).status).toBe(404);
    for (const bad of [{ id: "x" }, { createdAt: "x" }, { billOccurrenceId: 5 }, { amountSatang: 0 }]) {
      expect((await call("POST", "/transactions/restore", { ...deleted.body, ...bad })).status).toBe(400);
    }
  });

  it("แก้หมวดแล้วครั้งหน้าลงหมวดเดิม", async () => {
    const [tx] = (await january()).body.items;
    await call("PATCH", `/transactions/${tx!.id}`, input({ note: "Latte", categoryId: await cat("exp-fun") }));
    await post([me.say("latte 90", at("2027-01-20T12:00"))]);
    expect((await call<TransactionPage>("GET", "/transactions?date=2027-01-20")).body.items[0]!.category).toBe("บันเทิง");
    expect((await call<CategoryDto[]>("GET", "/categories")).body.find((c) => c.name === "บันเทิง")!.learned).toEqual(["latte"]);
  });

  it("CSV ใช้ลิงก์อายุสั้น มีเฉพาะของตัวเอง และกันสูตร", async () => {
    await call("POST", "/transactions", input({ note: "=1+1", amountSatang: 1250 }));
    const { url } = (await call("POST", "/export-link")).body;
    const get = async (href: string) => {
      const res = await worker.fetch(new Request(href), bindings, {} as ExecutionContext);
      return { status: res.status, text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(await res.arrayBuffer()) };
    };
    const { text } = await get(url);
    expect(text.startsWith("\uFEFFวันที่,ประเภท")).toBe(true);
    expect(text).toContain(`2027-01-05,รายจ่าย,"","'=1+1",-12.50`);
    expect(text).toContain('รายรับ,"เงินเดือน","เงินเดือน",30000.00');
    expect(text).not.toContain("ชานม");
    // token คนละวัตถุประสงค์ใช้แทนกันไม่ได้
    const exportToken = new URL(url).searchParams.get("token")!;
    expect((await call("GET", "/transactions", undefined, exportToken)).status).toBe(401);
    expect((await get(`https://bot.test/api/export.csv?token=${token}`)).status).toBe(401);
  });

  it("ตั้งค่าเตือน และลบบัญชีต้องพิมพ์ยืนยัน", async () => {
    expect((await call("PATCH", "/me", { remindTime: "25:00", remindDaily: true })).status).toBe(400);
    await call("PATCH", "/me", { remindTime: "20:15", remindDaily: true });
    expect((await call("GET", "/me")).body).toEqual({ remindTime: "20:15", remindDaily: true });
    expect((await call("DELETE", "/me", {})).status).toBe(400);
    expect((await call("DELETE", "/me", { confirm: "ลบบัญชี" })).status).toBe(204);
    expect((await env.DB.prepare("SELECT line_user_id FROM users").all()).results).toEqual([{ line_user_id: "Uother" }]);
  });
});

describe("วางแผนในหน้าเว็บ", () => {
  const plan = async (auth = token) => (await call<PlanDto>("GET", "/plan", undefined, auth)).body;
  const future = `${new Date().getFullYear() + 1}-06-15`;

  it("งบ", async () => {
    const food = await cat("exp-food");
    expect((await call("PUT", `/budgets/${food}`, { amountSatang: 500000 })).status).toBe(204);
    expect((await plan()).budgets).toMatchObject([{ category: "อาหาร", limit: 500000 }]);
    expect((await call("PUT", `/budgets/${await cat("inc-salary")}`, { amountSatang: 1 })).status).toBe(400);
    expect((await call("PUT", `/budgets/${food}`, { amountSatang: 1 }, otherToken)).status).toBe(400);
    await call("DELETE", `/budgets/${food}`);
    expect((await plan()).budgets).toEqual([]);
  });

  it("เป้าออม", async () => {
    const goal = (extra = {}) => ({ name: "ญี่ปุ่น", amountSatang: 2000000, dueDate: future, ...extra });
    expect((await call("POST", "/goals", goal())).status).toBe(201);
    expect((await call("POST", "/goals", goal())).status).toBe(409);
    expect((await call("POST", "/goals", goal({ name: "x", dueDate: "2020-01-01" }))).status).toBe(400);
    const id = (await plan()).goals[0]!.id;
    const move = (body: object, auth = token) => call("POST", `/goals/${id}/entries`, body, auth);
    await move({ amountSatang: 50000 });
    expect((await move({ amountSatang: 50001, withdraw: true })).status).toBe(400);
    await move({ amountSatang: 20000, withdraw: true });
    expect((await move({ amountSatang: 1 }, otherToken)).status).toBe(404);
    expect((await call("PATCH", `/goals/${id}`, goal({ name: "โอซาก้า", dueDate: null }))).status).toBe(204);
    expect((await plan()).goals).toMatchObject([{ name: "โอซาก้า", saved: 30000, dueDate: null }]);
    await call("DELETE", `/goals/${id}`, undefined, otherToken);
    expect((await plan()).goals).toHaveLength(1);
    await call("DELETE", `/goals/${id}`);
    expect((await plan()).goals).toHaveLength(0);
  });

  it("ยืมเงิน", async () => {
    const loan = { person: "บอย", direction: "lent", amountSatang: 50000, remindOn: future };
    expect((await call("POST", "/loans", loan)).status).toBe(201);
    expect((await call("POST", "/loans", { ...loan, direction: "borrowed" })).status).toBe(409);
    const id = (await plan()).loans[0]!.id;
    expect((await call("POST", `/loans/${id}/repay`, { amountSatang: 50001 })).status).toBe(400);
    expect((await call("POST", `/loans/${id}/repay`, { amountSatang: 1 }, otherToken)).status).toBe(404);
    await call("POST", `/loans/${id}/repay`, { amountSatang: 20000 });
    await call("PATCH", `/loans/${id}`, { remindOn: null });
    expect((await plan()).loans).toMatchObject([{ person: "บอย", remaining: 30000, remindOn: null }]);
    expect((await plan(otherToken)).loans).toEqual([]);
  });

  it("รายรับประจำ", async () => {
    const income = { name: "เงินเดือน", amountSatang: 3000000, dueDay: 25, categoryId: await cat("inc-salary") };
    expect((await call("POST", "/incomes", income)).status).toBe(201);
    expect((await call("POST", "/incomes", { ...income, name: "x", categoryId: await cat("exp-food") })).status).toBe(400);
    const id = (await plan()).incomes[0]!.id;
    expect((await call("PATCH", `/incomes/${id}`, { ...income, dueDay: 31 }, otherToken)).status).toBe(400);
    expect((await call("PATCH", `/incomes/${id}`, { ...income, dueDay: 31, amountSatang: 3100000 })).status).toBe(204);
    expect((await plan()).incomes).toMatchObject([{ dueDay: 31, amount: 3100000 }]);
  });
});
