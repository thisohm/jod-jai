import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseReading, toGregorianYear } from "../src/worker/slip";
import { at, chatAs, cron, mockLine, post } from "./helpers";

let line: ReturnType<typeof mockLine>;
const me = chatAs("Ume");
const other = chatAs("Uother");
const answer = { is_payment: true, amount: "1,250.50", day: "9", month: "1", year: "2570", payee: "ร้านกาแฟดี", memo: "", ref: "0123 ABC" };
const ai = (content: unknown) => ({ AI: { run: vi.fn(async (..._: any[]) => ({ choices: [{ message: { content } }] })) }, SLIP_MODEL: "m" });

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM users").run();
  line = mockLine();
});
afterEach(() => vi.restoreAllMocks());

const all = async (sql: string) => (await env.DB.prepare(sql).all<any>()).results;
const lastReply = () => JSON.stringify(line.replies.at(-1));
const action = (name: string) => new RegExp(`action=${name}[^"]*`).exec(lastReply())![0];

describe("แปลงผลอ่านสลิป", () => {
  it.each([["2570", 2027], ["70", 2027], ["2027", 2027], ["27", 2027], ["x", null], ["207", null]])("ปี %s", (raw, year) => {
    expect(toGregorianYear(raw)).toBe(year);
  });

  it("รับ JSON ที่มีข้อความครอบ", () => {
    expect(parseReading(`\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``, "2027-01-10")).toEqual({
      amountSatang: 125050, occurredOn: "2027-01-09", note: "ร้านกาแฟดี", ref: "0123ABC",
    });
  });

  it.each([
    ["ไม่ใช่สลิป", { ...answer, is_payment: false }], ["ยอดว่าง", { ...answer, amount: "" }], ["ยอดเป็นคำ", { ...answer, amount: "หนึ่งร้อย" }],
    ["ศูนย์", { ...answer, amount: "0.00" }], ["ไม่ใช่ JSON", "ไม่รู้"], ["ว่าง", null], ["array", []],
  ])("ไม่เดายอดเมื่อ%s", (_, raw) => {
    expect(parseReading(raw, "2027-01-10")).toBeNull();
  });

  it.each([{ year: "2571" }, { year: "2550" }, { day: "32" }, { month: "" }])("วันที่ผิดปกติไม่ใช้ %o", (extra) => {
    expect(parseReading({ ...answer, ...extra }, "2027-01-10")!.occurredOn).toBeNull();
  });
});

describe("ส่งสลิปในแชต", () => {
  it("ถามก่อนจด ส่งซ้ำหรือกดซ้ำไม่จดเพิ่ม และเตือนสลิปเดิม", async () => {
    const model = ai(JSON.stringify(answer));
    const event = me.image(at("2027-01-10T09:00"));
    await post([event], model);
    expect(lastReply()).toContain("1,250.50 บาท");
    expect(await all("SELECT * FROM transactions")).toHaveLength(0);
    const sent = model.AI.run.mock.calls[0]![1];
    expect(sent.messages[1].content[1].image_url.url).toMatch(/^data:image\/jpeg;base64,BwcH/);

    await post([event], model);
    expect(model.AI.run).toHaveBeenCalledTimes(1);

    const save = action("slip-save&type=expense");
    await post([other.press(save, at("2027-01-10T09:01"))]);
    expect(await all("SELECT * FROM transactions")).toHaveLength(0);
    await post([me.press(save, at("2027-01-10T09:02"))]);
    await post([me.press(save, at("2027-01-10T09:03"))]);
    const rows = await all("SELECT t.amount_satang, t.note, t.occurred_on, c.name FROM transactions t JOIN categories c ON c.id = t.category_id");
    expect(rows).toEqual([{ amount_satang: 125050, note: "ร้านกาแฟดี", occurred_on: "2027-01-09", name: "อาหาร" }]);

    await post([me.image(at("2027-01-10T09:04"))], model);
    expect(lastReply()).toContain("เคยจดไปแล้ว");
    await post([me.press(action("slip-skip"), at("2027-01-10T09:05"))]);
    expect(await all("SELECT * FROM slips")).toHaveLength(1);
  });

  it("อ่านไม่ได้ โควตาหมด โหลดรูปไม่ได้ และปิดไว้ ตอบให้พิมพ์เองโดยไม่จด", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await post([me.image(at("2027-01-10T09:00"))], ai({ ...answer, is_payment: false }));
    expect(lastReply()).toContain("อ่านยอดจากรูปนี้ไม่ได้");
    const fail = (message: string) => ({ AI: { run: async () => { throw new Error(message); } }, SLIP_MODEL: "m" });
    await post([me.image(at("2027-01-10T09:01"))], fail("4006: you have used up your daily free allocation of 10,000 neurons"));
    expect(lastReply()).toContain("โควตาอ่านสลิป");
    await post([me.image(at("2027-01-10T09:02"))], fail("boom"));
    expect(lastReply()).toContain("ตอนนี้อ่านรูปไม่ได้");
    line.image = null;
    await post([me.image(at("2027-01-10T09:03"))], ai(answer));
    expect(lastReply()).toContain("ตอนนี้อ่านรูปไม่ได้");
    await post([me.image(at("2027-01-10T09:04"))], { SLIP_MODEL: "" });
    expect(lastReply()).toContain("อ่านได้เฉพาะข้อความ ");
    expect(await all("SELECT * FROM slips")).toHaveLength(0);
  });

  it("cron ลบผลอ่านที่ไม่ได้จดหลัง 7 วัน", async () => {
    await post([me.image(at("2027-01-10T09:00"))], ai(answer));
    await cron(at("2027-01-16T09:00"));
    expect(await all("SELECT * FROM slips")).toHaveLength(1);
    await cron(at("2027-01-18T09:00"));
    expect(await all("SELECT * FROM slips")).toHaveLength(0);
  });
});

describe("หมวดและบัญชีในแชต", () => {
  it("เปลี่ยนหมวดจากการ์ดแล้วจำไว้ใช้ครั้งหน้า", async () => {
    await post([me.say("ชาไทย 45", at("2027-01-10T09:00"))]);
    await post([me.press(action("pick-category"), at("2027-01-10T09:01"))]);
    const food = /action=set-category[^"]*exp-food/.exec(lastReply())![0];
    await post([other.press(food, at("2027-01-10T09:02"))]);
    expect(lastReply()).toContain("ถูกลบไปแล้ว");
    await post([me.press(food, at("2027-01-10T09:02"))]);
    expect(lastReply()).toContain("ครั้งหน้า ชาไทย จะลงหมวด อาหาร");
    await post([me.say("ชาไทย 50", at("2027-01-11T09:00")), other.say("ชาไทย 50", at("2027-01-11T09:00"))]);
    const names = await all("SELECT c.name FROM transactions t JOIN categories c ON c.id = t.category_id ORDER BY t.user_id = (SELECT id FROM users WHERE line_user_id = 'Ume') DESC");
    expect(names.map((r) => r.name)).toEqual(["อาหาร", "อาหาร", "อื่นๆ"]);
  });

  it("ลบบัญชีแล้วไม่เหลือข้อมูล คนอื่นไม่กระทบ และปุ่มเก่าลบบัญชีใหม่ไม่ได้", async () => {
    await post([
      me.say("ข้าว 50", at("2027-01-10T09:00")), me.say("เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 15", at("2027-01-10T09:01")), me.say("จ่าย ค่าเน็ต", at("2027-01-10T09:02")),
      me.say("งบ อาหาร 500", at("2027-01-10T09:03")), me.say("เป้า รถ 500", at("2027-01-10T09:04")), me.say("ออม 5", at("2027-01-10T09:05")),
      me.say("บอยยืม 5", at("2027-01-10T09:06")), me.say("รายรับประจำ x 5 ทุกวันที่ 1", at("2027-01-10T09:07")), other.say("ข้าว 50", at("2027-01-10T09:08")),
    ]);
    await post([me.image(at("2027-01-10T09:09"))], ai(answer));
    await post([me.say("ลบบัญชี", at("2027-01-10T09:10"))]);
    const confirm = action("delete-account");
    await post([other.press(confirm, at("2027-01-10T09:11"))]);
    expect(await all("SELECT * FROM users")).toHaveLength(2);
    await post([me.press(confirm, at("2027-01-10T09:12"))]);
    expect(lastReply()).toContain("ลบบัญชีและข้อมูลทั้งหมดแล้ว");
    const tables = ["users", "transactions"];
    for (const t of tables) expect(await all(`SELECT * FROM ${t}`)).toHaveLength(1);
    for (const t of ["bills", "bill_occurrences", "budgets", "goals", "goal_entries", "loans", "loan_entries", "recurring_incomes", "slips", "learned_categories"]) {
      expect(await all(`SELECT * FROM ${t}`), t).toHaveLength(0);
    }
    await post([me.say("ข้าว 60", at("2027-01-10T09:13"))]);
    await post([me.press(confirm, at("2027-01-10T09:14"))]);
    expect(await all("SELECT * FROM users")).toHaveLength(2);
  });
});

describe("เลิกทำในแชต", () => {
  const notes = async () => (await all("SELECT note FROM transactions ORDER BY rowid")).map((r) => r.note).sort();

  it("ลบจากการ์ด ลบล่าสุด และลบทั้งชุด นำกลับมาได้ครั้งเดียวเฉพาะเจ้าของ", async () => {
    await post([me.say("กาแฟ 65", at("2027-01-10T09:00"))]);
    await post([me.press(action("delete&id"), at("2027-01-10T09:01"))]);
    expect(await notes()).toEqual([]);
    const undo = action("undo");
    await post([other.press(undo, at("2027-01-10T09:02"))]);
    expect(await notes()).toEqual([]);
    await post([me.press(undo, at("2027-01-10T09:03"))]);
    expect(lastReply()).toContain("นำรายการกลับมาแล้ว");
    await post([me.press(undo, at("2027-01-10T09:04"))]);
    expect(lastReply()).toContain("เลิกทำไปแล้ว");
    expect(await notes()).toEqual(["กาแฟ"]);

    await post([me.say("ข้าว 50, BTS 44", at("2027-01-10T09:05"))]);
    const batch = action("delete-batch");
    await post([me.press(batch, at("2027-01-10T09:06"))]);
    await post([me.press(action("undo"), at("2027-01-10T09:07"))]);
    expect(await notes()).toEqual(["BTS", "กาแฟ", "ข้าว"]);
    // ปุ่มลบทั้งชุดเดิมยังใช้ได้หลังนำกลับมา
    await post([me.press(batch, at("2027-01-10T09:08"))]);
    expect(await notes()).toEqual(["กาแฟ"]);
    await post([me.say("ลบล่าสุด", at("2027-01-10T09:09"))]);
    await post([me.press(action("undo"), at("2027-01-10T09:10"))]);
    expect(await notes()).toEqual(["กาแฟ"]);
  });

  it("รายจ่ายจากบิลกลับมาพร้อมปิดงวด หมวดที่ถูกลบไปลงอื่นๆ และหมดเวลาหลัง 1 วัน", async () => {
    await post([me.say("เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 15", at("2027-01-10T09:00")), me.say("จ่าย ค่าเน็ต", at("2027-01-10T09:01"))]);
    const paid = () => all("SELECT status FROM bill_occurrences WHERE due_date = '2027-01-15'");
    await post([me.say("ลบล่าสุด", at("2027-01-10T09:02"))]);
    expect(await paid()).toEqual([{ status: "open" }]);
    const undo = action("undo");
    await env.DB.prepare("DELETE FROM categories WHERE id LIKE '%:exp-home'").run();
    await post([me.press(undo, at("2027-01-10T09:03"))]);
    expect(await paid()).toEqual([{ status: "paid" }]);
    expect(lastReply()).toContain("อื่นๆ");

    await post([me.say("ลบล่าสุด", at("2027-01-10T09:04"))]);
    const late = action("undo");
    await cron(at("2027-01-11T09:15"));
    await post([me.press(late, at("2027-01-11T09:16"))]);
    expect(lastReply()).toContain("นานเกิน 1 วัน");
  });
});

describe("แก้สลิปก่อนจด", () => {
  it("เติมข้อความที่อ่านได้ ส่งแล้วลงวันตามสลิป และเตือนเมื่อยอดกับวันซ้ำ", async () => {
    await post([me.image(at("2027-01-10T09:00"))], ai(answer));
    const draft = /"fillInText":"([^"]+)"/.exec(lastReply())![1]!;
    expect(draft).toBe("ร้านกาแฟดี 1,250.50 วันที่ 9/1");
    await post([me.say(draft, at("2027-01-10T09:01"))]);
    expect(await all("SELECT note, amount_satang, occurred_on FROM transactions")).toEqual([{ note: "ร้านกาแฟดี", amount_satang: 125050, occurred_on: "2027-01-09" }]);
    await post([me.image(at("2027-01-10T09:02"))], ai({ ...answer, ref: "" }));
    expect(lastReply()).toContain("มีรายการยอดนี้แล้ว: ร้านกาแฟดี");
  });

  it("วันที่ไม่มีปีคือครั้งล่าสุดที่ผ่านมา และวันที่ไม่มีจริงไม่จด", async () => {
    await post([me.say("ข้าว 50 วันที่ 31/12", at("2027-01-10T09:00")), me.say("ข้าว 60 วันที่ 31/2", at("2027-01-10T09:01"))]);
    expect(lastReply()).toContain("ไม่มีวันที่นี้");
    expect(await all("SELECT occurred_on FROM transactions")).toEqual([{ occurred_on: "2026-12-31" }]);
  });
});
