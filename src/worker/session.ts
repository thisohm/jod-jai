const SESSION_MS = 12 * 60 * 60 * 1000;
const EXPORT_MS = 5 * 60 * 1000;

/** token ของลิงก์ดาวน์โหลดใช้แทน session ไม่ได้ และกลับกัน */
type Purpose = "session" | "export";
const encoder = new TextEncoder();

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromBase64Url = (value: string) =>
  Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

// คำนำหน้าแยกการใช้งานออกจากลายเซ็น webhook ที่ใช้ secret เดียวกัน
const hmacKey = (secret: string, purpose: Purpose) =>
  crypto.subtle.importKey("raw", encoder.encode(`jod-jai-${purpose}:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** token แบบ userId.หมดอายุ.ลายเซ็น */
export async function createSession(userId: string, secret: string, now: number, purpose: Purpose = "session"): Promise<string> {
  const payload = `${userId}.${now + (purpose === "export" ? EXPORT_MS : SESSION_MS)}`;
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(secret, purpose), encoder.encode(payload));
  return `${payload}.${toBase64Url(new Uint8Array(mac))}`;
}

export async function readSession(token: string | undefined, secret: string, now: number, purpose: Purpose = "session"): Promise<string | null> {
  const [userId, expires, signature, extra] = (token ?? "").split(".");
  if (!userId || !expires || !signature || extra !== undefined || !secret) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret, purpose), fromBase64Url(signature), encoder.encode(`${userId}.${expires}`));
    return valid && Number(expires) > now ? userId : null;
  } catch {
    return null;
  }
}

/** ตรวจ ID token กับ LINE คืน LINE user ID ห้ามเชื่อ user ID ที่ client ส่งมาเอง */
export async function verifyIdToken(idToken: string, channelId: string): Promise<string | null> {
  const res = await fetch("https://api.line.me/oauth2/v2.1/verify", {
    method: "POST",
    body: new URLSearchParams({ id_token: idToken, client_id: channelId }),
  });
  if (res.status >= 500) throw new Error("line verify unavailable");
  if (!res.ok) return null;
  const claims = await res.json<{ sub?: string; aud?: string }>();
  return claims.aud === channelId && claims.sub ? claims.sub : null;
}
