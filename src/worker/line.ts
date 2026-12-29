export interface LineEvent {
  type: string;
  mode?: "active" | "standby";
  timestamp: number;
  webhookEventId: string;
  replyToken?: string;
  source?: { type: string; userId?: string };
  message?: { type: string; text?: string };
  postback?: { data: string };
}

export type LineMessage = Record<string, unknown> & { type: string };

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
