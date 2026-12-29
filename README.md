# จดจ่าย (jod-jai)

LINE OA สำหรับจดรายรับรายจ่ายและเตือนจ่ายบิล ทำงานบน Cloudflare Workers + D1

ตอนนี้เสร็จช่วงที่ 3: จดรายการ, บิล, งบ และการเตือนผ่านแชต พร้อมหน้าเว็บใน LINE

| พิมพ์ | ผล |
| --- | --- |
| `กาแฟ 65` | รายจ่าย 65 บาท |
| `+30000 เงินเดือน` | รายรับ 30,000 บาท |
| `ค่าไฟ 1,200.50 เมื่อวาน` | รายจ่าย ลงวันที่เมื่อวาน |
| `สรุป` / `สรุปวันนี้` / `สรุปเดือนก่อน` | ยอดของเดือนหรือวัน |
| `ลบล่าสุด` | ลบรายการล่าสุด |
| `เพิ่มบิล ค่าเน็ต 599 ทุกวันที่ 5` | บิลรายเดือน (`ทุกสิ้นเดือน` ก็ได้) |
| `เพิ่มบิล ผ่อนมือถือ 1500 ทุกวันที่ 5 10 งวด` | ผ่อนจนครบแล้วหยุดเตือน |
| `เพิ่มบิล ผ่อนรถ 8500 ทุกวันที่ 5 งวด 48/60` | ผ่อนที่เริ่มไปแล้ว งวดถัดไปคืองวดที่ 48 |
| `เพิ่มบิล ประกันรถ 8000 15/3` | บิลครั้งเดียว |
| `เพิ่มบิล ค่าไฟ ทุกวันที่ 20` | บิลที่ยอดไม่คงที่ |
| `บิล` | บิลที่ยังไม่จ่าย พร้อมปุ่ม จ่ายแล้ว |
| `จ่าย ค่าไฟ 1250` | ปิดบิลและลงรายจ่าย |
| `ลบบิล ค่าเน็ต` | ลบบิล รายจ่ายเดิมยังอยู่ |
| `งบ อาหาร 5000` / `งบ` / `ลบงบ อาหาร` | ตั้ง ดู และลบงบต่อเดือน |
| `เตือน` / `เวลาเตือน 20:00` / `เตือนจด เปิด` | ดูและตั้งค่าการเตือน |

## การเตือน

Cron รันทุก 15 นาที และส่ง push ไม่เกินวันละ 1 ข้อความต่อคน โดยรวมบิลที่จะครบใน 3 วัน, ครบวันนี้ และเลยมา 1 วัน

LINE แพ็กเกจฟรีส่ง push ได้ 300 ข้อความต่อเดือน เมื่อเหลือ 20 ข้อความจะส่งเฉพาะบิลที่ครบวันนี้ ส่วนที่ไม่ได้ส่งจะแนบไปกับข้อความตอบกลับครั้งถัดไปของวันนั้น

ทดสอบ cron ในเครื่อง: `npx wrangler dev --test-scheduled` แล้วเปิด `http://localhost:8787/__scheduled`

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

## อัปเดตหลังแก้โค้ด

สร้างตารางก่อน deploy เสมอ

```sh
npm run db:migrate:dev
npm run deploy:dev
```

## หน้าเว็บใน LINE (LIFF)

สมุดรายการ, ค้นหา, ปฏิทิน, สรุปย้อนหลัง, จัดการบิลและหมวด อยู่ใน `src/liff` (Vue 3 + Vite) และ deploy ไปกับ Worker ตัวเดียวกัน

ตั้งค่าครั้งแรก

1. LINE Developers Console: สร้าง **LINE Login** channel ใต้ **Provider เดียวกับ Messaging API** ไม่งั้น user ID จะไม่ตรงกับในแชต
2. แท็บ LIFF ของ channel นั้น กด Add
   - Endpoint URL: `https://<worker>.workers.dev/`
   - Size: Full
   - Scopes: `openid` (จำเป็น) และ `profile`
3. นำ LIFF ID (แบบ `1234567890-abcdefgh`) ไปใส่ `vars.LIFF_ID` ใน `wrangler.jsonc` แล้ว `npm run deploy:dev`
4. เผยแพร่ channel (Published) ไม่งั้นจะเปิดได้เฉพาะผู้ดูแล channel

ถ้า `LIFF_ID` ว่าง บอตยังใช้ได้ตามปกติ แค่ไม่มีปุ่ม แก้ไข และ ปฏิทิน

## Rich Menu

```sh
npm run richmenu:dev
```

สคริปต์อัปโหลด `richmenu/menu.png` ตั้งเป็นเมนูของทุกคน และลบเมนูเก่าที่สคริปต์เคยสร้าง ถ้าจะแก้ภาพ ให้แก้ `richmenu/menu.html` เปิดในเบราว์เซอร์ที่ขนาด 2500x1240 แล้วบันทึกเป็น PNG ไม่เกิน 1 MB

## โครงสร้าง

- `src/worker/parser.ts` แยกข้อความเป็นคำสั่งหรือรายการ
- `src/worker/handler.ts` ตัดสินใจว่าแต่ละ event ทำอะไร
- `src/worker/repo.ts`, `bill-repo.ts` query ทั้งหมด ทุกตัวที่ตอบผู้ใช้กรองด้วย `user_id`
- `src/worker/reminders.ts` งานของ cron
- `src/worker/messages.ts`, `flex.ts` หน้าตาข้อความตอบกลับ
- `src/worker/api.ts`, `web-repo.ts`, `session.ts` API ของหน้าเว็บและการเข้าสู่ระบบ
- `src/liff/` หน้าเว็บ
- `src/shared/` type และฟังก์ชันที่ใช้ร่วมกัน
- `migrations/` โครงสร้าง D1 และหมวดเริ่มต้น
