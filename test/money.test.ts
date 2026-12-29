import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { at, chatAs, cron, mockLine, post } from "./helpers";

let line: ReturnType<typeof mockLine>;
const me = chatAs("Ume");
const other = chatAs("Uother");

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM users").run();
  line = mockLine();
});
afterEach(() => vi.restoreAllMocks());

const all = async (sql: string) => (await env.DB.prepare(sql).all<any>()).results;
const transactions = () => all("SELECT type, note, amount_satang, occurred_on FROM transactions ORDER BY occurred_on, webhook_event_id");
const lastReply = () => JSON.stringify(line.replies.at(-1));
const findData = (action: string) => new RegExp(`action=${action}&id=[^"]+`).exec(lastReply())![0];
const say = async (...messages: [string, string][]) => {
  for (const [text, time] of messages) await post([me.say(text, at(time))]);
};

describe("ใช้ได้วันละเท่าไร", () => {
  it("หักรายจ่าย บิล ออม และเงินให้ยืม แล้วหารด้วยวันที่เหลือ", async () => {
    await say(["กาแฟ 100", "2027-01-22T09:00"]);
    expect(lastReply()).not.toContain("ใช้ได้วันละ");
    await say(
      ["+10000 เงินเดือน", "2027-01-22T09:01"],
      ["เพิ่มบิล ค่าเน็ต 600 ทุกวันที่ 25", "2027-01-22T09:02"],
      ["เพิ่มบิล ค่าไฟ ทุกวันที่ 28", "2027-01-22T09:03"],
      ["เป้า รถ 50000", "2027-01-22T09:04"],
      ["ออม 1000", "2027-01-22T09:05"],
      ["บอยยืม 500", "2027-01-22T09:06"],
      ["ยืมแม่ 200", "2027-01-22T09:07"],
      ["ข้าว 50", "2027-01-22T09:08"],
    );
    // 10000 - 150 - 600 - 1000 - 500 + 200 = 7950 หาร 10 วัน
    expect(lastReply()).toContain("ใช้ได้วันละ 795 บาท จนถึงสิ้นเดือน");
    await say(["เหลือ", "2027-01-22T09:09"]);
    expect(lastReply()).toContain("7,950");
    expect(lastReply()).toContain("ยอดไม่คงที่ 1 บิล");
  });

  it("เงินไม่พอบอกว่าขาดเท่าไร และจดย้อนเดือนไม่แสดง", async () => {
    await say(["+100 ขายของ", "2027-01-22T09:00"], ["ข้าว 150", "2027-01-22T09:01"]);
    expect(lastReply()).toContain("เดือนนี้ขาดอีก 50 บาท");
    await say(["+100 ขายของ", "2027-02-01T09:00"], ["ข้าว 10 เมื่อวาน", "2027-02-01T09:01"]);
    expect(lastReply()).not.toContain("ใช้ได้วันละ");
  });
});

describe("จดหลายรายการ", () => {
  it("event ซ้ำไม่จดเพิ่ม และลบทั้งชุดได้เฉพาะเจ้าของ", async () => {
    const event = me.say("กาแฟ 65, ข้าว 50\nBTS 44", at("2027-01-10T09:00"));
    await post([event]);
    await post([event]);
    expect((await transactions()).map((t) => t.note)).toEqual(["กาแฟ", "ข้าว", "BTS"]);
    expect(lastReply()).toContain("จดแล้ว 3 รายการ");
    const data = findData("delete-batch");
    await say(["น้ำ 10", "2027-01-10T09:01"]);
    await post([other.press(data, at("2027-01-10T09:02"))]);
    expect(await transactions()).toHaveLength(4);
    await post([me.press(data, at("2027-01-10T09:03"))]);
    expect((await transactions()).map((t) => t.note)).toEqual(["น้ำ"]);
  });

  it("มีบรรทัดที่อ่านไม่ได้หรือเป็นการจ่ายบิล ไม่จดเลยสักรายการ", async () => {
    await say(["กาแฟ 65\nสวัสดี", "2027-01-10T09:00"]);
    expect(lastReply()).toContain("อ่านส่วนนี้ไม่ได้: สวัสดี");
    await say(["เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 15", "2027-01-10T09:01"], ["กาแฟ 65\nจ่าย ค่าเน็ต 599", "2027-01-10T09:02"]);
    expect(lastReply()).toContain("พิมพ์แยก");
    expect(await transactions()).toHaveLength(0);
  });

  it("ปุ่มจดซ้ำขึ้นเมื่อจดเหมือนกัน 2 ครั้ง", async () => {
    await say(["กาแฟ 65", "2027-01-10T09:00"], ["ข้าว 50", "2027-01-10T09:01"]);
    expect(line.replies.at(-1)!.at(-1).quickReply).toBeUndefined();
    await say(["กาแฟ 65", "2027-01-11T09:00"]);
    expect(line.replies.at(-1)!.at(-1).quickReply.items.map((i: any) => i.action.text)).toEqual(["กาแฟ 65"]);
  });
});

