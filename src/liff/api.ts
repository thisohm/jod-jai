import liff from "@line/liff";

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

let session = "";

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  try {
    return await fetch(`/api${path}`, {
      method,
      headers: { ...(session ? { authorization: `Bearer ${session}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiFailure(0, "เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่");
  }
}

export async function api<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await send(method, path, body);
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiFailure(res.status, data.error ?? "ระบบมีปัญหา ลองใหม่อีกครั้ง");
  return data as T;
}

/** เข้าสู่ระบบผ่าน LINE คืน false เมื่อกำลังพาไปหน้า login */
export async function signIn(): Promise<boolean> {
  const { liffId } = await api<{ liffId: string }>("GET", "/config");
  if (!liffId) throw new ApiFailure(0, "หน้าเว็บยังไม่เปิดใช้งาน แจ้งผู้ดูแลบอต");
  await liff.init({ liffId });
  if (!liff.isLoggedIn()) {
    liff.login({ redirectUri: location.href });
    return false;
  }
  try {
    session = (await api<{ token: string }>("POST", "/session", { idToken: liff.getIDToken() })).token;
    return true;
  } catch (error) {
    // นอกแอป LINE ตัว ID token อาจค้างจากครั้งก่อนจนหมดอายุ ให้ login ใหม่
    if (error instanceof ApiFailure && error.status === 401 && !liff.isInClient()) {
      liff.logout();
      liff.login({ redirectUri: location.href });
      return false;
    }
    throw error;
  }
}

/** เปิดในเบราว์เซอร์ของเครื่อง เพราะหน้าต่างใน LINE ดาวน์โหลดไฟล์ไม่ได้ */
export const openOutside = (url: string) => liff.openWindow({ url, external: true });
export const closeWindow = () => liff.closeWindow();

export const messageOf = (error: unknown) => (error instanceof ApiFailure ? error.message : "ระบบมีปัญหา ลองใหม่อีกครั้ง");
