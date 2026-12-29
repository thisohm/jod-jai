import { Hono } from "hono";
import { handleEvent } from "./handler";
import { type LineEvent, reply, verifySignature } from "./line";
import { createRepo } from "./repo";

const app = new Hono<{ Bindings: Env }>();

app.get("/health", (c) => c.json({ ok: true }));

app.post("/webhook", async (c) => {
  const body = await c.req.arrayBuffer();
  if (!(await verifySignature(body, c.req.header("x-line-signature"), c.env.LINE_CHANNEL_SECRET))) {
    return c.text("invalid signature", 401);
  }

  const { events } = JSON.parse(new TextDecoder().decode(body)) as { events: LineEvent[] };
  const repo = createRepo(c.env.DB);
  for (const event of events) {
    // ถ้าเขียน D1 ไม่สำเร็จจะ throw แล้วตอบ 500 เพื่อให้ LINE ส่งซ้ำ
    const message = await handleEvent(event, repo);
    if (message && event.replyToken) {
      c.executionCtx.waitUntil(reply(event.replyToken, [message], c.env.LINE_CHANNEL_ACCESS_TOKEN));
    }
  }
  return c.text("ok");
});

app.onError((err, c) => {
  // ไม่ log err ทั้งก้อน เพราะ error ของ query อาจมีข้อความและยอดเงินของผู้ใช้
  console.error("request failed", c.req.path, err.name);
  return c.text("internal error", 500);
});

export default app;