describe("รายรับประจำ", () => {
  it("ลงเดือนละครั้ง แจ้งพร้อมคำตอบถัดไป ลบแล้วไม่ลงใหม่ในเดือนเดิม", async () => {
    await say(["รายรับประจำ เงินเดือน 30000 ทุกสิ้นเดือน", "2027-01-31T09:00"]);
    await cron(at("2027-02-27T09:00"));
    expect(await transactions()).toHaveLength(0);
    await cron(at("2027-02-28T09:00"));
    await cron(at("2027-02-28T09:15"));
    expect(await transactions()).toEqual([{ type: "income", note: "เงินเดือน", amount_satang: 3000000, occurred_on: "2027-02-28" }]);
    expect(line.pushes).toHaveLength(0);
    await say(["ลบล่าสุด", "2027-02-28T10:00"]);
    expect(lastReply()).toContain("ลงรายรับประจำให้แล้ว: เงินเดือน 30,000");
    await cron(at("2027-02-28T10:15"));
    expect(await transactions()).toHaveLength(0);
    await say(["บิล", "2027-02-28T10:20"]);
    expect(lastReply()).not.toContain("ลงรายรับประจำให้แล้ว");
    await cron(at("2027-03-31T09:00"));
    expect(await transactions()).toHaveLength(1);
  });

  it("วันที่ผ่านไปแล้วเริ่มเดือนหน้า และข้ามเดือนที่จดเอง", async () => {
    await say(["รายรับประจำ เงินเดือน 30000 ทุกวันที่ 5", "2027-01-10T09:00"]);
    expect(lastReply()).toContain("5 ก.พ.");
    await cron(at("2027-01-31T09:00"));
    expect(await transactions()).toHaveLength(0);
    await say(["+31000 เงินเดือน", "2027-02-04T09:00"]);
    await cron(at("2027-02-05T09:00"));
    expect(await transactions()).toHaveLength(1);
    await say(["ลบรายรับประจำ เงินเดือน", "2027-02-06T09:00"]);
    await cron(at("2027-03-05T09:00"));
    expect(await transactions()).toHaveLength(1);
  });
});

describe("เทียบเดือน", () => {
  it("แนบครั้งเดียวกับข้อความแรกของเดือน", async () => {
    await say(["ข้าว 100", "2027-01-10T09:00"], ["ข้าว 300", "2027-02-10T09:00"]);
    expect(line.replies.at(-1)).toHaveLength(2);
    await say(["ข้าว 50", "2027-03-01T09:00"]);
    expect(line.replies.at(-1)).toHaveLength(2);
    expect(lastReply()).toContain("จ่ายเพิ่ม 200 บาท");
    await say(["ข้าว 50", "2027-03-01T09:01"]);
    expect(line.replies.at(-1)).toHaveLength(1);
    await say(["เทียบเดือน", "2027-03-01T09:02"]);
    expect(lastReply()).toContain("จ่ายเพิ่ม 200 บาท");
  });
});

describe("เป้าออม", () => {
  it("ออม ถอน และไม่นับซ้ำ", async () => {
    await say(["เป้า ญี่ปุ่น 20000 6 เดือน", "2027-01-10T09:00"]);
    expect(lastReply()).toContain("เก็บเดือนละ 3,334 บาท");
    const saving = me.say("ออม ญี่ปุ่น 5000", at("2027-01-10T09:01"));
    await post([saving]);
    await post([saving]);
    expect(lastReply()).toContain("25%");
    await say(["ถอนออม ญี่ปุ่น 6000", "2027-01-10T09:02"]);
    expect(lastReply()).toContain("ถอนไม่ได้");
    const withdraw = me.say("ถอนออม ญี่ปุ่น 5000", at("2027-01-10T09:03"));
    await post([withdraw]);
    await post([withdraw]);
    expect(lastReply()).toContain("ถอนแล้ว 5,000");
    expect(await transactions()).toHaveLength(0);
    await post([other.say("เป้า", at("2027-01-10T09:04"))]);
    expect(lastReply()).toContain("ยังไม่มีเป้า");
  });

  it("หลายเป้าต้องระบุชื่อ", async () => {
    await say(["เป้า ก 100", "2027-01-10T09:00"], ["เป้า ข 100", "2027-01-10T09:01"], ["ออม 50", "2027-01-10T09:02"]);
    expect(lastReply()).toContain("มีหลายเป้า");
    expect(await all("SELECT * FROM goal_entries")).toHaveLength(0);
  });
});

