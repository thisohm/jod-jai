import type { messagingApi } from "@line/bot-sdk";

export interface LineEvent {
  type: string;
  mode?: "active" | "standby";
  timestamp: number;
  webhookEventId: string;
  replyToken?: string;
  source?: { type: string; userId?: string };
  message?: { type: string; id?: string; text?: string };
  postback?: { data: string; params?: { time?: string } };
}

export type LineMessage = messagingApi.TextMessage | messagingApi.FlexMessage;
export type QuickReply = messagingApi.QuickReply;

export async function verifySignature(body: ArrayBuffer, signature: string | undefined, secret: string) {
  if (!signature || !secret) return false;
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = Uint8Array.from(atob(signature), (c) => c.charCodeAt(0));
  } catch {
    return false;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, bytes, body);
}

/** ข้อความตอบกลับไม่นับโควตา 300 ข้อความต่อเดือน */
export async function reply(replyToken: string, messages: LineMessage[], accessToken: string) {
  try {
    const res = await fetch("https://api.line.me/v2/bot/message/reply", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ replyToken, messages }),
    });
    // log เฉพาะ status ห้าม log ข้อความ ยอดเงิน หรือ token
    if (!res.ok) console.error("line reply failed", res.status);
  } catch {
    console.error("line reply failed", "network");
  }
}

/** จำนวน push ที่เหลือของเดือนนี้ คืน null ถ้าถามไม่ได้ */
export async function getPushQuota(accessToken: string): Promise<number | null> {
  const get = async (path: string) => {
    const res = await fetch(`https://api.line.me/v2/bot/message/${path}`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) throw new Error(String(res.status));
    return res.json<{ type?: string; value?: number; totalUsage?: number }>();
  };
  try {
    const [quota, usage] = await Promise.all([get("quota"), get("quota/consumption")]);
    if (quota.type === "none") return Number.POSITIVE_INFINITY;
    return (quota.value ?? 0) - (usage.totalUsage ?? 0);
  } catch (error) {
    console.error("line quota check failed", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

/** ข้อความ push นับโควตา retryKey กันส่งซ้ำเมื่อไม่รู้ว่ารอบก่อนสำเร็จหรือไม่ */
export async function push(
  to: string,
  messages: LineMessage[],
  retryKey: string,
  accessToken: string,
): Promise<"sent" | "failed" | "retry"> {
  let status: number;
  try {
    const res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${accessToken}`,
        "x-line-retry-key": retryKey,
      },
      body: JSON.stringify({ to, messages }),
    });
    status = res.status;
  } catch {
    status = 0;
  }
  // 409 = คำขอที่ใช้ key นี้ถูกรับไปแล้ว
  if ((status >= 200 && status < 300) || status === 409) return "sent";
  console.error("line push failed", status);
  // 429 ลองใหม่ได้ เพราะรอบถัดไปจะเช็กโควตาก่อน
  return status === 0 || status === 429 || status >= 500 ? "retry" : "failed";
}

/** แสดงจุดกำลังพิมพ์ระหว่างอ่านสลิป ไม่ใช่ข้อความ พลาดได้โดยไม่กระทบอะไร */
export async function showLoading(chatId: string, accessToken: string) {
  await fetch("https://api.line.me/v2/bot/chat/loading/start", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ chatId, loadingSeconds: 30 }),
  }).catch(() => undefined);
}
