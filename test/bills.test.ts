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
const occurrences = () =>
  all("SELECT o.id, b.name, o.due_date, o.status FROM bill_occurrences o JOIN bills b ON b.id = o.bill_id ORDER BY o.due_date, b.name");
const transactions = () => all("SELECT note, amount_satang, occurred_on, category_id FROM transactions ORDER BY created_at");
const lastReply = () => JSON.stringify(line.replies.at(-1));

describe("บิล", () => {
  it("เพิ่มบิลรายเดือนและครั้งเดียว", async () => {
    await post([
      me.say("เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 5", at("2027-01-10T12:00")),
      me.say("เพิ่มบิล ประกันรถ 8,000 15/3", at("2027-01-10T12:01")),
      me.say("เพิ่มบิล ค่าไฟ ทุกวันที่ 20", at("2027-01-10T12:02")),
      me.say("เพิ่มบิล ภาษี 500 5/1", at("2027-01-10T12:03")),
      me.say("เพิ่มบิล ของขวัญ 900 1/2/2570", at("2027-01-10T12:04")),
    ]);
    expect((await occurrences()).map((o) => [o.name, o.due_date])).toEqual([
      ["ค่าไฟ", "2027-01-20"],
      ["ของขวัญ", "2027-02-01"],
      ["ค่าเน็ต", "2027-02-05"],
      ["ค่าไฟ", "2027-02-20"],
      ["ประกันรถ", "2027-03-15"],
      ["ภาษี", "2028-01-05"],
    ]);
  });

  it("บิลวันที่ 31 ใช้วันสุดท้ายของเดือนที่สั้นกว่า", async () => {
    await post([me.say("เพิ่มบิล ค่าเช่า 6000 ทุกสิ้นเดือน", at("2027-01-31T12:00"))]);
    await cron(at("2027-02-01T00:00"));
    await cron(at("2027-03-01T00:00"));
    expect((await occurrences()).map((o) => o.due_date)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });

  it.each(["เพิ่มบิล ค่าเน็ต 599", "เพิ่มบิล ค่าเน็ต 599 31/2", "เพิ่มบิล x 1 1/1/2560", "เพิ่มบิล ค่าเน็ต 1.234 ทุกวันที่ 5", "เพิ่มบิล 599 ทุกวันที่ 5"])(
    "ไม่เพิ่ม %s",
    async (message) => {
      await post([me.say(message, at("2027-01-10T12:00"))]);
      expect(lastReply()).toContain("ยังไม่ได้");
      expect(await occurrences()).toHaveLength(0);
    },
  );

  it("บิล 5 งวด เตือน 5 เดือนแล้วหยุด พร้อมบอกเลขงวด", async () => {
    await post([me.say("เพิ่มบิล ผ่อนมือถือ 1500 ทุกวันที่ 5 5 งวด", at("2027-01-01T12:00"))]);
    expect(lastReply()).toContain("ผ่อนมือถือ งวด 1/5");
    const seen: string[] = [];
    for (let month = 1; month <= 8; month++) {
      const m = `2027-0${month}`;
      await cron(at(`${m}-01T00:00`));
      await cron(at(`${m}-05T08:00`));
      const text = JSON.stringify(line.pushes.at(-1)?.message ?? "");
      seen.push(line.pushes.length > seen.filter(Boolean).length ? (/งวด (\d\/\d)/.exec(text)?.[1] ?? "?") : "");
      if (seen.at(-1)) await post([me.say("จ่าย ผ่อนมือถือ", at(`${m}-05T09:00`))]);
    }
    expect(seen).toEqual(["1/5", "2/5", "3/5", "4/5", "5/5", "", "", ""]);
    expect(lastReply()).toContain("จ่ายครบ 5 งวดแล้ว");
    expect((await transactions()).map((t) => t.note)).toEqual(["1/5", "2/5", "3/5", "4/5", "5/5"].map((n) => `ผ่อนมือถือ งวด ${n}`));
  });

  it("ผ่อนไปแล้วบางงวด เริ่มที่งวดกลางได้", async () => {
    await post([me.say("เพิ่มบิล ผ่อนรถ 8,500 ทุกวันที่ 5 งวดที่ 48/60", at("2027-01-01T12:00"))]);
    expect(lastReply()).toContain("ผ่อนรถ งวด 48/60");
    for (const bad of ["เพิ่มบิล a 1 ทุกวันที่ 5 งวด 6/5", "เพิ่มบิล b 1 15/3 5 งวด", "เพิ่มบิล c 1 ทุกวันที่ 5 0 งวด"]) {
      await post([me.say(bad, at("2027-01-01T12:01"))]);
      expect(lastReply()).toContain("ยังไม่ได้เพิ่มบิล");
    }
  });

  it("ชื่อซ้ำไม่ได้ และผู้ใช้อื่นไม่เห็นบิลกัน", async () => {
    await post([
      me.say("เพิ่มบิล Netflix 419 ทุกวันที่ 5", at("2027-01-10T12:00")),
      me.say("เพิ่มบิล netflix 419 ทุกวันที่ 6", at("2027-01-10T12:01")),
    ]);
    expect(lastReply()).toContain("อยู่แล้ว");
    await post([other.say("บิล", at("2027-01-10T12:02"))]);
    expect(lastReply()).toContain("ไม่มีบิลค้าง");
    const [bill] = await occurrences();
    await post([
      other.press(`action=pay&id=${bill.id}`, at("2027-01-10T12:03")),
      other.say("ลบบิล Netflix", at("2027-01-10T12:04")),
      other.say("จ่าย Netflix", at("2027-01-10T12:05")),
    ]);
    expect(await transactions()).toHaveLength(0);
    expect(await occurrences()).toHaveLength(1);
  });

  it("กดจ่ายแล้วซ้ำลงรายจ่ายครั้งเดียว ลบรายจ่ายแล้วบิลกลับมาค้าง", async () => {
    await post([me.say("เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 15", at("2027-01-10T12:00"))]);
    const [bill] = await occurrences();
    await post([
      me.press(`action=pay&id=${bill.id}`, at("2027-01-12T12:00")),
      me.press(`action=pay&id=${bill.id}`, at("2027-01-12T12:01")),
    ]);
    expect(lastReply()).toContain("จ่ายไปแล้ว");
    expect(await transactions()).toEqual([
      { note: "ค่าเน็ต", amount_satang: 59900, occurred_on: "2027-01-12", category_id: expect.stringContaining(":exp-home") },
    ]);
    await post([me.say("ลบล่าสุด", at("2027-01-12T12:02"))]);
    expect((await occurrences())[0].status).toBe("open");
    await post([me.press(`action=pay&id=${bill.id}`, at("2027-01-12T12:03"))]);
    const data = (line.replies.at(-1)![0] as any).contents.footer.contents[0].action.data;
    await post([me.press(data, at("2027-01-12T12:04"))]);
    expect((await occurrences())[0].status).toBe("open");
    expect(await transactions()).toHaveLength(0);
  });

  it("พิมพ์จ่าย: event ซ้ำไม่ปิดงวดถัดไป และยอดไม่คงที่ต้องใส่ยอด", async () => {
    await post([me.say("เพิ่มบิล ค่าไฟ ทุกวันที่ 20", at("2027-01-10T12:00")), me.say("จ่าย ค่าไฟ", at("2027-01-12T12:00"))]);
    expect(lastReply()).toContain("จ่าย ค่าไฟ 1250");
    const pay = me.say("จ่ายค่าไฟ 1,250.50 เมื่อวาน", at("2027-01-12T12:01"));
    await post([pay]);
    await post([pay]);
    expect(await transactions()).toMatchObject([{ note: "ค่าไฟ", amount_satang: 125050, occurred_on: "2027-01-11" }]);
    expect((await occurrences()).map((o) => o.status)).toEqual(["paid", "open"]);
  });

  it("จ่าย ที่ไม่ใช่บิลจดเป็นรายจ่ายปกติ", async () => {
    await post([me.say("จ่ายตลาด 300", at("2027-01-10T12:00")), me.say("จ่าย ค่าอะไร", at("2027-01-10T12:01"))]);
    expect(await transactions()).toMatchObject([{ note: "จ่ายตลาด", amount_satang: 30000 }]);
    expect(lastReply()).toContain("ไม่พบบิล");
  });

  it("เตือนว่าบิลยังค้างเมื่อจดชื่อเดียวกันเอง", async () => {
    await post([me.say("เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 15", at("2027-01-10T12:00")), me.say("ค่าเน็ต 599", at("2027-01-12T12:00"))]);
    expect(lastReply()).toContain("ยังค้างอยู่");
  });

  it("ลบบิลแล้วรายจ่ายเดิมยังอยู่", async () => {
    await post([
      me.say("เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 15", at("2027-01-10T12:00")),
      me.say("จ่าย ค่าเน็ต", at("2027-01-12T12:00")),
      me.say("ลบบิล ค่าเน็ต", at("2027-01-12T12:01")),
    ]);
    expect(await occurrences()).toHaveLength(0);
    expect(await transactions()).toHaveLength(1);
  });
});

describe("งบ", () => {
  it("แสดงยอดงบทุกครั้งที่จด และเตือนเมื่อเกิน", async () => {
    await post([me.say("งบ อาหาร 1000", at("2027-01-10T12:00")), me.say("ข้าว 700", at("2027-01-10T12:01"))]);
    expect(lastReply()).toContain("เหลือ 300");
    expect(lastReply()).toContain("(70%)");
    await post([me.say("กาแฟ 100", at("2027-01-10T12:02"))]);
    expect(lastReply()).toContain("(80%)");
    await post([me.say("ชาบู 499", at("2027-01-10T12:03"))]);
    expect(lastReply()).toContain("เกิน 299");
    await post([me.say("งบ", at("2027-01-10T12:04"))]);
    expect(lastReply()).toContain("อาหาร เกิน 299");
    await post([me.say("งบ", at("2027-02-01T12:00"))]);
    expect(lastReply()).toContain("อาหาร เหลือ 1,000");
  });

  it("แก้ ลบ และหมวดที่ไม่มี", async () => {
    await post([me.say("งบ อาหาร 1000", at("2027-01-10T12:00")), me.say("งบ อาหาร 2000", at("2027-01-10T12:01"))]);
    expect(await all("SELECT amount_satang FROM budgets")).toEqual([{ amount_satang: 200000 }]);
    await post([me.say("งบ ไม่มีจริง 1000", at("2027-01-10T12:02"))]);
    expect(lastReply()).toContain("หมวดที่มี: อาหาร");
    await post([me.say("ลบงบ อาหาร", at("2027-01-10T12:03"))]);
    expect(await all("SELECT * FROM budgets")).toHaveLength(0);
  });
});

describe("การเตือน", () => {
  it("รวมหลายบิลเป็นข้อความเดียว ส่งวันละครั้ง ตามวันที่กำหนด", async () => {
    await post([
      me.say("เพิ่มบิล ค่าเน็ต 599 15/1", at("2027-01-05T12:00")),
      me.say("เพิ่มบิล ค่าน้ำ 200 15/1", at("2027-01-05T12:01")),
      me.say("เพิ่มบิล ค่าไฟ 900 15/1", at("2027-01-05T12:02")),
    ]);
    const days: string[] = [];
    for (let day = 10; day <= 18; day++) {
      const date = `2027-01-${day}`;
      for (const time of ["07:45", "08:00", "08:15", "20:00"]) await cron(at(`${date}T${time}`));
      if (line.pushes.length > days.length) days.push(date);
      expect(line.pushes.length).toBe(days.length);
    }
    expect(days).toEqual(["2027-01-12", "2027-01-15", "2027-01-16"]);
    const message = JSON.stringify(line.pushes[0]);
    for (const name of ["ค่าเน็ต", "ค่าน้ำ", "ค่าไฟ"]) expect(message).toContain(name);
    expect(line.pushes[0]!.to).toBe("Ume");
  });

  it("ไม่เตือนบิลที่จ่ายแล้ว, ผู้ที่บล็อก และวันที่เพิ่งเพิ่ม", async () => {
    await post([
      me.say("เพิ่มบิล ค่าเน็ต 599 15/1", at("2027-01-10T12:00")),
      me.say("จ่าย ค่าเน็ต", at("2027-01-11T12:00")),
      other.say("เพิ่มบิล ค่าเน็ต 599 15/1", at("2027-01-10T12:00")),
      { ...other.say("", at("2027-01-11T12:00")), type: "unfollow" },
    ]);
    const third = chatAs("Uthird");
    await post([third.say("เพิ่มบิล ค่าน้ำ 100 12/1", at("2027-01-12T07:00"))]);
    await cron(at("2027-01-12T08:00"));
    expect(line.pushes).toHaveLength(0);
  });

  it("เวลาเตือนของแต่ละคน", async () => {
    await post([
      me.say("เพิ่มบิล ค่าเน็ต 599 15/1", at("2027-01-10T12:00")),
      me.say("เวลาเตือน 20:30", at("2027-01-10T12:01")),
    ]);
    await cron(at("2027-01-12T20:15"));
    expect(line.pushes).toHaveLength(0);
    await cron(at("2027-01-12T20:30"));
    expect(line.pushes).toHaveLength(1);
  });

  it("เลือกเวลาเตือนจากปุ่ม", async () => {
    const press = me.press("action=remind-time", at("2027-01-10T12:00"));
    await post([{ ...press, postback: { data: "action=remind-time", params: { time: "21:15" } } }]);
    expect(lastReply()).toContain("21:15 น.");
    await post([me.press("action=type", at("2027-01-10T12:01"))]);
    expect(line.replies).toHaveLength(1);
  });

  it("LINE ล่มแล้วส่งใหม่ด้วย retry key เดิม และ 409 ถือว่าส่งแล้ว", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await post([me.say("เพิ่มบิล ค่าเน็ต 599 15/1", at("2027-01-10T12:00"))]);
    line.pushStatus = 500;
    await cron(at("2027-01-12T08:00"));
    line.pushStatus = 409;
    await cron(at("2027-01-12T08:15"));
    await cron(at("2027-01-12T08:30"));
    expect(line.pushes).toHaveLength(2);
    expect(line.pushes[0]!.retryKey).toBe(line.pushes[1]!.retryKey);
  });

  it("ถามโควตาไม่ได้ให้รอรอบถัดไป", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await post([me.say("เพิ่มบิล ค่าเน็ต 599 15/1", at("2027-01-10T12:00"))]);
    line.quotaStatus = 500;
    await cron(at("2027-01-12T08:00"));
    expect(line.pushes).toHaveLength(0);
    line.quotaStatus = 200;
    await cron(at("2027-01-12T08:15"));
    expect(line.pushes).toHaveLength(1);
  });

  it("โควตาใกล้หมดส่งเฉพาะบิลที่ครบวันนี้ ที่เหลือแนบกับข้อความตอบกลับครั้งเดียว", async () => {
    await post([
      me.say("เพิ่มบิล ค่าเน็ต 599 15/1", at("2027-01-05T12:00")),
      other.say("เพิ่มบิล ค่าน้ำ 200 12/1", at("2027-01-05T12:00")),
    ]);
    line.used = 280;
    await cron(at("2027-01-12T08:00"));
    expect(line.pushes.map((p) => p.to)).toEqual(["Uother"]);
    await post([me.say("กาแฟ 65", at("2027-01-12T09:00"))]);
    expect(line.replies.at(-1)).toHaveLength(2);
    expect(lastReply()).toContain("เตือนจ่ายบิล");
    await post([me.say("กาแฟ 65", at("2027-01-12T09:01"))]);
    expect(line.replies.at(-1)).toHaveLength(1);

    line.used = 300;
    await cron(at("2027-01-15T08:00"));
    expect(line.pushes).toHaveLength(1);
  });

  it("เตือนให้จดเฉพาะคนที่เปิดไว้และไม่ได้จดใน 24 ชั่วโมงก่อนเวลาเตือน", async () => {
    await post([
      me.say("เตือนจด เปิด", at("2027-01-10T07:00")),
      me.say("กาแฟ 65", at("2027-01-10T12:00")),
      other.say("สรุป", at("2027-01-10T12:00")),
    ]);
    for (const time of ["08:00", "14:00", "23:45"]) await cron(at(`2027-01-11T${time}`));
    expect(line.pushes).toHaveLength(0);
    for (const time of ["08:00", "14:00"]) await cron(at(`2027-01-12T${time}`));
    expect(line.pushes.map((p) => JSON.stringify(p.message))).toEqual([expect.stringContaining("ยังไม่มีรายการ")]);
    await post([me.say("เตือนจด ปิด", at("2027-01-12T15:00"))]);
    await cron(at("2027-01-13T08:00"));
    expect(line.pushes).toHaveLength(1);
  });
});
