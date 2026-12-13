# ฝั่ง Apps Script ของเว็บ Vercel (โปรเจกต์ `WC_Beef_Vercel_API`)

หน้าใหม่ (ผสมเทียม / ตรวจท้อง / คลังน้ำเชื้อ / ภาพรวม) เรียก `/api/core` → Apps Script
ด้วย `action: "core"` แล้วใช้ตรรกะเดิมของระบบโคเนื้อทั้งหมด จึงคำนวณตรงกับแอป Apps Script เดิม

| ไฟล์ | หน้าที่ |
|---|---|
| `Core.gs` | สำเนา `code.gs` จาก repo `wc-cattle-system` (เปลี่ยนชื่อ `doGet` → `coreDoGet_` จุดเดียว) |
| `Bridge.gs` | `handleCore_(body)` — ออก token ภายในจาก email ที่ Vercel ยืนยันแล้ว แล้วเรียกฟังก์ชันเดิม |

## ติดตั้ง (ครั้งแรก)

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
  sed 's/^function doGet(e) {/function coreDoGet_(e) {/' ../wc-cattle-system/code.gs; } > gas/Core.gs
```

## สิทธิ์

- Vercel (`src/app/api/core/route.ts`): สมาชิกใช้ไม่ได้ · ผู้จัดการ/บัญชีอ่านอย่างเดียว · admin/สัตวบาลบันทึกได้ · บันทึกกลุ่ม A/B/C เฉพาะ admin
- Apps Script ตรวจซ้ำจากชีต `ผู้ใช้งาน` (สถานะต้องเป็น `Active`, สิทธิ์ต้องอยู่ใน `STAFF_ROLES` จึงจะบันทึกได้)
