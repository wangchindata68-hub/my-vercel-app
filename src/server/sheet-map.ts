// ผังจับคู่ "หัวตารางภาษาไทยที่ Core.gs / Bridge.gs ใช้" ↔ "คอลัมน์ใน Supabase schema cattle"
// Core.gs ยังทำงานเหมือนอ่าน/เขียนชีต แต่ข้อมูลจริงอยู่ในตารางเหล่านี้

export type ColType =
  | "text" | "num" | "money" | "date" | "time" | "datetime" | "json" | "int"
  | "birth" // วันเกิด: รู้แค่ปีจะแสดงเป็น "2567"
  | "yes_no" | "use" | "line" // ใช่/ไม่ใช่ · ใช่/ไม่ใช้ · รับ/ไม่รับ
  | "tag" // เบอร์หูโค: ดึงจากทะเบียนโคด้วย cattle_id เสมอ ไม่เก็บซ้ำ
  | "age" | "age_months" | "blank"; // คำนวณตอนอ่าน ไม่เก็บ

export interface Col { h: string; c?: string; t: ColType }
export interface SheetDef { sheet: string; table: string; pk: string; cols: Col[]; appendOnly?: boolean }

const c = (h: string, col: string, t: ColType = "text"): Col => ({ h, c: col, t });
const tag: Col = { h: "cow_tag_no", t: "tag" };
const rec = [c("ผู้บันทึก", "recorded_by"), c("วันที่บันทึก", "recorded_at", "date")];