describe("ยืมเงิน", () => {
  it("ยืม คืนบางส่วน คืนครบ และไม่นับซ้ำ", async () => {
    await say(["บอยยืม 500", "2027-01-10T09:00"], ["ให้ยืม บอย 300", "2027-01-10T09:01"]);
    const repay = me.say("บอยคืน 200", at("2027-01-10T09:02"));
    await post([repay]);
    await post([repay]);
    expect(lastReply()).toContain("600");
    await say(["บอยคืน 700", "2027-01-10T09:03"]);
    expect(lastReply()).toContain("เหลือ 600 บาท");
    await say(["ยืม", "2027-01-10T09:04"]);
    const data = findData("repay");
    await post([other.press(data, at("2027-01-10T09:05"))]);
    expect(lastReply()).toContain("เคลียร์ไปแล้ว");
    await post([me.press(data, at("2027-01-10T09:06"))]);
    expect(lastReply()).toContain("ครบแล้ว");
    await say(["ยืม", "2027-01-10T09:07"]);
    expect(lastReply()).toContain("ไม่มียอดค้าง");
    expect(await transactions()).toHaveLength(0);
  });

  it("คืน ที่ไม่ใช่เงินยืมจดเป็นรายการปกติ", async () => {
    await say(["คืนของ 200", "2027-01-10T09:00"]);
    expect((await transactions()).map((t) => t.note)).toEqual(["คืนของ"]);
  });

  it("เตือนในวันที่ตั้งไว้ รวมกับบิลเป็น push เดียว และไม่เตือนถ้าคืนแล้ว", async () => {
    await say(
      ["บอยยืม 500 15/1", "2027-01-10T09:00"],
      ["นัทยืม 100 16/1", "2027-01-10T09:01"],
      ["เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 15", "2027-01-10T09:02"],
      ["จ่าย ค่าเน็ต", "2027-01-12T09:00"],
      ["นัทคืน", "2027-01-12T09:01"],
    );
    await cron(at("2027-01-14T08:00"));
    expect(line.pushes).toHaveLength(0);
    await cron(at("2027-01-15T08:00"));
    await cron(at("2027-01-15T08:15"));
    await cron(at("2027-01-16T08:00"));
    expect(line.pushes).toHaveLength(1);
    expect(JSON.stringify(line.pushes[0]!.message)).toContain("บอย");
  });
});

describe("หมวดในแชต", () => {
  it("เพิ่ม เปลี่ยนชื่อ ลบ และใช้ชื่อบางส่วนกับงบ", async () => {
    await say(["เพิ่มหมวด สัตว์เลี้ยง", "2027-01-10T09:00"], ["เพิ่มหมวด สัตว์เลี้ยง", "2027-01-10T09:01"]);
    expect(lastReply()).toContain("อยู่แล้ว");
    await say(["เปลี่ยนหมวด สัตว์เลี้ยง เป็น แมว", "2027-01-10T09:02"], ["ค่าแมว 100", "2027-01-10T09:03"], ["งบ รถ 2000", "2027-01-10T09:04"]);
    expect(lastReply()).toContain("เดินทาง/รถ");
    await say(["ลบหมวด แมว", "2027-01-10T09:05"]);
    const category = async () =>
      (await all("SELECT c.name FROM transactions t JOIN categories c ON c.id = t.category_id")).map((r) => r.name);
    expect(await category()).toEqual(["แมว"]);
    const data = findData("delete-category");
    await post([other.press(data, at("2027-01-10T09:06"))]);
    expect(await category()).toEqual(["แมว"]);
    await post([me.press(data, at("2027-01-10T09:07"))]);
    expect(await category()).toEqual(["อื่นๆ"]);
    await say(["ลบหมวด อื่นๆ", "2027-01-10T09:08"]);
    expect(lastReply()).toContain("ลบหมวด อื่นๆ ไม่ได้");
  });
});
