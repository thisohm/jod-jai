import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { vi } from "vitest";
import worker from "../src/worker/index";
import type { LineEvent } from "../src/worker/line";

export const at = (local: string) => Date.parse(`${local}:00+07:00`);

/** LINE API จำลอง */
export function mockLine() {
  const line = {
    used: 0,
    limit: 300,
    pushStatus: 200,
    quotaStatus: 200,
    image: new Uint8Array(100_000).fill(7) as Uint8Array<ArrayBuffer> | null,
    replies: [] as any[][],
    pushes: [] as { to: string; message: any; retryKey: string }[],
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/content")) return line.image ? new Response(line.image, { headers: { "content-type": "image/jpeg" } }) : new Response("", { status: 404 });
    if (url.endsWith("/loading/start")) return Response.json({});
    if (url.endsWith("/quota")) return Response.json({ type: "limited", value: line.limit }, { status: line.quotaStatus });
    if (url.endsWith("/consumption")) return Response.json({ totalUsage: line.used });
    const body = JSON.parse(String(init?.body));
    if (url.endsWith("/reply")) line.replies.push(body.messages);
    else {
      line.pushes.push({ to: body.to, message: body.messages[0], retryKey: new Headers(init?.headers).get("x-line-retry-key")! });
      return Response.json({}, { status: line.pushStatus });
    }
    return Response.json({});
  });
  return line;
}

async function sign(body: string) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode("test-secret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return btoa(String.fromCharCode(...new Uint8Array(mac)));
}

export async function post(events: LineEvent[], bindings: object = {}) {
  const body = JSON.stringify({ events });
  const ctx = createExecutionContext();
  const request = new Request("https://bot.test/webhook", {
    method: "POST", body, headers: { "x-line-signature": await sign(body) },
  });
  const res = await worker.fetch(request, { ...env, ...bindings } as Env, ctx);
  await waitOnExecutionContext(ctx);
  if (res.status !== 200) throw new Error(`webhook ${res.status}`);
}

export async function cron(ms: number) {
  await worker.scheduled(createScheduledController({ scheduledTime: ms, cron: "*/15 * * * *" }), env as Env);
}

export function chatAs(userId: string) {
  const base = (timestamp: number) => ({
    mode: "active" as const, timestamp, webhookEventId: crypto.randomUUID(), replyToken: "r", source: { type: "user", userId },
  });
  return {
    say: (text: string, ms: number): LineEvent => ({ type: "message", ...base(ms), message: { type: "text", text } }),
    image: (ms: number): LineEvent => ({ type: "message", ...base(ms), message: { type: "image", id: "123" } }),
    press: (data: string, ms: number): LineEvent => ({ type: "postback", ...base(ms), postback: { data } }),
  };
}
