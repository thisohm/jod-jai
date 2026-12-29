// ติดตั้ง Rich Menu เป็นค่าเริ่มต้นของทุกคน แล้วลบตัวเก่าที่สคริปต์นี้เคยสร้าง
// ใช้: npm run richmenu:dev
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { unstable_readConfig } from "wrangler";

const NAME = "jod-jai";
const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
if (!token) throw new Error("ไม่พบ LINE_CHANNEL_ACCESS_TOKEN ใน .dev.vars");

const config = fileURLToPath(new URL("../wrangler.jsonc", import.meta.url));
const { LIFF_ID } = unstable_readConfig({ config, env: process.argv[2] }).vars;
if (!LIFF_ID) throw new Error("ใส่ LIFF_ID ใน wrangler.jsonc ก่อน เพราะเมนูมีปุ่มเปิดสมุด");

const say = (text) => ({ type: "message", label: text, text });
const area = (x, y, width, height, action) => ({ bounds: { x, y, width, height }, action });

// ตำแหน่งต้องตรงกับ richmenu/menu.html
const menu = {
  size: { width: 2500, height: 1240 },
  selected: true,
  name: NAME,
  chatBarText: "เมนูจดจ่าย",
  areas: [
    area(0, 0, 834, 620, { type: "postback", label: "จดรายการ", data: "action=type", inputOption: "openKeyboard" }),
    area(834, 0, 833, 620, say("สรุป")),
    area(1667, 0, 833, 620, say("บิล")),
    area(0, 620, 834, 620, say("งบ")),
    area(834, 620, 833, 620, { type: "uri", label: "เปิดสมุด", uri: `https://liff.line.me/${LIFF_ID}` }),
    area(1667, 620, 833, 620, say("วิธีใช้")),
  ],
};

async function line(method, url, body, type = "application/json") {
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": type } : {}) },
    body: body && type === "application/json" ? JSON.stringify(body) : body,
  });
  if (!res.ok) throw new Error(`${method} ${new URL(url).pathname} → ${res.status} ${await res.text()}`);
  return res.json();
}

const api = "https://api.line.me/v2/bot";
const image = await readFile(new URL("../richmenu/menu.png", import.meta.url));
if (image.length > 1_000_000) throw new Error("ภาพต้องไม่เกิน 1 MB");

const { richmenus: before } = await line("GET", `${api}/richmenu/list`);
const { richMenuId } = await line("POST", `${api}/richmenu`, menu);
await line("POST", `https://api-data.line.me/v2/bot/richmenu/${richMenuId}/content`, image, "image/png");
await line("POST", `${api}/user/all/richmenu/${richMenuId}`);
console.log("ติดตั้งแล้ว", richMenuId);

for (const old of before.filter((m) => m.name === NAME)) {
  await line("DELETE", `${api}/richmenu/${old.richMenuId}`);
  console.log("ลบตัวเก่า", old.richMenuId);
}
