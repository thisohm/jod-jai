import { Hono } from "hono";
import api from "./api";
import { createBillRepo } from "./bill-repo";
import { handleEvent } from "./handler";
import { type LineEvent, reply, verifySignature } from "./line";
import { createWebRepo } from "./web-repo";
import { createMoneyRepo } from "./money-repo";
import { runReminders } from "./reminders";
import { createRepo } from "./repo";

const app = new Hono<{ Bindings: Env }>();

app.get("/health", (c) => c.json({ ok: true }));

app.route("/api", api);

app.post("/webhook", async (c) => {
  const body = await c.req.arrayBuffer();
  if (!(await verifySignature(body, c.req.header("x-line-signature"), c.env.LINE_CHANNEL_SECRET))) {
    return c.text("invalid signature", 401);
  }

  const { events } = JSON.parse(new TextDecoder().decode(body)) as { events: LineEvent[] };
  const repo = createRepo(c.env.DB);
  const bills = createBillRepo(c.env.DB);
  const money = createMoneyRepo(c.env.DB);
  const web = c.env.LIFF_ID ? (query: string) => `https://liff.line.me/${c.env.LIFF_ID}?${query}` : undefined;
  for (const event of events) {
    // ถ้าเขียน D1 ไม่สำเร็จจะ throw แล้วตอบ 500 เพื่อให้ LINE ส่งซ้ำ
    const messages = await handleEvent(event, { repo, bills, money, web, categoriesOf: (userId) => createWebRepo(c.env.DB, userId) });
    if (messages.length > 0 && event.replyToken) {
      c.executionCtx.waitUntil(reply(event.replyToken, messages, c.env.LINE_CHANNEL_ACCESS_TOKEN));
    }
  }
  return c.text("ok");
});

app.onError((err, c) => {
  // ไม่ log err ทั้งก้อน เพราะ error ของ query อาจมีข้อความและยอดเงินของผู้ใช้
  console.error("request failed", c.req.path, err.name);
  return c.text("internal error", 500);
});

export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    try {
      await runReminders(createBillRepo(env.DB), createMoneyRepo(env.DB), env.LINE_CHANNEL_ACCESS_TOKEN, controller.scheduledTime);
    } catch (error) {
      console.error("reminder run failed", error instanceof Error ? error.name : "unknown");
      throw new Error("reminder run failed");
    }
  },
} satisfies ExportedHandler<Env>;
