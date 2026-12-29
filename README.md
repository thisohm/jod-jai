# จดจ่าย (jod-jai)

LINE OA สำหรับจดรายรับรายจ่ายและเตือนจ่ายบิล ทำงานบน Cloudflare Workers + D1

ตอนนี้เสร็จช่วงที่ 1: จดรายการ, สรุป และลบ ผ่านแชต

| พิมพ์ | ผล |
| --- | --- |
| `กาแฟ 65` | รายจ่าย 65 บาท |
| `+30000 เงินเดือน` | รายรับ 30,000 บาท |
| `ค่าไฟ 1,200.50 เมื่อวาน` | รายจ่าย ลงวันที่เมื่อวาน |
| `สรุป` / `สรุปวันนี้` | ยอดของเดือนหรือวัน |
| `ลบล่าสุด` | ลบรายการล่าสุด |

## รันในเครื่อง

ต้องใช้ Node 22 ขึ้นไป

```sh
npm install
cp .dev.vars.example .dev.vars   # ใส่ secret และ token ของ OA ทดสอบ
npm run db:migrate:local
npm run dev                      # http://localhost:8787/health
```

ตรวจโค้ด: `npm run typecheck && npm test`

## ขึ้น dev ครั้งแรก

1. ใน LINE Official Account Manager สร้าง OA ทดสอบ แล้วเปิด Messaging API
2. ล็อกอิน Cloudflare และสร้างฐานข้อมูล แล้วนำ `database_id` ที่ได้ไปใส่ใน `wrangler.jsonc`

   ```sh
   npx wrangler login
   npx wrangler d1 create jod-jai-dev
   ```

3. สร้างตาราง, deploy พร้อม secret

   ```sh
   npm run db:migrate:dev
   npm run deploy:dev -- --secrets-file .dev.vars
   ```

4. ใน LINE Developers Console ตั้ง Webhook URL เป็น `https://<worker>.workers.dev/webhook` แล้วกด Verify
5. เปิด **Use webhook** และ **Webhook redelivery** แล้วปิดข้อความตอบกลับอัตโนมัติ

ตัวจริงทำแบบเดียวกันด้วย OA อีกตัว, `npx wrangler d1 create jod-jai`, `npm run db:migrate:production` และ `npm run deploy:production` โดยเก็บ secret ไว้ในไฟล์ `.dev.vars.production`

## โครงสร้าง

- `src/worker/parser.ts` แยกข้อความเป็นคำสั่งหรือรายการ
- `src/worker/handler.ts` ตัดสินใจว่าแต่ละ event ทำอะไร
- `src/worker/repo.ts` query ทั้งหมด ทุกตัวกรองด้วย `user_id`
- `migrations/` โครงสร้าง D1 และหมวดเริ่มต้น
