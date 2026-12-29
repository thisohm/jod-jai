import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../src/worker/index";
import type { LineEvent } from "../src/worker/line";

const NOON = Date.parse("2027-01-15T12:00:00+07:00");
let replies: any[] = [];
let userId = "";
let clock = NOON;

beforeEach(() => {
  replies = [];
  userId = `U${crypto.randomUUID()}`; // ผู้ใช้ใหม่ทุก test เพราะ D1 ใช้ร่วมกันทั้งไฟล์
  clock = NOON;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    replies.push(JSON.parse(String(init?.body)).messages[0]);
    return new Response("{}");
  });
});
afterEach(() => vi.restoreAllMocks());

async function sign(body: string) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode("test-secret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return btoa(String.fromCharCode(...new Uint8Array(mac)));
}

async function post(events: LineEvent[], signature?: string, bindings: Env = env as Env) {
  const body = JSON.stringify({ destination: "x", events });
  const ctx = createExecutionContext();
  const res = await app.fetch(
    new Request("https://bot.test/webhook", {
      method: "POST",
      body,
      headers: { "x-line-signature": signature ?? (await sign(body)) },
    }),
    bindings,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

const event = (extra: Partial<LineEvent>): LineEvent => ({
  type: "message",
  mode: "active",
  timestamp: clock++,
  webhookEventId: crypto.randomUUID(),
  replyToken: "r",
  source: { type: "user", userId },
  ...extra,
});
const say = (text: string, extra: Partial<LineEvent> = {}) => event({ message: { type: "text", text }, ...extra });

async function rows(user = userId) {
  const { results } = await env.DB.prepare(
    `SELECT t.id, t.type, t.amount_satang, t.note, t.occurred_on, c.name AS category
     FROM transactions t JOIN users u ON u.id = t.user_id LEFT JOIN categories c ON c.id = t.category_id
     WHERE u.line_user_id = ? ORDER BY t.created_at`,
  ).bind(user).all<any>();
  return results;
}

describe("webhook", () => {
  it("ปฏิเสธลายเซ็นผิดและไม่เขียนข้อมูล", async () => {
    expect((await post([say("กาแฟ 65")], btoa("wrong"))).status).toBe(401);
    expect((await post([say("กาแฟ 65")], "%%%")).status).toBe(401);
    expect(await rows()).toHaveLength(0);
  });

  it("ตอบ 200 เมื่อกดปุ่ม Verify (events ว่าง)", async () => {
    expect((await post([])).status).toBe(200);
  });

  it("จดตามตัวอย่างใน spec พร้อมหมวดและวันที่", async () => {
    await post([say("กาแฟ 65"), say("+30000 เงินเดือน"), say("ค่าไฟ 1,200.50 เมื่อวาน")]);
    expect(await rows()).toMatchObject([
      { type: "expense", amount_satang: 6500, note: "กาแฟ", category: "อาหาร", occurred_on: "2027-01-15" },
      { type: "income", amount_satang: 3000000, category: "เงินเดือน" },
      { type: "expense", amount_satang: 120050, category: "บ้านและบิล", occurred_on: "2027-01-14" },
    ]);
    expect(replies).toHaveLength(3);
  });

  it("event เดิมส่งซ้ำมีรายการเดียว", async () => {
    const e = say("กาแฟ 65");
    await post([e]);
    await post([e]);
    expect(await rows()).toHaveLength(1);
  });

  it("ใช้วันที่ตามเวลาไทย", async () => {
    await post([say("ข้าว 50", { timestamp: Date.parse("2027-01-31T18:00:00Z") })]);
    expect((await rows())[0].occurred_on).toBe("2027-02-01");
  });

  it("สรุปเดือนและวัน", async () => {
    await post([say("+1000 ขายของ"), say("กาแฟ 65"), say("ข้าว 50.25 เมื่อวาน"), say("สรุป"), say("สรุปวันนี้")]);
    expect(replies[3].altText).toBe("สรุป ม.ค. 2570: รับ 1,000 จ่าย 115.25 คงเหลือ 884.75 บาท");
    expect(JSON.stringify(replies[3])).toContain("อาหาร");
    expect(replies[4].altText).toContain("จ่าย 65 คงเหลือ 935 บาท");
  });

  it("ลบล่าสุดส่งซ้ำแล้วลบแค่รายการเดียว", async () => {
    await post([say("กาแฟ 65"), say("ข้าว 50")]);
    const e = say("ลบล่าสุด");
    await post([e]);
    await post([e]);
    expect((await rows()).map((r) => r.note)).toEqual(["กาแฟ"]);
  });

  it("ปุ่มลบใช้ได้เฉพาะเจ้าของรายการ", async () => {
    await post([say("กาแฟ 65")]);
    const data = replies[0].contents.footer.contents[0].action.data;
    await post([event({ type: "postback", postback: { data }, source: { type: "user", userId: "Uother" } })]);
    expect(await rows()).toHaveLength(1);
    await post([event({ type: "postback", postback: { data } })]);
    expect(await rows()).toHaveLength(0);
  });

  it("ไม่ตอบในกลุ่ม", async () => {
    await post([say("กาแฟ 65", { source: { type: "group", userId } })]);
    expect(replies).toHaveLength(0);
  });

  it("เตือนเมื่อจดเงินเดือนโดยลืมใส่ +", async () => {
    await post([say("เงินเดือน 30000")]);
    expect(JSON.stringify(replies[0])).toContain("ใส่ + นำหน้า");
  });

  it("ฐานข้อมูลล่มตอบ 500 เพื่อให้ LINE ส่งซ้ำ", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { ...env, DB: { prepare: () => { throw new Error("down"); } } } as unknown as Env;
    expect((await post([say("กาแฟ 65")], undefined, broken)).status).toBe(500);
  });
});
