# ใช้ Supabase แทน Google Sheets

เว็บเลือกฐานข้อมูลจากตัวแปร `DATA_BACKEND`

| ค่า | ข้อมูลอยู่ที่ |
|---|---|
| ไม่ตั้ง | Google Sheets ผ่าน Apps Script (เหมือนเดิม) |
| `supabase` | Supabase โปรเจกต์ WangChin-Coop, schema `cattle` |

ตรรกะธุรกิจยังเป็นชุดเดียวกัน (`gas/Core.gs`, `gas/Bridge.gs`) ทั้งสองแบบ
`src/server/gas-runtime.ts` ทำหน้าที่แทน SpreadsheetApp และ `src/server/sheet-map.ts` จับคู่หัวตารางไทยกับคอลัมน์ในฐานข้อมูล
**เพิ่มช่องใหม่ต้องแก้ 2 ที่:** migration ใน `supabase/migrations` และ `sheet-map.ts`

## ตั้งค่าครั้งแรก

1. Supabase → SQL Editor ตั้งรหัสผ่านของบัญชี `cattle_app` (บัญชีนี้เข้าได้เฉพาะ schema `cattle`):
   ```sql
   alter role cattle_app login password 'รหัสผ่านยาวที่สุ่มมา';
   ```
   ใช้ตัวอักษรอังกฤษและตัวเลขเท่านั้น จะได้ไม่ต้องแปลงอักขระใน URL
2. Supabase → Connect → Transaction pooler คัดลอก URL แล้วเปลี่ยนผู้ใช้ `postgres.` เป็น `cattle_app.` และใส่รหัสผ่านข้างบน
3. Vercel → Settings → Environment Variables (เลือกเฉพาะ **Preview** ระหว่างทดสอบ):
   - `DATA_BACKEND` = `supabase`
   - `CATTLE_DATABASE_URL` = URL จากข้อ 2
   - `SESSION_SECRET` = ข้อความสุ่มยาว (ถ้ายังไม่มี)
4. เพิ่มผู้ใช้ใน `cattle.app_users` (คัดลอกแถวจากแท็บ "ผู้ใช้งาน" รหัสผ่านเดิมใช้ได้เลยเพราะเข้ารหัสแบบเดียวกัน)

## วันสลับระบบ

1. หยุดบันทึกชั่วคราว
2. นำเข้าข้อมูลล่าสุดใหม่ทั้งชุด รวมผู้ใช้และค่า LINE แล้วเทียบยอดกับชีต
3. ตั้งตัวแปรข้อ 3 ให้ **Production** พร้อม `CRON_SECRET` แล้ว Redeploy
4. ลบตัวตั้งเวลา `vercelDailyReproRun` และ `vercelDailyLineAlerts` ใน Apps Script (กัน LINE ส่งซ้ำ)

ย้อนกลับ: ลบ `DATA_BACKEND` แล้ว Redeploy เว็บจะกลับไปใช้ชีต แต่รายการที่บันทึกใน Supabase หลังสลับจะไม่อยู่ในชีต

## ทดสอบ

`npm test` ใช้ฐานข้อมูลในเครื่องเท่านั้น (`TEST_DATABASE_URL` ต้องเป็น 127.0.0.1) ที่มีข้อมูลทดสอบและผู้ใช้ `*@t.co`
