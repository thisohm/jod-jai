import { Hono } from "hono";
import api from "./api";
import { createBillRepo } from "./bill-repo";
import { handleEvent, handleSlip, type Services, slipSender } from "./handler";
import { type LineEvent, reply, showLoading, verifySignature } from "./line";
import { createWebRepo } from "./web-repo";
import { createMoneyRepo } from "./money-repo";
import { runReminders } from "./reminders";
import { createRepo } from "./repo";
import { createSlipReader } from "./slip";
import { createSlipRepo } from "./slip-repo";

const app = new Hono<{ Bindings: Env }>();

app.get("/health", (c) => c.json({ ok: true }));

app.route("/api", api);

app.post("/webhook", async (c) => {
  const body = await c.req.arrayBuffer();
  if (!(await verifySignature(body, c.req.header("x-line-signature"), c.env.LINE_CHANNEL_SECRET))) {
    return c.text("invalid signature", 401);
  }

  const { events } = JSON.parse(new TextDecoder().decode(body)) as { events: LineEvent[] };
  const services: Services = {
    repo: createRepo(c.env.DB),
    bills: createBillRepo(c.env.DB),
    money: createMoneyRepo(c.env.DB),
    slips: createSlipRepo(c.env.DB),
    readSlip: createSlipReader(c.env),
    categoriesOf: (userId) => createWebRepo(c.env.DB, userId),
    web: c.env.LIFF_ID ? (query) => `https://liff.line.me/${c.env.LIFF_ID}?${query}` : undefined,
    privacyUrl: `${new URL(c.req.url).origin}/privacy.html`,
  };
  const token = c.env.LINE_CHANNEL_ACCESS_TOKEN;
  for (const event of events) {
    // ถ้าเขียน D1 ไม่สำเร็จจะ throw แล้วตอบ 500 เพื่อให้ LINE ส่งซ้ำ
    const sender = await slipSender(event, services);
    if (sender) {
      c.executionCtx.waitUntil(answerSlip(event, sender, services, token));
      continue;
    }
    const messages = await handleEvent(event, services);
    if (messages.length > 0 && event.replyToken) c.executionCtx.waitUntil(reply(event.replyToken, messages, token));
  }
  return c.text("ok");
});

async function answerSlip(event: LineEvent, userId: string, services: Services, token: string) {
  try {
    const [messages] = await Promise.all([handleSlip(event, userId, services), showLoading(event.source!.userId!, token)]);
    if (messages.length > 0 && event.replyToken) await reply(event.replyToken, messages, token);
  } catch (error) {
    console.error("slip failed", error instanceof Error ? error.name : "unknown");
  }
}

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
      await createSlipRepo(env.DB).cleanUp(controller.scheduledTime);
      await createRepo(env.DB).cleanTrash(controller.scheduledTime);
    } catch (error) {
      console.error("reminder run failed", error instanceof Error ? error.name : "unknown");
      throw new Error("reminder run failed");
    }
  },
} satisfies ExportedHandler<Env>;