/** เรียงตามลำดับที่ต้องเขียน (ตารางที่ถูกอ้างอิงก่อน) */
export const SHEETS: SheetDef[] = [
  { sheet: "ผู้ใช้งาน", table: "app_users", pk: "email", cols: [
    c("อีเมล", "email"), c("รหัสผ่าน", "password_hash"), c("ชื่อ", "full_name"), c("สิทธิ์", "role"), c("สถานะ", "status"), c("ชื่อฟาร์ม/สมาชิก", "farm_name"),
  ] },
  { sheet: "ตั้งค่าสายพันธุ์", table: "breeds", pk: "breed_id", cols: [
    c("breed_id", "breed_id"), c("สายพันธุ์", "name"), c("ใช้งาน", "is_active", "use"), c("หมายเหตุ", "note"),
  ] },
  { sheet: "ทะเบียนเกษตรกร", table: "farmers", pk: "farmer_id", cols: [
    c("farmer_id", "farmer_id"), c("ชื่อ-สกุล", "full_name"), c("ชื่อฟาร์ม", "farm_name"), c("เบอร์โทร", "phone"), c("ที่อยู่ฟาร์ม", "address"),
    c("ละติจูด", "latitude", "num"), c("ลองจิจูด", "longitude", "num"), c("LINE User ID", "line_user_id"), c("รับแจ้งเตือน LINE", "line_notify", "line"),
    c("consent_pdpa_at", "consent_pdpa_at", "datetime"), c("ฉบับนโยบาย PDPA", "pdpa_version"), c("ผู้รับความยินยอม", "consent_received_by"),
    c("สถานะสมาชิก", "member_status"), c("หมายเหตุ", "note"), ...rec,
  ] },
  { sheet: "ทะเบียนโค", table: "cattle", pk: "cattle_id", cols: [
    c("cattle_id", "cattle_id"), c("รหัสไมโครชิป", "microchip_no"), c("cow_tag_no", "cow_tag_no"), c("ประเภทโค", "cattle_type"), c("บอดี้สกอร์", "body_score", "num"),
    c("เพศ", "sex"), c("สายพันธุ์", "breed"), c("สี/ลักษณะเด่น", "color_marks"), c("วันเกิด", "birth_date", "birth"), { h: "อายุ (ปี/เดือน)", t: "age" },
    c("แหล่งที่มา", "origin"), c("กลุ่มเจ้าของ", "owner_group"), c("ชื่อฟาร์ม/สมาชิก", "farm_name"), c("วันที่ซื้อเข้า", "purchase_date", "date"),
    c("ต้นทุนรวม", "total_cost", "money"), c("ต้นทุนสะสม", "accumulated_cost", "money"), c("สถานที่เลี้ยง", "location"), c("คอก/โรงเรือน", "pen"), c("สถานะ", "status"),
    c("รูปโค", "photo_url"), ...rec, c("สถานะสืบพันธุ์", "repro_status"), c("lot_no", "lot_no"), c("น้ำหนักล่าสุด", "latest_weight_kg", "num"), c("farmer_id", "farmer_id"),
    c("พ่อพันธุ์", "sire"), c("แม่ (cattle_id)", "dam_id"), c("วันที่เริ่มขุน", "fattening_start_date", "date"), c("กลุ่มคัดกรอง", "screening_group"),
    c("เหตุผลคัดกรอง", "screening_reason"), c("ราคาซื้อเข้า", "purchase_price", "money"), { h: "อายุ(เดือน)", t: "age_months" }, c("วันที่แก้ไขล่าสุด", "last_edited_on", "date"),
  ] },
  { sheet: "คลังน้ำเชื้อ", table: "semen_lots", pk: "semen_id", cols: [
    c("semen_id", "semen_id"), c("รหัสล็อตน้ำเชื้อ", "lot_code"), c("ชื่อพ่อพันธุ์", "sire_name"), c("รหัสพ่อพันธุ์", "sire_code"), c("สายพันธุ์พ่อพันธุ์", "sire_breed"),
    c("แหล่งที่มา/ผู้ผลิต", "supplier"), c("วันที่รับเข้า", "received_date", "date"), c("วันหมดอายุ", "expiry_date", "date"), c("ถังไนโตรเจน", "tank"),
    c("กระป๋อง (Canister)", "canister"), c("ก็อบเบล็ต/ชั้น", "goblet"), c("จำนวนรับเข้า (หลอด)", "qty_received", "int"), c("ใช้ไปแล้ว (หลอด)", "qty_used", "int"),
    c("คงเหลือ (หลอด)", "qty_remaining", "int"), c("ราคาต่อหลอด", "price_per_straw", "num"), c("สถานะล็อต", "status"), c("หมายเหตุ", "note"), ...rec,
    c("เสีย/ทิ้ง (หลอด)", "qty_discarded", "int"), c("อยู่ถังสนาม (หลอด)", "qty_field_tank", "int"),
  ] },
  { sheet: "เบิกจ่ายน้ำเชื้อ", table: "semen_transactions", pk: "tx_id", cols: [
    c("tx_id", "tx_id"), c("วันที่เบิก", "tx_date", "date"), c("ประเภทการเบิก", "tx_type"), c("รหัสล็อตน้ำเชื้อ", "semen_lot_code"), c("ชื่อพ่อพันธุ์", "sire_name"),
    c("จากถัง", "from_tank"), c("ไปถัง", "to_tank"), c("จำนวน (หลอด)", "qty", "int"), c("ผู้เบิก", "withdrawn_by"), c("หมายเหตุ", "note"), ...rec,
  ] },
  { sheet: "บันทึกระดับไนโตรเจนเหลว", table: "ln2_logs", pk: "ln2_id", cols: [
    c("ln2_id", "ln2_id"), c("วันที่วัด", "measured_date", "date"), c("ถังไนโตรเจน", "tank"), c("ระดับ LN2 (ซม.)", "level_cm", "num"), c("ระดับขั้นต่ำ (ซม.)", "min_level_cm", "num"),
    c("เติม LN2 (ลิตร)", "refill_liters", "num"), c("ระดับหลังเติม (ซม.)", "level_after_cm", "num"), c("อัตราระเหย (ซม./วัน)", "evaporation_cm_per_day", "num"),
    c("คาดว่าถึงขั้นต่ำ", "expected_min_text"), c("สถานะถัง", "tank_status"), c("ผู้วัด", "measured_by"), c("หมายเหตุ", "note"), ...rec,
  ] },
  { sheet: "โปรแกรมเหนี่ยวนำการเป็นสัด", table: "sync_program_steps", pk: "step_id", cols: [
    c("step_id", "step_id"), c("program_id", "program_id"), c("cattle_id", "cattle_id"), tag, c("รหัสไมโครชิป", "microchip_no"), c("โปรแกรม", "program_name"),
    c("ขั้นที่", "step_no", "int"), c("ขั้นตอน", "step_name"), c("ยา", "drug"), c("ขนาดยา", "dose"), c("วิธีให้", "route"), c("กำหนดเวลา", "scheduled_at", "datetime"),
    c("ยอมคลาดเคลื่อน (ชม.)", "tolerance_hours", "num"), c("สถานะขั้นตอน", "step_status"), c("เวลาปฏิบัติจริง", "performed_at", "datetime"),
    c("คลาดเคลื่อน (ชม.)", "deviation_hours", "num"), c("อยู่ในกรอบเวลา", "within_window_text"), c("RFID ที่สแกน", "scanned_rfid"), c("ผู้ปฏิบัติ", "performed_by"), c("หมายเหตุ", "note"),
  ] },
  { sheet: "บันทึกการผสมเทียม", table: "inseminations", pk: "ai_id", cols: [
    c("ai_id", "ai_id"), c("cattle_id", "cattle_id"), tag, c("วันที่พบอาการเป็นสัด", "heat_date", "date"), c("วันที่ผสมเทียม", "ai_date", "date"), c("เวลาผสม", "ai_time", "time"),
    c("รหัสน้ำเชื้อพ่อพันธุ์", "sire_code"), c("สายพันธุ์พ่อพันธุ์", "sire_breed"), c("ผู้ผสมเทียม", "inseminator"), c("อาการเป็นสัดที่พบ", "heat_signs"),
    c("วันที่คาดว่าจะกลับสัด", "expected_return_heat_date", "date"), c("วันที่ควรตรวจท้อง", "preg_check_due_date", "date"), c("ผลตรวจท้อง", "preg_check_result"),
    c("กำหนดคลอดโดยประมาณ", "expected_calving_date", "date"), c("ผลลัพธ์", "outcome"), ...rec, c("รูปถ่าย", "photo_url"), c("หมายเหตุ", "note"),
    c("รหัสล็อตน้ำเชื้อ", "semen_lot_code"), c("เวลาละลายน้ำเชื้อ", "thaw_time", "time"), c("อุณหภูมิน้ำละลาย (°C)", "thaw_temp_c", "num"),
    c("ระยะเวลาละลาย (วินาที)", "thaw_seconds", "num"), c("เวลาสอดน้ำเชื้อ", "insertion_time", "time"), c("ละลายถึงสอด (นาที)", "thaw_to_insert_minutes", "num"),
    c("ประเมินเทคนิคการละลาย", "thaw_assessment"), c("sync_program_id", "sync_program_id"), c("จำนวนหลอดที่ใช้", "straws_used", "int"), c("ถังที่ใช้", "tank_used"),
  ] },
  { sheet: "บันทึกการเกิด", table: "births", pk: "birth_id", cols: [
    c("birth_id", "birth_id"), c("cattle_id", "dam_id"), tag, c("ai_id", "ai_id"), c("วันที่คลอด", "calving_date", "date"), c("รหัสลูกโค", "calf_id"), c("เบอร์หูลูกโค", "calf_tag_no"),
    c("เพศลูกโค", "calf_sex"), c("สายพันธุ์ลูกโค", "calf_breed"), c("น้ำหนักแรกเกิด", "birth_weight_kg", "num"), c("สภาพแรกเกิด", "birth_condition"),
    c("ลักษณะการเกิด", "calving_ease"), c("รกออกปกติหรือไม่", "placenta_normal"), c("สุขภาพแม่หลังคลอด", "dam_health"), c("สุขภาพลูกโค", "calf_health"), c("รูปถ่าย", "photo_url"), ...rec,
  ] },
  { sheet: "บันทึกสุขภาพโค", table: "health_records", pk: "health_id", cols: [
    c("health_id", "health_id"), c("cattle_id", "cattle_id"), tag, c("วันที่บันทึก", "record_date", "date"), c("ประเภทการป่วย", "illness_type"), c("อาการเบื้องต้น", "symptoms"),
    c("การวินิจฉัย", "diagnosis"), c("วิธีรักษา", "treatment"), c("ชื่อยา / วัคซีน", "drug_vaccine"), c("ปริมาณยา", "dose"), c("ค่าใช้จ่าย", "cost", "money"),
    c("สัตวแพทย์ / ผู้รักษา", "treated_by"), c("วันที่นัดติดตาม", "followup_date", "date"), c("ผลการรักษา", "result"), c("รูปถ่าย", "photo_url"), c("หมายเหตุ", "note"),
    c("ผู้บันทึก", "recorded_by"), c("วันที่ให้ยาครั้งสุดท้าย", "last_drug_date", "date"), c("ระยะหยุดยา (วัน)", "withdrawal_days", "int"), c("วันพ้นระยะหยุดยา", "withdrawal_end_date", "date"),
  ] },
  { sheet: "ตรวจระบบสืบพันธุ์", table: "repro_exams", pk: "exam_id", cols: [
    c("exam_id", "exam_id"), c("cattle_id", "cattle_id"), tag, c("วันที่ตรวจ", "exam_date", "date"), c("ผู้ตรวจ", "examiner"), c("วันหลังคลอด", "days_postpartum", "int"),
    c("สภาพมดลูก", "uterus_condition"), c("รังไข่ซ้าย", "left_ovary"), c("รังไข่ขวา", "right_ovary"), c("ถุงน้ำรังไข่", "ovarian_cyst"), c("ผลตรวจท้องอัลตราซาวด์", "ultrasound_result"),
    c("อายุครรภ์อัลตราซาวด์ (วัน)", "gestation_days", "int"), c("fit_for_breeding", "fit_for_breeding"), c("การรักษา / คำแนะนำ", "treatment_advice"),
    c("วันนัดตรวจซ้ำ", "recheck_date", "date"), c("หมายเหตุ", "note"), ...rec,
  ] },
  { sheet: "บันทึกน้ำหนักโค", table: "weights", pk: "weight_id", cols: [
    c("weight_id", "weight_id"), c("cattle_id", "cattle_id"), tag, c("วันที่ชั่ง", "weigh_date", "date"), c("น้ำหนัก", "weight_kg", "num"), c("น้ำหนักครั้งก่อน", "previous_weight_kg", "num"),
    c("น้ำหนักเพิ่ม", "gain_kg", "num"), c("จำนวนวันจากการชั่งครั้งก่อน", "days_since_previous", "int"), c("น้ำหนักเพิ่มเฉลี่ยต่อวัน", "avg_daily_gain_text"), c("หมายเหตุ", "note"), ...rec,
  ] },
  { sheet: "บันทึกต้นทุนรายตัว", table: "costs", pk: "cost_id", cols: [
    c("cost_id", "cost_id"), c("cattle_id", "cattle_id"), tag, c("lot_no", "lot_no"), c("วันที่เกิดต้นทุน", "cost_date", "date"), c("ประเภทต้นทุน", "cost_type"),
    c("รายละเอียด", "description"), c("จำนวนเงิน", "amount", "money"), c("ต้นทุนระหว่างปี", "interim_cost", "money"), ...rec, c("ประเภท", "category"),
  ] },
  { sheet: "บันทึกการตัดจำหน่าย", table: "disposals", pk: "disposal_id", cols: [
    c("รหัสรายการ", "disposal_id"), c("cattle_id", "cattle_id"), tag, c("ประเภท", "disposal_type"), c("วันที่ขาย / ตัดจำหน่าย", "disposal_date", "date"), c("ชื่อผู้ซื้อ", "buyer_name"),
    c("น้ำหนักขาย", "sale_weight_kg", "num"), c("ราคาต่อกิโลกรัม", "price_per_kg", "num"), c("ยอดขายรวม", "sale_total", "money"), c("ต้นทุนสะสม", "accumulated_cost", "money"),
    c("กำไร / ขาดทุน", "profit_loss", "money"), c("สาเหตุการตัดจำหน่าย", "reason"), c("สถานะการชำระเงิน", "payment_status"), ...rec,
  ] },
  { sheet: "บันทึกการซื้อคืน", table: "member_buybacks", pk: "buyback_id", cols: [
    c("buyback_id", "buyback_id"), c("cattle_id", "cattle_id"), tag, c("วันที่ซื้อคืน", "buyback_date", "date"), c("ซื้อคืนจาก", "seller_name"),
    c("น้ำหนักซื้อคืน", "weight_kg", "num"), c("ราคาต่อกิโลกรัม", "price_per_kg", "num"), c("ราคาซื้อคืน", "total_price", "money"),
    c("สถานที่เลี้ยงหลังซื้อคืน", "location_after"), c("อ้างอิงใบขาย", "disposal_id"), c("หมายเหตุ", "note"), ...rec,
  ] },
  { sheet: "วัตถุดิบอาหาร", table: "feed_ingredients", pk: "ing_id", cols: [
    c("ing_id", "ing_id"), c("ชื่อวัตถุดิบ", "name"), c("ประเภทวัตถุดิบ", "ingredient_type"), c("วัตถุแห้ง DM (%)", "dm_pct", "num"), c("โปรตีน CP (%DM)", "cp_pct_dm", "num"),
    c("TDN (%DM)", "tdn_pct_dm", "num"), c("ราคาต่อกก. (บาท)", "price_per_kg", "num"), c("วัตถุดิบท้องถิ่น", "is_local", "yes_no"), c("ใช้ได้สูงสุด (%)", "max_pct", "num"), c("หมายเหตุ", "note"), ...rec,
  ] },
  { sheet: "สูตรอาหาร TMR", table: "tmr_formulas", pk: "formula_id", cols: [
    c("formula_id", "formula_id"), c("ชื่อสูตร", "name"), c("โปรตีนเป้าหมาย (%)", "target_cp_pct", "num"), c("โปรตีนที่คำนวณได้ (%DM)", "calculated_cp_pct_dm", "num"),
    c("TDN (%DM)", "tdn_pct_dm", "num"), c("วัตถุแห้ง (%)", "dm_pct", "num"), c("ต้นทุนต่อกก. (บาท)", "cost_per_kg", "num"), c("ส่วนผสม (JSON)", "ingredients", "json"),
    c("กลุ่มโค/คอก", "target_group"), c("สถานะสูตร", "status"), c("หมายเหตุ", "note"), ...rec,
  ] },
  { sheet: "QC วัตถุดิบ", table: "feed_qc", pk: "qc_id", cols: [
    c("qc_id", "qc_id"), c("วันที่ตรวจ", "test_date", "date"), c("วัตถุดิบ", "ingredient"), c("ล็อต/ผู้จำหน่าย", "lot_supplier"), c("ใช้กับกลุ่มโค", "target_group"),
    c("ความชื้น (%)", "moisture_pct", "num"), c("Aflatoxin (ppb)", "aflatoxin_ppb", "num"), c("Zearalenone (ppb)", "zearalenone_ppb", "num"), c("วิธีตรวจ", "test_method"),
    c("ผลประเมิน QC", "result"), c("เหตุผลประเมิน", "result_reason"), c("ผู้ตรวจ", "tested_by"), c("หมายเหตุ", "note"), ...rec,
  ] },
  { sheet: "MOU รับซื้อลูกโค", table: "mou_purchases", pk: "mou_id", cols: [
    c("mou_id", "mou_id"), c("วันที่รับซื้อ", "purchase_date", "date"), c("farmer_id", "farmer_id"), c("ชื่อเกษตรกร", "farmer_name"), c("cattle_id", "cattle_id"), tag,
    c("สายพันธุ์ตาม MOU", "mou_breed"), c("เกรดลูกโค", "calf_grade"), c("น้ำหนักหย่านม (กก.)", "weaning_weight_kg", "num"), c("ราคาฐาน (บาท)", "base_price", "num"),
    c("น้ำหนักส่วนเกิน (กก.)", "excess_weight_kg", "num"), c("อัตราส่วนเกิน (บาท/กก.)", "excess_rate_per_kg", "num"), c("ราคารับซื้อรวม (บาท)", "total_price", "num"),
    c("สถานะรับซื้อ", "status"), c("หมายเหตุ", "note"), ...rec,
  ] },
  { sheet: "แต้มสะสมหมุนเวียน", table: "point_transactions", pk: "txn_id", cols: [
    c("txn_id", "txn_id"), c("วันที่ทำรายการ", "txn_date", "date"), c("farmer_id", "farmer_id"), c("ชื่อเกษตรกร", "farmer_name"), c("ประเภทรายการ", "txn_type"), c("รายการ", "item"),
    c("ปริมาณ", "quantity", "num"), c("หน่วย", "unit"), c("อัตราแต้มต่อหน่วย", "points_per_unit", "num"), c("แต้ม", "points", "num"), c("แต้มคงเหลือ", "balance", "num"), c("หมายเหตุ", "note"), ...rec,
  ] },
  // บันทึกประวัติ: เพิ่มอย่างเดียว ไม่โหลดของเก่าขึ้นมา
  { sheet: "บันทึกการแจ้งเตือน", table: "notification_logs", pk: "id", appendOnly: true, cols: [
    c("เวลา", "sent_at", "datetime"), c("บทบาท", "role"), c("ผู้รับ", "recipient"), c("จำนวนรายการ", "item_count", "int"), c("ข้อความ", "message"), c("ผล", "result"),
  ] },
  { sheet: "บันทึกการเข้าใช้งาน", table: "activity_logs", pk: "log_id", appendOnly: true, cols: [
    c("log_id", "log_id"), c("timestamp", "logged_at", "datetime"), c("user_email", "user_email"), c("action_type", "action_type"), c("ชื่อเมนู", "menu_name"),
    c("รหัสรายการที่เกี่ยวข้อง", "related_id"), c("ค่าเดิม", "old_value"), c("ค่าใหม่", "new_value"), c("อุปกรณ์ / รายละเอียดเพิ่มเติม", "detail"),
  ] },
];
