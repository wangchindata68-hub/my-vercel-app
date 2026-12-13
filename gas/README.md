# ฝั่ง Apps Script ของเว็บ Vercel (โปรเจกต์ `WC_Beef_Vercel_API`)

หน้าใหม่ (ผสมเทียม / ตรวจท้อง / คลังน้ำเชื้อ / ภาพรวม) เรียก `/api/core` → Apps Script
ด้วย `action: "core"` แล้วใช้ตรรกะเดิมของระบบโคเนื้อทั้งหมด จึงคำนวณตรงกับแอป Apps Script เดิม

| ไฟล์ | หน้าที่ |
|---|---|
| `Core.gs` | สำเนา `code.gs` จาก repo `wc-cattle-system` (เปลี่ยนชื่อ `doGet` → `coreDoGet_` และปิด `recalcMasterCost_` เพราะบัญชีกรอกต้นทุนเอง) |
| `Bridge.gs` | `handleCore_(body)` — ออก token ภายในจาก email ที่ Vercel ยืนยันแล้ว แล้วเรียกฟังก์ชันเดิม |

## อัปเดตโค้ดขึ้น Apps Script ด้วยคำสั่งเดียว (clasp)

`npm run gas:deploy` = ส่งไฟล์ในโฟลเดอร์นี้ขึ้นโปรเจกต์ `WC_Beef_Vercel_API` แล้วอัปเดต deployment เดิม
(URL `/exec` ไม่เปลี่ยน ไม่ต้องแก้ Vercel และไม่ต้องกด Deploy ในหน้า Apps Script)

### เตรียมครั้งแรก (ทำครั้งเดียวต่อเครื่อง)

1. เปิด **Google Apps Script API** ที่ https://script.google.com/home/usersettings (สลับเป็น On)
2. ใน Terminal ของ VS Code ที่โฟลเดอร์ `my-vercel-app`:
   ```powershell
   npm install -g @google/clasp
   clasp login
   npm run gas:pull
   ```
   `gas:pull` ดึง `Code.gs` (มี API_KEY) และ `appsscript.json` ลงเครื่อง — `Code.gs` ถูกตั้งใน `.gitignore` ไว้แล้ว
   จะไม่ขึ้น GitHub (repo นี้เป็น public)
3. ถ้า clasp ดึงไฟล์มาเป็น `.js` (เช่น `Code.js`) ให้เปลี่ยนชื่อเป็น `.gs` ให้ตรงกับไฟล์เดิม

### ใช้งานทุกครั้ง

```powershell
git pull
npm run gas:deploy -- "เพิ่มหน้าสุขภาพ"
```

สคริปต์ `gas/deploy.mjs` จะหยุดเองถ้าไม่มี `Code.gs`, ไม่มี `doPost` หรือไม่มีบรรทัดเรียก `handleCore_`
เพื่อกันไม่ให้ `clasp push` ลบ `Code.gs` บน Apps Script จนเว็บเข้าสู่ระบบไม่ได้
Deployment ID อ่านจาก `GAS_API_URL` ใน `.env.local` (ไม่เก็บใน repo)

## ติดตั้งด้วยมือ (กรณีไม่ใช้ clasp)

1. เปิดโปรเจกต์ `WC_Beef_Vercel_API` → Files `+` → Script ตั้งชื่อ `Core` แล้ววางเนื้อหา `Core.gs`
2. เพิ่มไฟล์ `Bridge` แล้ววางเนื้อหา `Bridge.gs`
3. ใน `Code.gs` ฟังก์ชัน `doPost(e)` เพิ่มบรรทัดนี้ **ต่อจาก** บล็อกตรวจ `API_KEY`:

   ```js
   if (body.action === "core") return jsonResponse_(handleCore_(body));
   ```

4. บันทึก → Deploy → Manage deployments → แก้ไข deployment เดิม → Version: **New version** → Deploy
   (URL `/exec` เดิมไม่เปลี่ยน จึงไม่ต้องแก้ `GAS_API_URL` บน Vercel)
5. ครั้งแรกจะมีหน้าขอสิทธิ์ (Sheets / Properties / UrlFetch สำหรับ LINE) ให้กดอนุญาต

## อัปเดตเมื่อ code.gs เปลี่ยน

> Core.gs ปัจจุบันสร้างจาก code.gs ล่าสุดที่ได้จาก Apps Script วันที่ 13/12/2569

สร้าง `Core.gs` ใหม่จาก `code.gs` ล่าสุด:

```bash
{ echo "// Core.gs — สำเนาจาก wc-cattle-system/code.gs"; \
  sed -e 's/^function doGet(e) {/function coreDoGet_(e) {/' \
      -e 's/^function recalcMasterCost_(cid) {/function recalcMasterCost_(cid) { return; }\nfunction recalcMasterCostAuto_(cid) {/' \
      ../wc-cattle-system/code.gs; } > gas/Core.gs
```

## สิทธิ์

- Vercel (`src/app/api/core/route.ts`): สมาชิกใช้ไม่ได้ · ผู้จัดการ/บัญชีอ่านอย่างเดียว · admin/สัตวบาลบันทึกได้ · บันทึกกลุ่ม A/B/C เฉพาะ admin
- Apps Script ตรวจซ้ำจากชีต `ผู้ใช้งาน` (สถานะต้องเป็น `Active`, สิทธิ์ต้องอยู่ใน `STAFF_ROLES` จึงจะบันทึกได้)

## ย้ายทุกเมนูมา Vercel (ธ.ค. 2569)

Bridge.gs รุ่นนี้รองรับทุกโมดูล (ทะเบียนโค สุขภาพ น้ำหนัก ขาย ต้นทุน TMR/QC เกษตรกร MOU แต้ม สายพันธุ์)
รวมถึงเข้าสู่ระบบ จัดการผู้ใช้ ตั้งค่า LINE และงานอัตโนมัติรายวัน

หลัง deploy ครั้งแรกของรุ่นนี้:
1. เปิดโปรเจกต์ `WC_Beef_Vercel_API` → เลือกฟังก์ชัน `authorizeBridge` → ▶ Run → อนุญาตสิทธิ์ (ตั้งเวลา / ส่ง LINE)
2. เว็บ Vercel → ผู้ดูแลระบบ → LINE: กรอก Group ID / Token (Script Properties เป็นของแต่ละโปรเจกต์)
3. ผู้ดูแลระบบ → งานอัตโนมัติ → เปิดงานอัตโนมัติ แล้วลบ Trigger `dailyReproRun` / `sendDailyLineAlerts` ในโปรเจกต์ Apps Script เดิม (กันส่งซ้ำ)

กติกาที่ Bridge บังคับ: ต้นทุนรวม/ต้นทุนสะสม/ราคาซื้อเข้าในทะเบียนโค แก้ได้เฉพาะฝ่ายบัญชีและผู้ดูแลระบบ,
ระบบไม่คำนวณต้นทุนเอง (`recalcMasterCost_` ปิด), ไม่เปิด `saveFeedUsage` / `saveGroupCost` (กระจายต้นทุน)
