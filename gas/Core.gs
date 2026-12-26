// Core.gs — สำเนาจาก wc-cattle-system/code.gs (ไฟล์ล่าสุดจาก Apps Script 13/12/2569) สำหรับโปรเจกต์ WC_Beef_Vercel_API
// ต่างจากต้นฉบับจุดเดียว: เปลี่ยนชื่อ doGet เป็น coreDoGet_ เพื่อไม่ชนกับ doGet ใน Code.gs
/**
 * ระบบบริหารจัดการธุรกิจโคเนื้อ WC — สหกรณ์การเกษตรวังชิ้น จำกัด
 * CATTLE_MASTER เป็นฐานข้อมูลหลัก (Single Source of Truth) + Login ผ่าน USER_CONFIG
 *
 * เวอร์ชัน 2026-12 (เพิ่มโมดูล):
 *  1) สูตรอาหาร TMR 14/16/18% + QC วัตถุดิบ (ความชื้น / Aflatoxin / Zearalenone)
 *  2) ทะเบียนเกษตรกร + PDPA (consent_pdpa_at) + พิกัดฟาร์ม + LINE User ID + แจ้งเตือน 3 บทบาท/Escalation
 *  3) MOU รับซื้อคืนลูกโคหย่านม + แต้มเศรษฐกิจหมุนเวียน (มูลโค/ปุ๋ยหมัก ↔ วัตถุดิบอาหาร)
 *  4) โปรแกรมเหนี่ยวนำการเป็นสัด (Estrus Synchronization) + ยิง RFID ยืนยันทุกขั้น
 *  5) คลังน้ำเชื้อ + Cold Chain (ระดับ LN2, การละลายน้ำเชื้อ)
 *  6) ตรวจระบบสืบพันธุ์ (อัลตราซาวด์) + ระยะหยุดยา (Withdrawal) + บล็อกการขายที่ยังไม่พ้นระยะ
 *  7) แดชบอร์ด Submission Rate × Conception Rate + คัดกรองฝูง A/B/C
 *  8) หน้า Traceability (?page=trace&id=...) + ใบรับรองสายเลือด (Pedigree)
 *
 * ชีตใหม่และคอลัมน์ใหม่จะถูกสร้างอัตโนมัติเมื่อเปิดแอปครั้งแรก (หรือรัน setupSystem() ด้วยมือ 1 ครั้ง)
 */
const APP = {
  title: 'ระบบบริหารจัดการธุรกิจโคเนื้อ WC',
  spreadsheetId: '',
  dashboardLimitDays: 14,
  schemaVersion: '2026-12-v6'
};

// ==========================================================================
// ค่าตั้งค่าที่ปรับได้ (ตรวจสอบตัวเลขที่ระบุ "ต้องยืนยัน" ก่อนใช้งานจริง)
// ==========================================================================
const CONFIG = {
  sessionDays: 7,
  pdpaVersion: 'PDPA-WC-v1 (2569)',
  vwpDays: 45,            // ระยะพักหลังคลอดก่อนนับว่าพร้อมผสม (Voluntary Waiting Period)
  cycleDays: 21,
  cycleCount: 6,
  targetConceptionRate: 70,
  escalateAfterDays: 2,   // งานเลยกำหนดกี่วันจึงยกระดับไปเจ้าหน้าที่สหกรณ์
  farmerNotifyAheadDays: 3,
  withdrawalBlockTypes: ['ขายออก'], // ประเภทการจำหน่ายที่ต้องพ้นระยะหยุดยาก่อน
  cull: { failedServicesC: 3, failedServicesB: 2, costC: 60000, costB: 45000, daysOpenC: 365, daysOpenB: 150, bcsLow: 2.5, bcsHigh: 4 },
  thaw: { waterMin: 35, waterMax: 37, secMin: 40, secMax: 60, maxMinutesToAI: 15 },
  ln2: { tanks: ['ถัง LN2-1', 'ถัง LN2-2', 'ถัง LN2-3'], fieldTanks: ['ถังสนาม 1', 'ถังสนาม 2'], defaultMinCm: 12, warnDays: 7, staleDays: 7 },
  semenExpiryWarnDays: 60,
  semenLowStraws: 2,
  // เกณฑ์ QC (ค่าตั้งต้นอ้างอิง FDA action level สำหรับ Aflatoxin และ EU 2006/576/EC สำหรับ Zearalenone — ต้องยืนยันกับมาตรฐานกรมปศุสัตว์)
  qc: {
    moistureWarn: 13, moistureMax: 14,
    aflatoxin: { 'แม่พันธุ์': 20, 'ลูกโค': 20, 'พ่อพันธุ์': 20, 'โคขุน': 300 },
    zearalenone: { 'แม่พันธุ์': 250, 'ลูกโค': 250, 'พ่อพันธุ์': 500, 'โคขุน': 500 }
  },
  // MOU รับซื้อคืนลูกโคหย่านม — excessRatePerKg ต้องยืนยันตามสัญญาจริง
  mou: {
    baseWeightKg: 110,
    excessRatePerKg: 100,
    prices: {
      'วากิว': { A: 20000, B: 18500, C: 17000 },
      'แองกัส': { A: 15000, B: 15000, C: 15000 }
    }
  },
  // แต้มหมุนเวียน (1 แต้ม ≈ 1 บาท) — อัตราตั้งต้น ต้องยืนยันกับคณะกรรมการ
  points: {
    earn: { 'มูลโคแห้ง': { unit: 'กก.', rate: 1.5 }, 'ปุ๋ยหมักมูลโค': { unit: 'กก.', rate: 3 } },
    redeem: { 'มันเส้น': { unit: 'กก.', rate: 9 }, 'ข้าวโพดบด': { unit: 'กก.', rate: 11 }, 'กากปาล์ม': { unit: 'กก.', rate: 7 }, 'อาหารข้น TMR': { unit: 'กก.', rate: 12 } }
  }
};

// โปรแกรมเหนี่ยวนำการเป็นสัด (h = ชั่วโมงนับจากเริ่ม, tol = คลาดเคลื่อนได้ ± ชม.)
// ขนาดยาเป็นค่าตามฉลากทั่วไป — สัตวแพทย์ต้องยืนยันตามผลิตภัณฑ์ที่ใช้จริง
const SYNC_PROTOCOLS = {
  OVSYNCH: {
    name: 'Ovsynch (GnRH–PGF2α–GnRH–TAI)',
    steps: [
      { h: 0, step: 'ฉีด GnRH ครั้งที่ 1', drug: 'GnRH (Gonadorelin 100 µg)', dose: '2 มล.', route: 'ฉีดเข้ากล้าม', tol: 4 },
      { h: 168, step: 'ฉีด PGF2α', drug: 'PGF2α (Cloprostenol 500 µg)', dose: '2 มล.', route: 'ฉีดเข้ากล้าม', tol: 4 },
      { h: 224, step: 'ฉีด GnRH ครั้งที่ 2 (56 ชม. หลัง PGF2α)', drug: 'GnRH (Gonadorelin 100 µg)', dose: '2 มล.', route: 'ฉีดเข้ากล้าม', tol: 4 },
      { h: 240, step: 'ผสมเทียมตั้งเวลา (TAI) 16 ชม. หลัง GnRH', drug: 'น้ำเชื้อแช่แข็ง', dose: '1 หลอด', route: 'สอดเข้าตัวมดลูก', tol: 4, isAI: true }
    ]
  },
  COSYNCH7_CIDR: {
    name: '7-day CO-Synch + CIDR (แม่โคเนื้อ)',
    steps: [
      { h: 0, step: 'ฉีด GnRH + สอด CIDR', drug: 'GnRH 100 µg + CIDR (Progesterone 1.38 g)', dose: '2 มล. + 1 อัน', route: 'ฉีดเข้ากล้าม / สอดช่องคลอด', tol: 6 },
      { h: 168, step: 'ถอด CIDR + ฉีด PGF2α', drug: 'PGF2α (Cloprostenol 500 µg)', dose: '2 มล.', route: 'ฉีดเข้ากล้าม', tol: 4 },
      { h: 231, step: 'ฉีด GnRH + ผสมเทียม (TAI) 60–66 ชม. หลังถอด CIDR', drug: 'GnRH 100 µg + น้ำเชื้อแช่แข็ง', dose: '2 มล. + 1 หลอด', route: 'ฉีดเข้ากล้าม / สอดเข้าตัวมดลูก', tol: 3, isAI: true }
    ]
  },
  COSYNCH5_CIDR: {
    name: '5-day CO-Synch + CIDR (PGF2α 2 เข็ม)',
    steps: [
      { h: 0, step: 'ฉีด GnRH + สอด CIDR', drug: 'GnRH 100 µg + CIDR (Progesterone 1.38 g)', dose: '2 มล. + 1 อัน', route: 'ฉีดเข้ากล้าม / สอดช่องคลอด', tol: 6 },
      { h: 120, step: 'ถอด CIDR + ฉีด PGF2α เข็มที่ 1', drug: 'PGF2α (Cloprostenol 500 µg)', dose: '2 มล.', route: 'ฉีดเข้ากล้าม', tol: 3 },
      { h: 128, step: 'ฉีด PGF2α เข็มที่ 2 (8 ชม. หลังเข็มแรก)', drug: 'PGF2α (Cloprostenol 500 µg)', dose: '2 มล.', route: 'ฉีดเข้ากล้าม', tol: 2 },
      { h: 192, step: 'ฉีด GnRH + ผสมเทียม (TAI) 72 ชม. หลังถอด CIDR', drug: 'GnRH 100 µg + น้ำเชื้อแช่แข็ง', dose: '2 มล. + 1 หลอด', route: 'ฉีดเข้ากล้าม / สอดเข้าตัวมดลูก', tol: 4, isAI: true }
    ]
  },
  PG2: {
    name: 'PGF2α 2 เข็ม ห่าง 11 วัน + TAI',
    steps: [
      { h: 0, step: 'ฉีด PGF2α เข็มที่ 1', drug: 'PGF2α (Cloprostenol 500 µg)', dose: '2 มล.', route: 'ฉีดเข้ากล้าม', tol: 6 },
      { h: 264, step: 'ฉีด PGF2α เข็มที่ 2', drug: 'PGF2α (Cloprostenol 500 µg)', dose: '2 มล.', route: 'ฉีดเข้ากล้าม', tol: 6 },
      { h: 340, step: 'ผสมเทียม (TAI) 72–80 ชม. หลังเข็มที่ 2 / ผสมตามสัด', drug: 'น้ำเชื้อแช่แข็ง', dose: '1 หลอด', route: 'สอดเข้าตัวมดลูก', tol: 4, isAI: true }
    ]
  }
};

const MODULES = {
  master: {
    key: 'master', title: 'ทะเบียนโค', icon: '🐂', sheetName: 'CATTLE_MASTER', primaryKey: 'cattle_id', prefix: 'WC-COW-',
    listColumns: ['cattle_id', 'cow_tag_no', 'ประเภทโค', 'เพศ', 'สายพันธุ์', 'อายุ(เดือน)', 'สถานะ', 'บอดี้สกอร์', 'กลุ่มคัดกรอง', 'ต้นทุนรวม'],
    required: ['cow_tag_no', 'ประเภทโค', 'เพศ', 'สถานะ']
  },
  ai: {
    key: 'ai', title: 'บันทึกผสมเทียม', icon: '🧬', sheetName: 'บันทึกการผสมเทียม', primaryKey: 'ai_id', prefix: 'AI-',
    listColumns: ['cow_tag_no', 'วันที่ผสมเทียม', 'ผู้ผสมเทียม', 'รหัสล็อตน้ำเชื้อ', 'ประเมินเทคนิคการละลาย', 'ผลตรวจท้อง', 'อายุครรภ์', 'ผลลัพธ์'],
    required: ['cattle_id', 'cow_tag_no', 'วันที่ผสมเทียม']
  },
  health: {
    key: 'health', title: 'สุขภาพโค', icon: '🩺', sheetName: 'บันทึกสุขภาพโค', primaryKey: 'health_id', prefix: 'HL-',
    listColumns: ['health_id', 'cow_tag_no', 'วันที่บันทึก', 'ประเภทการป่วย', 'ชื่อยา / วัคซีน', 'ระยะหยุดยา (วัน)', 'วันพ้นระยะหยุดยา', 'ผลการรักษา'],
    required: ['cattle_id', 'cow_tag_no', 'วันที่บันทึก', 'ประเภทการป่วย']
  },
  birth: {
    key: 'birth', title: 'บันทึกการเกิด', icon: '🐮', sheetName: 'บันทึกการเกิด', primaryKey: 'birth_id', prefix: 'BR-',
    listColumns: ['birth_id', 'cow_tag_no', 'วันที่คลอด', 'รหัสลูกโค', 'เพศลูกโค', 'อายุ(เดือน)', 'สภาพแรกเกิด'],
    required: ['cattle_id', 'cow_tag_no', 'วันที่คลอด', 'เพศลูกโค']
  },
  weight: {
    key: 'weight', title: 'น้ำหนักโค', icon: '⚖️', sheetName: 'บันทึกน้ำหนักโค', primaryKey: 'weight_id', prefix: 'WT-',
    listColumns: ['weight_id', 'cow_tag_no', 'วันที่ชั่ง', 'น้ำหนัก', 'น้ำหนักเพิ่มเฉลี่ยต่อวัน'],
    required: ['cattle_id', 'cow_tag_no', 'วันที่ชั่ง', 'น้ำหนัก']
  },
  cost: {
    key: 'cost', staffOnly: true, title: 'ต้นทุน', icon: '💰', sheetName: 'บันทึกต้นทุนรายตัว', primaryKey: 'cost_id', prefix: 'CO-',
    listColumns: ['cost_id', 'cow_tag_no', 'วันที่เกิดต้นทุน', 'ประเภทต้นทุน', 'จำนวนเงิน'],
    required: ['วันที่เกิดต้นทุน', 'ประเภทต้นทุน', 'จำนวนเงิน']
  },
  sale: {
    key: 'sale', staffOnly: true, title: 'การขาย', icon: '🧾', sheetName: 'บันทึกการตัดจำหน่าย', primaryKey: 'รหัสรายการ', prefix: 'SL-',
    listColumns: ['รหัสรายการ', 'cow_tag_no', 'ประเภท ', 'วันที่ขาย / ตัดจำหน่าย', 'ยอดขายรวม', 'กำไร / ขาดทุน'],
    required: ['cattle_id', 'cow_tag_no', 'ประเภท ', 'วันที่ขาย / ตัดจำหน่าย']
  },
  // ซื้อโคที่ขายให้สมาชิกไปเลี้ยงกลับเข้าฝูง — ใช้ cattle_id เดิม ไม่เพิ่มโคใหม่
  buyback: {
    key: 'buyback', staffOnly: true, title: 'ซื้อคืนจากสมาชิก', icon: '🔁', sheetName: 'MEMBER_BUYBACK', primaryKey: 'buyback_id', prefix: 'BB-',
    listColumns: ['buyback_id', 'cow_tag_no', 'วันที่ซื้อคืน', 'ซื้อคืนจาก', 'น้ำหนักซื้อคืน', 'ราคาซื้อคืน', 'อ้างอิงใบขาย'],
    required: ['cattle_id', 'cow_tag_no', 'วันที่ซื้อคืน']
  },
  // ---------------- โมดูลใหม่ ----------------
  repro_exam: {
    key: 'repro_exam', title: 'ตรวจระบบสืบพันธุ์', icon: '🔬', sheetName: 'REPRO_EXAM', primaryKey: 'exam_id', prefix: 'RX-', staffOnly: true,
    listColumns: ['exam_id', 'cow_tag_no', 'วันที่ตรวจ', 'สภาพมดลูก', 'ถุงน้ำรังไข่', 'ผลตรวจท้องอัลตราซาวด์', 'fit_for_breeding', 'วันนัดตรวจซ้ำ'],
    required: ['cattle_id', 'cow_tag_no', 'วันที่ตรวจ', 'fit_for_breeding']
  },
  sync: {
    key: 'sync', title: 'ตารางเหนี่ยวนำการเป็นสัด', icon: '⏱️', sheetName: 'SYNC_SCHEDULE', primaryKey: 'step_id', prefix: 'SY-', staffOnly: true, navHidden: true, noCreate: true,
    listColumns: ['step_id', 'program_id', 'cow_tag_no', 'ขั้นที่', 'ขั้นตอน', 'กำหนดเวลา', 'สถานะขั้นตอน', 'คลาดเคลื่อน (ชม.)', 'อยู่ในกรอบเวลา'],
    required: []
  },
  semen: {
    key: 'semen', title: 'คลังน้ำเชื้อ', icon: '🧊', sheetName: 'SEMEN_STOCK', primaryKey: 'semen_id', prefix: 'SM-', staffOnly: true, navHidden: true,
    listColumns: ['รหัสล็อตน้ำเชื้อ', 'ชื่อพ่อพันธุ์', 'สายพันธุ์พ่อพันธุ์', 'วันหมดอายุ', 'ถังไนโตรเจน', 'กระป๋อง (Canister)', 'คงเหลือ (หลอด)', 'สถานะล็อต'],
    required: ['รหัสล็อตน้ำเชื้อ', 'ชื่อพ่อพันธุ์', 'วันหมดอายุ', 'ถังไนโตรเจน', 'จำนวนรับเข้า (หลอด)']
  },
  ln2: {
    key: 'ln2', title: 'บันทึกระดับไนโตรเจนเหลว', icon: '🌡️', sheetName: 'LN2_LOG', primaryKey: 'ln2_id', prefix: 'LN-', staffOnly: true, navHidden: true,
    listColumns: ['ln2_id', 'วันที่วัด', 'ถังไนโตรเจน', 'ระดับ LN2 (ซม.)', 'เติม LN2 (ลิตร)', 'อัตราระเหย (ซม./วัน)', 'คาดว่าถึงขั้นต่ำ', 'สถานะถัง'],
    required: ['วันที่วัด', 'ถังไนโตรเจน', 'ระดับ LN2 (ซม.)']
  },
  semen_tx: {
    key: 'semen_tx', title: 'เบิก/คืนน้ำเชื้อ (ถังสนาม)', icon: '🧳', sheetName: 'SEMEN_TRANSFER', primaryKey: 'tx_id', prefix: 'ST-', staffOnly: true, navHidden: true,
    listColumns: ['tx_id', 'วันที่เบิก', 'ประเภทการเบิก', 'รหัสล็อตน้ำเชื้อ', 'จากถัง', 'ไปถัง', 'จำนวน (หลอด)', 'ผู้เบิก'],
    required: ['วันที่เบิก', 'ประเภทการเบิก', 'รหัสล็อตน้ำเชื้อ', 'จำนวน (หลอด)']
  },
  tmr: {
    key: 'tmr', title: 'สูตรอาหาร TMR', icon: '🌾', sheetName: 'TMR_FORMULA', primaryKey: 'formula_id', prefix: 'TMR-', staffOnly: true, navHidden: true,
    listColumns: ['formula_id', 'ชื่อสูตร', 'โปรตีนเป้าหมาย (%)', 'โปรตีนที่คำนวณได้ (%DM)', 'ต้นทุนต่อกก. (บาท)', 'กลุ่มโค/คอก', 'สถานะสูตร'],
    required: ['ชื่อสูตร']
  },
  feed_ing: {
    key: 'feed_ing', title: 'วัตถุดิบอาหารสัตว์', icon: '🌽', sheetName: 'FEED_INGREDIENTS', primaryKey: 'ing_id', prefix: 'ING-', staffOnly: true,
    listColumns: ['ชื่อวัตถุดิบ', 'ประเภทวัตถุดิบ', 'วัตถุแห้ง DM (%)', 'โปรตีน CP (%DM)', 'TDN (%DM)', 'ราคาต่อกก. (บาท)', 'วัตถุดิบท้องถิ่น'],
    required: ['ชื่อวัตถุดิบ', 'วัตถุแห้ง DM (%)', 'โปรตีน CP (%DM)', 'ราคาต่อกก. (บาท)']
  },
  feed_qc: {
    key: 'feed_qc', title: 'QC วัตถุดิบ', icon: '🧪', sheetName: 'FEED_QC', primaryKey: 'qc_id', prefix: 'QC-', staffOnly: true,
    listColumns: ['qc_id', 'วันที่ตรวจ', 'วัตถุดิบ', 'ล็อต/ผู้จำหน่าย', 'ความชื้น (%)', 'Aflatoxin (ppb)', 'Zearalenone (ppb)', 'ผลประเมิน QC'],
    required: ['วันที่ตรวจ', 'วัตถุดิบ', 'ใช้กับกลุ่มโค']
  },
  farmer: {
    key: 'farmer', title: 'ทะเบียนเกษตรกร', icon: '👨‍🌾', sheetName: 'FARMER_REGISTRY', primaryKey: 'farmer_id', prefix: 'FM-', staffOnly: true,
    listColumns: ['farmer_id', 'ชื่อ-สกุล', 'ชื่อฟาร์ม', 'เบอร์โทร', 'LINE User ID', 'consent_pdpa_at', 'สถานะสมาชิก'],
    required: ['ชื่อ-สกุล', 'ชื่อฟาร์ม']
  },
  mou: {
    key: 'mou', title: 'MOU รับซื้อลูกโค', icon: '🤝', sheetName: 'MOU_BUYBACK', primaryKey: 'mou_id', prefix: 'MOU-', staffOnly: true, navHidden: true,
    listColumns: ['mou_id', 'วันที่รับซื้อ', 'ชื่อเกษตรกร', 'cow_tag_no', 'สายพันธุ์ตาม MOU', 'เกรดลูกโค', 'น้ำหนักหย่านม (กก.)', 'ราคารับซื้อรวม (บาท)', 'สถานะรับซื้อ'],
    required: ['วันที่รับซื้อ', 'farmer_id', 'สายพันธุ์ตาม MOU', 'เกรดลูกโค', 'น้ำหนักหย่านม (กก.)']
  },
  points: {
    key: 'points', title: 'แต้มหมุนเวียน', icon: '♻️', sheetName: 'CIRCULAR_POINTS', primaryKey: 'txn_id', prefix: 'PT-', staffOnly: true,
    listColumns: ['txn_id', 'วันที่ทำรายการ', 'ชื่อเกษตรกร', 'ประเภทรายการ', 'รายการ', 'ปริมาณ', 'แต้ม', 'แต้มคงเหลือ'],
    required: ['วันที่ทำรายการ', 'farmer_id', 'ประเภทรายการ', 'รายการ', 'ปริมาณ']
  },
  breed: {
    key: 'breed', title: 'ตั้งค่าสายพันธุ์', icon: '🧬', sheetName: 'BREED_SETTINGS', primaryKey: 'breed_id', prefix: 'BR-', staffOnly: true,
    listColumns: ['breed_id', 'สายพันธุ์', 'ใช้งาน', 'หมายเหตุ'],
    required: ['สายพันธุ์']
  }
};

const OPTION_LISTS = {
  'ประเภทโค': ['แม่พันธุ์', 'โคขุน', 'ลูกโค', 'พ่อพันธุ์', 'อื่น ๆ'],
  'เพศ': ['เพศผู้', 'เพศเมีย'],
  'ใช้งาน': ['ใช่', 'ไม่ใช่'], // ชีทตั้งค่าสายพันธุ์: ไม่ใช่ = ซ่อนจากรายการเลือก
  'สถานะ': ['ใช้งาน', 'ท้องว่าง', 'รอตรวจท้อง', 'ตั้งท้อง', 'เลี้ยงลูก', 'เข้าขุน', 'ป่วย', 'พร้อมขาย', 'ขายออก', 'ตาย', 'คัดทิ้ง', 'โอนออก', '0-4 เดือน'],
  'บอดี้สกอร์': ['1', '1.5', '2', '2.5', '3', '3.5', '4', '4.5', '5'],
  'ผลตรวจท้อง': ['รอตรวจ', 'ท้อง', 'ไม่ท้อง'],
  'ประเภทการเบิก': ['เบิกไปถังสนาม', 'คืนเข้าถังหลัก', 'หลอดเสีย/ทิ้ง'],
  'ผลลัพธ์': ['รอตรวจ', 'ติดท้อง', 'ผสมไม่ติด', 'ผสมซ้ำ'],
  'ประเภทการป่วย': ['ป่วย', 'วัคซีน', 'ถ่ายพยาธิ', 'รักษา', 'ตรวจสุขภาพ', 'อื่น ๆ'],
  'ผลการรักษา': ['รอติดตาม', 'ดีขึ้น', 'หายแล้ว', 'ตาย'],
  'เพศลูกโค': ['เพศผู้', 'เพศเมีย'],
  'ประเภท ': ['ขายออก', 'ตาย', 'คัดทิ้ง', 'โอนออก'],
  'สภาพแรกเกิด': ['สมบูรณ์', 'ไม่สมบูรณ์', 'ปกติ', 'ตายแรกคลอด'],
  'ความยากง่ายในการคลอด': ['ปกติ', 'ไม่ปกติ', 'ยาก', 'ง่าย'],
  'รกออกปกติหรือไม่': ['ปกติ', 'ไม่ปกติ'],
  'สุขภาพแม่หลังคลอด': ['สมบูรณ์', 'ไม่สมบูรณ์', 'ปกติ', 'ไม่ปกติ'],
  'สุขภาพลูกโค': ['สมบูรณ์', 'ไม่สมบูรณ์', 'ปกติ', 'ไม่ปกติ'],
  'รหัสน้ำเชื้อพ่อพันธุ์': ['CASCO ANGUS', 'แองกัส (Angus)', 'บราห์มัน (Brahman)', 'ชาร์โรเลส์ (Charolais)', 'วากิว (Wagyu)', 'สิมเมนทอล (Simmental)', 'บีฟมาสเตอร์ (Beefmaster)', 'ฮินดูบราซิล (Indu Brazil)', 'อื่นๆ'],
  'สายพันธุ์พ่อพันธุ์': ['แองกัส (Angus)', 'บราห์มัน (Brahman)', 'ชาร์โรเลส์ (Charolais)', 'วากิว (Wagyu)', 'สิมเมนทอล (Simmental)', 'บีฟมาสเตอร์ (Beefmaster)', 'ฮินดูบราซิล (Indu Brazil)', 'อื่นๆ'],
  'ผู้บันทึก': ['จันทิรา', 'สุภาภรณ์', 'ประกาย', 'มณีรัตน์', 'อัญนิสราวรรณ'],
  // ใหม่
  'สภาพมดลูก': ['ปกติ', 'มดลูกอักเสบ (Endometritis)', 'มีหนอง (Pyometra)', 'มดลูกยังไม่เข้าอู่', 'อื่น ๆ'],
  'รังไข่ซ้าย': ['มี CL (คอร์ปัสลูเทียม)', 'มีฟอลลิเคิลเด่น', 'รังไข่ไม่ทำงาน (Inactive)', 'ถุงน้ำ (Cyst)'],
  'รังไข่ขวา': ['มี CL (คอร์ปัสลูเทียม)', 'มีฟอลลิเคิลเด่น', 'รังไข่ไม่ทำงาน (Inactive)', 'ถุงน้ำ (Cyst)'],
  'ถุงน้ำรังไข่': ['ไม่พบ', 'Follicular cyst', 'Luteal cyst'],
  'ผลตรวจท้องอัลตราซาวด์': ['ไม่ได้ตรวจ', 'ท้อง', 'ไม่ท้อง'],
  'fit_for_breeding': ['ใช่', 'ไม่ใช่'],
  'สถานะขั้นตอน': ['รอดำเนินการ', 'เสร็จแล้ว', 'ข้าม/ยกเลิก'],
  'สถานะล็อต': ['ใช้งาน', 'หมด', 'หมดอายุ', 'กักกัน/ตรวจสอบ'],
  'ประเภทวัตถุดิบ': ['แหล่งพลังงาน', 'แหล่งโปรตีน', 'อาหารหยาบ', 'แร่ธาตุ/อื่น ๆ'],
  'วัตถุดิบท้องถิ่น': ['ใช่', 'ไม่ใช่'],
  'ใช้กับกลุ่มโค': ['แม่พันธุ์', 'โคขุน', 'ลูกโค', 'พ่อพันธุ์'],
  'วิธีตรวจ': ['ชุดทดสอบเร็ว (Strip test)', 'ELISA', 'ส่งห้องแล็บ (HPLC)', 'เครื่องวัดความชื้น'],
  'สถานะสูตร': ['ใช้งาน', 'ทดลอง', 'เลิกใช้'],
  'รับแจ้งเตือน LINE': ['รับ', 'ไม่รับ'],
  'สถานะสมาชิก': ['ใช้งาน', 'พักการใช้งาน', 'ถอนความยินยอม'],
  'สายพันธุ์ตาม MOU': Object.keys(CONFIG.mou.prices),
  'เกรดลูกโค': ['A', 'B', 'C'],
  'สถานะรับซื้อ': ['ประเมินราคา', 'รับซื้อแล้ว', 'ยกเลิก'],
  'ประเภทรายการ': ['รับแต้ม (ส่งมูลโค/ปุ๋ยหมัก)', 'ใช้แต้ม (แลกวัตถุดิบอาหาร)', 'ปรับปรุงยอด']
};

// บังคับชนิดฟิลด์ (แก้กรณีชื่อหัวคอลัมน์มีคำว่า "วัน" แต่ไม่ใช่วันที่)
const FIELD_TYPES = {
  'น้ำหนักเพิ่มเฉลี่ยต่อวัน': 'text', 'อายุครรภ์': 'text',
  'ระยะหยุดยา (วัน)': 'number', 'วันหลังคลอด': 'number', 'อายุครรภ์อัลตราซาวด์ (วัน)': 'number', 'อัตราระเหย (ซม./วัน)': 'number',
  'อุณหภูมิน้ำละลาย (°C)': 'number', 'ระยะเวลาละลาย (วินาที)': 'number', 'ละลายถึงสอด (นาที)': 'number',
  'เวลาละลายน้ำเชื้อ': 'time', 'เวลาสอดน้ำเชื้อ': 'time',
  'กำหนดเวลา': 'text', 'เวลาปฏิบัติจริง': 'text', 'คาดว่าถึงขั้นต่ำ': 'text', 'consent_pdpa_at': 'text',
  'ยอมคลาดเคลื่อน (ชม.)': 'number', 'คลาดเคลื่อน (ชม.)': 'number', 'ขั้นที่': 'number',
  'จำนวนรับเข้า (หลอด)': 'number', 'ใช้ไปแล้ว (หลอด)': 'number', 'คงเหลือ (หลอด)': 'number',
  'จำนวนหลอดที่ใช้': 'number', 'จำนวน (หลอด)': 'number', 'เสีย/ทิ้ง (หลอด)': 'number', 'อยู่ถังสนาม (หลอด)': 'number',
  'ระดับ LN2 (ซม.)': 'number', 'ระดับขั้นต่ำ (ซม.)': 'number', 'เติม LN2 (ลิตร)': 'number', 'ระดับหลังเติม (ซม.)': 'number',
  'วัตถุแห้ง DM (%)': 'number', 'โปรตีน CP (%DM)': 'number', 'TDN (%DM)': 'number', 'ใช้ได้สูงสุด (%)': 'number',
  'โปรตีนเป้าหมาย (%)': 'number', 'โปรตีนที่คำนวณได้ (%DM)': 'number', 'วัตถุแห้ง (%)': 'number',
  'ความชื้น (%)': 'number', 'Aflatoxin (ppb)': 'number', 'Zearalenone (ppb)': 'number',
  'ละติจูด': 'number', 'ลองจิจูด': 'number', 'ปริมาณ': 'number', 'อัตราแต้มต่อหน่วย': 'number', 'แต้ม': 'number', 'แต้มคงเหลือ': 'number',
  'อัตราส่วนเกิน (บาท/กก.)': 'number',
  'ส่วนผสม (JSON)': 'textarea', 'การรักษา / คำแนะนำ': 'textarea', 'ที่อยู่ฟาร์ม': 'textarea'
};

// ฟิลด์ที่ระบบคำนวณเอง (แสดงแบบอ่านอย่างเดียวในฟอร์ม)
const AUTO_READONLY = [
  'อ้างอิงใบขาย',
  'ละลายถึงสอด (นาที)', 'ประเมินเทคนิคการละลาย', 'sync_program_id', 'วันพ้นระยะหยุดยา', 'วันหลังคลอด',
  'ใช้ไปแล้ว (หลอด)', 'คงเหลือ (หลอด)', 'เสีย/ทิ้ง (หลอด)', 'อยู่ถังสนาม (หลอด)', 'อัตราระเหย (ซม./วัน)', 'คาดว่าถึงขั้นต่ำ', 'สถานะถัง',
  'ผลประเมิน QC', 'เหตุผลประเมิน', 'consent_pdpa_at', 'ฉบับนโยบาย PDPA', 'ผู้รับความยินยอม',
  'ราคาฐาน (บาท)', 'น้ำหนักส่วนเกิน (กก.)', 'อัตราส่วนเกิน (บาท/กก.)', 'ราคารับซื้อรวม (บาท)', 'ชื่อเกษตรกร',
  'แต้ม', 'แต้มคงเหลือ', 'อัตราแต้มต่อหน่วย', 'หน่วย', 'กลุ่มคัดกรอง', 'เหตุผลคัดกรอง',
  'program_id', 'โปรแกรม', 'ขั้นที่', 'ขั้นตอน', 'ยา', 'ขนาดยา', 'วิธีให้', 'กำหนดเวลา', 'ยอมคลาดเคลื่อน (ชม.)',
  'เวลาปฏิบัติจริง', 'คลาดเคลื่อน (ชม.)', 'อยู่ในกรอบเวลา', 'RFID ที่สแกน', 'รหัสไมโครชิป_สแกน',
  'โปรตีนที่คำนวณได้ (%DM)', 'TDN (%DM)', 'วัตถุแห้ง (%)', 'ต้นทุนต่อกก. (บาท)', 'ส่วนผสม (JSON)'
];

// โครงสร้างชีต: headers = ชีตใหม่, addColumns = เพิ่มคอลัมน์ในชีตเดิม
// ===================== ชื่อชีทภาษาไทย =====================
// โค้ดทั้งระบบ (และ Index.html) ยังเรียกชีทด้วยชื่อเดิมภาษาอังกฤษเป็น "รหัสอ้างอิง"
// แล้วแปลงเป็นชื่อชีทจริงภาษาไทยที่จุดนี้จุดเดียว — ถ้าจะเปลี่ยนชื่อชีทอีก แก้แค่ใน SHEETS
const SHEETS = {
  CATTLE_MASTER: 'ทะเบียนโค',
  REPRO_EXAM: 'ตรวจระบบสืบพันธุ์',
  SYNC_SCHEDULE: 'โปรแกรมเหนี่ยวนำการเป็นสัด',
  SEMEN_STOCK: 'คลังน้ำเชื้อ',
  SEMEN_TRANSFER: 'เบิกจ่ายน้ำเชื้อ',
  LN2_LOG: 'บันทึกระดับไนโตรเจนเหลว',
  TMR_FORMULA: 'สูตรอาหาร TMR',
  FEED_INGREDIENTS: 'วัตถุดิบอาหาร',
  FEED_QC: 'QC วัตถุดิบ',
  FARMER_REGISTRY: 'ทะเบียนเกษตรกร',
  MOU_BUYBACK: 'MOU รับซื้อลูกโค',
  MEMBER_BUYBACK: 'บันทึกการซื้อคืน',
  CIRCULAR_POINTS: 'แต้มสะสมหมุนเวียน',
  NOTIFY_LOG: 'บันทึกการแจ้งเตือน',
  USER_CONFIG: 'ผู้ใช้งาน',
  USER_LOG: 'บันทึกการเข้าใช้งาน',
  BREED_SETTINGS: 'ตั้งค่าสายพันธุ์'
};
function sheetName_(name) { return SHEETS[name] || name; }
// หาชีทตามชื่อเดิม/ชื่อไทย — ถ้ายังมีแต่ชีทชื่อเดิม จะเปลี่ยนชื่อเป็นภาษาไทยให้ทันที (ข้อมูลอยู่ครบ ไม่สร้างชีทว่างซ้อน)
function getSheetTh_(ss, name) {
  const real = sheetName_(name);
  let sh = ss.getSheetByName(real);
  if (!sh && real !== name) {
    const old = ss.getSheetByName(name);
    if (old) { old.setName(real); sh = old; }
  }
  return sh;
}
function insertSheetTh_(ss, name) { return ss.insertSheet(sheetName_(name)); }
// รันครั้งเดียวจากเมนู Run เพื่อเปลี่ยนชื่อชีทเดิมทั้งหมดเป็นภาษาไทย (รันซ้ำได้ ไม่เสียหาย)
function renameSheetsToThai() {
  requireOwnerRun_();
  const ss = ss_();
  const log = [];
  Object.keys(SHEETS).forEach(function (k) {
    const old = ss.getSheetByName(k), neu = ss.getSheetByName(SHEETS[k]);
    if (old && !neu) { old.setName(SHEETS[k]); log.push(k + ' → ' + SHEETS[k]); }
    else if (old && neu) { log.push('⚠️ มีทั้ง ' + k + ' และ ' + SHEETS[k] + ' — ไม่ได้เปลี่ยน กรุณาตรวจสอบ'); }
  });
  Logger.log(log.length ? log.join('\n') : 'ไม่มีชีทที่ต้องเปลี่ยนชื่อ');
  return log;
}
// ===========================================================

// ป้ายภาษาไทยของคอลัมน์รหัส (ชื่อคอลัมน์ในชีทยังเป็นภาษาอังกฤษ เพื่อให้โค้ดอ้างอิงได้)
const COLUMN_LABELS = {
  cow_tag_no: 'เบอร์หูโค',
  cattle_id: 'รหัสโค',
  farmer_id: 'รหัสเกษตรกร',
  consent_pdpa_at: 'วันที่ยินยอม PDPA',
  fit_for_breeding: 'พร้อมผสมพันธุ์',
  ai_id: 'รหัสการผสมเทียม',
  cost_id: 'รหัสรายการต้นทุน',
  health_id: 'รหัสบันทึกสุขภาพ',
  birth_id: 'รหัสการคลอด',
  weight_id: 'รหัสการชั่งน้ำหนัก',
  step_id: 'รหัสขั้นตอน',
  sync_program_id: 'รหัสโปรแกรมเหนี่ยวนำ',
  exam_id: 'รหัสการตรวจ',
  semen_id: 'รหัสน้ำเชื้อ',
  ln2_id: 'รหัสบันทึก LN2', tx_id: 'เลขที่รายการเบิก',
  formula_id: 'รหัสสูตรอาหาร',
  qc_id: 'รหัส QC',
  mou_id: 'รหัส MOU',
  buyback_id: 'รหัสซื้อคืน',
  txn_id: 'รหัสรายการแต้ม',
  program_id: 'รหัสโปรแกรม',
  ing_id: 'รหัสวัตถุดิบ'
};

const SHEET_SCHEMAS = {
  'CATTLE_MASTER': { addColumns: ['farmer_id', 'พ่อพันธุ์', 'แม่ (cattle_id)', 'วันที่เริ่มขุน', 'กลุ่มคัดกรอง', 'เหตุผลคัดกรอง', 'ราคาซื้อเข้า', 'อายุ(เดือน)', 'วันที่แก้ไขล่าสุด'] },
  'บันทึกการผสมเทียม': { addColumns: ['รหัสล็อตน้ำเชื้อ', 'เวลาละลายน้ำเชื้อ', 'อุณหภูมิน้ำละลาย (°C)', 'ระยะเวลาละลาย (วินาที)', 'เวลาสอดน้ำเชื้อ', 'ละลายถึงสอด (นาที)', 'ประเมินเทคนิคการละลาย', 'sync_program_id', 'สายพันธุ์พ่อพันธุ์', 'จำนวนหลอดที่ใช้', 'ถังที่ใช้'] },
  'บันทึกสุขภาพโค': { addColumns: ['วันที่ให้ยาครั้งสุดท้าย', 'ระยะหยุดยา (วัน)', 'วันพ้นระยะหยุดยา'] },
  'REPRO_EXAM': { headers: ['exam_id', 'cattle_id', 'cow_tag_no', 'วันที่ตรวจ', 'ผู้ตรวจ', 'วันหลังคลอด', 'สภาพมดลูก', 'รังไข่ซ้าย', 'รังไข่ขวา', 'ถุงน้ำรังไข่', 'ผลตรวจท้องอัลตราซาวด์', 'อายุครรภ์อัลตราซาวด์ (วัน)', 'fit_for_breeding', 'การรักษา / คำแนะนำ', 'วันนัดตรวจซ้ำ', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'] },
  'SYNC_SCHEDULE': { headers: ['step_id', 'program_id', 'cattle_id', 'cow_tag_no', 'รหัสไมโครชิป', 'โปรแกรม', 'ขั้นที่', 'ขั้นตอน', 'ยา', 'ขนาดยา', 'วิธีให้', 'กำหนดเวลา', 'ยอมคลาดเคลื่อน (ชม.)', 'สถานะขั้นตอน', 'เวลาปฏิบัติจริง', 'คลาดเคลื่อน (ชม.)', 'อยู่ในกรอบเวลา', 'RFID ที่สแกน', 'ผู้ปฏิบัติ', 'หมายเหตุ'] },
  'SEMEN_STOCK': { headers: ['semen_id', 'รหัสล็อตน้ำเชื้อ', 'ชื่อพ่อพันธุ์', 'รหัสพ่อพันธุ์', 'สายพันธุ์พ่อพันธุ์', 'แหล่งที่มา/ผู้ผลิต', 'วันที่รับเข้า', 'วันหมดอายุ', 'ถังไนโตรเจน', 'กระป๋อง (Canister)', 'ก็อบเบล็ต/ชั้น', 'จำนวนรับเข้า (หลอด)', 'ใช้ไปแล้ว (หลอด)', 'คงเหลือ (หลอด)', 'ราคาต่อหลอด', 'สถานะล็อต', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'], addColumns: ['เสีย/ทิ้ง (หลอด)', 'อยู่ถังสนาม (หลอด)'] },
  'SEMEN_TRANSFER': { headers: ['tx_id', 'วันที่เบิก', 'ประเภทการเบิก', 'รหัสล็อตน้ำเชื้อ', 'ชื่อพ่อพันธุ์', 'จากถัง', 'ไปถัง', 'จำนวน (หลอด)', 'ผู้เบิก', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'] },
  'LN2_LOG': { headers: ['ln2_id', 'วันที่วัด', 'ถังไนโตรเจน', 'ระดับ LN2 (ซม.)', 'ระดับขั้นต่ำ (ซม.)', 'เติม LN2 (ลิตร)', 'ระดับหลังเติม (ซม.)', 'อัตราระเหย (ซม./วัน)', 'คาดว่าถึงขั้นต่ำ', 'สถานะถัง', 'ผู้วัด', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'] },
  'TMR_FORMULA': { headers: ['formula_id', 'ชื่อสูตร', 'โปรตีนเป้าหมาย (%)', 'โปรตีนที่คำนวณได้ (%DM)', 'TDN (%DM)', 'วัตถุแห้ง (%)', 'ต้นทุนต่อกก. (บาท)', 'ส่วนผสม (JSON)', 'กลุ่มโค/คอก', 'สถานะสูตร', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'] },
  'FEED_INGREDIENTS': { headers: ['ing_id', 'ชื่อวัตถุดิบ', 'ประเภทวัตถุดิบ', 'วัตถุแห้ง DM (%)', 'โปรตีน CP (%DM)', 'TDN (%DM)', 'ราคาต่อกก. (บาท)', 'วัตถุดิบท้องถิ่น', 'ใช้ได้สูงสุด (%)', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'], seed: seedIngredients_ },
  'FEED_QC': { headers: ['qc_id', 'วันที่ตรวจ', 'วัตถุดิบ', 'ล็อต/ผู้จำหน่าย', 'ใช้กับกลุ่มโค', 'ความชื้น (%)', 'Aflatoxin (ppb)', 'Zearalenone (ppb)', 'วิธีตรวจ', 'ผลประเมิน QC', 'เหตุผลประเมิน', 'ผู้ตรวจ', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'] },
  'FARMER_REGISTRY': { headers: ['farmer_id', 'ชื่อ-สกุล', 'ชื่อฟาร์ม', 'เบอร์โทร', 'ที่อยู่ฟาร์ม', 'ละติจูด', 'ลองจิจูด', 'LINE User ID', 'รับแจ้งเตือน LINE', 'consent_pdpa_at', 'ฉบับนโยบาย PDPA', 'ผู้รับความยินยอม', 'สถานะสมาชิก', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'] },
  'MOU_BUYBACK': { headers: ['mou_id', 'วันที่รับซื้อ', 'farmer_id', 'ชื่อเกษตรกร', 'cattle_id', 'cow_tag_no', 'สายพันธุ์ตาม MOU', 'เกรดลูกโค', 'น้ำหนักหย่านม (กก.)', 'ราคาฐาน (บาท)', 'น้ำหนักส่วนเกิน (กก.)', 'อัตราส่วนเกิน (บาท/กก.)', 'ราคารับซื้อรวม (บาท)', 'สถานะรับซื้อ', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'] },
  'MEMBER_BUYBACK': { headers: ['buyback_id', 'cattle_id', 'cow_tag_no', 'วันที่ซื้อคืน', 'ซื้อคืนจาก', 'น้ำหนักซื้อคืน', 'ราคาต่อกิโลกรัม', 'ราคาซื้อคืน', 'สถานที่เลี้ยงหลังซื้อคืน', 'อ้างอิงใบขาย', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'] },
  'CIRCULAR_POINTS': { headers: ['txn_id', 'วันที่ทำรายการ', 'farmer_id', 'ชื่อเกษตรกร', 'ประเภทรายการ', 'รายการ', 'ปริมาณ', 'หน่วย', 'อัตราแต้มต่อหน่วย', 'แต้ม', 'แต้มคงเหลือ', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'] },
  'NOTIFY_LOG': { headers: ['เวลา', 'บทบาท', 'ผู้รับ', 'จำนวนรายการ', 'ข้อความ', 'ผล'] },
  'BREED_SETTINGS': { headers: ['breed_id', 'สายพันธุ์', 'ใช้งาน', 'หมายเหตุ'], seed: seedBreeds_ }
};

const OUT_STATUSES = ['ขาย', 'ขายออก', 'จำหน่าย', 'ตัดจำหน่าย', 'ตาย', 'คัดทิ้ง', 'โอนออก', 'สูญหาย'];
const STAFF_ROLES = ['admin', 'user', 'staff', 'ผู้ดูแลระบบ', 'เจ้าหน้าที่', 'สัตวบาล', 'officer'];
const ADMIN_ROLES = ['admin', 'ผู้ดูแลระบบ'];

// ==========================================================================
// ENTRY POINT
// ==========================================================================
function coreDoGet_(e) {
  const p = (e && e.parameter) || {};
  if (p.page === 'trace') {
    let data;
    // หน้าลูกค้า: ไม่มี id = หน้าค้นหา, มี id = รหัสระบบ / เบอร์หู / ไมโครชิป
    const q = String(p.id || p.tag || '').trim();
    if (!q) {
      data = { found: false, mode: 'search' };
    } else {
      try { data = getTraceData_(resolveTraceId_(q)); } catch (err) { data = { found: false, error: err.message }; }
    }
    data = data || { found: false };
    data.query = q;
    try { data.searchUrl = ScriptApp.getService().getUrl(); } catch (err) { data.searchUrl = ''; }
    const t = HtmlService.createTemplateFromFile('Trace');
    t.dataJson = JSON.stringify(data).replace(/</g, '\\u003c');
    return t.evaluate()
      .setTitle('ตรวจสอบย้อนกลับโคเนื้อ น.เนื้อ | สหกรณ์การเกษตรวังชิ้น')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
    return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle(APP.title || 'ระบบบริหารโคเนื้อ')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ==========================================================================
// ป้องกันฟังก์ชันซ่อมบำรุง
// Apps Script ให้หน้าเว็บเรียกฟังก์ชันทุกตัวที่ชื่อไม่ลงท้ายด้วย _ ได้ (google.script.run)
// เว็บแอปตั้งเป็น "Anyone" + รันด้วยสิทธิ์เจ้าของ จึงต้องกันไม่ให้คนนอกสั่งรันฟังก์ชันกลุ่มนี้
// ==========================================================================
/** อนุญาตเฉพาะเจ้าของโปรเจกต์ที่กด Run จากหน้า Apps Script */
function requireOwnerRun_() {
  const active = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  const owner = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  if (!active || !owner || active !== owner) {
    throw new Error('❌ ฟังก์ชันนี้รันได้จากหน้า Apps Script โดยเจ้าของโปรเจกต์เท่านั้น');
  }
}

/** อนุญาตเมื่อถูกเรียกจาก Trigger ของโปรเจกต์นี้จริง หรือเจ้าของกด Run เอง */
function requireTriggerOrOwner_(e) {
  const uid = e && e.triggerUid ? String(e.triggerUid) : '';
  if (uid && ScriptApp.getProjectTriggers().some(function (t) { return t.getUniqueId() === uid; })) return;
  requireOwnerRun_();
}

/** รันครั้งเดียวจากหน้า Apps Script เพื่อสร้างชีต/คอลัมน์ใหม่ทั้งหมด */
function setupSystem() {
  requireOwnerRun_();
  ensureSchema_(true);
  Logger.log('สร้าง/ตรวจสอบโครงสร้างชีตเรียบร้อย (schema ' + APP.schemaVersion + ')');
}

// ==========================================================================
// LOGIN + SESSION TOKEN (HMAC) + PASSWORD HASH
// ==========================================================================
const PASS_SALT = 'WC_CATTLE_2569_SALT'; // ห้ามเปลี่ยนค่านี้หลังจากแปลงรหัสผ่านแล้ว

function getUserConfigSheet_() {
  return getSheetTh_(ss_(), 'USER_CONFIG');
}

function hashPassword_(plainText) {
  const raw = PASS_SALT + String(plainText || '').trim();
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
  return digest.map(function(b) {
    const hex = (b < 0 ? b + 256 : b).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  }).join('');
}

function isHashedPassword_(val) {
  return /^[a-f0-9]{64}$/i.test(String(val || '').trim());
}

function getSessionSecret_() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('SESSION_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('SESSION_SECRET', s); }
  return s;
}

function signToken_(payload) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, getSessionSecret_()));
}

function issueToken_(email) {
  const exp = Date.now() + CONFIG.sessionDays * 86400000;
  const payload = Utilities.base64EncodeWebSafe(String(email), Utilities.Charset.UTF_8) + '.' + exp;
  return payload + '.' + signToken_(payload);
}

function verifyToken_(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const payload = parts[0] + '.' + parts[1];
  if (signToken_(payload) !== parts[2]) return null;
  if (!(Number(parts[1]) > Date.now())) return null;
  try { return Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString('UTF-8'); } catch (e) { return null; }
}

/** ล้าง session ทุกเครื่อง (เช่น เมื่อสงสัยว่าบัญชีรั่วไหล) */
function resetAllSessions() {
  requireOwnerRun_();
  PropertiesService.getScriptProperties().deleteProperty('SESSION_SECRET');
  Logger.log('ล้าง session ทั้งหมดแล้ว ผู้ใช้ทุกคนต้องล็อกอินใหม่');
}

const LOGIN_FAIL_MSG_ = 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
const LOGIN_MAX_FAILS_ = 5;          // ใส่รหัสผิดได้กี่ครั้ง
const LOGIN_LOCK_SECONDS_ = 15 * 60; // ล็อกกี่วินาทีเมื่อผิดครบ

function loginFailKey_(email) {
  const d = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, 'login:' + email, Utilities.Charset.UTF_8);
  return 'LF_' + Utilities.base64EncodeWebSafe(d);
}
function loginFailCount_(email) { return Number(CacheService.getScriptCache().get(loginFailKey_(email)) || 0); }
function recordLoginFail_(email) {
  const n = loginFailCount_(email) + 1;
  CacheService.getScriptCache().put(loginFailKey_(email), String(n), LOGIN_LOCK_SECONDS_);
  return n;
}
function clearLoginFail_(email) { CacheService.getScriptCache().remove(loginFailKey_(email)); }

function verifyLogin(email, password) {
  try {
    const sheet = getUserConfigSheet_();
    if (!sheet) return { success: false, message: 'ไม่พบฐานข้อมูลผู้ใช้งาน (USER_CONFIG)' };
    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => String(h).trim().toLowerCase());
    const emailIdx = headers.findIndex(h => h === 'email' || h === 'อีเมล');
    const passIdx = headers.findIndex(h => h === 'password' || h === 'รหัสผ่าน');
    const nameIdx = headers.findIndex(h => h === 'name' || h === 'ชื่อ');
    const roleIdx = headers.findIndex(h => h === 'role' || h === 'สิทธิ์');
    const statusIdx = headers.findIndex(h => h === 'status' || h === 'สถานะ');
    const farmIdx = headers.findIndex(h => h.includes('ฟาร์ม') || h.includes('สมาชิก'));
    if (emailIdx === -1 || passIdx === -1) return { success: false, message: 'โครงสร้างตาราง USER_CONFIG ไม่ถูกต้อง' };

    const inputEmail = String(email || '').trim().toLowerCase();
    const inputPass = String(password || '').trim();
    if (!inputEmail || !inputPass) return { success: false, message: 'กรุณากรอกอีเมลและรหัสผ่านให้ครบถ้วน' };
    if (inputEmail.length > 200 || inputPass.length > 200) return { success: false, message: LOGIN_FAIL_MSG_ };

    // จำกัดการลองรหัสผิด (นับต่ออีเมล ไม่ว่าอีเมลนั้นจะมีในระบบหรือไม่)
    if (loginFailCount_(inputEmail) >= LOGIN_MAX_FAILS_) {
      return { success: false, message: 'ใส่รหัสผิดเกิน ' + LOGIN_MAX_FAILS_ + ' ครั้ง กรุณารอ 15 นาทีแล้วลองใหม่ หรือติดต่อผู้ดูแลระบบ' };
    }
    const fail = function () { recordLoginFail_(inputEmail); return { success: false, message: LOGIN_FAIL_MSG_ }; };
    const inputHash = hashPassword_(inputPass);

    for (let i = 1; i < data.length; i++) {
      const rowEmail = String(data[i][emailIdx]).trim();
      const rowPass = String(data[i][passIdx]).trim();
      const isActive = statusIdx > -1 ? String(data[i][statusIdx]).trim().toLowerCase() === 'active' : true;
      if (rowEmail.toLowerCase() === inputEmail) {
        let isMatch = false;
        if (isHashedPassword_(rowPass)) {
          isMatch = (rowPass.toLowerCase() === inputHash);
        } else if (rowPass !== '' && rowPass === inputPass) {
          isMatch = true;
          const cell = sheet.getRange(i + 1, passIdx + 1);
          cell.setNumberFormat('@');
          cell.setValue(inputHash);
        }
        if (!isMatch) return fail();
        // แจ้งว่าบัญชีถูกระงับเฉพาะเมื่อรหัสผ่านถูกต้องแล้ว (ไม่เปิดเผยข้อมูลบัญชีให้คนที่เดารหัส)
        if (!isActive) return { success: false, message: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ' };
        clearLoginFail_(inputEmail);
        return {
          success: true,
          token: issueToken_(rowEmail),
          user: {
            email: rowEmail,
            name: data[i][nameIdx] || 'ผู้ใช้งาน',
            role: String(data[i][roleIdx] || 'member').toLowerCase(),
            farm: farmIdx > -1 ? String(data[i][farmIdx] || '').trim() : ''
          }
        };
      }
    }
    return fail();
  } catch (error) {
    console.log('verifyLogin error: ' + error.message);
    return { success: false, message: 'ระบบเข้าสู่ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง' };
  }
}

function changePassword(clientToken, oldPassword, newPassword) {
  try {
    let user;
    try { user = getCurrentUser_(clientToken); } catch (e) { return { success: false, message: 'หมดเวลาเชื่อมต่อ กรุณาล็อกอินใหม่' }; }
    const email = String(user.email).trim().toLowerCase();
    const oldPass = String(oldPassword || '').trim();
    const newPass = String(newPassword || '').trim();
    if (!oldPass || !newPass) return { success: false, message: 'กรุณากรอกรหัสผ่านเดิมและรหัสผ่านใหม่ให้ครบถ้วน' };
    if (newPass.length < 4) return { success: false, message: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษรหรือตัวเลข' };
    if (oldPass === newPass) return { success: false, message: 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม' };

    const sheet = getUserConfigSheet_();
    if (!sheet) return { success: false, message: 'ไม่พบชีต USER_CONFIG' };
    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => String(h).trim().toLowerCase());
    const emailIdx = headers.findIndex(h => h === 'email' || h === 'อีเมล');
    const passIdx = headers.findIndex(h => h === 'password' || h === 'รหัสผ่าน');
    if (emailIdx === -1 || passIdx === -1) return { success: false, message: 'ไม่พบคอลัมน์อีเมลหรือรหัสผ่านใน USER_CONFIG' };
    const oldHash = hashPassword_(oldPass);

    for (let i = 1; i < data.length; i++) {
      const rowEmail = String(data[i][emailIdx]).trim();
      if (rowEmail.toLowerCase() === email) {
        const rowPass = String(data[i][passIdx]).trim();
        const oldMatches = isHashedPassword_(rowPass) ? (rowPass.toLowerCase() === oldHash) : (rowPass === oldPass);
        if (!oldMatches) return { success: false, message: 'รหัสผ่านเดิมไม่ถูกต้อง' };
        const cell = sheet.getRange(i + 1, passIdx + 1);
        cell.setNumberFormat('@');
        cell.setValue(hashPassword_(newPass));
        logAction_('CHANGE_PASSWORD', 'ผู้ใช้งาน', rowEmail);
        return { success: true, message: 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว' };
      }
    }
    return { success: false, message: 'ไม่พบบัญชีผู้ใช้งานนี้ในระบบ' };
  } catch (error) {
    return { success: false, message: 'เปลี่ยนรหัสผ่านไม่สำเร็จ: ' + error.message };
  }
}

function migrateAllPasswordsToHash() {
  requireOwnerRun_();
  const sheet = getUserConfigSheet_();
  if (!sheet) throw new Error('ไม่พบชีต USER_CONFIG');
  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(h => String(h).trim().toLowerCase());
  const passIdx = headers.findIndex(h => h === 'password' || h === 'รหัสผ่าน');
  if (passIdx === -1) throw new Error('ไม่พบคอลัมน์ รหัสผ่าน');
  if (data.length > 1) sheet.getRange(2, passIdx + 1, data.length - 1, 1).setNumberFormat('@');
  let converted = 0;
  for (let i = 1; i < data.length; i++) {
    const rawPass = String(data[i][passIdx] || '').trim();
    if (rawPass !== '' && !isHashedPassword_(rawPass)) {
      sheet.getRange(i + 1, passIdx + 1).setValue(hashPassword_(rawPass));
      converted++;
    }
  }
  Logger.log('แปลงรหัสผ่านเป็นแฮช SHA-256 สำเร็จจำนวน ' + converted + ' บัญชี');
}

/** ตรวจ token ที่หน้าเว็บส่งมา แล้วคืนข้อมูลผู้ใช้จาก USER_CONFIG */
let _CURRENT_USER_EMAIL = '';
function getCurrentUser_(clientToken) {
  const email = verifyToken_(clientToken);
  if (!email) throw new Error('หมดเวลาเชื่อมต่อ กรุณาล็อกอินใหม่');

  let userName = '', userRole = '', userFarm = '', isFound = false, isActive = true;
  try {
    let sheet = getUserConfigSheet_();
    if (!sheet) sheet = (function (x) { return x.getSheetByName(sheetName_('USER_CONFIG')) || x.getSheetByName('USER_CONFIG'); })(SpreadsheetApp.openById('1EjhCYqw_8v4yRr8hQ3gHCew6RTrewf0_D0QXEBLbYpo'));
    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => String(h).trim().toLowerCase());
    const emailIdx = headers.findIndex(h => h === 'email' || h === 'อีเมล');
    const nameIdx = headers.findIndex(h => h === 'name' || h === 'ชื่อ');
    const roleIdx = headers.findIndex(h => h === 'role' || h === 'สิทธิ์');
    const statusIdx = headers.findIndex(h => h === 'status' || h === 'สถานะ');
    const farmIdx = headers.findIndex(h => h.includes('ฟาร์ม') || h.includes('สมาชิก'));
    if (emailIdx > -1) {
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][emailIdx]).trim().toLowerCase() === String(email).trim().toLowerCase()) {
          userName = data[i][nameIdx] || email;
          userRole = String(data[i][roleIdx]).trim().toLowerCase();
          userFarm = farmIdx > -1 ? data[i][farmIdx] : '';
          if (statusIdx > -1) isActive = String(data[i][statusIdx]).trim().toLowerCase() === 'active';
          isFound = true; break;
        }
      }
    }
  } catch (e) { throw new Error('ระบบตรวจสอบสิทธิ์ขัดข้อง: ' + e.message); }
  if (!isFound) throw new Error('ไม่อนุญาตให้เข้าใช้งาน: ไม่พบอีเมล [' + email + '] ในระบบ');
  if (!isActive) throw new Error('ไม่อนุญาตให้เข้าใช้งาน: บัญชีถูกระงับ');
  _CURRENT_USER_EMAIL = email;
  return { email: email, name: userName, role: userRole, farm: String(userFarm).trim() };
}

function isStaff_(role) { return STAFF_ROLES.indexOf(String(role || '').trim().toLowerCase()) > -1; }
function isAdmin_(role) { return ADMIN_ROLES.indexOf(String(role || '').trim().toLowerCase()) > -1; }
function requireStaff_(user) { if (!isStaff_(user.role)) throw new Error('❌ สิทธิ์ไม่เพียงพอ: เมนูนี้สำหรับเจ้าหน้าที่สหกรณ์เท่านั้น'); }

// ==========================================================================
// INITIAL DATA + DASHBOARD
// ==========================================================================
function getInitialData(clientToken) {
  try {
    const user = getCurrentUser_(clientToken);
    try { ensureSchema_(false); } catch (e) { console.log('ensureSchema_: ' + e.message); } // ไม่ให้แอปเปิดไม่ได้เพราะชีตเสริม
    checkAndUpdateAutoStatus_();
    const optCache = {};
    const modulesConfig = Object.keys(MODULES).map(function(k) {
      const M = MODULES[k];
      return {
        key: M.key, title: M.title, icon: M.icon, primaryKey: M.primaryKey, sheetName: M.sheetName,
        listColumns: M.listColumns, fields: getFields_(M, optCache),
        staffOnly: !!M.staffOnly, navHidden: !!M.navHidden, noCreate: !!M.noCreate
      };
    });
    return { title: APP.title, user: user, modules: modulesConfig, config: clientConfig_(), dashboard: getDashboardData_() };
  } catch (err) { throw new Error('Initial Data Error: ' + err.message); }
}

function clientConfig_() {
  return {
    mou: CONFIG.mou, points: CONFIG.points, qc: CONFIG.qc, thaw: CONFIG.thaw, ln2: CONFIG.ln2,
    cull: CONFIG.cull, targetConceptionRate: CONFIG.targetConceptionRate, pdpaVersion: CONFIG.pdpaVersion,
    protocols: protocolsForClient_()
  };
}

function protocolsForClient_() {
  return Object.keys(SYNC_PROTOCOLS).map(function(k) {
    return { key: k, name: SYNC_PROTOCOLS[k].name, steps: SYNC_PROTOCOLS[k].steps };
  });
}

function checkAndUpdateAutoStatus_() {
  try {
    const today = startOfDay_(new Date());
    const masterData = getRecords_('master'); const birthData = getRecords_('birth');
    masterData.forEach(function(m) {
      const st = clean_(m['สถานะ']); const type = clean_(m['ประเภทโค']); const cid = m.cattle_id;
      // (เดิม: เลี้ยงลูกเกิน 60 วัน → ท้องว่าง) ยกเลิกแล้ว — ใช้กฎ 4 เดือนใน reproTargetState_ / dailyReproRun และแสดง "พร้อมผสม" บนแดชบอร์ดแทน
      if (type === 'ลูกโค' && (st === '0-4 เดือน' || st === 'ใช้งาน')) {
        if (parseAnyDate_(m['วันเกิด']) && calcAgeMonths_(m['วันเกิด']) >= 4) updateMaster_(cid, { 'สถานะ': 'พร้อมขาย' });
      }
    });
  } catch (e) {}
}

/** เรียกจากหน้าเว็บ (ต้องมี token) */
function getDashboardData(clientToken) {
  getCurrentUser_(clientToken);
  return getDashboardData_();
}

/** รอบปีบัญชีสหกรณ์: 1 เม.ย. – 31 มี.ค. ของปีถัดไป (คืนช่วงที่ครอบวันที่ที่ส่งเข้ามา) */
function fiscalYearRange_(refDate) {
  const ref = refDate || new Date();
  const startYear = ref.getMonth() >= 3 ? ref.getFullYear() : ref.getFullYear() - 1;
  const start = new Date(startYear, 3, 1);
  const endExclusive = new Date(startYear + 1, 3, 1);
  const be = startYear + 543;
  return { start: start, endExclusive: endExclusive, beYear: be,
    label: 'ปีบัญชี ' + be + ' (1 เม.ย. ' + be + ' – 31 มี.ค. ' + (be + 1) + ')' };
}

function getDashboardData_() {
  try {
    const master = getRecords_('master'); const ai = getRecords_('ai'); const birth = getRecords_('birth'); const health = getRecords_('health');
    let totalCattle = 0, readyToSellCount = 0, soldCount = 0, memberTotal = 0, memberCow = 0, memberCalf = 0, memberFat = 0;
    let hiredTotal = 0; const hiredByFarm = {}; // โคสหกรณ์ที่จ้างสมาชิกเลี้ยง (สถานที่เลี้ยง = ฟาร์มสมาชิก)
    let cowTotal = 0, cowEmpty = 0, cowPregnant = 0, cowWaiting = 0, cowNursing = 0, fatTotal = 0, fatMale = 0, fatFemale = 0;
    let calfTotal = 0, calfMale = 0, calfFemale = 0, calf0to4 = 0, calfReadyToSell = 0, bcsLow = 0, bcsGood = 0, bcsFat = 0, bcsUnknown = 0;
    master.forEach(function(r) {
      const st = clean_(r['สถานะ']); const ty = clean_(r['ประเภทโค']); const sex = clean_(r['เพศ']); const owner = String(r['กลุ่มเจ้าของ'] || 'สหกรณ์').trim();
      if (['ขาย', 'ขายออก', 'จำหน่าย', 'ตัดจำหน่าย'].includes(st)) { soldCount++; return; }
      if (['ตาย', 'คัดทิ้ง', 'โอนออก', 'สูญหาย'].includes(st)) return;
      if (owner !== 'สหกรณ์' && owner !== '') {
        memberTotal++;
        if (ty === 'แม่พันธุ์') memberCow++; else if (ty === 'ลูกโค') memberCalf++; else if (ty === 'โคขุน') memberFat++;
        return;
      }
      totalCattle++;
      if (clean_(r['สถานที่เลี้ยง']) === 'ฟาร์มสมาชิก') {
        const farm = clean_(r['ชื่อฟาร์ม/สมาชิก']) || 'ไม่ระบุผู้เลี้ยง';
        hiredTotal++; hiredByFarm[farm] = (hiredByFarm[farm] || 0) + 1;
      }
      if (st === 'พร้อมขาย' || st === 'พร้อมจำหน่าย') readyToSellCount++;
      const isFemale = (sex === 'เพศเมีย' || sex === 'เมีย' || sex.toLowerCase() === 'f');
      if (ty === 'แม่พันธุ์') {
        cowTotal++;
        if (st === 'ตั้งท้อง') cowPregnant++; else if (st === 'รอตรวจท้อง' || st === 'รอตรวจ') cowWaiting++; else if (st === 'เลี้ยงลูก') cowNursing++; else cowEmpty++;
        const bcsStr = clean_(r['บอดี้สกอร์']);
        if (bcsStr !== '') { const v = Number(bcsStr); if (v < 2.5) bcsLow++; else if (v <= 3.5) bcsGood++; else bcsFat++; } else { bcsUnknown++; }
      } else if (ty === 'โคขุน') { fatTotal++; if (isFemale) fatFemale++; else fatMale++; }
      else if (ty === 'ลูกโค') {
        calfTotal++; if (isFemale) calfFemale++; else calfMale++;
        if (st === '0-4 เดือน' || st === 'แรกเกิด') calf0to4++;
        if (st === 'พร้อมขาย' || st === 'หย่านม') calfReadyToSell++;
      }
    });
    // อัตราผสมติด: นับเฉพาะการผสมเทียมที่ 'วันที่ผสมเทียม' อยู่ในรอบปีบัญชีสหกรณ์ (1 เม.ย. – 31 มี.ค.) ปัจจุบัน
    // ใช้ประเมินผลงานสัตวบาล — ผลตรวจท้องที่ออกหลัง 31 มี.ค. ยังนับเข้าปีที่ผสม
    const fy = fiscalYearRange_(new Date());
    let aiTotalTested = 0, aiPregnant = 0, aiFailed = 0, aiWait = 0, aiNoDate = 0;
    ai.forEach(function(r) {
      const d = parseAnyDate_(r['วันที่ผสมเทียม']);
      if (!d) { aiNoDate++; return; }
      if (d < fy.start || d >= fy.endExclusive) return;
      const res = aiResult_(r);
      if (res === 'P') { aiPregnant++; aiTotalTested++; } else if (res === 'F') { aiFailed++; aiTotalTested++; } else aiWait++;
    });
    const monthlyDataMap = {};
    const processDate = function(r, df, ty) {
      const d = parseAnyDate_(r[df]);
      if (d) {
        const y = d.getFullYear(); const m = d.getMonth();
        if (y > 2026 || (y === 2026 && m >= 3)) {
          const k = y + '-' + String(m).padStart(2, '0');
          if (!monthlyDataMap[k]) monthlyDataMap[k] = { ai: 0, birth: 0, y: y, m: m };
          monthlyDataMap[k][ty]++;
        }
      }
    };
    ai.forEach(r => processDate(r, 'วันที่ผสมเทียม', 'ai')); birth.forEach(r => processDate(r, 'วันที่คลอด', 'birth'));
    const mNames = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const mStats = Object.keys(monthlyDataMap).sort().map(function(k) { const d = monthlyDataMap[k]; return { month: mNames[d.m] + ' ' + (d.y + 543), ai: d.ai, birth: d.birth }; });
    if (mStats.length === 0) mStats.push({ month: 'เม.ย. 2569', ai: 0, birth: 0 });
    let alerts = getAlerts_(ai, birth, health, master);
    try { alerts = alerts.concat(getExtraAlerts_(master)); } catch (e) {}
    // แม่พันธุ์เลี้ยงลูกที่คลอดเกิน READY_TO_BREED_DAYS วันและยังไม่ผสมเทียมหลังคลอด = พร้อมผสม (นับเพื่อแสดงผลเท่านั้น ไม่แก้สถานะ)
    let cowReadyToBreed = 0;
    try {
      const RX = buildReproIndex_();
      master.forEach(function(r) {
        if (clean_(r['ประเภทโค']) !== 'แม่พันธุ์' || clean_(r['สถานะ']) !== 'เลี้ยงลูก') return;
        const owner = String(r['กลุ่มเจ้าของ'] || 'สหกรณ์').trim();
        if (owner !== 'สหกรณ์' && owner !== '') return;
        const id = clean_(r.cattle_id), lb = RX.birth[id];
        if (!lb) return;
        const aiSince = (RX.ai[id] || []).some(function(a) { return a.d > lb; });
        if (!aiSince && (RX.today - lb) / 86400000 >= REPRO_RULES.READY_TO_BREED_DAYS) cowReadyToBreed++;
      });
    } catch (e) { console.warn('cowReadyToBreed: ' + e); }
    return {
      overview: {
        total: totalCattle, readyToSell: readyToSellCount, sold: soldCount, memberStats: { total: memberTotal, cow: memberCow, calf: memberCalf, fat: memberFat },
        hired: { total: hiredTotal, byFarm: Object.keys(hiredByFarm).map(function(k) { return { farm: k, n: hiredByFarm[k] }; }).sort(function(a, b) { return b.n - a.n || a.farm.localeCompare(b.farm, 'th'); }) },
        cow: { total: cowTotal, pregnant: cowPregnant, waiting: cowWaiting, empty: cowEmpty, nursing: cowNursing, readyToBreed: cowReadyToBreed, bcs: { low: bcsLow, good: bcsGood, fat: bcsFat, unknown: bcsUnknown } },
        fat: { total: fatTotal, male: fatMale, female: fatFemale }, calf: { total: calfTotal, male: calfMale, female: calfFemale, age0to4: calf0to4, readyToSell: calfReadyToSell }
      },
      aiStats: { rate: aiTotalTested > 0 ? Math.round((aiPregnant / aiTotalTested) * 100) : 0, totalTested: aiTotalTested, pregnant: aiPregnant, failed: aiFailed, waiting: aiWait, noDate: aiNoDate, fyLabel: fy.label, fyYear: fy.beYear },
      monthlyStats: mStats, alerts: alerts
    };
  } catch (err) { throw new Error('Dashboard Error: ' + err.message); }
}

// ==========================================================================
// GENERIC CRUD
// ==========================================================================
function listRecords(key, limit, clientToken) {
  try {
    const m = MODULES[key]; if (!m) throw new Error('ไม่พบโมดูล: ' + key);
    const currentUser = getCurrentUser_(clientToken);
    if (m.staffOnly) requireStaff_(currentUser);
    let recs = getRecords_(key).map(r => Object.assign({}, r));
    const today = startOfDay_(new Date());
    if (currentUser.role === 'member' || currentUser.role === 'สมาชิก') {
      recs = recs.filter(r => String(r['ชื่อฟาร์ม/สมาชิก'] || r['ชื่อฟาร์ม'] || '').trim() === currentUser.farm);
    }
    if (key === 'ai') {
      recs.forEach(function(r) {
        const res = clean_(r['ผลตรวจท้อง']);
        if (res === 'ท้อง' || res === 'ตั้งท้อง') {
          const ad = parseAnyDate_(r['วันที่ผสมเทียม']);
          if (ad) { const days = Math.floor((today - ad) / 86400000); r['อายุครรภ์'] = Math.floor(days / 30) + ' เดือน ' + (days % 30) + ' วัน'; } else r['อายุครรภ์'] = '-';
        } else r['อายุครรภ์'] = '-';
      });
    }
    if (key === 'birth') recs.forEach(function(r) { r['อายุ(เดือน)'] = parseAnyDate_(r['วันที่คลอด']) ? calcAgeMonths_(r['วันที่คลอด']) : '-'; });
    return { module: { key: m.key, title: m.title }, records: recs.slice(Math.max(recs.length - (limit || 800), 0)).reverse(), total: recs.length };
  } catch (err) { throw new Error('List Records Error: ' + err.message); }
}

function getCattleOptions(clientToken) {
  const currentUser = getCurrentUser_(clientToken); let recs = getRecords_('master');
  if (currentUser.role === 'member' || currentUser.role === 'สมาชิก') recs = recs.filter(r => String(r['ชื่อฟาร์ม/สมาชิก'] || r['ชื่อฟาร์ม'] || '').trim() === currentUser.farm);
  return recs.map(function(r) {
    return { cattle_id: r.cattle_id, cow_tag_no: r.cow_tag_no, microchip: r['รหัสไมโครชิป'] || '', type: clean_(r['ประเภทโค']), status: clean_(r['สถานะ']), sex: clean_(r['เพศ']), pen: clean_(r['สถานที่เลี้ยง']), owner: clean_(r['กลุ่มเจ้าของ']), breeding: isBreedingFemale_(r) };
  });
}

function saveRecord(key, record, clientToken) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const currentUser = getCurrentUser_(clientToken);
    if (!isStaff_(currentUser.role)) throw new Error('❌ คุณไม่มีสิทธิ์บันทึกหรือแก้ไขข้อมูลในส่วนนี้ได้ค่ะ');
    const m = MODULES[key]; if (!m) throw new Error('ไม่พบโมดูล: ' + key);
    const sh = getSheet_(m.sheetName); const headers = getHeaders_(sh); const pk = m.primaryKey;
    const existing = record[pk] ? (getRecords_(key).find(r => String(r[pk]) === String(record[pk])) || null) : null;
    if (!record[pk]) record[pk] = generateId_(key);
    const now = new Date();
    if (!record['วันที่บันทึก'] && headers.indexOf('วันที่บันทึก') > -1) record['วันที่บันทึก'] = formatDate_(now);
    if (!record['ผู้บันทึก'] && headers.indexOf('ผู้บันทึก') > -1) record['ผู้บันทึก'] = currentUser.name;

    // ทำให้วันที่ทุกฟิลด์ชนิด date อยู่ในรูปแบบ dd/MM/yyyy (พ.ศ.) ก่อนคำนวณ
    headers.forEach(function(h) {
      if (fieldType_(h) === 'date' && record[h]) { const dt = parseAnyDate_(record[h]); if (dt) record[h] = formatDate_(dt); }
    });

    preSave_(key, record, currentUser, existing);

    const rowIndex = findRowIndex_(sh, pk, record[pk]);
    const rowValues = headers.map(function(h) { const v = record[h]; return (v === undefined || v === null) ? '' : v; });
    let isNew = false;
    if (rowIndex > 0) { sh.getRange(rowIndex, 1, 1, headers.length).setValues([rowValues]); logAction_('UPDATE', m.title, record[pk]); }
    else { sh.appendRow(rowValues); logAction_('CREATE', m.title, record[pk]); isNew = true; }
    invalidate_();
    afterSave_(key, record, currentUser, isNew);
    return { ok: true, id: record[pk], record: record, dashboard: getDashboardData_() };
  } catch (err) {
    throw new Error('Save Record Error: ' + err.message);
  } finally {
    lock.releaseLock();
  }
}

/** ประเภทการจำหน่ายจริง: ช่อง "ประเภท" ในชีตขายมักใส่ชนิดโค (โคขุน/โคขุนเมีย) หรือเว้นว่าง — ให้ถือเป็น "ขายออก" */
const SALE_OUT_TYPES = ['ขายออก', 'ตาย', 'คัดทิ้ง', 'โอนออก'];
function saleOutType_(record) {
  const t = clean_(record['ประเภท '] || record['ประเภท']);
  return SALE_OUT_TYPES.indexOf(t) > -1 ? t : 'ขายออก';
}

/** คำนวณ/ตรวจสอบก่อนบันทึก */
function preSave_(key, record, user, existing) {
  if (key === 'master') {
    if (record['วันเกิด']) record['อายุ(เดือน)'] = calcAgeMonths_(record['วันเกิด']);
  }
  if (key === 'ai') {
    const d = parseAnyDate_(record['วันที่ผสมเทียม']);
    if (d) { record['วันที่ควรตรวจท้อง'] = addDays_(d, 60); record['กำหนดคลอดโดยประมาณ'] = addDays_(d, 283); record['วันที่คาดว่าจะกลับสัด'] = addDays_(d, 21); }
    if (!record['ผลลัพธ์']) record['ผลลัพธ์'] = 'รอตรวจ';
    if (!record['ผลตรวจท้อง']) record['ผลตรวจท้อง'] = 'รอตรวจ';
    if (record['ผลตรวจท้อง'] === 'ไม่ท้อง') { record['กำหนดคลอดโดยประมาณ'] = ''; record['ผลลัพธ์'] = 'ผสมไม่ติด'; }
    else if (record['ผลตรวจท้อง'] === 'ท้อง') record['ผลลัพธ์'] = 'ติดท้อง';
    // ล็อตน้ำเชื้อ
    let lot = clean_(record['รหัสล็อตน้ำเชื้อ']);
    // บันทึกใหม่ที่เลือกแค่พ่อพันธุ์ → ระบบเลือกล็อตที่ใกล้หมดอายุก่อน (FEFO) ให้ เพื่อตัดสต็อกได้ถูกต้อง
    if (!lot && !existing && clean_(record['รหัสน้ำเชื้อพ่อพันธุ์'])) {
      const want = clean_(record['รหัสน้ำเชื้อพ่อพันธุ์']);
      const pick = availableSemenLots_().find(function(s) { return s.sire === want || s.sireCode === want; });
      if (pick) { lot = pick.lot; record['รหัสล็อตน้ำเชื้อ'] = lot; }
    }
    // บันทึกผสมเทียมใหม่ต้องมีล็อตน้ำเชื้อเสมอ เพื่อให้ตัดสต็อกได้ถูกต้อง
    if (!lot && !existing) {
      const wantSire = clean_(record['รหัสน้ำเชื้อพ่อพันธุ์']);
      throw new Error(wantSire
        ? 'ไม่พบล็อตน้ำเชื้อของพ่อพันธุ์ ' + wantSire + ' ที่ยังมีหลอดคงเหลือและยังไม่หมดอายุ — กรุณารับน้ำเชื้อเข้าคลังหรือเลือกล็อตอื่นก่อนบันทึก'
        : 'กรุณาเลือกล็อตน้ำเชื้อก่อนบันทึกการผสมเทียม เพื่อให้ระบบตัดสต็อกได้ถูกต้อง');
    }
    if (lot) {
      const stock = safeRecords_('semen').find(s => clean_(s['รหัสล็อตน้ำเชื้อ']) === lot);
      if (!stock) throw new Error('ไม่พบล็อตน้ำเชื้อ ' + lot + ' ในคลัง');
      const exp = parseAnyDate_(stock['วันหมดอายุ']);
      if (exp && d && d > exp) throw new Error('ล็อตน้ำเชื้อ ' + lot + ' หมดอายุแล้ว (' + stock['วันหมดอายุ'] + ')');
      const isSameLotEdit = existing && clean_(existing['รหัสล็อตน้ำเชื้อ']) === lot;
      // ตรวจยอดคงเหลือในถังที่เลือก (ว่าง = ถังหลักของล็อต) ตามจำนวนหลอดที่ใช้
      const sBal = semenBalances_({ skipAi: existing ? existing.ai_id : null })[lot];
      const need = strawsOf_(record);
      const useTank = clean_(record['ถังที่ใช้']) || clean_(stock['ถังไนโตรเจน']);
      record['จำนวนหลอดที่ใช้'] = need;
      record['ถังที่ใช้'] = useTank;
      const leftInTank = semenInTank_(sBal, useTank);
      const sameAsBefore = isSameLotEdit && (clean_(existing['ถังที่ใช้']) || clean_(stock['ถังไนโตรเจน'])) === useTank && need <= strawsOf_(existing);
      if (!sameAsBefore && need > leftInTank) throw new Error('ล็อตน้ำเชื้อ ' + lot + ' ใน ' + useTank + ' เหลือ ' + leftInTank + ' หลอด ไม่พอสำหรับ ' + need + ' หลอด' + (leftInTank <= 0 ? ' (ถ้าใช้น้ำเชื้อจากถังสนาม ให้เลือก "ถังที่ใช้" เป็นถังสนามนั้น)' : ''));
      // รหัสน้ำเชื้อ + สายพันธุ์พ่อพันธุ์ ยึดตามคลังน้ำเชื้อเสมอ
      record['รหัสน้ำเชื้อพ่อพันธุ์'] = clean_(stock['ชื่อพ่อพันธุ์']) || clean_(stock['รหัสพ่อพันธุ์']) || record['รหัสน้ำเชื้อพ่อพันธุ์'] || '';
      if (clean_(stock['สายพันธุ์พ่อพันธุ์'])) record['สายพันธุ์พ่อพันธุ์'] = clean_(stock['สายพันธุ์พ่อพันธุ์']);
    }
    // ไม่มีล็อต (เช่น บันทึกเก่า) → สายพันธุ์พ่อพันธุ์ยึดตามพ่อพันธุ์ในคลังน้ำเชื้อ
    if (!lot && clean_(record['รหัสน้ำเชื้อพ่อพันธุ์'])) {
      const want = clean_(record['รหัสน้ำเชื้อพ่อพันธุ์']);
      const sm = safeRecords_('semen').find(function(s) { return clean_(s['ชื่อพ่อพันธุ์']) === want || clean_(s['รหัสพ่อพันธุ์']) === want; });
      if (sm && clean_(sm['สายพันธุ์พ่อพันธุ์'])) record['สายพันธุ์พ่อพันธุ์'] = clean_(sm['สายพันธุ์พ่อพันธุ์']);
    }
    record['จำนวนหลอดที่ใช้'] = strawsOf_(record);
    evalThaw_(record);
  }
  if (key === 'health') {
    const days = num_(record['ระยะหยุดยา (วัน)']);
    const base = parseAnyDate_(record['วันที่ให้ยาครั้งสุดท้าย']) || parseAnyDate_(record['วันที่บันทึก']) || new Date();
    if (record['วันที่ให้ยาครั้งสุดท้าย']) record['วันที่ให้ยาครั้งสุดท้าย'] = formatDate_(parseAnyDate_(record['วันที่ให้ยาครั้งสุดท้าย']) || base);
    record['วันพ้นระยะหยุดยา'] = days && days > 0 ? addDays_(base, days) : '';
  }
  if (key === 'birth' && !record['รหัสลูกโค']) record['รหัสลูกโค'] = generateId_('master');
  if (key === 'buyback') preSaveBuyback_(record, existing);
  if (key === 'sale') {
    // ขายซ้ำตัวเดิมได้ต่อเมื่อมีการซื้อคืนหลังการขายครั้งก่อน (กันบันทึกขายซ้ำ)
    if (!existing && record.cattle_id) {
      const prev = outstandingSale_(record.cattle_id);
      if (prev) throw new Error('โคเบอร์ ' + record.cow_tag_no + ' (' + record.cattle_id + ') มีบันทึกขาย/ตัดจำหน่ายแล้ว ' + prev['รหัสรายการ'] + ' วันที่ ' + prev[SALE_DATE_] + ' — ถ้าซื้อคืนมาแล้ว ให้บันทึก "ซื้อคืนจากสมาชิก" ก่อนขายอีกครั้ง');
    }
    const tot = (Number(record['น้ำหนักขาย']) || 0) * (Number(record['ราคาต่อกิโลกรัม']) || 0);
    if (tot > 0) record['ยอดขายรวม'] = tot;
    // ยังไม่มีต้นทุน → เว้นกำไร/ขาดทุนว่าง (ไม่นับยอดขายทั้งก้อนเป็นกำไร)
    record['กำไร / ขาดทุน'] = num_(record['ต้นทุนสะสม']) === null ? '' : (num_(record['ยอดขายรวม']) || 0) - num_(record['ต้นทุนสะสม']);
    const saleType = saleOutType_(record); // ใส่ชนิดโคก็ยังต้องตรวจระยะหยุดยา
    if (CONFIG.withdrawalBlockTypes.indexOf(saleType) > -1 && record.cattle_id) {
      const saleDate = parseAnyDate_(record['วันที่ขาย / ตัดจำหน่าย']) || startOfDay_(new Date());
      const wd = getWithdrawalStatus_(record.cattle_id, null, saleDate);
      if (!wd.clear) throw new Error('⛔ โคตัวนี้ยังไม่พ้นระยะหยุดยา (' + (wd.drug || 'ยา') + ') — ขายเข้าโรงเชือดได้ตั้งแต่ ' + wd.until + ' (มาตรฐาน GAP)');
    }
  }
  if (key === 'repro_exam') {
    const ed = parseAnyDate_(record['วันที่ตรวจ']) || new Date();
    const lastBirth = getRecords_('birth').filter(b => b.cattle_id === record.cattle_id).map(b => parseAnyDate_(b['วันที่คลอด'])).filter(x => x && x <= ed).sort((a, b) => b - a)[0];
    record['วันหลังคลอด'] = lastBirth ? Math.floor((startOfDay_(ed) - lastBirth) / 86400000) : '';
  }
  if (key === 'semen') {
    const lot = clean_(record['รหัสล็อตน้ำเชื้อ']);
    const dup = safeRecords_('semen').find(s => clean_(s['รหัสล็อตน้ำเชื้อ']) === lot && s.semen_id !== record.semen_id);
    if (dup) throw new Error('รหัสล็อต ' + lot + ' มีอยู่แล้วในคลัง (' + dup.semen_id + ')');
    const sb = semenBalances_()[lot];
    applySemenStatus_(record, sb ? sb.used : 0, sb ? sb.damaged : 0, sb ? sb.inField : 0);
  }
  if (key === 'semen_tx') {
    const lot = clean_(record['รหัสล็อตน้ำเชื้อ']);
    const stock = safeRecords_('semen').find(s => clean_(s['รหัสล็อตน้ำเชื้อ']) === lot);
    if (!stock) throw new Error('ไม่พบล็อตน้ำเชื้อ ' + lot + ' ในคลัง');
    const n = num_(record['จำนวน (หลอด)']);
    if (!(n > 0) || Math.floor(n) !== n) throw new Error('จำนวนหลอดต้องเป็นจำนวนเต็มมากกว่า 0');
    record['จำนวน (หลอด)'] = n;
    record['ชื่อพ่อพันธุ์'] = clean_(stock['ชื่อพ่อพันธุ์']) || clean_(stock['รหัสพ่อพันธุ์']);
    if (!clean_(record['ผู้เบิก']) && user && user.name) record['ผู้เบิก'] = user.name;
    const mainTank = clean_(stock['ถังไนโตรเจน']);
    const type = clean_(record['ประเภทการเบิก']);
    if (type === 'เบิกไปถังสนาม') {
      if (!clean_(record['จากถัง'])) record['จากถัง'] = mainTank;
      if (!clean_(record['ไปถัง'])) throw new Error('กรุณาเลือก "ไปถัง" (ถังสนามที่รับน้ำเชื้อ)');
    } else if (type === 'คืนเข้าถังหลัก') {
      if (!clean_(record['ไปถัง'])) record['ไปถัง'] = mainTank;
      if (!clean_(record['จากถัง'])) throw new Error('กรุณาเลือก "จากถัง" (ถังสนามที่นำน้ำเชื้อกลับมา)');
    } else if (type === 'หลอดเสีย/ทิ้ง') {
      if (!clean_(record['จากถัง'])) record['จากถัง'] = mainTank;
      record['ไปถัง'] = '';
    } else throw new Error('กรุณาเลือกประเภทการเบิก');
    const fromTank = clean_(record['จากถัง']);
    if (fromTank === clean_(record['ไปถัง'])) throw new Error('ถังต้นทางและปลายทางต้องไม่ใช่ถังเดียวกัน');
    const left = semenInTank_(semenBalances_({ skipTx: record.tx_id })[lot], fromTank);
    if (n > left) throw new Error(fromTank + ' มีล็อต ' + lot + ' เหลือ ' + left + ' หลอด ไม่พอสำหรับ ' + n + ' หลอด');
  }
  if (key === 'ln2') evalLn2_(record);
  if (key === 'feed_qc') evalQc_(record);
  if (key === 'farmer') {
    const hadConsent = existing && clean_(existing['consent_pdpa_at']);
    if (hadConsent) {
      record['consent_pdpa_at'] = existing['consent_pdpa_at'];
      record['ฉบับนโยบาย PDPA'] = existing['ฉบับนโยบาย PDPA'];
      record['ผู้รับความยินยอม'] = existing['ผู้รับความยินยอม'];
    } else if (record.pdpa_agree === 'yes') {
      record['consent_pdpa_at'] = formatDateTime_(new Date());
      record['ฉบับนโยบาย PDPA'] = CONFIG.pdpaVersion;
      record['ผู้รับความยินยอม'] = user.name;
    } else {
      throw new Error('ต้องได้รับความยินยอม PDPA จากเกษตรกรก่อนบันทึกข้อมูลส่วนบุคคล');
    }
    if (!record['สถานะสมาชิก']) record['สถานะสมาชิก'] = 'ใช้งาน';
    if (!record['รับแจ้งเตือน LINE']) record['รับแจ้งเตือน LINE'] = 'รับ';
    if (record['สถานะสมาชิก'] === 'ถอนความยินยอม') record['รับแจ้งเตือน LINE'] = 'ไม่รับ';
    const lat = num_(record['ละติจูด']), lng = num_(record['ลองจิจูด']);
    if ((lat !== null && (lat < 5 || lat > 21)) || (lng !== null && (lng < 97 || lng > 106))) throw new Error('พิกัดฟาร์มไม่อยู่ในประเทศไทย กรุณาตรวจสอบละติจูด/ลองจิจูด');
  }
  if (key === 'mou') {
    const calc = calcMou_(record['สายพันธุ์ตาม MOU'], record['เกรดลูกโค'], record['น้ำหนักหย่านม (กก.)']);
    record['ราคาฐาน (บาท)'] = calc.base; record['น้ำหนักส่วนเกิน (กก.)'] = calc.excessKg;
    record['อัตราส่วนเกิน (บาท/กก.)'] = calc.rate; record['ราคารับซื้อรวม (บาท)'] = calc.total;
    const f = findFarmer_(record.farmer_id); if (!f) throw new Error('ไม่พบเกษตรกรรหัส ' + record.farmer_id);
    record['ชื่อเกษตรกร'] = f['ชื่อ-สกุล'];
    if (!record['สถานะรับซื้อ']) record['สถานะรับซื้อ'] = 'ประเมินราคา';
  }
  if (key === 'points') computePoints_(record);
  if (key === 'tmr') {
    let items = [];
    try { items = JSON.parse(record['ส่วนผสม (JSON)'] || '[]'); } catch (e) { throw new Error('ข้อมูลส่วนผสมไม่ถูกต้อง'); }
    const res = calcMix_(items, ingredientMap_());
    record['โปรตีนที่คำนวณได้ (%DM)'] = res.cp; record['TDN (%DM)'] = res.tdn; record['วัตถุแห้ง (%)'] = res.dm; record['ต้นทุนต่อกก. (บาท)'] = res.costPerKg;
    if (!record['สถานะสูตร']) record['สถานะสูตร'] = 'ใช้งาน';
  }
}

// ---------- ซื้อคืนจากสมาชิก ----------
const SALE_DATE_ = 'วันที่ขาย / ตัดจำหน่าย';
function latestBy_(key, cid, dateField) {
  return safeRecords_(key).filter(r => r.cattle_id === cid && parseAnyDate_(r[dateField]))
    .sort((a, b) => parseAnyDate_(b[dateField]) - parseAnyDate_(a[dateField]))[0] || null;
}
/** วันที่ d มีการซื้อคืนในวันนั้นหรือหลังจากนั้นแล้วหรือไม่ */
function boughtBackSince_(cid, d) {
  const b = latestBy_('buyback', cid, 'วันที่ซื้อคืน');
  return !!(b && d && parseAnyDate_(b['วันที่ซื้อคืน']) >= d);
}
/** รายการขายล่าสุดที่ยังไม่ได้ซื้อคืน (null = ไม่มี) */
function outstandingSale_(cid) {
  const s = latestBy_('sale', cid, SALE_DATE_);
  return s && !boughtBackSince_(cid, parseAnyDate_(s[SALE_DATE_])) ? s : null;
}
function preSaveBuyback_(r, existing) {
  const d = parseAnyDate_(r['วันที่ซื้อคืน']);
  if (!d) throw new Error('กรุณาระบุวันที่ซื้อคืน');
  if (startOfDay_(d) > startOfDay_(new Date())) throw new Error('วันที่ซื้อคืนต้องไม่เกินวันนี้');
  ['น้ำหนักซื้อคืน', 'ราคาต่อกิโลกรัม', 'ราคาซื้อคืน'].forEach(function(f) {
    if (clean_(r[f]) !== '' && !(num_(r[f]) > 0)) throw new Error(f + ' ต้องเป็นตัวเลขมากกว่า 0');
  });
  const kg = num_(r['น้ำหนักซื้อคืน']), per = num_(r['ราคาต่อกิโลกรัม']);
  // กรอกราคารวมเองได้ (ราคาตกลงเหมา) — เว้นว่างไว้ระบบคำนวณให้
  if (clean_(r['ราคาซื้อคืน']) === '' && kg && per) r['ราคาซื้อคืน'] = Math.round(kg * per * 100) / 100;
  if (existing) {
    if (existing.cattle_id !== r.cattle_id) throw new Error('เปลี่ยนตัวโคในรายการซื้อคืนไม่ได้');
    if (formatDate_(parseAnyDate_(existing['วันที่ซื้อคืน'])) !== formatDate_(d)) throw new Error('แก้วันที่ซื้อคืนไม่ได้ เพราะใช้เรียงลำดับการขายและซื้อคืน');
    return;
  }
  const m = getRecords_('master').find(x => x.cattle_id === r.cattle_id);
  if (!m) throw new Error('ไม่พบโครหัส ' + r.cattle_id + ' ในทะเบียน');
  const st = clean_(m['สถานะ']), owner = clean_(m['กลุ่มเจ้าของ']);
  const sold = ['ขาย', 'ขายออก', 'จำหน่าย', 'ตัดจำหน่าย', 'โอนออก'].indexOf(st) > -1;
  const out = OUT_STATUSES.indexOf(st) > -1;
  const withMember = !out && owner !== '' && owner !== 'สหกรณ์';
  if (!sold && !withMember) throw new Error(out ? 'โคตัวนี้สถานะ "' + st + '" ซื้อคืนไม่ได้' : 'โคตัวนี้อยู่ในฝูงของสหกรณ์อยู่แล้ว ไม่ต้องบันทึกซื้อคืน');
  const sale = latestBy_('sale', r.cattle_id, SALE_DATE_);
  if (sale && startOfDay_(d) < startOfDay_(parseAnyDate_(sale[SALE_DATE_]))) throw new Error('วันที่ซื้อคืนต้องไม่ก่อนวันที่ขาย (' + sale[SALE_DATE_] + ')');
  if (sale) r['อ้างอิงใบขาย'] = sale['รหัสรายการ'];
  if (!clean_(r['ซื้อคืนจาก'])) r['ซื้อคืนจาก'] = clean_(sale && sale['ชื่อผู้ซื้อ']) || (withMember ? clean_(m['ชื่อฟาร์ม/สมาชิก']) : '');
}
/** โคกลับเข้าฝูงด้วยรหัสเดิม — ไม่แตะช่องต้นทุน (ฝ่ายบัญชีกรอกเอง) และไม่ลบประวัติการขาย */
function applyBuyback_(r) {
  const m = getRecords_('master').find(x => x.cattle_id === r.cattle_id) || {};
  const ups = { 'กลุ่มเจ้าของ': 'สหกรณ์' };
  // โคที่ยังมีสถานะในฝูง (สมาชิกฝากเลี้ยง) คงสถานะเดิม เช่น ตั้งท้อง
  if (OUT_STATUSES.indexOf(clean_(m['สถานะ'])) > -1) ups['สถานะ'] = clean_(m['ประเภทโค']) === 'แม่พันธุ์' ? 'ท้องว่าง' : 'เข้าขุน';
  const place = clean_(r['สถานที่เลี้ยงหลังซื้อคืน']);
  if (place) { ups['สถานที่เลี้ยง'] = place; ups['ชื่อฟาร์ม/สมาชิก'] = place; }
  if (num_(r['น้ำหนักซื้อคืน'])) ups['น้ำหนักล่าสุด'] = num_(r['น้ำหนักซื้อคืน']);
  updateMaster_(r.cattle_id, ups);
}

function afterSave_(key, record, user, isNew) {
  try {
    const cid = record.cattle_id;
    if (key === 'buyback' && isNew) applyBuyback_(record);
    if (key === 'semen' || key === 'ai' || key === 'semen_tx') recomputeSemenUsage_();
    if (key === 'mou' && record['สถานะรับซื้อ'] === 'รับซื้อแล้ว' && cid) {
      updateMaster_(cid, { 'กลุ่มเจ้าของ': 'สหกรณ์', 'ราคาซื้อเข้า': record['ราคารับซื้อรวม (บาท)'], 'แหล่งที่มา': 'รับซื้อคืนตาม MOU (' + record.mou_id + ')', 'วันที่ซื้อเข้า': record['วันที่รับซื้อ'] });
      recalcMasterCost_(cid);
    }
    if (!cid) return;
    if (key === 'cost') recalcMasterCost_(cid);
    if (key === 'ai') {
      // ไม่ส่ง LINE ทันที — รวมไว้ในสรุปเช้า 07:00 (sendDailyLineAlerts) เพื่อประหยัดโควตา
      const res = clean_(record['ผลตรวจท้อง']); const updateData = {};
      if (res === 'ท้อง' || res === 'ตั้งท้อง' || record['ผลลัพธ์'] === 'ติดท้อง') { updateData['สถานะ'] = 'ตั้งท้อง'; updateData['ประเภทโค'] = 'แม่พันธุ์'; }
      else if (res === 'ไม่ท้อง' || res === 'ผสมไม่ติด') updateData['สถานะ'] = 'ท้องว่าง';
      else updateData['สถานะ'] = 'รอตรวจท้อง';
      updateMaster_(cid, updateData);
      reclassifyOne_(cid);
    }
    if (key === 'birth') {
      // ไม่ส่ง LINE ทันที — รวมไว้ในสรุปเช้า 07:00 (sendDailyLineAlerts) เพื่อประหยัดโควตา
      ensureCalf_(record, user);
    }
    if (key === 'repro_exam') {
      const r = clean_(record['ผลตรวจท้องอัลตราซาวด์']);
      if (r === 'ท้อง' || r === 'ไม่ท้อง') {
        updateLatestPendingAi_(cid, r);
        updateMaster_(cid, { 'สถานะ': r === 'ท้อง' ? 'ตั้งท้อง' : 'ท้องว่าง' });
        reclassifyOne_(cid);
      }
    }
  } catch (err) { console.log('afterSave_ Error: ' + err.message); }
}

// เว็บ Vercel: ฝ่ายบัญชีกรอกต้นทุนเองทุกเดือน — ระบบไม่คำนวณ/เขียนทับต้นทุนรวมในทะเบียนโค
function recalcMasterCost_(cid) { return; }
function recalcMasterCostAuto_(cid) {
  const mRec = getRecords_('master').find(r => r.cattle_id === cid);
  const rows = getRecords_('cost').filter(r => r.cattle_id === cid);
  // กันข้อมูลหาย: ถ้าช่อง "จำนวนเงิน" ของโคตัวนี้ยังมีค่าที่ไม่ใช่ตัวเลข (เช่น สูตร VLOOKUP เดิม) จะไม่เขียนทับต้นทุนรวม
  if (rows.some(r => clean_(r['จำนวนเงิน']) !== '' && num_(r['จำนวนเงิน']) === null)) { console.log('ข้ามการคำนวณต้นทุน ' + cid + ': ledger มีค่าที่ไม่ใช่ตัวเลข'); return; }
  const pPrice = mRec ? (num_(mRec['ราคาซื้อเข้า']) || 0) : 0;
  const accCost = sum_(rows, 'จำนวนเงิน');
  updateMaster_(cid, { 'ต้นทุนสะสม': accCost, 'ต้นทุนรวม': pPrice + accCost });
}

function updateLatestPendingAi_(cid, result) {
  const rows = getRecords_('ai').filter(a => a.cattle_id === cid && aiResult_(a) === 'W')
    .sort((a, b) => (parseAnyDate_(b['วันที่ผสมเทียม']) || 0) - (parseAnyDate_(a['วันที่ผสมเทียม']) || 0));
  if (!rows.length) return;
  const sh = getSheet_(MODULES.ai.sheetName);
  const row = findRowIndex_(sh, 'ai_id', rows[0].ai_id);
  if (row < 1) return;
  const ups = { 'ผลตรวจท้อง': result, 'ผลลัพธ์': result === 'ท้อง' ? 'ติดท้อง' : 'ผสมไม่ติด' };
  if (result === 'ไม่ท้อง') ups['กำหนดคลอดโดยประมาณ'] = '';
  updateRowFields_(sh, row, ups);
}

function ensureCalf_(r, user) {
  const cid = r['รหัสลูกโค']; if (!cid) return;
  const sh = getSheet_('CATTLE_MASTER'); if (findRowIndex_(sh, 'cattle_id', cid) > 0) return;
  const dam = getRecords_('master').find(m => m.cattle_id === r.cattle_id) || {};
  const sire = inferSireFromAi_(r.cattle_id, parseAnyDate_(r['วันที่คลอด']));
  const c = {
    cattle_id: cid, cow_tag_no: r['เบอร์หูลูกโค'] || '', 'ประเภทโค': 'ลูกโค', 'เพศ': r['เพศลูกโค'] || '',
    'สายพันธุ์': r['สายพันธุ์ลูกโค'] || r['สายพันธุ์'] || '', 'วันเกิด': r['วันที่คลอด'] || '', 'อายุ(เดือน)': calcAgeMonths_(r['วันที่คลอด']),
    'สถานะ': r['สภาพแรกเกิด'] === 'ตายแรกคลอด' ? 'ตาย' : '0-4 เดือน', 'ผู้บันทึก': user.name, 'วันที่บันทึก': formatDate_(new Date()),
    'แม่ (cattle_id)': r.cattle_id || '', 'พ่อพันธุ์': sire ? sire.name : '',
    // ลูกโคสืบทอดเจ้าของ/คอกจากแม่
    'กลุ่มเจ้าของ': dam['กลุ่มเจ้าของ'] || '', 'ชื่อฟาร์ม/สมาชิก': dam['ชื่อฟาร์ม/สมาชิก'] || '', 'farmer_id': dam['farmer_id'] || '', 'สถานที่เลี้ยง': dam['สถานที่เลี้ยง'] || '',
    'แหล่งที่มา': 'เกิดในฟาร์ม'
  };
  sh.appendRow(getHeaders_(sh).map(function(h) { return c[h] === undefined ? '' : c[h]; }));
  invalidate_();
}

function updateMaster_(cid, ups) {
  if (!cid) return;
  try {
    const sh = getSheet_('CATTLE_MASTER'); const row = findRowIndex_(sh, 'cattle_id', cid);
    if (row > 0) { ups['วันที่แก้ไขล่าสุด'] = formatDate_(new Date()); updateRowFields_(sh, row, ups); }
  } catch (e) {}
}

function updateRowFields_(sh, row, ups) {
  const hdrs = getHeaders_(sh);
  Object.keys(ups).forEach(function(h) { const col = hdrs.indexOf(h) + 1; if (col > 0) sh.getRange(row, col).setValue(ups[h]); });
  invalidate_();
}

function getFields_(m, cache) {
  cache = cache || {};
  return getHeaders_(getSheet_(m.sheetName)).map(function(h) {
    const dyn = dynamicOptions_(m.key, h, cache);
    let type = fieldType_(h);
    if (dyn) type = 'select';
    return {
      name: h, label: COLUMN_LABELS[h] || h, type: type, required: (m.required || []).includes(h),
      readonly: AUTO_READONLY.indexOf(h) > -1 || (m.key === 'ai' && h === 'สายพันธุ์พ่อพันธุ์') || (m.key === 'semen_tx' && h === 'ชื่อพ่อพันธุ์'), // ผสมเทียม: สายพันธุ์พ่อเติมจากคลังน้ำเชื้อเท่านั้น
      options: dyn || OPTION_LISTS[h] || null
    };
  });
}

function fieldType_(h) {
  if (FIELD_TYPES[h]) return FIELD_TYPES[h];
  if (h.includes('รูป')) return 'file';
  if (h.includes('วัน') || h.includes('กำหนด')) return 'date';
  if (h.includes('ราคา') || h.includes('น้ำหนัก') || h.includes('ต้นทุน') || h.includes('เงิน')) return 'number';
  if (OPTION_LISTS[h]) return 'select';
  if (h.includes('หมายเหตุ')) return 'textarea';
  return 'text';
}

/** ตัวเลือกที่ดึงจากชีตแบบสด */
function dynamicOptions_(moduleKey, h, cache) {
  try {
    if (h === 'farmer_id') {
      if (!cache.farmers) cache.farmers = safeRecords_('farmer').filter(f => f['สถานะสมาชิก'] !== 'ถอนความยินยอม').map(f => ({ value: f.farmer_id, label: f.farmer_id + ' | ' + f['ชื่อ-สกุล'] + ' (' + (f['ชื่อฟาร์ม'] || '-') + ')' }));
      return cache.farmers;
    }
    // บันทึกผสมเทียม: ล็อต / รหัสน้ำเชื้อพ่อพันธุ์ / สายพันธุ์พ่อพันธุ์ → อ้างอิงจากคลังน้ำเชื้อ (เฉพาะล็อตที่ยังมีหลอดและไม่หมดอายุ)
    if (moduleKey === 'ai' && ['รหัสล็อตน้ำเชื้อ', 'รหัสน้ำเชื้อพ่อพันธุ์', 'สายพันธุ์พ่อพันธุ์'].indexOf(h) > -1) {
      if (!cache.semenAvail) cache.semenAvail = availableSemenLots_();
      const avail = cache.semenAvail;
      if (h === 'รหัสล็อตน้ำเชื้อ') {
        return avail.map(function(s) {
          return {
            value: s.lot, sire: s.sire, breed: s.breed,
            label: s.lot + ' | ' + (s.sire || '-') + (s.breed ? ' (' + s.breed + ')' : '') + ' | เหลือ ' + s.left + ' หลอด | ' + (s.tank || '') + ' กระป๋อง ' + (s.canister || '-') + (s.exp ? ' | หมดอายุ ' + s.exp : '')
          };
        });
      }
      if (!avail.length) return null; // คลังว่าง → ใช้รายการเดิม
      const seen = {};
      const out = [];
      avail.forEach(function(s) {
        const val = h === 'รหัสน้ำเชื้อพ่อพันธุ์' ? s.sire : s.breed;
        if (!val || seen[val]) return;
        seen[val] = true;
        out.push(h === 'รหัสน้ำเชื้อพ่อพันธุ์'
          ? { value: val, breed: s.breed, label: val + (s.sireCode && s.sireCode !== val ? ' [' + s.sireCode + ']' : '') + (s.breed ? ' — ' + s.breed : '') }
          : { value: val, label: val });
      });
      return out;
    }
    // สายพันธุ์ทุกช่อง → ดึงจากชีท 'ตั้งค่าสายพันธุ์' (ยกเว้นในชีทตั้งค่าเอง และ MOU ที่ผูกกับราคา)
    if (BREED_FIELDS_.indexOf(h) > -1 && moduleKey !== 'breed' && moduleKey !== 'mou') {
      if (cache.breeds === undefined) cache.breeds = breedOptions_();
      if (cache.breeds) return cache.breeds;
    }
    // รหัสน้ำเชื้อพ่อพันธุ์ → ดึงรายชื่อพ่อพันธุ์จากคลังน้ำเชื้อ (ทุกล็อต รวมล็อตที่ใช้หมดแล้ว)
    if (h === 'รหัสน้ำเชื้อพ่อพันธุ์') {
      if (cache.sires === undefined) cache.sires = sireOptions_();
      if (cache.sires) return cache.sires;
    }
    if (h === 'วัตถุดิบ' && moduleKey === 'feed_qc') {
      if (!cache.ings) cache.ings = safeRecords_('feed_ing').map(r => r['ชื่อวัตถุดิบ']).filter(Boolean);
      return cache.ings;
    }
    if (h === 'ถังไนโตรเจน') return CONFIG.ln2.tanks;
    if (['จากถัง', 'ไปถัง', 'ถังที่ใช้'].indexOf(h) > -1) return allSemenTanks_();
    if (moduleKey === 'semen_tx' && h === 'รหัสล็อตน้ำเชื้อ') {
      if (!cache.semenAvail) cache.semenAvail = availableSemenLots_();
      return cache.semenAvail.map(s => ({ value: s.lot, label: s.lot + ' | ' + (s.sire || '-') + ' | เหลือรวม ' + s.left + ' หลอด' }));
    }
    if (h === 'รายการ' && moduleKey === 'points') return Object.keys(CONFIG.points.earn).concat(Object.keys(CONFIG.points.redeem)).concat(['ปรับปรุงยอด (แต้ม)']);
    if (h === 'กลุ่มโค/คอก' && moduleKey === 'tmr') return penOptions_();
  } catch (e) {}
  return null;
}

// ── ตั้งค่าสายพันธุ์ + รายชื่อพ่อพันธุ์ ───────────────────────────
// แก้/เพิ่มสายพันธุ์ได้ที่เมนู "ตั้งค่าสายพันธุ์" (หรือชีทตั้งค่าสายพันธุ์) ไม่ต้องแก้โค้ด
// ถ้าชีทว่าง ระบบจะกลับไปใช้รายการเดิมใน OPTION_LISTS
const BREED_FIELDS_ = ['สายพันธุ์', 'สายพันธุ์พ่อพันธุ์', 'สายพันธุ์ลูกโค', 'สายพันธุ์แม่'];
const DEFAULT_BREEDS_ = ['แองกัส (Angus)', 'บราห์มัน (Brahman)', 'ชาร์โรเลส์ (Charolais)', 'วากิว (Wagyu)', 'สิมเมนทอล (Simmental)', 'บีฟมาสเตอร์ (Beefmaster)', 'ฮินดูบราซิล (Indu Brazil)', 'อื่นๆ'];

function breedOptions_() {
  const list = safeRecords_('breed')
    .filter(function(r) { return clean_(r['สายพันธุ์']) && clean_(r['ใช้งาน']) !== 'ไม่ใช่'; })
    .map(function(r) { return clean_(r['สายพันธุ์']); });
  const uniq = list.filter(function(v, i) { return list.indexOf(v) === i; });
  return uniq.length ? uniq : null;
}

function sireOptions_() {
  const seen = {};
  const opts = [];
  safeRecords_('semen').forEach(function(s) {
    const name = clean_(s['ชื่อพ่อพันธุ์']);
    if (!name || seen[name]) return;
    seen[name] = true;
    const extra = [clean_(s['รหัสพ่อพันธุ์']), clean_(s['สายพันธุ์พ่อพันธุ์'])].filter(Boolean).join(' | ');
    opts.push({ value: name, label: extra ? name + ' | ' + extra : name });
  });
  opts.sort(function(a, b) { return a.value.localeCompare(b.value, 'th'); });
  return opts.length ? opts : null;
}

// ล็อตน้ำเชื้อที่ใช้ได้ (คงเหลือ > 0 และยังไม่หมดอายุ) เรียงวันหมดอายุใกล้สุดก่อน (FEFO)
function availableSemenLots_() {
  const today = startOfDay_(new Date());
  const far = new Date(8.64e15);
  return safeRecords_('semen')
    .filter(function(s) {
      const exp = parseAnyDate_(s['วันหมดอายุ']);
      return clean_(s['รหัสล็อตน้ำเชื้อ']) && (num_(s['คงเหลือ (หลอด)']) || 0) > 0 && !(exp && exp < today);
    })
    .sort(function(a, b) { return (parseAnyDate_(a['วันหมดอายุ']) || far) - (parseAnyDate_(b['วันหมดอายุ']) || far); })
    .map(function(s) {
      return {
        lot: clean_(s['รหัสล็อตน้ำเชื้อ']), sire: clean_(s['ชื่อพ่อพันธุ์']) || clean_(s['รหัสพ่อพันธุ์']), sireCode: clean_(s['รหัสพ่อพันธุ์']),
        breed: clean_(s['สายพันธุ์พ่อพันธุ์']), left: num_(s['คงเหลือ (หลอด)']) || 0, tank: s['ถังไนโตรเจน'] || '', canister: s['กระป๋อง (Canister)'] || '', exp: s['วันหมดอายุ'] || ''
      };
    });
}

function seedBreeds_(sh, headers) {
  const year = new Date().getFullYear();
  const values = DEFAULT_BREEDS_.map(function(b, i) {
    const o = { breed_id: 'BR-' + year + '-' + Utilities.formatString('%04d', i + 1), 'สายพันธุ์': b, 'ใช้งาน': 'ใช่', 'หมายเหตุ': '' };
    return headers.map(function(h) { return o[h] === undefined ? '' : o[h]; });
  });
  if (values.length) sh.getRange(2, 1, values.length, headers.length).setValues(values);
}

function penOptions_() {
  const master = getRecords_('master').filter(m => OUT_STATUSES.indexOf(clean_(m['สถานะ'])) === -1);
  const pens = {};
  master.forEach(m => { const p = clean_(m['สถานที่เลี้ยง']); if (p) pens[p] = (pens[p] || 0) + 1; });
  return ['ประเภท:แม่พันธุ์', 'ประเภท:โคขุน', 'ประเภท:ลูกโค', 'ประเภท:พ่อพันธุ์'].concat(Object.keys(pens).sort().map(p => 'คอก:' + p));
}

// ==========================================================================
// RECORD / SHEET HELPERS
// ==========================================================================
let _REC_CACHE = {};
function invalidate_() { _REC_CACHE = {}; }
function ss_() { return APP.spreadsheetId ? SpreadsheetApp.openById(APP.spreadsheetId) : SpreadsheetApp.getActiveSpreadsheet(); }
function getSheet_(n) {
  let sh = getSheetTh_(ss_(), n);
  if (!sh && SHEET_SCHEMAS[n] && SHEET_SCHEMAS[n].headers) { ensureSchema_(true); sh = getSheetTh_(ss_(), n); }
  if (!sh) throw new Error('ไม่พบชีต: ' + n);
  return sh;
}
function getHeaders_(sh) {
  const lc = sh.getLastColumn(); if (lc < 1) return [];
  let row;
  try { row = sh.getRange(1, 1, 1, lc).getDisplayValues()[0]; }
  catch (e) {
    // บางชีต (เช่น ที่แปลงเป็น "ตาราง" ของ Google Sheets) อ่านหลายคอลัมน์พร้อมกันไม่ได้ → อ่านทีละคอลัมน์
    row = [];
    for (let c = 1; c <= lc; c++) { try { row.push(sh.getRange(1, c).getDisplayValue()); } catch (e2) { row.push(''); } }
  }
  return row.map(function(h) { return String(h).trim(); }).filter(function(h) { return h !== ''; });
}
function tryFormat_(fn) { try { fn(); } catch (e) { console.log('ข้ามการจัดรูปแบบ: ' + e.message); } }
function findRowIndex_(sh, idHdr, id) { const hdrs = getHeaders_(sh); const idx = hdrs.indexOf(idHdr); if (idx < 0) return -1; if (sh.getLastRow() < 2) return -1; const vals = sh.getRange(2, idx + 1, sh.getLastRow() - 1, 1).getDisplayValues(); for (let i = 0; i < vals.length; i++) { if (String(vals[i][0]).trim() === String(id).trim()) return i + 2; } return -1; }
function getRecords_(k) {
  if (_REC_CACHE[k]) return _REC_CACHE[k];
  const sh = getSheet_(MODULES[k].sheetName); const hdrs = getHeaders_(sh);
  if (sh.getLastRow() < 2 || !hdrs.length) { _REC_CACHE[k] = []; return []; }
  const out = sh.getRange(2, 1, sh.getLastRow() - 1, hdrs.length).getDisplayValues().map(function(r) { const o = {}; hdrs.forEach(function(h, i) { o[h] = r[i]; }); return o; })
    .filter(function(r) { return Object.keys(r).some(function(key) { return r[key] !== ''; }); });
  _REC_CACHE[k] = out;
  return out;
}
function safeRecords_(k) { try { return getRecords_(k); } catch (e) { return []; } }
function generateId_(k) {
  const seq = nextIdSeq_(k);
  return seq.prefix + Utilities.formatString('%04d', seq.n);
}
function nextIdSeq_(k) {
  const prefix = k === 'master' ? 'WC-COW-' : (MODULES[k].prefix + new Date().getFullYear() + '-');
  const sh = getSheet_(MODULES[k].sheetName); const col = getHeaders_(sh).indexOf(MODULES[k].primaryKey) + 1;
  let m = 0;
  if (col > 0 && sh.getLastRow() > 1) {
    sh.getRange(2, col, sh.getLastRow() - 1, 1).getDisplayValues().flat().forEach(function(v) {
      if (String(v).startsWith(prefix)) { const match = String(v).match(/(\d+)$/); if (match) m = Math.max(m, Number(match[1])); }
    });
  }
  return { prefix: prefix, n: m + 1 };
}

/** สร้างชีต/คอลัมน์ที่ยังไม่มี (ทำงานครั้งเดียวต่อเวอร์ชัน schema) */
function ensureSchema_(force) {
  const props = PropertiesService.getScriptProperties();
  if (!force && props.getProperty('SCHEMA_VERSION') === APP.schemaVersion) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = ss_();
    const problems = [];
    Object.keys(SHEET_SCHEMAS).forEach(function(name) { try {
      const def = SHEET_SCHEMAS[name];
      let sh = getSheetTh_(ss, name);
      if (!sh) {
        if (!def.headers) return;
        sh = insertSheetTh_(ss, name);
        sh.getRange(1, 1, 1, def.headers.length).setValues([def.headers]);
        tryFormat_(() => { sh.getRange(1, 1, 1, def.headers.length).setFontWeight('bold').setBackground('#d1fae5'); sh.setFrozenRows(1); });
        tryFormat_(() => sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), def.headers.length).setNumberFormat('@'));
        if (def.seed) def.seed(sh, def.headers);
        return;
      }
      const want = (def.headers || []).concat(def.addColumns || []);
      const have = getHeaders_(sh);
      const missing = want.filter(h => have.indexOf(h) === -1);
      if (missing.length) {
        const start = sh.getLastColumn() + 1;
        const needCols = start + missing.length - 1;
        if (sh.getMaxColumns() < needCols) sh.insertColumnsAfter(sh.getMaxColumns(), needCols - sh.getMaxColumns());
        sh.getRange(1, start, 1, missing.length).setValues([missing]);
        tryFormat_(() => sh.getRange(1, start, 1, missing.length).setFontWeight('bold').setBackground('#fef3c7'));
        // จัดรูปแบบทีละคอลัมน์ (ชีตที่เป็น "ตาราง" ไม่ยอมให้ตั้งรูปแบบหลายคอลัมน์พร้อมกัน)
        for (let k = 0; k < missing.length; k++) tryFormat_(() => sh.getRange(2, start + k, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('@'));
      }
    } catch (e) { problems.push(name + ': ' + e.message); } });
    if (problems.length) throw new Error('สร้าง/ตรวจโครงสร้างไม่สำเร็จบางชีต → ' + problems.join(' | '));
    props.setProperty('SCHEMA_VERSION', APP.schemaVersion);
    invalidate_();
  } finally {
    lock.releaseLock();
  }
}

function seedIngredients_(sh, headers) {
  // ค่าโภชนะเฉลี่ยตามตารางวัตถุดิบทั่วไป / ราคาตั้งต้น — แก้ไขตามราคาท้องถิ่นจริงในชีต FEED_INGREDIENTS
  const rows = [
    ['มันเส้น', 'แหล่งพลังงาน', 88, 2.5, 78, 8, 'ใช่', 50],
    ['ข้าวโพดบด', 'แหล่งพลังงาน', 88, 9, 80, 11, 'ใช่', 50],
    ['กากปาล์ม', 'แหล่งโปรตีน', 90, 16, 70, 6, 'ใช่', 40],
    ['รำข้าว', 'แหล่งพลังงาน', 89, 12, 70, 9, 'ใช่', 30],
    ['กากถั่วเหลือง', 'แหล่งโปรตีน', 89, 46, 82, 20, 'ไม่ใช่', 25],
    ['ใบมันสำปะหลังแห้ง', 'แหล่งโปรตีน', 90, 20, 60, 6, 'ใช่', 20],
    ['ฟางข้าว', 'อาหารหยาบ', 90, 4, 40, 2.5, 'ใช่', 40],
    ['หญ้าเนเปียร์สด', 'อาหารหยาบ', 18, 9, 55, 1, 'ใช่', 60],
    ['กากน้ำตาล', 'แหล่งพลังงาน', 75, 4, 75, 8, 'ใช่', 8],
    ['ยูเรีย (เกรดอาหารสัตว์)', 'แหล่งโปรตีน', 99, 287, 0, 18, 'ไม่ใช่', 1],
    ['แร่ธาตุรวม', 'แร่ธาตุ/อื่น ๆ', 98, 0, 0, 25, 'ไม่ใช่', 2],
    ['เกลือ', 'แร่ธาตุ/อื่น ๆ', 99, 0, 0, 6, 'ไม่ใช่', 1]
  ];
  const today = formatDate_(new Date());
  const values = rows.map(function(r, i) {
    const o = { ing_id: 'ING-' + new Date().getFullYear() + '-' + Utilities.formatString('%04d', i + 1), 'ชื่อวัตถุดิบ': r[0], 'ประเภทวัตถุดิบ': r[1], 'วัตถุแห้ง DM (%)': r[2], 'โปรตีน CP (%DM)': r[3], 'TDN (%DM)': r[4], 'ราคาต่อกก. (บาท)': r[5], 'วัตถุดิบท้องถิ่น': r[6], 'ใช้ได้สูงสุด (%)': r[7], 'หมายเหตุ': 'ค่าตั้งต้น — ปรับตามผลวิเคราะห์/ราคาจริง', 'ผู้บันทึก': 'ระบบ', 'วันที่บันทึก': today };
    return headers.map(h => o[h] === undefined ? '' : String(o[h]));
  });
  sh.getRange(2, 1, values.length, headers.length).setValues(values);
}

// ==========================================================================
// CATTLE PROFILE / WITHDRAWAL
// ==========================================================================
function getCattleProfile(cid, clientToken) {
  getCurrentUser_(clientToken);
  const m = Object.assign({}, getRecords_('master').find(function(r) { return r.cattle_id === String(cid); }) || {});
  if (!m.cattle_id) return { found: false };
  const byDate = (f) => (a, b) => (parseAnyDate_(b[f]) || 0) - (parseAnyDate_(a[f]) || 0);
  const aiRows = getRecords_('ai').filter(r => r.cattle_id === String(cid)).sort(byDate('วันที่ผสมเทียม'));
  const healthRows = getRecords_('health').filter(r => r.cattle_id === String(cid)).sort(byDate('วันที่บันทึก'));
  const weightRows = getRecords_('weight').filter(r => r.cattle_id === String(cid)).sort(byDate('วันที่ชั่ง'));
  const birthRows = getRecords_('birth').filter(r => r.cattle_id === String(cid)).sort(byDate('วันที่คลอด'));
  const examRows = safeRecords_('repro_exam').filter(r => r.cattle_id === String(cid)).sort(byDate('วันที่ตรวจ'));
  const costRows = getRecords_('cost').filter(r => r.cattle_id === String(cid));
  const tradeRows = getRecords_('sale').filter(r => r.cattle_id === String(cid)).map(r => ({
    'รายการ': clean_(r['ประเภท '] || r['ประเภท']) || 'ขายออก', 'วันที่': r[SALE_DATE_], 'คู่ค้า': r['ชื่อผู้ซื้อ'], 'น้ำหนัก': r['น้ำหนักขาย'], 'จำนวนเงิน': r['ยอดขายรวม'], 'เลขที่': r['รหัสรายการ'], o: 0
  })).concat(safeRecords_('buyback').filter(r => r.cattle_id === String(cid)).map(r => ({
    'รายการ': 'ซื้อคืน', 'วันที่': r['วันที่ซื้อคืน'], 'คู่ค้า': r['ซื้อคืนจาก'], 'น้ำหนัก': r['น้ำหนักซื้อคืน'], 'จำนวนเงิน': r['ราคาซื้อคืน'], 'เลขที่': r.buyback_id, o: 1
  }))).sort((a, b) => byDate('วันที่')(a, b) || b.o - a.o);
  let pregAge = '';
  if (m['สถานะ'] === 'ตั้งท้อง' && aiRows.length > 0) {
    const ad = parseAnyDate_(aiRows[0]['วันที่ผสมเทียม']);
    if (ad) { const days = Math.floor((startOfDay_(new Date()) - ad) / 86400000); pregAge = Math.floor(days / 30) + ' เดือน ' + (days % 30) + ' วัน'; }
  }
  m['อายุครรภ์'] = pregAge;
  return {
    found: true, master: m, latestAi: aiRows[0] || {}, latestHealth: healthRows[0] || {}, latestWeight: weightRows[0] || {}, latestBirthAsMother: birthRows[0] || {},
    latestExam: examRows[0] || {}, aiHistory: aiRows, healthHistory: healthRows, weightHistory: weightRows, birthHistory: birthRows, examHistory: examRows, tradeHistory: tradeRows,
    costTotal: sum_(costRows, 'จำนวนเงิน'), withdrawal: getWithdrawalStatus_(cid, healthRows)
  };
}

/** สถานะระยะหยุดยา: clear = พ้นระยะแล้ว ณ วันที่ asOf */
function getWithdrawalStatus_(cid, healthRows, asOf) {
  const rows = healthRows || getRecords_('health').filter(r => r.cattle_id === String(cid));
  const ref = startOfDay_(asOf || new Date());
  let maxEnd = null, drug = '';
  rows.forEach(function(r) {
    const end = parseAnyDate_(r['วันพ้นระยะหยุดยา']);
    if (end && (!maxEnd || end > maxEnd)) { maxEnd = end; drug = r['ชื่อยา / วัคซีน'] || r['ประเภทการป่วย'] || ''; }
  });
  if (!maxEnd || ref >= maxEnd) return { clear: true, until: maxEnd ? formatDate_(maxEnd) : '', drug: drug, daysLeft: 0 };
  return { clear: false, until: formatDate_(maxEnd), drug: drug, daysLeft: Math.ceil((maxEnd - ref) / 86400000) };
}

// ==========================================================================
// ESTRUS SYNCHRONIZATION + RFID
// ==========================================================================
function getSyncBoard(clientToken) {
  const user = getCurrentUser_(clientToken); requireStaff_(user);
  const now = new Date();
  const rows = safeRecords_('sync');
  const pending = rows.filter(r => r['สถานะขั้นตอน'] === 'รอดำเนินการ').map(function(r) {
    const due = parseDateTime_(r['กำหนดเวลา']);
    return Object.assign({}, r, { hoursToDue: due ? Math.round((due - now) / 360000) / 10 : null, dueMs: due ? due.getTime() : 0 });
  }).sort((a, b) => a.dueMs - b.dueMs);
  const progMap = {};
  rows.forEach(function(r) {
    const p = progMap[r.program_id] || (progMap[r.program_id] = { program_id: r.program_id, protocol: r['โปรแกรม'], cows: {}, total: 0, done: 0, skipped: 0, onTime: 0, start: null });
    p.cows[r.cattle_id] = r.cow_tag_no; p.total++;
    if (r['สถานะขั้นตอน'] === 'เสร็จแล้ว') { p.done++; if (r['อยู่ในกรอบเวลา'] === 'ใช่') p.onTime++; }
    if (r['สถานะขั้นตอน'] === 'ข้าม/ยกเลิก') p.skipped++;
    const d = parseDateTime_(r['กำหนดเวลา']); if (d && (!p.start || d < p.start)) p.start = d;
  });
  const programs = Object.keys(progMap).map(function(k) {
    const p = progMap[k];
    return { program_id: p.program_id, protocol: p.protocol, cowCount: Object.keys(p.cows).length, cows: Object.keys(p.cows).map(c => p.cows[c]).join(', '), total: p.total, done: p.done, skipped: p.skipped, onTime: p.onTime, start: p.start ? formatDateTime_(p.start) : '', startMs: p.start ? p.start.getTime() : 0 };
  }).sort((a, b) => b.startMs - a.startMs).slice(0, 40);
  return { protocols: protocolsForClient_(), pending: pending.slice(0, 400), programs: programs, serverTime: formatDateTime_(now) };
}

function createSyncProgram(payload, clientToken) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const user = getCurrentUser_(clientToken); requireStaff_(user);
    const proto = SYNC_PROTOCOLS[payload && payload.protocol];
    if (!proto) throw new Error('กรุณาเลือกโปรแกรมเหนี่ยวนำการเป็นสัด');
    const m = String(payload.start || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (!m) throw new Error('กรุณาระบุวันและเวลาเริ่มโปรแกรม');
    const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
    const ids = (payload.cattleIds || []).map(String);
    if (!ids.length) throw new Error('กรุณาเลือกโคอย่างน้อย 1 ตัว');

    const master = getRecords_('master');
    const activeSync = {};
    safeRecords_('sync').forEach(r => { if (r['สถานะขั้นตอน'] === 'รอดำเนินการ') activeSync[r.cattle_id] = r.program_id; });
    const skipped = []; const cows = [];
    ids.forEach(function(id) {
      const c = master.find(x => x.cattle_id === id);
      if (!c) { skipped.push(id + ' (ไม่พบในทะเบียน)'); return; }
      const st = clean_(c['สถานะ']);
      if (st === 'ตั้งท้อง') { skipped.push(c.cow_tag_no + ' (ตั้งท้องอยู่)'); return; }
      if (OUT_STATUSES.indexOf(st) > -1) { skipped.push(c.cow_tag_no + ' (' + st + ')'); return; }
      if (activeSync[id]) { skipped.push(c.cow_tag_no + ' (อยู่ในโปรแกรม ' + activeSync[id] + ')'); return; }
      cows.push(c);
    });
    if (!cows.length) throw new Error('ไม่มีโคที่เข้าโปรแกรมได้: ' + skipped.join(', '));

    const programId = 'SP-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyMMdd-HHmmss');
    const sh = getSheet_('SYNC_SCHEDULE'); const headers = getHeaders_(sh);
    const seq = nextIdSeq_('sync'); let n = seq.n;
    const rows = [];
    cows.forEach(function(c) {
      proto.steps.forEach(function(s, i) {
        const due = new Date(start.getTime() + s.h * 3600000);
        const o = {
          step_id: seq.prefix + Utilities.formatString('%04d', n++), program_id: programId, cattle_id: c.cattle_id, cow_tag_no: c.cow_tag_no,
          'รหัสไมโครชิป': c['รหัสไมโครชิป'] || '', 'โปรแกรม': proto.name, 'ขั้นที่': i + 1, 'ขั้นตอน': s.step, 'ยา': s.drug, 'ขนาดยา': s.dose, 'วิธีให้': s.route,
          'กำหนดเวลา': formatDateTime_(due), 'ยอมคลาดเคลื่อน (ชม.)': s.tol, 'สถานะขั้นตอน': 'รอดำเนินการ', 'หมายเหตุ': s.isAI ? 'TAI' : ''
        };
        rows.push(headers.map(h => o[h] === undefined ? '' : String(o[h])));
      });
    });
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, headers.length).setValues(rows);
    invalidate_();
    logAction_('CREATE_SYNC', 'เหนี่ยวนำการเป็นสัด ' + payload.protocol, programId + ' (' + cows.length + ' ตัว)');
    // ไม่ส่ง LINE ทันที — นัดแต่ละขั้นของโปรแกรมจะขึ้นในสรุปเช้า 07:00
    return { ok: true, program_id: programId, count: cows.length, steps: rows.length, skipped: skipped };
  } finally { lock.releaseLock(); }
}

/** ยืนยันขั้นตอนด้วย RFID — stepId ว่าง = หาขั้นที่ถึงกำหนดของโคตัวที่สแกนอัตโนมัติ */
function confirmSyncStep(stepId, rfid, clientToken, note) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const user = getCurrentUser_(clientToken); requireStaff_(user);
    const scan = String(rfid || '').replace(/\s+/g, '').trim();
    if (!scan) throw new Error('กรุณายิง RFID / ไมโครชิป เพื่อยืนยันตัวโค');
    const cow = getRecords_('master').find(m => clean_(m['รหัสไมโครชิป']) === scan || clean_(m.cow_tag_no) === scan || clean_(m.cattle_id) === scan);
    if (!cow) throw new Error('ไม่พบโคที่มี RFID/เบอร์หู ' + scan + ' ในทะเบียน');

    const all = safeRecords_('sync');
    let step;
    if (stepId) {
      step = all.find(r => r.step_id === stepId);
      if (!step) throw new Error('ไม่พบขั้นตอน ' + stepId);
      if (step.cattle_id !== cow.cattle_id) throw new Error('⛔ RFID ไม่ตรงกับโคในขั้นตอนนี้ — ขั้นตอนนี้ของเบอร์ ' + step.cow_tag_no + ' แต่สแกนได้เบอร์ ' + cow.cow_tag_no);
    } else {
      const now = Date.now();
      const mine = all.filter(r => r.cattle_id === cow.cattle_id && r['สถานะขั้นตอน'] === 'รอดำเนินการ');
      if (!mine.length) throw new Error('โคเบอร์ ' + cow.cow_tag_no + ' ไม่มีขั้นตอนเหนี่ยวนำที่รอดำเนินการ');
      mine.sort((a, b) => Math.abs((parseDateTime_(a['กำหนดเวลา']) || 0) - now) - Math.abs((parseDateTime_(b['กำหนดเวลา']) || 0) - now));
      step = mine[0];
    }
    if (step['สถานะขั้นตอน'] !== 'รอดำเนินการ') throw new Error('ขั้นตอนนี้บันทึกไปแล้ว (' + step['สถานะขั้นตอน'] + ')');
    const earlier = all.filter(r => r.program_id === step.program_id && r.cattle_id === step.cattle_id && Number(r['ขั้นที่']) < Number(step['ขั้นที่']) && r['สถานะขั้นตอน'] === 'รอดำเนินการ');
    if (earlier.length) throw new Error('ยังไม่ได้ยืนยันขั้นที่ ' + earlier.map(r => r['ขั้นที่']).join(', ') + ' ของเบอร์ ' + step.cow_tag_no + ' — กรุณายืนยันหรือข้ามขั้นก่อนหน้าก่อน');

    const now = new Date();
    const due = parseDateTime_(step['กำหนดเวลา']);
    const dev = due ? Math.round((now - due) / 360000) / 10 : 0;
    const tol = Number(step['ยอมคลาดเคลื่อน (ชม.)']) || 0;
    const within = Math.abs(dev) <= tol;
    const sh = getSheet_('SYNC_SCHEDULE'); const row = findRowIndex_(sh, 'step_id', step.step_id);
    updateRowFields_(sh, row, {
      'สถานะขั้นตอน': 'เสร็จแล้ว', 'เวลาปฏิบัติจริง': formatDateTime_(now), 'คลาดเคลื่อน (ชม.)': dev,
      'อยู่ในกรอบเวลา': within ? 'ใช่' : 'ไม่ใช่ (เกิน ±' + tol + ' ชม.)',
      'RFID ที่สแกน': clean_(cow['รหัสไมโครชิป']) === scan ? scan : scan + ' (ยืนยันด้วยเบอร์หู/รหัส ไม่ใช่ RFID)', 'ผู้ปฏิบัติ': user.name,
      'หมายเหตุ': [step['หมายเหตุ'], note].filter(Boolean).join(' | ')
    });
    logAction_('CONFIRM_SYNC', step.program_id, step.step_id);
    const isAI = String(step['หมายเหตุ'] || '').indexOf('TAI') > -1 || /TAI|ผสมเทียม/.test(step['ขั้นตอน']);
    return { ok: true, step_id: step.step_id, program_id: step.program_id, stepName: step['ขั้นตอน'], stepNo: step['ขั้นที่'], cattle_id: cow.cattle_id, cow_tag_no: cow.cow_tag_no, deviation: dev, tolerance: tol, within: within, needAi: isAI };
  } finally { lock.releaseLock(); }
}

function skipSyncStep(stepId, reason, clientToken, wholeProgramForCow) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const user = getCurrentUser_(clientToken); requireStaff_(user);
    if (!reason) throw new Error('กรุณาระบุเหตุผลที่ข้าม/ยกเลิก');
    const all = safeRecords_('sync');
    const step = all.find(r => r.step_id === stepId); if (!step) throw new Error('ไม่พบขั้นตอน');
    const targets = wholeProgramForCow ? all.filter(r => r.program_id === step.program_id && r.cattle_id === step.cattle_id && r['สถานะขั้นตอน'] === 'รอดำเนินการ') : [step];
    const sh = getSheet_('SYNC_SCHEDULE');
    targets.forEach(function(t) {
      updateRowFields_(sh, findRowIndex_(sh, 'step_id', t.step_id), { 'สถานะขั้นตอน': 'ข้าม/ยกเลิก', 'ผู้ปฏิบัติ': user.name, 'หมายเหตุ': [t['หมายเหตุ'], 'ข้าม: ' + reason].filter(Boolean).join(' | ') });
    });
    logAction_('SKIP_SYNC', step.program_id, targets.length + ' ขั้น');
    return { ok: true, count: targets.length };
  } finally { lock.releaseLock(); }
}

// ==========================================================================
// SEMEN BANK + LN2 COLD CHAIN
// ==========================================================================
function applySemenStatus_(rec, used, damaged, inField) {
  const received = num_(rec['จำนวนรับเข้า (หลอด)']) || 0;
  used = used || 0; damaged = damaged || 0;
  const rem = Math.max(0, received - used - damaged);
  rec['ใช้ไปแล้ว (หลอด)'] = used;
  rec['เสีย/ทิ้ง (หลอด)'] = damaged;
  rec['อยู่ถังสนาม (หลอด)'] = Math.min(inField || 0, rem);
  rec['คงเหลือ (หลอด)'] = rem;
  const exp = parseAnyDate_(rec['วันหมดอายุ']);
  if (rec['สถานะล็อต'] === 'กักกัน/ตรวจสอบ') return rec;
  if (exp && exp < startOfDay_(new Date())) rec['สถานะล็อต'] = 'หมดอายุ';
  else if (rem <= 0) rec['สถานะล็อต'] = 'หมด';
  else rec['สถานะล็อต'] = 'ใช้งาน';
  return rec;
}

// จำนวนหลอดที่ใช้ต่อการผสม 1 ครั้ง (ว่าง/0 = 1 หลอด เพื่อรองรับบันทึกเก่า)
function strawsOf_(a) { const n = num_(a['จำนวนหลอดที่ใช้']); return n > 0 ? n : 1; }

// ถังทั้งหมด (ถังหลัก + ถังสนาม) สำหรับช่องเลือกถัง
function allSemenTanks_() {
  const out = [];
  (CONFIG.ln2.tanks || []).concat(CONFIG.ln2.fieldTanks || []).forEach(function(t) { if (t && out.indexOf(t) < 0) out.push(t); });
  return out;
}

// ยอดน้ำเชื้อแยกตามล็อตและถัง
// - ถังหลัก = 'ถังไนโตรเจน' ของล็อตในคลัง
// - field[ถัง] = หลอดที่อยู่นอกถังหลัก (เช่น ถังสนาม) = เบิกเข้า - คืน - ผสม - เสีย ในถังนั้น
// - คงเหลือรวม = รับเข้า - ใช้ผสม (ตามจำนวนหลอดที่ใช้) - หลอดเสีย/ทิ้ง
// opt.skipAi / opt.skipTx = ไม่นับรายการนี้ (ใช้ตอนแก้ไขรายการเดิม)
function semenBalances_(opt) {
  opt = opt || {};
  const out = {};
  safeRecords_('semen').forEach(function(s) {
    const lot = clean_(s['รหัสล็อตน้ำเชื้อ']); if (!lot) return;
    out[lot] = { lot: lot, main: clean_(s['ถังไนโตรเจน']), received: num_(s['จำนวนรับเข้า (หลอด)']) || 0, used: 0, damaged: 0, field: {} };
  });
  const move = function(b, tank, n) { if (!tank || tank === b.main) return; b.field[tank] = (b.field[tank] || 0) + n; };
  safeRecords_('ai').forEach(function(a) {
    if (opt.skipAi && String(a.ai_id) === String(opt.skipAi)) return;
    const b = out[clean_(a['รหัสล็อตน้ำเชื้อ'])]; if (!b) return;
    const n = strawsOf_(a); b.used += n; move(b, clean_(a['ถังที่ใช้']), -n);
  });
  safeRecords_('semen_tx').forEach(function(t) {
    if (opt.skipTx && String(t.tx_id) === String(opt.skipTx)) return;
    const b = out[clean_(t['รหัสล็อตน้ำเชื้อ'])]; if (!b) return;
    const n = num_(t['จำนวน (หลอด)']) || 0; if (n <= 0) return;
    const from = clean_(t['จากถัง']), to = clean_(t['ไปถัง']);
    if (clean_(t['ประเภทการเบิก']) === 'หลอดเสีย/ทิ้ง') { b.damaged += n; move(b, from, -n); }
    else { move(b, from, -n); move(b, to, n); }
  });
  Object.keys(out).forEach(function(k) {
    const b = out[k];
    b.remaining = Math.max(0, b.received - b.used - b.damaged);
    b.inField = Object.keys(b.field).reduce(function(sum, t) { return sum + Math.max(0, b.field[t]); }, 0);
    b.inMain = Math.max(0, b.remaining - b.inField);
  });
  return out;
}

// ยอดคงเหลือของล็อตในถังที่ระบุ (ว่าง/ถังหลัก = ยอดในถังหลัก)
function semenInTank_(b, tank) {
  if (!b) return 0;
  return (!tank || tank === b.main) ? b.inMain : Math.max(0, b.field[tank] || 0);
}

function recomputeSemenUsage_() {
  const lots = safeRecords_('semen'); if (!lots.length) return;
  const bal = semenBalances_();
  const sh = getSheet_('SEMEN_STOCK'); const hdrs = getHeaders_(sh);
  const cols = ['ใช้ไปแล้ว (หลอด)', 'คงเหลือ (หลอด)', 'สถานะล็อต', 'เสีย/ทิ้ง (หลอด)', 'อยู่ถังสนาม (หลอด)'];
  const idx = cols.map(c => hdrs.indexOf(c));
  if (idx[0] < 0 || idx[1] < 0 || idx[2] < 0) return;
  const byId = {};
  lots.forEach(function(r) {
    const b = bal[clean_(r['รหัสล็อตน้ำเชื้อ'])];
    const x = applySemenStatus_(Object.assign({}, r), b ? b.used : 0, b ? b.damaged : 0, b ? b.inField : 0);
    byId[r.semen_id] = cols.map(c => x[c]);
  });
  // records ถูกกรองแถวว่างออก จึงเขียนตาม semen_id ของแต่ละแถวเพื่อความถูกต้อง
  const nRows = sh.getLastRow() - 1; if (nRows < 1) return;
  const ids = sh.getRange(2, hdrs.indexOf('semen_id') + 1, nRows, 1).getDisplayValues().map(r => String(r[0]).trim());
  cols.forEach(function(c, k) {
    if (idx[k] < 0) return;
    const rng = sh.getRange(2, idx[k] + 1, nRows, 1); const cur = rng.getValues();
    rng.setValues(ids.map((id, i) => [byId[id] ? byId[id][k] : cur[i][0]]));
  });
  invalidate_();
}

function evalThaw_(r) {
  const C = CONFIG.thaw;
  const temp = num_(r['อุณหภูมิน้ำละลาย (°C)']); const sec = num_(r['ระยะเวลาละลาย (วินาที)']);
  const tThaw = parseHM_(r['เวลาละลายน้ำเชื้อ']), tAi = parseHM_(r['เวลาสอดน้ำเชื้อ']);
  let minutes = null;
  if (tThaw !== null && tAi !== null) { minutes = tAi - tThaw; if (minutes < 0) minutes += 1440; r['ละลายถึงสอด (นาที)'] = minutes; }
  else r['ละลายถึงสอด (นาที)'] = '';
  if (temp === null && sec === null && minutes === null) { r['ประเมินเทคนิคการละลาย'] = ''; return; }
  const issues = [];
  if (temp === null) issues.push('ไม่ระบุอุณหภูมิน้ำ'); else if (temp < C.waterMin || temp > C.waterMax) issues.push('น้ำ ' + temp + '°C (ควร ' + C.waterMin + '–' + C.waterMax + ')');
  if (sec === null) issues.push('ไม่ระบุเวลาละลาย'); else if (sec < C.secMin || sec > C.secMax) issues.push('ละลาย ' + sec + ' วินาที (ควร ' + C.secMin + '–' + C.secMax + ')');
  if (minutes === null) issues.push('ไม่ระบุเวลาละลาย/เวลาสอด'); else if (minutes > C.maxMinutesToAI) issues.push('ละลายถึงสอด ' + minutes + ' นาที (ไม่ควรเกิน ' + C.maxMinutesToAI + ')');
  r['ประเมินเทคนิคการละลาย'] = issues.length ? 'ไม่ผ่าน: ' + issues.join(', ') : 'ผ่าน';
}

function evalLn2_(r) {
  const C = CONFIG.ln2;
  const tank = clean_(r['ถังไนโตรเจน']);
  const d = parseAnyDate_(r['วันที่วัด']) || startOfDay_(new Date());
  const level = num_(r['ระดับ LN2 (ซม.)']); const after = num_(r['ระดับหลังเติม (ซม.)']);
  let min = num_(r['ระดับขั้นต่ำ (ซม.)']); if (min === null) { min = C.defaultMinCm; r['ระดับขั้นต่ำ (ซม.)'] = min; }
  if (level === null) throw new Error('กรุณาระบุระดับ LN2 (ซม.)');
  const prev = safeRecords_('ln2').filter(x => clean_(x['ถังไนโตรเจน']) === tank && x.ln2_id !== r.ln2_id)
    .map(x => ({ x: x, d: parseAnyDate_(x['วันที่วัด']) })).filter(o => o.d && o.d < d).sort((a, b) => b.d - a.d)[0];
  let rate = null;
  if (prev) {
    const prevEff = num_(prev.x['ระดับหลังเติม (ซม.)']) !== null ? num_(prev.x['ระดับหลังเติม (ซม.)']) : num_(prev.x['ระดับ LN2 (ซม.)']);
    const days = (d - prev.d) / 86400000;
    if (prevEff !== null && days > 0 && prevEff > level) rate = Math.round((prevEff - level) / days * 100) / 100;
    else rate = num_(prev.x['อัตราระเหย (ซม./วัน)']);
  }
  r['อัตราระเหย (ซม./วัน)'] = rate === null ? '' : rate;
  const eff = after !== null ? after : level;
  let projDays = null;
  if (rate && rate > 0) { projDays = Math.floor((eff - min) / rate); r['คาดว่าถึงขั้นต่ำ'] = formatDate_(new Date(d.getTime() + Math.max(projDays, 0) * 86400000)) + ' (อีก ' + projDays + ' วัน)'; }
  else r['คาดว่าถึงขั้นต่ำ'] = 'ยังคำนวณไม่ได้ (ต้องมีข้อมูล ≥ 2 ครั้ง)';
  if (eff <= min) r['สถานะถัง'] = 'วิกฤต: ต่ำกว่าขั้นต่ำ — เติมทันที';
  else if (projDays !== null && projDays <= C.warnDays) r['สถานะถัง'] = 'เฝ้าระวัง: ใกล้ถึงขั้นต่ำ';
  else r['สถานะถัง'] = 'ปกติ';
}

function getSemenHub(clientToken) {
  const user = getCurrentUser_(clientToken); requireStaff_(user);
  const today = startOfDay_(new Date());
  const lots = safeRecords_('semen').map(function(s) {
    const exp = parseAnyDate_(s['วันหมดอายุ']);
    return Object.assign({}, s, { expiryDays: exp ? Math.floor((exp - today) / 86400000) : null });
  }).reverse();
  const logs = safeRecords_('ln2').map(x => Object.assign({}, x, { _t: (parseAnyDate_(x['วันที่วัด']) || new Date(0)).getTime() })).sort((a, b) => b._t - a._t);
  const tanks = CONFIG.ln2.tanks.map(function(t) {
    const hist = logs.filter(x => clean_(x['ถังไนโตรเจน']) === t);
    const last = hist[0] || null;
    const lastD = last ? parseAnyDate_(last['วันที่วัด']) : null;
    return { tank: t, last: last, history: hist.slice(0, 10).map(h => ({ date: h['วันที่วัด'], level: h['ระดับ LN2 (ซม.)'], after: h['ระดับหลังเติม (ซม.)'], fill: h['เติม LN2 (ลิตร)'] })), daysSinceMeasure: lastD ? Math.floor((today - lastD) / 86400000) : null, lots: lots.filter(l => clean_(l['ถังไนโตรเจน']) === t && (num_(l['คงเหลือ (หลอด)']) || 0) > 0).length };
  });
  const since = new Date(today.getTime() - 180 * 86400000);
  const thaw = { pass: 0, fail: 0, nodata: 0 };
  getRecords_('ai').forEach(a => { const d = parseAnyDate_(a['วันที่ผสมเทียม']); if (!d || d < since) return; const v = clean_(a['ประเมินเทคนิคการละลาย']); if (!v) thaw.nodata++; else if (v.indexOf('ผ่าน') === 0) thaw.pass++; else thaw.fail++; });
  // ถังสนาม: ยอดน้ำเชื้อที่เบิกออกจากถังหลัก แยกตามถัง/ล็อต
  const bal = semenBalances_(); const fieldMap = {};
  lots.forEach(function(l) {
    const b = bal[clean_(l['รหัสล็อตน้ำเชื้อ'])];
    l.inMain = b ? b.inMain : (num_(l['คงเหลือ (หลอด)']) || 0); l.inField = b ? b.inField : 0;
    if (!b) return;
    Object.keys(b.field).forEach(function(t) {
      const n = b.field[t]; if (n <= 0) return;
      (fieldMap[t] = fieldMap[t] || []).push({ lot: b.lot, sire: clean_(l['ชื่อพ่อพันธุ์']), breed: clean_(l['สายพันธุ์พ่อพันธุ์']), n: n, expiryDays: l.expiryDays });
    });
  });
  const fieldNames = (CONFIG.ln2.fieldTanks || []).slice();
  Object.keys(fieldMap).forEach(function(t) { if (fieldNames.indexOf(t) < 0) fieldNames.push(t); });
  const fieldTanks = fieldNames.map(function(t) { const ls = fieldMap[t] || []; return { tank: t, lots: ls, total: ls.reduce(function(sum, x) { return sum + x.n; }, 0) }; });
  const transfers = safeRecords_('semen_tx').slice(-20).reverse();
  return { lots: lots, tanks: tanks, thaw: thaw, thawStd: CONFIG.thaw, ln2Cfg: CONFIG.ln2, fieldTanks: fieldTanks, transfers: transfers };
}

// ==========================================================================
// FEED: TMR + QC
// ==========================================================================
function ingredientMap_() {
  const map = {};
  safeRecords_('feed_ing').forEach(r => { map[clean_(r['ชื่อวัตถุดิบ'])] = { dm: num_(r['วัตถุแห้ง DM (%)']) || 0, cp: num_(r['โปรตีน CP (%DM)']) || 0, tdn: num_(r['TDN (%DM)']) || 0, price: num_(r['ราคาต่อกก. (บาท)']) || 0, max: num_(r['ใช้ได้สูงสุด (%)']) }; });
  return map;
}

/** items: [{name, pct}] (% as-fed) → โภชนะบนฐานวัตถุแห้ง + ต้นทุนต่อกก. as-fed */
function calcMix_(items, ingMap) {
  let tot = 0, dmW = 0, cpW = 0, tdnW = 0, cost = 0; const missing = [];
  (items || []).forEach(function(it) {
    const pct = Number(it.pct) || 0; if (pct <= 0) return;
    const ing = ingMap[clean_(it.name)]; if (!ing) { missing.push(it.name); return; }
    tot += pct; const dmPart = pct * ing.dm / 100;
    dmW += dmPart; cpW += dmPart * ing.cp / 100; tdnW += dmPart * ing.tdn / 100; cost += pct * ing.price;
  });
  if (missing.length) throw new Error('ไม่พบวัตถุดิบ: ' + missing.join(', '));
  if (Math.abs(tot - 100) > 0.5) throw new Error('สัดส่วนรวมต้องเท่ากับ 100% (ตอนนี้ ' + Math.round(tot * 10) / 10 + '%)');
  return { total: tot, dm: r1_(dmW / tot * 100), cp: r1_(dmW ? cpW / dmW * 100 : 0), tdn: r1_(dmW ? tdnW / dmW * 100 : 0), costPerKg: Math.round(cost / tot * 100) / 100 };
}

function getFeedHub(clientToken) {
  const user = getCurrentUser_(clientToken); requireStaff_(user);
  const ings = safeRecords_('feed_ing');
  const qcLatest = {};
  safeRecords_('feed_qc').map(q => Object.assign({}, q, { _t: (parseAnyDate_(q['วันที่ตรวจ']) || new Date(0)).getTime() })).sort((a, b) => a._t - b._t)
    .forEach(q => { qcLatest[clean_(q['วัตถุดิบ'])] = { result: q['ผลประเมิน QC'], reason: q['เหตุผลประเมิน'], date: q['วันที่ตรวจ'], lot: q['ล็อต/ผู้จำหน่าย'] }; });
  const formulas = safeRecords_('tmr').slice().reverse();
  return { ingredients: ings, qcLatest: qcLatest, formulas: formulas, groups: penOptions_() };
}

function saveTmrFormula(payload, clientToken) {
  const rec = {
    formula_id: payload.formula_id || '', 'ชื่อสูตร': payload.name, 'โปรตีนเป้าหมาย (%)': payload.targetCp,
    'ส่วนผสม (JSON)': JSON.stringify((payload.items || []).filter(i => Number(i.pct) > 0).map(i => ({ name: i.name, pct: Math.round(Number(i.pct) * 100) / 100 }))),
    'กลุ่มโค/คอก': payload.group || '', 'สถานะสูตร': payload.status || 'ใช้งาน', 'หมายเหตุ': payload.note || ''
  };
  return saveRecord('tmr', rec, clientToken);
}

/** บันทึกการใช้อาหาร → กระจายต้นทุนเข้าโครายตัวตามกลุ่ม/คอก */
function saveFeedUsage(payload, clientToken) {
  const f = safeRecords_('tmr').find(x => x.formula_id === payload.formula_id);
  if (!f) throw new Error('ไม่พบสูตรอาหาร');
  const kg = num_(payload.kg); if (!kg || kg <= 0) throw new Error('กรุณาระบุปริมาณอาหาร (กก.)');
  const costPerKg = num_(f['ต้นทุนต่อกก. (บาท)']) || 0;
  const target = String(payload.group || f['กลุ่มโค/คอก'] || '');
  const data = { costDate: payload.date, costType: 'ค่าอาหาร TMR: ' + f['ชื่อสูตร'] + ' (' + kg + ' กก. × ' + costPerKg + ' บ.)', totalAmount: Math.round(kg * costPerKg * 100) / 100 };
  if (target.indexOf('คอก:') === 0) data.targetPen = target.slice(4); else data.targetGroup = target.replace(/^ประเภท:/, '');
  return saveGroupCost(data, clientToken);
}

function evalQc_(r) {
  const Q = CONFIG.qc; const grp = r['ใช้กับกลุ่มโค'] || 'แม่พันธุ์';
  const moist = num_(r['ความชื้น (%)']), afl = num_(r['Aflatoxin (ppb)']), zen = num_(r['Zearalenone (ppb)']);
  const ing = ingredientMap_()[clean_(r['วัตถุดิบ'])];
  const dry = !ing || ing.dm >= 80;
  const fails = [], warns = [];
  if (moist !== null && dry) { if (moist > Q.moistureMax) fails.push('ความชื้น ' + moist + '% > ' + Q.moistureMax + '% (เสี่ยงเชื้อรา)'); else if (moist > Q.moistureWarn) warns.push('ความชื้น ' + moist + '% ใกล้เกณฑ์'); }
  const aLim = Q.aflatoxin[grp] || 20, zLim = Q.zearalenone[grp] || 250;
  if (afl !== null) { if (afl > aLim) fails.push('Aflatoxin ' + afl + ' ppb > ' + aLim + ' (' + grp + ')'); else if (afl > aLim * 0.5) warns.push('Aflatoxin ' + afl + ' ppb เกินครึ่งเกณฑ์'); }
  if (zen !== null) { if (zen > zLim) fails.push('Zearalenone ' + zen + ' ppb > ' + zLim + ' (' + grp + ' — เสี่ยงแท้ง/ผสมไม่ติด)'); else if (zen > zLim * 0.5) warns.push('Zearalenone ' + zen + ' ppb เกินครึ่งเกณฑ์'); }
  if (moist === null && afl === null && zen === null) { r['ผลประเมิน QC'] = 'ไม่มีผลตรวจ'; r['เหตุผลประเมิน'] = ''; return; }
  r['ผลประเมิน QC'] = fails.length ? 'ไม่ผ่าน' : (warns.length ? 'เฝ้าระวัง' : 'ผ่าน');
  r['เหตุผลประเมิน'] = fails.concat(warns).join(', ');
}

// ==========================================================================
// FARMERS, MOU, POINTS
// ==========================================================================
function findFarmer_(id) { return safeRecords_('farmer').find(f => f.farmer_id === String(id || '')); }

function calcMou_(breed, grade, weight) {
  const cfg = CONFIG.mou; const table = cfg.prices[clean_(breed)];
  if (!table) throw new Error('สายพันธุ์ตาม MOU ต้องเป็น ' + Object.keys(cfg.prices).join(' / '));
  const g = clean_(grade) || 'C';
  const base = table[g] !== undefined ? table[g] : table.C;
  const w = num_(weight); if (!w || w <= 0) throw new Error('กรุณาระบุน้ำหนักหย่านม (กก.)');
  const excess = Math.max(0, w - cfg.baseWeightKg);
  return { base: base, excessKg: r1_(excess), rate: cfg.excessRatePerKg, total: Math.round(base + excess * cfg.excessRatePerKg) };
}

function computePoints_(r) {
  const P = CONFIG.points;
  const f = findFarmer_(r.farmer_id); if (!f) throw new Error('ไม่พบเกษตรกรรหัส ' + r.farmer_id);
  if (!clean_(f['consent_pdpa_at'])) throw new Error('เกษตรกรรายนี้ยังไม่ได้ให้ความยินยอม PDPA');
  r['ชื่อเกษตรกร'] = f['ชื่อ-สกุล'];
  const qty = num_(r['ปริมาณ']); if (qty === null || qty === 0) throw new Error('กรุณาระบุปริมาณ');
  const type = clean_(r['ประเภทรายการ']); const item = clean_(r['รายการ']);
  let pts = 0;
  if (type.indexOf('รับแต้ม') === 0) {
    const e = P.earn[item]; if (!e) throw new Error('รายการรับแต้มต้องเป็น: ' + Object.keys(P.earn).join(', '));
    r['หน่วย'] = e.unit; r['อัตราแต้มต่อหน่วย'] = e.rate; pts = Math.abs(qty) * e.rate;
  } else if (type.indexOf('ใช้แต้ม') === 0) {
    const d = P.redeem[item]; if (!d) throw new Error('รายการแลกต้องเป็น: ' + Object.keys(P.redeem).join(', '));
    r['หน่วย'] = d.unit; r['อัตราแต้มต่อหน่วย'] = d.rate; pts = -Math.abs(qty) * d.rate;
  } else { r['หน่วย'] = 'แต้ม'; r['อัตราแต้มต่อหน่วย'] = 1; pts = qty; }
  pts = Math.round(pts * 100) / 100;
  const others = getRecords_('points').filter(x => x.farmer_id === r.farmer_id && x.txn_id !== r.txn_id);
  const bal = Math.round((sum_(others, 'แต้ม') + pts) * 100) / 100;
  if (bal < 0) throw new Error('แต้มไม่พอ: คงเหลือ ' + sum_(others, 'แต้ม') + ' แต้ม แต่ต้องใช้ ' + Math.abs(pts) + ' แต้ม');
  r['แต้ม'] = pts; r['แต้มคงเหลือ'] = bal;
}

function getPointBalances(clientToken) {
  const user = getCurrentUser_(clientToken); requireStaff_(user);
  const map = {};
  safeRecords_('farmer').forEach(f => { map[f.farmer_id] = { farmer_id: f.farmer_id, name: f['ชื่อ-สกุล'], farm: f['ชื่อฟาร์ม'], earned: 0, used: 0, balance: 0, txns: 0 }; });
  safeRecords_('points').forEach(function(t) {
    const p = num_(t['แต้ม']) || 0; const m = map[t.farmer_id] || (map[t.farmer_id] = { farmer_id: t.farmer_id, name: t['ชื่อเกษตรกร'], farm: '', earned: 0, used: 0, balance: 0, txns: 0 });
    if (p >= 0) m.earned += p; else m.used += -p; m.balance += p; m.txns++;
  });
  return Object.keys(map).map(k => map[k]).filter(x => x.txns > 0).map(x => Object.assign(x, { earned: r1_(x.earned), used: r1_(x.used), balance: r1_(x.balance) })).sort((a, b) => b.balance - a.balance);
}

// ==========================================================================
// REPRODUCTIVE ANALYTICS + HERD GROUPING A/B/C
// ==========================================================================
function getReproAnalytics(clientToken) {
  const user = getCurrentUser_(clientToken); requireStaff_(user);
  return buildReproAnalytics_();
}

function aiResult_(r) {
  const a = clean_(r['ผลตรวจท้อง']); const b = clean_(r['ผลลัพธ์']);
  if (['ท้อง', 'ตั้งท้อง'].includes(a) || ['ติดท้อง', 'ตั้งท้อง', 'ท้อง'].includes(b)) return 'P';
  if (['ไม่ท้อง', 'ผสมไม่ติด'].includes(a) || ['ผสมไม่ติด', 'ไม่ท้อง', 'ผสมซ้ำ', 'กลับสัด'].includes(b)) return 'F';
  return 'W';
}

function buildReproAnalytics_() {
  const C = CONFIG; const DAY = 86400000; const today = startOfDay_(new Date());
  const master = getRecords_('master');
  const aiCows = {}; getRecords_('ai').forEach(a => { if (a.cattle_id) aiCows[a.cattle_id] = true; });
  const cows = master.filter(m => isBreedingFemale_(m, aiCows) && OUT_STATUSES.indexOf(clean_(m['สถานะ'])) === -1);
  const aiAll = getRecords_('ai').map(r => Object.assign({}, r, { _d: parseAnyDate_(r['วันที่ผสมเทียม']), _res: aiResult_(r) })).filter(r => r._d);
  const births = getRecords_('birth').map(r => Object.assign({}, r, { _d: parseAnyDate_(r['วันที่คลอด']) })).filter(r => r._d);
  const exams = safeRecords_('repro_exam').map(r => Object.assign({}, r, { _d: parseAnyDate_(r['วันที่ตรวจ']) || parseAnyDate_(r['วันที่บันทึก']) })).filter(r => r._d);
  const aiBy = groupBy_(aiAll, 'cattle_id'), bBy = groupBy_(births, 'cattle_id'), eBy = groupBy_(exams, 'cattle_id');
  [aiBy, bBy, eBy].forEach(g => Object.keys(g).forEach(k => g[k].sort((x, y) => x._d - y._d)));

  const lastCalvBefore = function(cid, D) { let last = null; (bBy[cid] || []).forEach(b => { if (b._d <= D) last = b._d; }); return last; };
  const pregnantAt = function(cid, D) { const lc = lastCalvBefore(cid, D); return (aiBy[cid] || []).some(a => a._res === 'P' && a._d < D && (D - a._d) <= 290 * DAY && (!lc || a._d > lc)); };
  const stById = {}; cows.forEach(c => { stById[c.cattle_id] = clean_(c['สถานะ']); });
  const eligibleAt = function(cid, D) {
    if (pregnantAt(cid, D)) return false;
    // ไม่มีประวัติผสมเทียม/คลอดในระบบ → เชื่อสถานะในทะเบียน (เช่น ท้องจากพ่อพันธุ์คุมฝูง หรือบันทึกก่อนใช้ระบบ)
    if (stById[cid] === 'ตั้งท้อง' && !(aiBy[cid] || []).some(a => a._res === 'P' && a._d < D)) return false;
    const lc = lastCalvBefore(cid, D);
    if (stById[cid] === 'เลี้ยงลูก' && !lc) return false;
    return !lc || (D - lc) >= C.vwpDays * DAY;
  };

  const cycles = [];
  for (let i = C.cycleCount - 1; i >= 0; i--) {
    const end = new Date(today.getTime() + DAY - i * C.cycleDays * DAY);
    const start = new Date(end.getTime() - C.cycleDays * DAY);
    const elig = cows.filter(c => eligibleAt(c.cattle_id, start));
    const submitted = elig.filter(c => (aiBy[c.cattle_id] || []).some(a => a._d >= start && a._d < end));
    const svc = aiAll.filter(a => a._d >= start && a._d < end);
    const P = svc.filter(a => a._res === 'P').length, F = svc.filter(a => a._res === 'F').length, W = svc.length - P - F;
    const sr = elig.length ? submitted.length / elig.length : null; const cr = (P + F) ? P / (P + F) : null;
    cycles.push({ label: formatDate_(start).slice(0, 5) + '–' + formatDate_(new Date(end.getTime() - DAY)).slice(0, 5), start: formatDate_(start), end: formatDate_(new Date(end.getTime() - DAY)), eligible: elig.length, submitted: submitted.length, services: svc.length, pregnant: P, failed: F, waiting: W, sr: pct_(sr), cr: pct_(cr), pr: (sr !== null && cr !== null) ? pct_(sr * cr) : null });
  }
  const last3 = cycles.slice(-3);
  const sE = last3.reduce((s, c) => s + c.eligible, 0), sS = last3.reduce((s, c) => s + c.submitted, 0), sP = last3.reduce((s, c) => s + c.pregnant, 0), sF = last3.reduce((s, c) => s + c.failed, 0), sW = last3.reduce((s, c) => s + c.waiting, 0);
  const SR = sE ? sS / sE : null, CR = (sP + sF) ? sP / (sP + sF) : null;
  const summary = { window: last3.length ? last3[0].start + ' – ' + last3[last3.length - 1].end : '', eligible: sE, submitted: sS, pregnant: sP, failed: sF, waiting: sW, sr: pct_(SR), cr: pct_(CR), pr: (SR !== null && CR !== null) ? pct_(SR * CR) : null, target: C.targetConceptionRate };

  const R = C.cull;
  const cowRows = cows.map(function(c) {
    const cid = c.cattle_id; const lc = lastCalvBefore(cid, today);
    const svc = (aiBy[cid] || []).filter(a => !lc || a._d > lc);
    const failed = svc.filter(a => a._res === 'F').length;
    const preg = pregnantAt(cid, today);
    const pAi = svc.filter(a => a._res === 'P').slice(-1)[0];
    const daysOpen = lc ? Math.floor(((preg && pAi ? pAi._d : today) - lc) / DAY) : null;
    // ใช้ "ต้นทุนสะสม" (ค่าใช้จ่ายหลังเข้าฝูง) ไม่รวมราคาซื้อ/ยอดยกมา
    const cost = num_(c['ต้นทุนสะสม']) || 0; const bcs = num_(c['บอดี้สกอร์']);
    const ex = eBy[cid] || []; const lastEx = ex[ex.length - 1]; const prevEx = ex[ex.length - 2];
    const unfitLast = !!(lastEx && clean_(lastEx['fit_for_breeding']) === 'ไม่ใช่');
    const unfitTwice = unfitLast && !!(prevEx && clean_(prevEx['fit_for_breeding']) === 'ไม่ใช่');
    const rc = [], rb = [];
    if (failed >= R.failedServicesC) rc.push('ผสมไม่ติด ' + failed + ' ครั้งหลังคลอด (≥' + R.failedServicesC + ')');
    else if (failed >= R.failedServicesB) rb.push('ผสมไม่ติด ' + failed + ' ครั้ง');
    if (cost >= R.costC) rc.push('ต้นทุนสะสม ' + Math.round(cost).toLocaleString() + ' บ. (≥' + R.costC.toLocaleString() + ')');
    else if (cost >= R.costB) rb.push('ต้นทุนสะสม ' + Math.round(cost).toLocaleString() + ' บ.');
    if (!preg && daysOpen !== null) { if (daysOpen >= R.daysOpenC) rc.push('ท้องว่าง ' + daysOpen + ' วันหลังคลอด'); else if (daysOpen >= R.daysOpenB) rb.push('ท้องว่าง ' + daysOpen + ' วัน'); }
    if (unfitTwice) rc.push('ตรวจระบบสืบพันธุ์ "ไม่พร้อมผสม" 2 ครั้งติดกัน');
    else if (unfitLast) rb.push('ผลตรวจล่าสุดไม่พร้อมผสม' + (lastEx['ถุงน้ำรังไข่'] && lastEx['ถุงน้ำรังไข่'] !== 'ไม่พบ' ? ' (' + lastEx['ถุงน้ำรังไข่'] + ')' : ''));
    if (bcs !== null && (bcs < R.bcsLow || bcs > R.bcsHigh)) rb.push('BCS ' + bcs);
    const group = rc.length ? 'C' : (rb.length ? 'B' : 'A');
    const reasons = rc.concat(rb);
    if (group === 'C' && preg) reasons.push('⚠️ ตั้งท้องอยู่ — พิจารณาคัดออกหลังคลอด/หย่านม');
    return { cattle_id: cid, cow_tag_no: c.cow_tag_no, status: c['สถานะ'], owner: c['กลุ่มเจ้าของ'] || 'สหกรณ์', pregnant: preg, lastCalving: lc ? formatDate_(lc) : '', services: svc.length, failed: failed, daysOpen: daysOpen, cost: cost, bcs: bcs, lastExam: lastEx ? { date: lastEx['วันที่ตรวจ'], fit: lastEx['fit_for_breeding'], cyst: lastEx['ถุงน้ำรังไข่'], uterus: lastEx['สภาพมดลูก'] } : null, group: group, reasons: reasons };
  }).sort((a, b) => (a.group < b.group ? 1 : a.group > b.group ? -1 : (b.failed - a.failed)));
  const groups = { A: 0, B: 0, C: 0 }; cowRows.forEach(r => groups[r.group]++);

  // วิเคราะห์สาเหตุผสมไม่ติด (365 วัน)
  const since = new Date(today.getTime() - 365 * DAY);
  const known = aiAll.filter(a => a._d >= since && (a._res === 'P' || a._res === 'F'));
  const agg = function(fn) {
    const m = {};
    known.forEach(a => { const k = fn(a) || 'ไม่ระบุ'; const o = m[k] || (m[k] = { key: k, n: 0, P: 0, F: 0 }); o.n++; if (a._res === 'P') o.P++; else o.F++; });
    return Object.keys(m).map(k => Object.assign(m[k], { cr: pct_(m[k].P / m[k].n) })).sort((a, b) => b.n - a.n);
  };
  const overallCr = known.length ? pct_(known.filter(a => a._res === 'P').length / known.length) : null;
  const attribution = {
    overallCr: overallCr, n: known.length,
    byBull: agg(a => clean_(a['รหัสล็อตน้ำเชื้อ']) ? (a['รหัสน้ำเชื้อพ่อพันธุ์'] || '') + ' [ล็อต ' + a['รหัสล็อตน้ำเชื้อ'] + ']' : (a['รหัสน้ำเชื้อพ่อพันธุ์'] || 'ไม่ระบุ')),
    byTech: agg(a => a['ผู้ผสมเทียม']),
    byThaw: agg(a => { const v = clean_(a['ประเมินเทคนิคการละลาย']); return !v ? 'ไม่มีข้อมูลการละลาย' : (v.indexOf('ผ่าน') === 0 ? 'ละลายถูกวิธี' : 'ละลายไม่ถูกวิธี'); }),
    bySync: agg(a => clean_(a['sync_program_id']) ? 'เหนี่ยวนำ + TAI' : 'สัดธรรมชาติ')
  };
  const repeatMap = {}; known.forEach(a => { if (a._res === 'F') repeatMap[a.cattle_id] = (repeatMap[a.cattle_id] || 0) + 1; });
  const repeatBreeders = Object.keys(repeatMap).filter(k => repeatMap[k] >= 3).map(k => { const c = master.find(m => m.cattle_id === k) || {}; return { cattle_id: k, cow_tag_no: c.cow_tag_no || k, failed: repeatMap[k] }; });

  const insights = [];
  const MIN_N = 5;
  if (overallCr !== null) {
    insights.push({ level: overallCr >= C.targetConceptionRate ? 'good' : 'warn', text: 'อัตราผสมติดรวม 12 เดือน ' + overallCr + '% (เป้าหมาย ' + C.targetConceptionRate + '%) จาก ' + known.length + ' ครั้งที่ทราบผล' });
    attribution.byBull.filter(x => x.n >= MIN_N && x.cr <= overallCr - 15).forEach(x => insights.push({ level: 'bad', text: '🧊 น้ำเชื้อ: ' + x.key + ' ผสมติดเพียง ' + x.cr + '% (' + x.P + '/' + x.n + ') ต่ำกว่าค่าเฉลี่ยชัดเจน — ตรวจคุณภาพล็อต/Cold chain' }));
    attribution.byTech.filter(x => x.n >= MIN_N && x.cr <= overallCr - 15).forEach(x => insights.push({ level: 'bad', text: '🧑‍🔬 เทคนิคผู้ผสม: ' + x.key + ' ผสมติด ' + x.cr + '% (' + x.P + '/' + x.n + ') — ทบทวนการละลาย/ตำแหน่งปล่อยน้ำเชื้อ' }));
    const ok = attribution.byThaw.find(x => x.key === 'ละลายถูกวิธี'), bad = attribution.byThaw.find(x => x.key === 'ละลายไม่ถูกวิธี');
    if (ok && bad && ok.n >= MIN_N && bad.n >= MIN_N && ok.cr - bad.cr >= 10) insights.push({ level: 'bad', text: '🌡️ ละลายไม่ถูกวิธีผสมติด ' + bad.cr + '% เทียบกับ ' + ok.cr + '% เมื่อละลายถูกวิธี — บังคับใช้มาตรฐาน ' + C.thaw.waterMin + '–' + C.thaw.waterMax + '°C / ' + C.thaw.secMin + '–' + C.thaw.secMax + ' วินาที' });
  }
  if (cows.length && repeatBreeders.length / cows.length >= 0.1) insights.push({ level: 'bad', text: '🐄 ปัจจัยแม่โค: มีโคผสมซ้ำ ≥3 ครั้ง ' + repeatBreeders.length + ' ตัว (' + Math.round(repeatBreeders.length / cows.length * 100) + '% ของฝูง) — ส่งตรวจอัลตราซาวด์/ประเมิน BCS/ตรวจ QC สารพิษในอาหาร' });
  const unfit = cowRows.filter(r => r.lastExam && r.lastExam.fit === 'ไม่ใช่').length;
  if (unfit) insights.push({ level: 'warn', text: '🔬 ผลตรวจล่าสุดไม่พร้อมผสม ' + unfit + ' ตัว — รักษาก่อนเข้าโปรแกรมผสม' });
  if (summary.sr !== null && summary.sr < 60) insights.push({ level: 'warn', text: '📉 Submission Rate ' + summary.sr + '% (< 60%) — แม่โคพร้อมผสมแต่ไม่ได้ผสมในรอบ 21 วัน แนะนำใช้โปรแกรมเหนี่ยวนำการเป็นสัด + TAI' });
  try {
    const qcFail = safeRecords_('feed_qc').filter(q => q['ผลประเมิน QC'] === 'ไม่ผ่าน' && parseAnyDate_(q['วันที่ตรวจ']) && parseAnyDate_(q['วันที่ตรวจ']) >= new Date(today.getTime() - 90 * DAY));
    if (qcFail.length) insights.push({ level: 'bad', text: '🧪 พบวัตถุดิบไม่ผ่าน QC ใน 90 วัน ' + qcFail.length + ' ล็อต (' + qcFail.map(q => q['วัตถุดิบ']).join(', ') + ') — Zearalenone/Aflatoxin สัมพันธ์กับการแท้งและผสมไม่ติด' });
  } catch (e) {}

  return { generatedAt: formatDateTime_(new Date()), config: { vwpDays: C.vwpDays, cycleDays: C.cycleDays, cull: R, target: C.targetConceptionRate }, cycles: cycles, summary: summary, groups: groups, cows: cowRows, attribution: attribution, repeatBreeders: repeatBreeders, insights: insights };
}

/** บันทึกผลคัดกรอง A/B/C ลงคอลัมน์ "กลุ่มคัดกรอง" ใน CATTLE_MASTER (admin) */
function applyHerdGrouping(clientToken) {
  const user = getCurrentUser_(clientToken);
  if (!isAdmin_(user.role)) throw new Error('❌ เฉพาะผู้ดูแลระบบเท่านั้น');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const a = buildReproAnalytics_();
    const ups = {}; a.cows.forEach(c => { ups[c.cattle_id] = { g: c.group, r: c.reasons.join('; ') }; });
    const sh = getSheet_('CATTLE_MASTER'); const hdrs = getHeaders_(sh);
    const cId = hdrs.indexOf('cattle_id'), cG = hdrs.indexOf('กลุ่มคัดกรอง'), cR = hdrs.indexOf('เหตุผลคัดกรอง');
    if (cId < 0 || cG < 0 || cR < 0) throw new Error('ไม่พบคอลัมน์ กลุ่มคัดกรอง/เหตุผลคัดกรอง');
    const n = sh.getLastRow() - 1; if (n < 1) return { ok: true, count: 0 };
    const ids = sh.getRange(2, cId + 1, n, 1).getDisplayValues();
    const gVals = sh.getRange(2, cG + 1, n, 1).getValues(), rVals = sh.getRange(2, cR + 1, n, 1).getValues();
    let count = 0;
    ids.forEach(function(row, i) { const u = ups[String(row[0]).trim()]; if (u) { gVals[i][0] = u.g; rVals[i][0] = u.r; count++; } });
    sh.getRange(2, cG + 1, n, 1).setValues(gVals); sh.getRange(2, cR + 1, n, 1).setValues(rVals);
    invalidate_();
    logAction_('APPLY_GROUPING', 'คัดกรองฝูง A/B/C', count + ' ตัว');
    return { ok: true, count: count, groups: a.groups };
  } finally { lock.releaseLock(); }
}

// ==========================================================================
// PEDIGREE + TRACEABILITY
// ==========================================================================
function pedigreeCtx_() {
  const master = getRecords_('master');
  const ctx = { byId: {}, birthByCalf: {}, aiByCow: {}, semenByLot: {}, master: master };
  master.forEach(m => { ctx.byId[m.cattle_id] = m; });
  getRecords_('birth').forEach(b => { if (b['รหัสลูกโค']) ctx.birthByCalf[b['รหัสลูกโค']] = b; });
  getRecords_('ai').forEach(a => { (ctx.aiByCow[a.cattle_id] = ctx.aiByCow[a.cattle_id] || []).push(a); });
  safeRecords_('semen').forEach(s => { ctx.semenByLot[clean_(s['รหัสล็อตน้ำเชื้อ'])] = s; });
  return ctx;
}

function inferSireFromAi_(damId, birthDate, ctx) {
  if (!damId || !birthDate) return null;
  const list = ctx ? (ctx.aiByCow[damId] || []) : getRecords_('ai').filter(a => a.cattle_id === damId);
  const cands = list.map(a => ({ a: a, d: parseAnyDate_(a['วันที่ผสมเทียม']) })).filter(o => o.d && (birthDate - o.d) / 86400000 >= 255 && (birthDate - o.d) / 86400000 <= 300);
  if (!cands.length) return null;
  cands.sort((x, y) => (aiResult_(y.a) === 'P') - (aiResult_(x.a) === 'P') || y.d - x.d);
  const a = cands[0].a; const lot = clean_(a['รหัสล็อตน้ำเชื้อ']);
  const semen = lot ? (ctx ? ctx.semenByLot[lot] : safeRecords_('semen').find(s => clean_(s['รหัสล็อตน้ำเชื้อ']) === lot)) : null;
  return { name: (semen && semen['ชื่อพ่อพันธุ์']) || a['รหัสน้ำเชื้อพ่อพันธุ์'] || 'ไม่ระบุ', code: semen ? semen['รหัสพ่อพันธุ์'] : '', breed: semen ? semen['สายพันธุ์พ่อพันธุ์'] : '', lot: lot, source: 'อนุมานจากบันทึกผสมเทียมแม่ ' + a['วันที่ผสมเทียม'] };
}

function pedNode_(ctx, cid, depth) {
  const m = ctx.byId[cid]; if (!m) return cid ? { cattle_id: cid, cow_tag_no: '', note: 'ไม่พบในทะเบียน' } : null;
  const node = { cattle_id: m.cattle_id, cow_tag_no: m.cow_tag_no, breed: m['สายพันธุ์'] || '', sex: m['เพศ'] || '', birth: m['วันเกิด'] || '', type: m['ประเภทโค'] || '', microchip: m['รหัสไมโครชิป'] || '' };
  if (depth <= 0) return node;
  const br = ctx.birthByCalf[m.cattle_id];
  const damId = clean_(m['แม่ (cattle_id)']) || (br ? br.cattle_id : '');
  let sire = null;
  if (clean_(m['พ่อพันธุ์'])) sire = { name: m['พ่อพันธุ์'], source: 'ทะเบียนโค' };
  else if (br && clean_(br['ai_id'])) {
    const a = (ctx.aiByCow[br.cattle_id] || []).find(x => x.ai_id === clean_(br['ai_id']));
    if (a) { const lot = clean_(a['รหัสล็อตน้ำเชื้อ']); const sm = lot ? ctx.semenByLot[lot] : null; sire = { name: (sm && sm['ชื่อพ่อพันธุ์']) || a['รหัสน้ำเชื้อพ่อพันธุ์'] || 'ไม่ระบุ', breed: (sm && sm['สายพันธุ์พ่อพันธุ์']) || a['สายพันธุ์พ่อพันธุ์'] || '', lot: lot, source: 'บันทึกการเกิดอ้างถึง ' + a.ai_id }; }
  }
  if (!sire && damId) sire = inferSireFromAi_(damId, parseAnyDate_(m['วันเกิด']) || (br ? parseAnyDate_(br['วันที่คลอด']) : null), ctx);
  if (sire) {
    const sm = ctx.master.find(x => clean_(x['ประเภทโค']) === 'พ่อพันธุ์' && (clean_(x.cow_tag_no) === clean_(sire.name) || clean_(x.cattle_id) === clean_(sire.name)));
    if (sm) sire = Object.assign(pedNode_(ctx, sm.cattle_id, depth - 1), { source: sire.source });
  }
  node.sire = sire;
  node.dam = damId ? pedNode_(ctx, damId, depth - 1) : null;
  return node;
}

function getPedigree(cid, clientToken) {
  getCurrentUser_(clientToken);
  const ctx = pedigreeCtx_();
  if (!ctx.byId[cid]) return { found: false };
  return { found: true, generatedAt: formatDateTime_(new Date()), tree: pedNode_(ctx, cid, 3), withdrawal: getWithdrawalStatus_(cid) };
}

/** ข้อมูลสาธารณะสำหรับหน้า QR (ไม่มีต้นทุน/ข้อมูลส่วนบุคคล) */
/**
 * แปลงคำค้นของลูกค้า (รหัสระบบ / เบอร์หู / ไมโครชิป-RFID) เป็น cattle_id
 * ถ้าเบอร์หูซ้ำ จะเลือกตัวที่ยังอยู่ในฝูงก่อน
 */
function resolveTraceId_(q) {
  q = clean_(q);
  if (!q || q.length > 60) return q;
  const norm = s => String(s == null ? '' : s).trim().toLowerCase();
  const key = norm(q);
  const master = getRecords_('master');
  if (master.some(r => norm(r.cattle_id) === key)) return master.find(r => norm(r.cattle_id) === key).cattle_id;
  const idCols = r => Object.keys(r).filter(k => k === 'cow_tag_no' || /ไมโครชิป|microchip|rfid/i.test(k));
  const hits = master.filter(r => idCols(r).some(k => norm(r[k]) === key));
  if (!hits.length) return q;
  const active = hits.find(r => !OUT_STATUSES.includes(clean_(r['สถานะ'])));
  return (active || hits[0]).cattle_id;
}

// วันที่ที่ใช้แสดงหน้าลูกค้าได้: ต้องอยู่ระหว่างปี ค.ศ. 2000 ถึงวันนี้ (กันค่าว่าง/0 กลายเป็นปี 2512)
function traceValidDate_(v) {
  const d = parseAnyDate_(v);
  if (!d || isNaN(d.getTime())) return null;
  if (d.getFullYear() < 2000 || d > new Date()) return null;
  return d;
}

// วันเกิดสำหรับหน้าลูกค้า: วันที่เต็ม → d/m/yyyy, มีแค่ปี → 'พ.ศ. 2568'
function traceBirth_(v) {
  if (v === null || v === undefined || v === '') return '';
  const s = String(v).trim();
  if (/^\d{4}$/.test(s)) { const y = Number(s); return 'พ.ศ. ' + (y < 2400 ? y + 543 : y); }
  const d = traceValidDate_(v);
  return d ? formatDate_(d) : s;
}

function getTraceData_(id) {
  if (!id || id.length > 60) return { found: false };
  ensureSchema_(false);
  const m = getRecords_('master').find(r => r.cattle_id === id);
  if (!m) return { found: false };
  const health = getRecords_('health').filter(r => r.cattle_id === id);
  const vaccines = health.filter(r => ['วัคซีน', 'ถ่ายพยาธิ'].includes(clean_(r['ประเภทการป่วย'])))
    .map(r => ({ date: r['วันที่บันทึก'], type: r['ประเภทการป่วย'], name: r['ชื่อยา / วัคซีน'] || '-' }))
    .sort((a, b) => (parseAnyDate_(b.date) || 0) - (parseAnyDate_(a.date) || 0));
  const treatments = health.filter(r => ['ป่วย', 'รักษา'].includes(clean_(r['ประเภทการป่วย']))).length;
  const weights = getRecords_('weight').filter(r => r.cattle_id === id).map(r => ({ date: r['วันที่ชั่ง'], kg: r['น้ำหนัก'] })).sort((a, b) => (parseAnyDate_(a.date) || 0) - (parseAnyDate_(b.date) || 0));
  const sale = getRecords_('sale').filter(r => r.cattle_id === id).sort((a, b) => (parseAnyDate_(b['วันที่ขาย / ตัดจำหน่าย']) || 0) - (parseAnyDate_(a['วันที่ขาย / ตัดจำหน่าย']) || 0))[0];
  const endD = sale ? parseAnyDate_(sale['วันที่ขาย / ตัดจำหน่าย']) : startOfDay_(new Date());
  let fatStart = traceValidDate_(m['วันที่เริ่มขุน']);
  if (!fatStart && clean_(m['ประเภทโค']) === 'โคขุน') fatStart = traceValidDate_(m['วันที่ซื้อเข้า']);
  const fatDays = fatStart && endD ? Math.max(0, Math.floor((endD - fatStart) / 86400000)) : null;
  const ctx = pedigreeCtx_();
  const ped = pedNode_(ctx, id, 2);
  const owner = String(m['กลุ่มเจ้าของ'] || 'สหกรณ์').trim();
  return {
    found: true, generatedAt: formatDateTime_(new Date()), brand: 'น.เนื้อ',
    animal: { cattle_id: m.cattle_id, cow_tag_no: m.cow_tag_no, breed: m['สายพันธุ์'] || '-', sex: m['เพศ'] || '-', type: m['ประเภทโค'] || '-', birth: traceBirth_(m['วันเกิด']), ageMonths: m['อายุ(เดือน)'] || calcAgeMonths_(m['วันเกิด']), status: m['สถานะ'] || '-', source: m['แหล่งที่มา'] || '', farm: (owner === 'สหกรณ์' || owner === '') ? 'สหกรณ์การเกษตรวังชิ้น จำกัด' : 'ฟาร์มเครือข่ายสมาชิกสหกรณ์การเกษตรวังชิ้น', photo: m['รูปโค'] || '' },
    pedigree: ped, vaccines: vaccines, treatmentsCount: treatments, withdrawal: getWithdrawalStatus_(id, health),
    fattening: { start: fatStart ? formatDate_(fatStart) : '', days: fatDays }, weights: weights.slice(-8),
    saleDate: sale ? sale['วันที่ขาย / ตัดจำหน่าย'] : ''
  };
}

// ==========================================================================
// ALERTS
// ==========================================================================
function getAlerts_(ai, birth, hl, master) {
  const t = startOfDay_(new Date()); const alerts = []; const deadOrSold = {};
  const tagToId = {};
  if (master) master.forEach(m => { tagToId[m.cow_tag_no] = m.cattle_id; if (OUT_STATUSES.includes(clean_(m['สถานะ']))) { deadOrSold[m.cow_tag_no] = true; deadOrSold[m.cattle_id] = true; } });
  const latestBirthDates = {};
  (birth || []).forEach(b => { const bDate = parseAnyDate_(b['วันที่คลอด']); if (bDate) { const tag = b.cow_tag_no; if (!latestBirthDates[tag] || bDate > latestBirthDates[tag]) latestBirthDates[tag] = bDate; } });
  const latestHealthStatus = {};
  if (hl) [...hl].sort((a, b) => (parseAnyDate_(a['วันที่บันทึก']) || 0) - (parseAnyDate_(b['วันที่บันทึก']) || 0)).forEach(h => { if (h.cow_tag_no) latestHealthStatus[h.cow_tag_no] = clean_(h['ผลการรักษา']); });
  (ai || []).forEach(function(r) {
    const tag = r.cow_tag_no || r.cattle_id; if (deadOrSold[tag]) return;
    const ad = parseAnyDate_(r['วันที่ผสมเทียม']); const res = clean_(r['ผลตรวจท้อง']);
    if (!ad) return;
    if (latestBirthDates[tag] && latestBirthDates[tag] > ad) return;
    const heatDate = new Date(ad.getTime() + 21 * 86400000), pregDate = new Date(ad.getTime() + 60 * 86400000), calvDate = new Date(ad.getTime() + 283 * 86400000);
    const pregDays = Math.floor((t - ad) / 86400000);
    const base = { cattle_id: r.cattle_id || tagToId[tag] || '', cow_tag_no: tag };
    if (!['ท้อง', 'ตั้งท้อง', 'ไม่ท้อง', 'ผสมไม่ติด'].includes(res)) {
      if (pregDays >= 18 && pregDays <= 25) alerts.push(Object.assign({ type: 'เฝ้าระวังกลับสัด', date: formatDate_(heatDate), detail: 'เบอร์ ' + tag, kind: 'heat' }, base));
      if (pregDays >= 30 && pregDays <= 70) alerts.push(Object.assign({ type: 'กำหนดตรวจท้อง', date: formatDate_(pregDate), detail: 'เบอร์ ' + tag, kind: 'preg_check' }, base));
    }
    if (res === 'ท้อง' || res === 'ตั้งท้อง') {
      const diffCalv = Math.floor((calvDate - t) / 86400000);
      if (diffCalv >= -30 && diffCalv <= APP.dashboardLimitDays) alerts.push(Object.assign({ type: 'ใกล้คลอด', date: formatDate_(calvDate), detail: 'เบอร์ ' + tag + ' (ท้อง ' + Math.floor(pregDays / 30) + ' เดือน ' + (pregDays % 30) + ' วัน)', kind: 'calving' }, base));
    }
  });
  (hl || []).forEach(function(r) {
    const tag = r.cow_tag_no || r.cattle_id; if (deadOrSold[tag]) return;
    if (['หายแล้ว', 'ตาย', 'ดีขึ้น'].includes(latestHealthStatus[tag])) return;
    const hlRes = clean_(r['ผลการรักษา']); if (['หายแล้ว', 'ตาย', 'ดีขึ้น'].includes(hlRes)) return;
    const d = parseAnyDate_(r['วันที่นัดติดตาม']);
    if (d && Math.floor((d - t) / 86400000) <= APP.dashboardLimitDays) {
      const isVac = clean_(r['ประเภทการป่วย']) === 'วัคซีน';
      alerts.push({ type: isVac ? 'นัดฉีดวัคซีน/กระตุ้น' : 'นัดติดตามสุขภาพ', date: formatDate_(d), detail: 'เบอร์ ' + tag + (r['ชื่อยา / วัคซีน'] ? ' • ' + r['ชื่อยา / วัคซีน'] : ''), kind: isVac ? 'vaccine' : 'health', cattle_id: r.cattle_id || tagToId[tag] || '', cow_tag_no: tag });
    }
  });
  return alerts;
}

/** แจ้งเตือนจากโมดูลใหม่ */
function getExtraAlerts_(master) {
  const out = []; const DAY = 86400000; const today = startOfDay_(new Date()); const now = new Date();
  const out_ = {}; (master || getRecords_('master')).forEach(m => { if (OUT_STATUSES.includes(clean_(m['สถานะ']))) out_[m.cattle_id] = true; });
  safeRecords_('sync').forEach(function(r) {
    if (r['สถานะขั้นตอน'] !== 'รอดำเนินการ' || out_[r.cattle_id]) return;
    const due = parseDateTime_(r['กำหนดเวลา']); if (!due) return;
    if ((due - now) / 3600000 <= 36) out.push({ type: 'เหนี่ยวนำการเป็นสัด: ' + r['ขั้นตอน'], date: formatDate_(due), detail: 'เบอร์ ' + r.cow_tag_no + ' เวลา ' + formatDateTime_(due).slice(-5) + ' น. (±' + r['ยอมคลาดเคลื่อน (ชม.)'] + ' ชม.) • ' + r['ยา'], kind: 'sync', cattle_id: r.cattle_id, cow_tag_no: r.cow_tag_no });
  });
  const exams = groupBy_(safeRecords_('repro_exam').map(e => Object.assign({}, e, { _d: parseAnyDate_(e['วันที่ตรวจ']) || new Date(0) })), 'cattle_id');
  Object.keys(exams).forEach(function(cid) {
    if (out_[cid]) return;
    const last = exams[cid].sort((a, b) => b._d - a._d)[0];
    const d = parseAnyDate_(last['วันนัดตรวจซ้ำ']);
    if (d && Math.floor((d - today) / DAY) <= APP.dashboardLimitDays) out.push({ type: 'นัดตรวจระบบสืบพันธุ์ซ้ำ', date: formatDate_(d), detail: 'เบอร์ ' + last.cow_tag_no + (last['การรักษา / คำแนะนำ'] ? ' • ' + String(last['การรักษา / คำแนะนำ']).slice(0, 60) : ''), kind: 'exam', cattle_id: cid, cow_tag_no: last.cow_tag_no });
  });
  const logs = safeRecords_('ln2');
  if (logs.length) {
    CONFIG.ln2.tanks.forEach(function(t) {
      const hist = logs.filter(x => clean_(x['ถังไนโตรเจน']) === t).map(x => Object.assign({}, x, { _d: parseAnyDate_(x['วันที่วัด']) })).filter(x => x._d).sort((a, b) => b._d - a._d);
      if (!hist.length) return;
      const last = hist[0];
      if (last['สถานะถัง'] && last['สถานะถัง'] !== 'ปกติ') out.push({ type: 'ระดับ LN2 ถังน้ำเชื้อ', date: formatDate_(today), detail: t + ' • ' + last['สถานะถัง'] + ' (' + last['ระดับ LN2 (ซม.)'] + ' ซม.)', kind: 'ln2' });
      else if ((today - last._d) / DAY >= CONFIG.ln2.staleDays) out.push({ type: 'วัดระดับ LN2 ถังน้ำเชื้อ', date: formatDate_(new Date(last._d.getTime() + CONFIG.ln2.staleDays * DAY)), detail: t + ' • ไม่ได้วัดมา ' + Math.floor((today - last._d) / DAY) + ' วัน', kind: 'ln2' });
    });
  }
  safeRecords_('semen').forEach(function(s) {
    const rem = num_(s['คงเหลือ (หลอด)']) || 0; if (rem <= 0) return;
    const exp = parseAnyDate_(s['วันหมดอายุ']);
    if (exp && (exp - today) / DAY <= CONFIG.semenExpiryWarnDays) out.push({ type: 'น้ำเชื้อใกล้หมดอายุ', date: formatDate_(exp), detail: 'ล็อต ' + s['รหัสล็อตน้ำเชื้อ'] + ' (' + (s['ชื่อพ่อพันธุ์'] || '') + ') เหลือ ' + rem + ' หลอด', kind: 'semen' });
    else if (rem <= CONFIG.semenLowStraws) out.push({ type: 'น้ำเชื้อใกล้หมดคลัง', date: formatDate_(today), detail: 'ล็อต ' + s['รหัสล็อตน้ำเชื้อ'] + ' (' + (s['ชื่อพ่อพันธุ์'] || '') + ') เหลือ ' + rem + ' หลอด', kind: 'semen' });
  });
  safeRecords_('feed_qc').forEach(function(q) {
    const d = parseAnyDate_(q['วันที่ตรวจ']);
    if (q['ผลประเมิน QC'] === 'ไม่ผ่าน' && d && (today - d) / DAY <= 7) out.push({ type: 'วัตถุดิบไม่ผ่าน QC', date: formatDate_(d), detail: q['วัตถุดิบ'] + ' ' + (q['ล็อต/ผู้จำหน่าย'] || '') + ' • ' + q['เหตุผลประเมิน'], kind: 'qc' });
  });
  return out;
}

// ==========================================================================
// LINE NOTIFICATIONS (3 บทบาท: เกษตรกร / สัตวบาล / เจ้าหน้าที่สหกรณ์-Escalation)
// ==========================================================================
const LINE_CHANNEL_ACCESS_TOKEN = '';
const LINE_TARGET_ID = ''; // ค่าสำรองเดิม — ตั้งค่าที่เมนู ⚙️ ตั้งค่าระบบ แล้วเปลี่ยนค่านี้เป็น '' ได้

function getLineToken_() {
  return PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') || LINE_CHANNEL_ACCESS_TOKEN;
}

// ปลายทางหลัก (กลุ่ม LINE สัตวบาล): อ่านจากหน้า ตั้งค่าระบบ (Script Properties) ก่อน แล้วค่อยใช้ค่าสำรองในโค้ด
function getLineTargetId_() {
  return String(PropertiesService.getScriptProperties().getProperty('LINE_TARGET_ID') || LINE_TARGET_ID || '').trim();
}

function sendLineMessage_(message, to) {
  const token = getLineToken_(); if (!token) return false;
  const target = to || getLineTargetId_(); if (!target) { Logger.log('ยังไม่ได้ตั้งค่า LINE Group ID'); return false; }
  const chunks = []; let s = String(message || '');
  while (s.length > 4800) { chunks.push(s.slice(0, 4800)); s = s.slice(4800); }
  chunks.push(s);
  try {
    const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
      method: 'post', muteHttpExceptions: true,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      payload: JSON.stringify({ to: target, messages: chunks.slice(0, 5).map(c => ({ type: 'text', text: c })) })
    });
    const code = res.getResponseCode();
    if (code !== 200) {
      const body = String(res.getContentText() || '').slice(0, 250);
      Logger.log('LINE ' + code + ' to=' + target + ' : ' + body);
      logNotify_('LINE-ERROR', target, 0, code + ' ' + body, false);
    }
    return code === 200;
  } catch (err) { Logger.log('LINE fetch error: ' + err); logNotify_('LINE-ERROR', target, 0, 'fetch error: ' + err, false); return false; }
}

function getOfficerTargets_() {
  const ids = [];
  const prop = PropertiesService.getScriptProperties().getProperty('LINE_OFFICER_IDS');
  if (prop) prop.split(',').map(s => s.trim()).filter(Boolean).forEach(x => ids.push(x));
  try {
    const sh = getUserConfigSheet_(); const data = sh.getDataRange().getValues();
    const h = data[0].map(x => String(x).trim().toLowerCase());
    const li = h.findIndex(x => x === 'line user id' || x === 'line_user_id' || x === 'line id');
    const ri = h.findIndex(x => x === 'role' || x === 'สิทธิ์');
    if (li > -1 && ri > -1) for (let i = 1; i < data.length; i++) {
      const role = String(data[i][ri]).trim().toLowerCase();
      if (['admin', 'ผู้ดูแลระบบ', 'officer', 'เจ้าหน้าที่สหกรณ์', 'ผู้จัดการ'].includes(role) && String(data[i][li]).trim()) ids.push(String(data[i][li]).trim());
    }
  } catch (e) {}
  return ids.filter((x, i) => ids.indexOf(x) === i);
}

// ==========================================================================
// ตั้งค่าระบบ (หน้า ⚙️ ตั้งค่าระบบ — เฉพาะผู้ดูแลระบบ) เก็บใน Script Properties ไม่ต้องแก้โค้ด
// ==========================================================================
const LINE_ID_RE_ = /^[CUR][0-9a-f]{32}$/i;

function requireAdmin_(clientToken) {
  const user = getCurrentUser_(clientToken);
  if (!isAdmin_(user.role)) throw new Error('❌ เฉพาะผู้ดูแลระบบเท่านั้น');
  return user;
}

function getSystemSettings(clientToken) {
  requireAdmin_(clientToken);
  const p = PropertiesService.getScriptProperties();
  const tok = getLineToken_();
  return {
    lineTargetId: getLineTargetId_(),
    lineOfficerIds: (p.getProperty('LINE_OFFICER_IDS') || '').split(',').filter(Boolean).join('\n'),
    tokenSet: !!tok,
    tokenHint: tok ? '••••' + String(tok).slice(-4) : ''
  };
}

function saveSystemSettings(data, clientToken) {
  requireAdmin_(clientToken);
  data = data || {};
  const target = String(data.lineTargetId || '').trim();
  if (target && !LINE_ID_RE_.test(target)) throw new Error('LINE Group ID ไม่ถูกต้อง: ต้องขึ้นต้นด้วย C (กลุ่ม) หรือ U (ผู้ใช้) ตามด้วยตัวอักษร 32 ตัว');
  const officers = String(data.lineOfficerIds || '').split(/[\s,]+/).map(function(s) { return s.trim(); }).filter(Boolean);
  const bad = officers.filter(function(x) { return !LINE_ID_RE_.test(x); });
  if (bad.length) throw new Error('LINE ID เจ้าหน้าที่ไม่ถูกต้อง: ' + bad.join(', '));
  const p = PropertiesService.getScriptProperties();
  if (target) p.setProperty('LINE_TARGET_ID', target); else p.deleteProperty('LINE_TARGET_ID');
  if (officers.length) p.setProperty('LINE_OFFICER_IDS', officers.join(',')); else p.deleteProperty('LINE_OFFICER_IDS');
  const tok = String(data.lineToken || '').trim();
  if (tok) p.setProperty('LINE_CHANNEL_ACCESS_TOKEN', tok);
  logAction_('UPDATE_SETTINGS', 'ตั้งค่าระบบ', 'LINE');
  return { ok: true };
}

function testLineNotify(clientToken) {
  const user = requireAdmin_(clientToken);
  if (!getLineToken_()) throw new Error('ยังไม่ได้ตั้งค่า LINE Channel Access Token');
  const target = getLineTargetId_();
  if (!target) throw new Error('ยังไม่ได้ตั้งค่า LINE Group ID');
  const ok = sendLineMessage_('🔔 ทดสอบการแจ้งเตือนจาก ' + APP.title + '\nโดย ' + (user.name || user.email || '-') + ' เวลา ' + formatDateTime_(new Date()), target);
  return { ok: ok };
}

function logNotify_(role, to, count, msg, ok) {
  try { getSheet_('NOTIFY_LOG').appendRow([formatDateTime_(new Date()), role, to, count, String(msg).slice(0, 300), ok ? 'สำเร็จ' : 'ไม่สำเร็จ']); } catch (e) {}
}

function diffDaysFromToday_(dStr) { const d = parseAnyDate_(dStr); if (!d) return 0; return Math.floor((d - startOfDay_(new Date())) / 86400000); }

/** ตั้ง Trigger ให้รันทุกวัน 07:00 (รันครั้งเดียวจากหน้า Apps Script) */
function installDailyTrigger() {
  requireOwnerRun_();
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sendDailyLineAlerts').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendDailyLineAlerts').timeBased().everyDays(1).atHour(7).create();
  Logger.log('ตั้งเวลาส่งแจ้งเตือนทุกวัน 07:00 แล้ว');
}

function sendDailyLineAlerts(e) {
  requireTriggerOrOwner_(e);
  try {
    ensureSchema_(false);
    const master = getRecords_('master'); const ai = getRecords_('ai'); const birth = getRecords_('birth'); const hl = getRecords_('health');
    let alerts = getAlerts_(ai, birth, hl, master);
    try { alerts = alerts.concat(getExtraAlerts_(master)); } catch (e) {}
    alerts.forEach(a => { a.diff = diffDaysFromToday_(a.date); });
    alerts.sort((a, b) => a.diff - b.diff);
    const label = d => d < 0 ? '⛔ เลยกำหนด ' + Math.abs(d) + ' วัน' : (d === 0 ? '🔴 วันนี้' : '🟡 อีก ' + d + ' วัน');

    // 1) สัตวบาล (กลุ่ม LINE) — รวมเป็นข้อความเดียวต่อวันเพื่อประหยัดโควตา LINE:
    //    งานที่ถึงกำหนด + ผสมเทียม/คลอดของเมื่อวาน (ตามวันที่ผสม/วันที่คลอด) + (ถ้าไม่มีเจ้าหน้าที่รายคน) งานยกระดับ
    const staff = alerts.filter(a => a.diff <= 7);
    const recent = (rows, field) => rows.filter(r => { const d = diffDaysFromToday_(r[field]); return r[field] && d === -1; });
    const newAi = recent(ai, 'วันที่ผสมเทียม');
    const newBirth = recent(birth, 'วันที่คลอด');
    const overdue = alerts.filter(a => a.diff <= -CONFIG.escalateAfterDays);
    const officerTargets = overdue.length ? getOfficerTargets_() : [];
    const escalateInGroup = overdue.length && !officerTargets.length;
    if (staff.length || newAi.length || newBirth.length || escalateInGroup) {
      let msg = '🔔 [สรุปงานสัตวบาลประจำวัน - สหกรณ์วังชิ้น]\n\n';
      if (staff.length) {
        msg += '📋 งานที่ต้องทำ\n';
        staff.forEach((a, i) => { msg += (i + 1) + '. ' + a.type + ' ' + label(a.diff) + '\n📅 ' + a.date + '\n👉 ' + a.detail + '\n\n'; });
      }
      if (newAi.length) {
        msg += '🧬 ผสมเทียมเมื่อวาน ' + newAi.length + ' ตัว\n';
        newAi.slice(0, 30).forEach(r => { msg += '• เบอร์ ' + (r.cow_tag_no || '-') + ' (' + r['วันที่ผสมเทียม'] + ') พ่อพันธุ์ ' + (r['รหัสน้ำเชื้อพ่อพันธุ์'] || '-') + (r['ผู้ผสมเทียม'] ? ' · ' + r['ผู้ผสมเทียม'] : '') + '\n'; });
        msg += '\n';
      }
      if (newBirth.length) {
        msg += '🍼 คลอดเมื่อวาน ' + newBirth.length + ' ตัว\n';
        newBirth.slice(0, 30).forEach(r => { msg += '• แม่โคเบอร์ ' + (r.cow_tag_no || '-') + ' (' + r['วันที่คลอด'] + ')' + (r['เพศลูกโค'] ? ' ลูก' + r['เพศลูกโค'] : '') + '\n'; });
        msg += '\n';
      }
      if (escalateInGroup) {
        msg += '⚠️ เลยกำหนดเกิน ' + CONFIG.escalateAfterDays + ' วัน ยังไม่ปิดงาน ' + overdue.length + ' รายการ\n';
        overdue.slice(0, 40).forEach((a, i) => { msg += (i + 1) + '. ' + a.type + ' — ' + a.detail + ' (กำหนด ' + a.date + ')\n'; });
        msg += '\n';
      }
      msg += '👩‍🌾 กรุณาบันทึกผลในระบบเพื่อปิดงานนะคะ';
      const ok = sendLineMessage_(msg); logNotify_('สัตวบาล', 'กลุ่ม LINE', staff.length + newAi.length + newBirth.length, msg, ok);
    }

    // 2) เกษตรกรเจ้าของโค (ต้องยินยอม PDPA + มี LINE User ID)
    const farmers = safeRecords_('farmer').filter(f => clean_(f['LINE User ID']) && clean_(f['consent_pdpa_at']) && f['รับแจ้งเตือน LINE'] !== 'ไม่รับ' && !['ถอนความยินยอม', 'พักการใช้งาน'].includes(f['สถานะสมาชิก']));
    if (farmers.length) {
      const fById = {}, fByFarm = {}, fByName = {};
      farmers.forEach(f => { fById[f.farmer_id] = f; if (f['ชื่อฟาร์ม']) fByFarm[clean_(f['ชื่อฟาร์ม'])] = f; if (f['ชื่อ-สกุล']) fByName[clean_(f['ชื่อ-สกุล'])] = f; });
      const ownerOf = {};
      master.forEach(m => {
        const f = fById[clean_(m['farmer_id'])] || fByFarm[clean_(m['ชื่อฟาร์ม/สมาชิก'])] || fByFarm[clean_(m['กลุ่มเจ้าของ'])] || fByName[clean_(m['กลุ่มเจ้าของ'])];
        if (f) { ownerOf[m.cattle_id] = f; ownerOf[m.cow_tag_no] = f; }
      });
      const taskName = { calving: '🏠 เตรียมคอกคลอด', heat: '👀 เฝ้าสังเกตการกลับสัด', sync: '💉 นัดเหนี่ยวนำ/จับสัด', preg_check: '🩺 นัดตรวจท้อง', vaccine: '💉 นัดฉีดวัคซีน', health: '🩺 นัดติดตามสุขภาพ', exam: '🔬 นัดตรวจระบบสืบพันธุ์' };
      const byFarmer = {};
      alerts.filter(a => taskName[a.kind] && a.diff <= CONFIG.farmerNotifyAheadDays).forEach(a => {
        const f = ownerOf[a.cattle_id] || ownerOf[a.cow_tag_no]; if (!f) return;
        (byFarmer[f.farmer_id] = byFarmer[f.farmer_id] || { f: f, list: [] }).list.push(a);
      });
      Object.keys(byFarmer).forEach(function(id) {
        const o = byFarmer[id];
        let msg = '🐄 สวัสดีค่ะ คุณ' + o.f['ชื่อ-สกุล'] + '\nงานดูแลโคของท่านจากสหกรณ์การเกษตรวังชิ้น:\n\n';
        o.list.forEach((a, i) => { msg += (i + 1) + '. ' + taskName[a.kind] + ' — เบอร์ ' + (a.cow_tag_no || '-') + '\n   ' + label(a.diff) + ' (' + a.date + ')\n'; });
        msg += '\nสอบถาม/นัดสัตวบาล ติดต่อสหกรณ์ได้เลยค่ะ 🙏';
        const ok = sendLineMessage_(msg, o.f['LINE User ID']); logNotify_('เกษตรกร', id, o.list.length, msg, ok);
      });
    }

    // 3) Escalation → เจ้าหน้าที่สหกรณ์รายคน (ถ้าไม่มี รวมไว้ในข้อความกลุ่มข้อ 1 แล้ว)
    if (overdue.length && officerTargets.length) {
      let msg = '⚠️ [ยกระดับ] งานสัตวบาลเลยกำหนดเกิน ' + CONFIG.escalateAfterDays + ' วัน และยังไม่ปิดงาน ' + overdue.length + ' รายการ\n\n';
      overdue.slice(0, 40).forEach((a, i) => { msg += (i + 1) + '. ' + a.type + ' — ' + a.detail + ' (กำหนด ' + a.date + ', เลย ' + Math.abs(a.diff) + ' วัน)\n'; });
      msg += '\nกรุณาติดตามทีมสัตวบาลให้บันทึกผลในระบบ';
      officerTargets.forEach(t => { const ok = sendLineMessage_(msg, t); logNotify_('เจ้าหน้าที่สหกรณ์', t, overdue.length, msg, ok); });
    }
  } catch (e) { console.log('Error Daily Alerts: ' + e.message); }
}

// ==========================================================================
// GROUP COST ALLOCATION
// ==========================================================================
function saveGroupCost(data, clientToken) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const currentUser = getCurrentUser_(clientToken);
    if (!isStaff_(currentUser.role)) throw new Error('คุณไม่มีสิทธิ์บันทึกต้นทุน');
    const costSheet = getSheet_('บันทึกต้นทุนรายตัว'); const masterRecords = getRecords_('master'); const costHeaders = getHeaders_(costSheet);
    const targetGroup = clean_(data.targetGroup); const targetPen = clean_(data.targetPen);
    const activeCattle = masterRecords.filter(function(r) {
      if (OUT_STATUSES.includes(clean_(r['สถานะ']))) return false;
      if (targetPen) return clean_(r['สถานที่เลี้ยง']) === targetPen;
      return clean_(r['ประเภทโค']) === targetGroup;
    });
    const label = targetPen ? 'คอก ' + targetPen : targetGroup;
    if (activeCattle.length === 0) throw new Error("ไม่พบโค '" + label + "' ที่กำลังเลี้ยงอยู่ในฟาร์มขณะนี้");
    const totalAmount = Number(data.totalAmount) || 0; if (totalAmount <= 0) throw new Error('จำนวนเงินต้องมากกว่า 0');
    const amountPerCow = Math.round(totalAmount / activeCattle.length * 100) / 100;
    let costType = data.costType; if (targetGroup === 'แม่พันธุ์') costType = 'บัญชีลูกโคระหว่างผลิต - ' + costType;
    const dateStr = formatDate_(parseAnyDate_(data.costDate) || new Date());
    const seq = nextIdSeq_('cost'); let n = seq.n;
    const newRows = []; const affected = [];
    activeCattle.forEach(function(cow) {
      const o = { cost_id: seq.prefix + Utilities.formatString('%04d', n++), cattle_id: cow.cattle_id, cow_tag_no: cow.cow_tag_no, 'วันที่เกิดต้นทุน': dateStr, 'ประเภทต้นทุน': costType, 'จำนวนเงิน': amountPerCow, 'ผู้บันทึก': currentUser.name };
      newRows.push(costHeaders.map(h => o[h] === undefined ? '' : o[h])); affected.push(cow.cattle_id);
    });
    costSheet.getRange(costSheet.getLastRow() + 1, 1, newRows.length, costHeaders.length).setValues(newRows);
    invalidate_();
    const masterSheet = getSheet_('CATTLE_MASTER'); const mData = masterSheet.getDataRange().getValues(); const mHdrs = mData[0].map(h => String(h).trim());
    const idCol = mHdrs.indexOf('cattle_id'), totalCostCol = mHdrs.indexOf('ต้นทุนรวม'), accCostCol = mHdrs.indexOf('ต้นทุนสะสม'), dateCol = mHdrs.indexOf('วันที่แก้ไขล่าสุด'), priceCol = mHdrs.indexOf('ราคาซื้อเข้า');
    if (idCol > -1) {
      const allCost = getRecords_('cost'); const costMap = {}; const badLedger = {};
      affected.forEach(cid => { costMap[cid] = 0; });
      allCost.forEach(r => {
        if (costMap[r.cattle_id] === undefined) return;
        const v = num_(r['จำนวนเงิน']);
        if (v === null && clean_(r['จำนวนเงิน']) !== '') badLedger[r.cattle_id] = true; else costMap[r.cattle_id] += v || 0;
      });
      Object.keys(badLedger).forEach(cid => { delete costMap[cid]; }); // ไม่เขียนทับต้นทุนรวมของโคที่ ledger ยังเสีย
      const todayStr = formatDate_(new Date()); let hasChange = false;
      for (let i = 1; i < mData.length; i++) {
        const cid = String(mData[i][idCol]).trim();
        if (costMap[cid] !== undefined) {
          const pPrice = priceCol > -1 ? (num_(mData[i][priceCol]) || 0) : 0;
          if (accCostCol > -1) mData[i][accCostCol] = costMap[cid];
          if (totalCostCol > -1) mData[i][totalCostCol] = costMap[cid] + pPrice;
          if (dateCol > -1) mData[i][dateCol] = todayStr;
          hasChange = true;
        }
      }
      if (hasChange) {
        [accCostCol, totalCostCol, dateCol].forEach(function(c) { if (c > -1) masterSheet.getRange(1, c + 1, mData.length, 1).setValues(mData.map(row => [row[c]])); });
        invalidate_();
      }
    }
    logAction_('CREATE_GROUP_COST', 'กระจายต้นทุน ' + label, totalAmount);
    return { ok: true, count: activeCattle.length, perCow: amountPerCow, target: label, dashboard: getDashboardData_() };
  } catch (err) {
    throw new Error('เกิดข้อผิดพลาดในการกระจายต้นทุน: ' + err.message);
  } finally { lock.releaseLock(); }
}

// ==========================================================================
// UTILITIES
// ==========================================================================
function clean_(v) { return String(v === null || v === undefined ? '' : v).trim(); }
function num_(v) { if (v === null || v === undefined) return null; const s = String(v).replace(/,/g, '').trim(); if (s === '') return null; const n = Number(s); return isNaN(n) ? null : n; }
function r1_(x) { return Math.round(x * 10) / 10; }
function pct_(x) { return x === null || x === undefined || isNaN(x) ? null : Math.round(x * 1000) / 10; }
function pad2_(n) { return String(n).padStart(2, '0'); }
function startOfDay_(d) { const x = new Date(d.getTime()); x.setHours(0, 0, 0, 0); return x; }
function groupBy_(arr, k) { const m = {}; arr.forEach(r => { const key = r[k]; if (!key) return; (m[key] = m[key] || []).push(r); }); return m; }
function parseAnyDate_(v) {
  if (!v) return null;
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v) ? null : startOfDay_(v);
  const s = String(v).trim();
  if (/^\d{4}$/.test(s)) { let yy = Number(s); if (yy > 2400) yy -= 543; return (yy > 1990 && yy < 2100) ? new Date(yy, 0, 1) : null; }
  let m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/); if (m) { let y = Number(m[1]); if (y > 2400) y -= 543; return new Date(y, Number(m[2]) - 1, Number(m[3])); }
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/); if (m) { let y = Number(m[3]); if (y > 2400) y -= 543; return new Date(y, Number(m[2]) - 1, Number(m[1])); }
  return null;
}
function parseDateTime_(v) {
  const d = parseAnyDate_(v); if (!d) return null;
  const t = String(v).match(/(\d{1,2}):(\d{2})\s*$/);
  if (t) d.setHours(Number(t[1]), Number(t[2]), 0, 0);
  return d;
}
function parseHM_(v) { const m = String(v || '').match(/^(\d{1,2})[:.](\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
function formatDate_(d) { return !d ? '' : pad2_(d.getDate()) + '/' + pad2_(d.getMonth() + 1) + '/' + (d.getFullYear() + 543); }
function formatDateTime_(d) { return !d ? '' : formatDate_(d) + ' ' + pad2_(d.getHours()) + ':' + pad2_(d.getMinutes()); }
function addDays_(d, days) { const nd = new Date(d); nd.setDate(nd.getDate() + days); return formatDate_(nd); }
function calcAgeMonths_(v) { const b = parseAnyDate_(v); if (!b) return ''; const t = new Date(); let months = (t.getFullYear() - b.getFullYear()) * 12 + (t.getMonth() - b.getMonth()); if (t.getDate() < b.getDate()) months--; return Math.max(0, months); }
function sum_(rows, k) { return rows.reduce(function(s, r) { return s + (num_(r[k]) || 0); }, 0); }
function logAction_(actionType, moduleName, recordId) {
  try {
    const sh = getSheetTh_(ss_(), 'USER_LOG'); if (!sh) return;
    const hdrs = getHeaders_(sh);
    if (hdrs.indexOf('action_type') === -1) { sh.appendRow([new Date(), actionType, moduleName, recordId]); return; }
    const now = new Date();
    const o = { 'log_id': 'LOG-' + Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyyMMddHHmmssSSS'), 'timestamp': now, 'user_email': _CURRENT_USER_EMAIL, 'action_type': actionType, 'ชื่อเมนู': moduleName, 'รหัสรายการที่เกี่ยวข้อง': String(recordId) };
    sh.appendRow(hdrs.map(h => o[h] === undefined ? '' : o[h]));
  } catch (err) {}
}

// ==========================================================================
// DATA QUALITY: ตรวจข้อมูล (auditData) + ซ่อมข้อมูล (preview/apply)
// ทุกฟังก์ชันซ่อมมีโหมดดูตัวอย่างก่อน — ผลลัพธ์เขียนลงชีต DATA_AUDIT / REPAIR_PREVIEW
// ==========================================================================
const BREEDING_STATUSES = ['ตั้งท้อง', 'รอตรวจท้อง', 'ท้องว่าง', 'เลี้ยงลูก'];

/** แม่พันธุ์จริง = ประเภทแม่พันธุ์ หรือ เพศเมียที่อยู่ในวงจรสืบพันธุ์ (มีบันทึกผสมเทียม/สถานะการสืบพันธุ์) */
function isBreedingFemale_(m, aiCows) {
  if (clean_(m['ประเภทโค']) === 'แม่พันธุ์') return true;
  const female = clean_(m['เพศ']).indexOf('เมีย') > -1;
  if (!female || clean_(m['ประเภทโค']) === 'ลูกโค') return false;
  // นับเฉพาะตัวที่ "ยังอยู่" ในวงจรสืบพันธุ์ — ตัวที่เคยผสมแต่ย้ายไปขุนแล้ว (สถานะเข้าขุน) ไม่นับ
  return BREEDING_STATUSES.indexOf(clean_(m['สถานะ'])) > -1;
}

function collapseThaiMarks_(s) { return String(s || '').replace(/([ัิ-ฺ็-๎])\1+/g, '$1').replace(/\s+/g, ' ').trim(); }

function writeReportSheet_(name, header, rows) {
  const ss = ss_(); let sh = getSheetTh_(ss, name);
  if (!sh) sh = insertSheetTh_(ss, name); else sh.clear();
  sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold').setBackground('#fde68a');
  if (rows.length) sh.getRange(2, 1, rows.length, header.length).setValues(rows.map(r => r.map(v => v === undefined || v === null ? '' : String(v))));
  sh.setFrozenRows(1);
  return sh;
}

/** ตรวจคุณภาพข้อมูลทั้งระบบ → ชีต DATA_AUDIT (รันซ้ำได้ ไม่แก้ข้อมูล) */
function auditData() {
  requireOwnerRun_();
  invalidate_();
  const out = []; // [ระดับ, ชีต, แถว, รหัส, ปัญหา, คำแนะนำ]
  const add = (lvl, sheet, row, id, prob, fix) => out.push([lvl, sheet, row, id, prob, fix]);
  // หมายเหตุ: getRecords_ กรองแถวว่างออก — ใช้เลขแถวจากการอ่านตรงเพื่อความแม่นยำ
  const sheetRows = function(k) {
    const sh = getSheet_(MODULES[k].sheetName); const h = getHeaders_(sh); if (sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, h.length).getDisplayValues().map((r, i) => { const o = { _row: i + 2 }; h.forEach((x, j) => { o[x] = r[j]; }); return o; })
      .filter(o => Object.keys(o).some(x => x !== '_row' && o[x] !== ''));
  };
  const M = sheetRows('master'); const byId = {}; const byTag = {}; const byChip = {};
  M.forEach(m => { if (m.cattle_id) byId[m.cattle_id] = m; const t = clean_(m.cow_tag_no); if (t) (byTag[t] = byTag[t] || []).push(m); const c = clean_(m['รหัสไมโครชิป']); if (c) (byChip[c] = byChip[c] || []).push(m); });
  const A = sheetRows('ai'); const aiCows = {}; A.forEach(a => { if (a.cattle_id) aiCows[a.cattle_id] = true; }); const RX = buildReproIndex_();

  const yearOnly = [], typos = {};
  M.forEach(function(m) {
    const id = m.cattle_id || ('แถว ' + m._row);
    if (!m.cattle_id) add('🔴 สูง', 'CATTLE_MASTER', m._row, clean_(m.cow_tag_no), 'ไม่มี cattle_id — ระบบค้นหา/แจ้งเตือน/QR ใช้ไม่ได้', 'รัน applyAssignMissingIds() หรือกรอกรหัสใหม่');
    if (!clean_(m.cow_tag_no)) add('🟡 กลาง', 'CATTLE_MASTER', m._row, id, 'ไม่มีเบอร์หู', 'กรอกเบอร์หู');
    const chip = clean_(m['รหัสไมโครชิป']);
    if (chip && !/^\d{15}$/.test(chip)) add('🟡 กลาง', 'CATTLE_MASTER', m._row, id, 'ไมโครชิป "' + chip + '" ไม่ใช่ตัวเลข 15 หลัก (ISO 11784)', chip.length <= 6 ? 'น่าจะสลับช่องกับเบอร์หู — ตรวจและสลับคืน' : 'ตรวจจากตัวโคด้วยเครื่องอ่าน แล้วแก้ไข');
    const bcs = clean_(m['บอดี้สกอร์']);
    if (bcs && num_(bcs) === null) add('🟡 กลาง', 'CATTLE_MASTER', m._row, id, 'บอดี้สกอร์เป็นข้อความ "' + bcs + '"', 'ลบออกแล้วประเมิน BCS ใหม่ (1–5)');
    if (String(m['ประเภทโค']) !== clean_(m['ประเภทโค'])) add('🟢 ต่ำ', 'CATTLE_MASTER', m._row, id, 'ประเภทโคมีช่องว่างเกิน "' + m['ประเภทโค'] + '"', 'applyRepairs() ตัดช่องว่างให้');
    ['ชื่อฟาร์ม/สมาชิก', 'สถานที่เลี้ยง', 'แหล่งที่มา'].forEach(function(f) { const v = String(m[f] || ''); if (v && collapseThaiMarks_(v) !== v) { const k = f + '|' + v; (typos[k] = typos[k] || []).push(m._row); } });
    if (/^\d{4}$/.test(clean_(m['วันเกิด']))) yearOnly.push(m._row);
    { const tg = reproTargetState_(m, RX) || calfTargetState_(m, RX); if (tg && (tg.type !== clean_(m['ประเภทโค']) || tg.status !== clean_(m['สถานะ']))) add('🟡 กลาง', 'CATTLE_MASTER', m._row, id, 'ประเภท/สถานะไม่ตรงกฎ: ' + m['ประเภทโค'] + '/' + m['สถานะ'] + ' → ' + tg.type + '/' + tg.status + ' (' + tg.why + ')', 'ตรวจแล้วรัน previewReclassifyBreeding() → applyReclassifyBreeding()'); }
  });
  const rowList = rs => rs.length > 12 ? rs.slice(0, 12).join(', ') + ' …(+' + (rs.length - 12) + ')' : rs.join(', ');
  if (yearOnly.length) add('🟢 ต่ำ', 'CATTLE_MASTER', rowList(yearOnly), yearOnly.length + ' ตัว', 'วันเกิดมีแค่ปี (เช่น 2567) — ระบบถือเป็น 1 ม.ค. ของปีนั้น อายุจะคลาดได้ถึง 11 เดือน', 'ถ้าทราบวันเกิดจริงให้กรอก (สำคัญกับลูกโค/MOU)');
  Object.keys(typos).forEach(k => { const p = k.split('|'); add('🟡 กลาง', 'CATTLE_MASTER', rowList(typos[k]), typos[k].length + ' แถว', p[0] + ' สะกดผิด "' + p[1] + '" — ตัวกรองสมาชิก/คอกจะไม่ตรงกัน', 'applyRepairs() แก้เป็น "' + collapseThaiMarks_(p[1]) + '"'); });
  Object.keys(byTag).forEach(t => { if (byTag[t].length > 1) add('🔴 สูง', 'CATTLE_MASTER', byTag[t].map(x => x._row).join(', '), t, 'เบอร์หูซ้ำ ' + byTag[t].length + ' แถว (' + byTag[t].map(x => (x.cattle_id || '-') + ':' + x['สถานะ']).join(' / ') + ')', 'ตรวจว่าเป็นตัวเดียวกัน (ลบแถวซ้ำ) หรือคนละตัว (แก้เบอร์หู)'); });
  Object.keys(byChip).forEach(c => { if (byChip[c].length > 1) add('🔴 สูง', 'CATTLE_MASTER', byChip[c].map(x => x._row).join(', '), c, 'ไมโครชิปซ้ำ ' + byChip[c].length + ' แถว', 'ไมโครชิป 1 เบอร์ต้องมีโค 1 ตัว — ยิง RFID ยืนยันตัวจริง'); });

  // ผสมเทียม
  const techs = {};
  A.forEach(function(a) {
    if (!a.cattle_id) add('🔴 สูง', 'บันทึกการผสมเทียม', a._row, clean_(a.cow_tag_no), 'ไม่มี cattle_id', 'เลือกโคจากเบอร์หูแล้วบันทึกใหม่');
    else if (!byId[a.cattle_id]) add('🔴 สูง', 'บันทึกการผสมเทียม', a._row, a.cattle_id, 'อ้างถึงโคที่ไม่มีในทะเบียน', 'แก้ cattle_id');
    else if (clean_(a.cow_tag_no) && clean_(byId[a.cattle_id].cow_tag_no) !== clean_(a.cow_tag_no)) add('🟡 กลาง', 'บันทึกการผสมเทียม', a._row, a.cattle_id, 'เบอร์หู ' + a.cow_tag_no + ' ไม่ตรงทะเบียน (' + byId[a.cattle_id].cow_tag_no + ')', 'ตรวจว่าผสมตัวไหน');
    const t = clean_(a['ผู้ผสมเทียม']); if (t) (techs[t.replace(/\s+/g, ' ')] = techs[t.replace(/\s+/g, ' ')] || {})[t] = true;
    if (['ไม่ติด', 'ท้อง'].indexOf(clean_(a['ผลลัพธ์'])) > -1) add('🟢 ต่ำ', 'บันทึกการผสมเทียม', a._row, a.ai_id, 'ผลลัพธ์ใช้คำนอกมาตรฐาน "' + a['ผลลัพธ์'] + '"', 'applyRepairs() เปลี่ยนเป็น ' + (clean_(a['ผลลัพธ์']) === 'ท้อง' ? '"ติดท้อง"' : '"ผสมไม่ติด"'));
  });
  Object.keys(techs).forEach(k => { const v = Object.keys(techs[k]); if (v.length > 1) add('🟢 ต่ำ', 'บันทึกการผสมเทียม', '-', k, 'ชื่อผู้ผสมเขียนหลายแบบ: ' + v.map(x => '"' + x + '"').join(', '), 'applyRepairs() รวมเป็นแบบเดียว — สถิติรายผู้ผสมจะได้ไม่แตก'); });
  // สถานะทะเบียน vs ผลตรวจท้องล่าสุด
  const lastAi = {};
  A.forEach(a => { const d = parseAnyDate_(a['วันที่ผสมเทียม']); if (a.cattle_id && d && (!lastAi[a.cattle_id] || d > lastAi[a.cattle_id].d)) lastAi[a.cattle_id] = { d: d, a: a }; });
  Object.keys(lastAi).forEach(function(cid) {
    const m = byId[cid]; if (!m) return; const res = aiResult_(lastAi[cid].a); const st = clean_(m['สถานะ']);
    if (res === 'P' && ['ท้องว่าง', 'รอตรวจท้อง'].indexOf(st) > -1) add('🟡 กลาง', 'CATTLE_MASTER', m._row, cid, 'ผลผสมเทียมล่าสุด "ท้อง" (' + lastAi[cid].a['วันที่ผสมเทียม'] + ') แต่สถานะ "' + st + '"', 'ตรวจท้องซ้ำ/คลอดแล้วหรือยัง แล้วแก้สถานะ');
    if (res === 'F' && st === 'ตั้งท้อง') add('🟡 กลาง', 'CATTLE_MASTER', m._row, cid, 'ผลผสมเทียมล่าสุด "ไม่ท้อง" แต่สถานะ "ตั้งท้อง"', 'ตรวจท้องซ้ำ');
  });

  // การเกิด
  sheetRows('birth').forEach(function(b) {
    if (!b.cattle_id) { add('🔴 สูง', 'บันทึกการเกิด', b._row, clean_(b.cow_tag_no), 'ไม่มี cattle_id ของแม่', 'ระบุแม่จากเบอร์หู'); return; }
    if (b.cattle_id === clean_(b['รหัสลูกโค'])) {
      const moms = (byTag[clean_(b.cow_tag_no)] || []).filter(x => x.cattle_id && x.cattle_id !== b.cattle_id);
      add('🔴 สูง', 'บันทึกการเกิด', b._row, b.cattle_id, 'ช่อง cattle_id (แม่) ใส่รหัสลูกโค — ระบบไม่รู้ว่าแม่ตัวไหนคลอด (กระทบ Pedigree, VWP, วิเคราะห์สืบพันธุ์)', moms.length === 1 ? 'applyRepairs() เปลี่ยนเป็นแม่ ' + moms[0].cattle_id + ' (เบอร์ ' + b.cow_tag_no + ')' : 'ระบุแม่ด้วยตนเอง (พบ ' + moms.length + ' ตัวที่เบอร์ ' + b.cow_tag_no + ')');
    }
  });
  // สุขภาพ
  const hlIds = {};
  sheetRows('health').forEach(function(h) {
    if (!h.health_id) add('🟡 กลาง', 'บันทึกสุขภาพโค', h._row, clean_(h.cow_tag_no), 'ไม่มี health_id', 'applyRepairs() สร้างรหัสให้');
    else if (hlIds[h.health_id]) add('🟡 กลาง', 'บันทึกสุขภาพโค', h._row, h.health_id, 'health_id ซ้ำ', 'applyRepairs() ออกรหัสใหม่ให้แถวที่ซ้ำ'); else hlIds[h.health_id] = true;
    if (!h.cattle_id) add('🔴 สูง', 'บันทึกสุขภาพโค', h._row, clean_(h.cow_tag_no), 'ไม่มี cattle_id', 'ระบุโค');
  });
  // การขาย
  const sold = {};
  sheetRows('sale').forEach(function(s) {
    if (s.cattle_id) sold[s.cattle_id] = true; else add('🟡 กลาง', 'บันทึกการตัดจำหน่าย', s._row, clean_(s.cow_tag_no), 'ไม่มี cattle_id', 'ระบุโคที่ขาย');
    if (clean_(s['วันที่ขาย / ตัดจำหน่าย']) && !parseAnyDate_(s['วันที่ขาย / ตัดจำหน่าย'])) add('🟡 กลาง', 'บันทึกการตัดจำหน่าย', s._row, s['รหัสรายการ'] || s.cattle_id, 'วันที่ขายเป็นข้อความ "' + s['วันที่ขาย / ตัดจำหน่าย'] + '"', 'กรอกวันที่ขายจริง แล้วเปลี่ยนสถานะโคเป็นขายออก');
    if (s.cattle_id && byId[s.cattle_id] && !boughtBackSince_(s.cattle_id, parseAnyDate_(s[SALE_DATE_])) && OUT_STATUSES.indexOf(clean_(byId[s.cattle_id]['สถานะ'])) === -1) add('🟡 กลาง', 'CATTLE_MASTER', byId[s.cattle_id]._row, s.cattle_id, 'มีบันทึกการขายแต่สถานะยัง "' + byId[s.cattle_id]['สถานะ'] + '" — ยังถูกนับในฝูง/ถูกแจ้งเตือน', 'เปลี่ยนสถานะเป็น "ขายออก" เมื่อส่งมอบจริง');
  });
  M.forEach(m => { if (m.cattle_id && clean_(m['สถานะ']) === 'ขายออก' && !sold[m.cattle_id]) add('🟢 ต่ำ', 'CATTLE_MASTER', m._row, m.cattle_id, 'สถานะขายออกแต่ไม่มีบันทึกการขาย', 'เพิ่มบันทึกการขาย (กำไร/ขาดทุนจะได้ครบ)'); });
  // ต้นทุน
  const costSh = getSheet_(MODULES.cost.sheetName); const ch = getHeaders_(costSh); const ci = ch.indexOf('จำนวนเงิน');
  if (ci > -1 && costSh.getLastRow() > 1) {
    const f = costSh.getRange(2, ci + 1, costSh.getLastRow() - 1, 1).getFormulas();
    const nf = f.filter(x => x[0]).length;
    if (nf) add('🔴 สูง', 'บันทึกต้นทุนรายตัว', 'คอลัมน์ "จำนวนเงิน"', nf + ' แถว', 'จำนวนเงินเป็นสูตร VLOOKUP ที่ดึง "ชื่อฟาร์ม" มาแทนตัวเลข — ต้นทุนสะสมทุกตัวคำนวณเป็น 0', 'ดูตัวอย่าง previewCostLedgerRepair() แล้ว applyCostLedgerRepair()');
  }
  out.sort((a, b) => a[0] < b[0] ? 1 : (a[0] > b[0] ? -1 : 0));
  writeReportSheet_('DATA_AUDIT', ['ระดับ', 'ชีต', 'แถว', 'รหัส/เบอร์', 'ปัญหา', 'วิธีแก้'], out);
  Logger.log('ตรวจพบ ' + out.length + ' รายการ → ชีต DATA_AUDIT');
  return out.length;
}

// ---------- ซ่อมข้อมูลแบบกลไก (ปลอดภัย) ----------
function previewRepairs() {
  requireOwnerRun_(); return runRepairs_(false); }
function applyRepairs() {
  requireOwnerRun_(); return runRepairs_(true); }

function runRepairs_(apply) {
  invalidate_();
  const log = []; // [ชีต, แถว, คอลัมน์, ค่าเดิม, ค่าใหม่, เหตุผล]
  const fixSheet = function(sheetName, fn) {
    const sh = getSheet_(sheetName); const h = getHeaders_(sh); if (sh.getLastRow() < 2) return;
    const rng = sh.getRange(2, 1, sh.getLastRow() - 1, h.length);
    const disp = rng.getDisplayValues(); const forms = rng.getFormulas();
    disp.forEach(function(r, i) {
      const o = {}; h.forEach((x, j) => { o[x] = r[j]; });
      const ups = fn(o, i + 2) || {};
      Object.keys(ups).forEach(function(col) {
        const j = h.indexOf(col); if (j < 0 || forms[i][j]) return; // ไม่แตะเซลล์สูตร
        if (String(r[j]) === String(ups[col].v)) return;
        log.push([sheetName, i + 2, col, r[j], ups[col].v, ups[col].why]);
        if (apply) sh.getRange(i + 2, j + 1).setValue(ups[col].v);
      });
    });
  };
  // แม่พันธุ์จากเบอร์หู (สำหรับบันทึกการเกิดที่ใส่รหัสลูกในช่องแม่)
  const M = getRecords_('master'); const byTag = {};
  M.forEach(m => { const t = clean_(m.cow_tag_no); if (t && m.cattle_id) (byTag[t] = byTag[t] || []).push(m); });

  const costCows = {}; getRecords_('cost').forEach(c => { if (c.cattle_id) costCows[c.cattle_id] = true; });
  fixSheet('CATTLE_MASTER', function(m) {
    const u = {};
    const tag = clean_(m.cow_tag_no), chip = clean_(m['รหัสไมโครชิป']);
    if (/^\d{15}$/.test(tag) && /^\d{1,6}$/.test(chip)) { u.cow_tag_no = { v: chip, why: 'เบอร์หูกับไมโครชิปสลับช่อง' }; u['รหัสไมโครชิป'] = { v: tag, why: 'เบอร์หูกับไมโครชิปสลับช่อง' }; }
    const acc = num_(m['ต้นทุนสะสม']);
    if (acc && !costCows[m.cattle_id] && num_(m['ราคาซื้อเข้า']) === null && num_(m['ต้นทุนรวม']) === null) {
      u['ราคาซื้อเข้า'] = { v: acc, why: 'ยอดในต้นทุนสะสมไม่มีรายการต้นทุนรองรับ → ย้ายเป็นราคาซื้อเข้า (ไม่งั้นจะถูกเขียนทับเป็น 0 เมื่อบันทึกต้นทุนครั้งถัดไป)' };
      u['ต้นทุนสะสม'] = { v: 0, why: 'ย้ายไปราคาซื้อเข้า' }; u['ต้นทุนรวม'] = { v: acc, why: 'ราคาซื้อเข้า + ต้นทุนสะสม' };
    }
    if (String(m['ประเภทโค']) !== clean_(m['ประเภทโค'])) u['ประเภทโค'] = { v: clean_(m['ประเภทโค']), why: 'ตัดช่องว่าง' };
    ['ชื่อฟาร์ม/สมาชิก', 'สถานที่เลี้ยง', 'แหล่งที่มา', 'กลุ่มเจ้าของ'].forEach(f => { const v = String(m[f] || ''); if (v && collapseThaiMarks_(v) !== v) u[f] = { v: collapseThaiMarks_(v), why: 'สระ/วรรณยุกต์ซ้ำ' }; });
    return u;
  });
  const calfMom = {};
  fixSheet('บันทึกการเกิด', function(b) {
    if (!b.cattle_id || b.cattle_id !== clean_(b['รหัสลูกโค'])) return {};
    const moms = (byTag[clean_(b.cow_tag_no)] || []).filter(x => x.cattle_id !== b.cattle_id);
    if (moms.length !== 1) return {};
    calfMom[b['รหัสลูกโค']] = moms[0].cattle_id;
    return { cattle_id: { v: moms[0].cattle_id, why: 'ช่องแม่ใส่รหัสลูก → แม่เบอร์ ' + b.cow_tag_no } };
  });
  fixSheet('CATTLE_MASTER', function(m) {
    return calfMom[m.cattle_id] && !clean_(m['แม่ (cattle_id)']) ? { 'แม่ (cattle_id)': { v: calfMom[m.cattle_id], why: 'เชื่อมลูกกับแม่' } } : {};
  });
  // ชื่อผู้ผสม: รวมช่องว่างซ้ำ / ค่าผลลัพธ์นอกมาตรฐาน
  fixSheet('บันทึกการผสมเทียม', function(a) {
    const u = {}; const t = String(a['ผู้ผสมเทียม'] || '');
    if (t && t.replace(/\s+/g, ' ').trim() !== t) u['ผู้ผสมเทียม'] = { v: t.replace(/\s+/g, ' ').trim(), why: 'ช่องว่างซ้ำ' };
    if (clean_(a['ผลลัพธ์']) === 'ไม่ติด') u['ผลลัพธ์'] = { v: 'ผสมไม่ติด', why: 'ค่ามาตรฐาน' };
    if (clean_(a['ผลลัพธ์']) === 'ท้อง') u['ผลลัพธ์'] = { v: 'ติดท้อง', why: 'ค่ามาตรฐาน' };
    return u;
  });
  // health_id ว่าง/ซ้ำ
  const seen = {}; let nextHl = null;
  fixSheet('บันทึกสุขภาพโค', function(h) {
    const id = clean_(h.health_id);
    if (id && !seen[id]) { seen[id] = true; return {}; }
    if (!nextHl) nextHl = nextIdSeq_('health');
    const nid = nextHl.prefix + Utilities.formatString('%04d', nextHl.n++);
    return { health_id: { v: nid, why: id ? 'รหัสซ้ำ ' + id : 'ไม่มีรหัส' } };
  });
  writeReportSheet_('REPAIR_PREVIEW', ['ชีต', 'แถว', 'คอลัมน์', 'ค่าเดิม', 'ค่าใหม่', 'เหตุผล'], log);
  if (apply) { invalidate_(); logAction_('DATA_REPAIR', 'ซ่อมข้อมูล', log.length + ' เซลล์'); }
  Logger.log((apply ? 'แก้แล้ว ' : 'ตัวอย่าง (ยังไม่แก้) ') + log.length + ' เซลล์ → ชีต REPAIR_PREVIEW');
  return log.length;
}

// ---------- กำหนด cattle_id ให้แถวที่ไม่มีรหัส (ยกเว้นแถวที่ไมโครชิป/เบอร์หูซ้ำกับตัวอื่น) ----------
function previewAssignMissingIds() {
  requireOwnerRun_(); return assignMissingIds_(false); }
function applyAssignMissingIds() {
  requireOwnerRun_(); return assignMissingIds_(true); }
function assignMissingIds_(apply) {
  invalidate_();
  const sh = getSheet_('CATTLE_MASTER'); const h = getHeaders_(sh); const n = sh.getLastRow() - 1; if (n < 1) return 0;
  const vals = sh.getRange(2, 1, n, h.length).getDisplayValues();
  const iId = h.indexOf('cattle_id'), iTag = h.indexOf('cow_tag_no'), iChip = h.indexOf('รหัสไมโครชิป');
  const cnt = (i) => { const c = {}; vals.forEach(r => { const v = clean_(r[i]); if (v) c[v] = (c[v] || 0) + 1; }); return c; };
  const tagC = cnt(iTag), chipC = cnt(iChip);
  const seq = nextIdSeq_('master'); const log = [];
  vals.forEach(function(r, i) {
    if (clean_(r[iId]) || !r.some(v => clean_(v))) return;
    const dup = (clean_(r[iChip]) && chipC[clean_(r[iChip])] > 1) || (clean_(r[iTag]) && tagC[clean_(r[iTag])] > 1);
    if (dup) { log.push(['CATTLE_MASTER', i + 2, 'cattle_id', '', '(ข้าม)', 'ไมโครชิป/เบอร์หูซ้ำกับแถวอื่น — ตรวจด้วยตนเองก่อน']); return; }
    const nid = seq.prefix + Utilities.formatString('%04d', seq.n++);
    log.push(['CATTLE_MASTER', i + 2, 'cattle_id', '', nid, 'เบอร์หู ' + r[iTag]]);
    if (apply) sh.getRange(i + 2, iId + 1).setValue(nid);
  });
  writeReportSheet_('REPAIR_PREVIEW', ['ชีต', 'แถว', 'คอลัมน์', 'ค่าเดิม', 'ค่าใหม่', 'เหตุผล'], log);
  if (apply) { invalidate_(); logAction_('ASSIGN_IDS', 'ทะเบียนโค', log.length + ' แถว'); }
  return log.length;
}

// ---------- จัดประเภทโคเพศเมียตามกฎสืบพันธุ์ของสหกรณ์ ----------
// กฎ: จุดเริ่มต้นเป็น "โคขุน" เสมอ — เป็น "แม่พันธุ์" เฉพาะเมื่อ (1) ตรวจพบว่าติดท้อง (สถานะ ตั้งท้อง) หรือ (2) เลี้ยงลูก
//     ผสมเทียม/รอตรวจท้อง/ท้องว่าง แต่ยังไม่พบว่าท้อง = ยังเป็นโคขุน
//     เลี้ยงลูกแต่ไม่ผสมเทียมหลังคลอดเกิน NURSING_MONTHS เดือน หรือ ผสมไม่ติดครบ MAX_AI_FAILS ครั้ง (นับหลังคลอดล่าสุด) → โคขุน สถานะ FATTEN_STATUS
//     ไม่มีบันทึกเพียงพอให้สรุป (เช่น แม่พันธุ์ตั้งท้องที่ซื้อเข้ามาโดยไม่มีบันทึกผสม) → ไม่แตะ
const REPRO_RULES = { NURSING_MONTHS: 4, MAX_AI_FAILS: 3, FATTEN_STATUS: 'เข้าขุน', READY_TO_BREED_DAYS: 60 };
function buildReproIndex_() {
  const ai = {}, birth = {};
  getRecords_('ai').forEach(function(a) { const id = clean_(a.cattle_id); const d = parseAnyDate_(a['วันที่ผสมเทียม']); if (!id || !d) return;
    (ai[id] = ai[id] || []).push({ d: d, res: clean_(a['ผลลัพธ์']), pc: clean_(a['ผลตรวจท้อง']) }); });
  Object.keys(ai).forEach(function(k) { ai[k].sort(function(x, y) { return x.d - y.d; }); });
  const calf = {};
  getRecords_('birth').forEach(function(b) { const id = clean_(b.cattle_id); const d = parseAnyDate_(b['วันที่คลอด']); if (id && d && (!birth[id] || d > birth[id])) birth[id] = d;
    const cid = clean_(b['รหัสลูกโค']); if (cid && d) calf[cid] = d; });
  return { ai: ai, birth: birth, calf: calf, today: startOfDay_(new Date()) };
}
// คืนค่า { type, status, why } ที่ควรเป็นตามกฎ หรือ null ถ้าไม่เกี่ยว/ข้อมูลไม่พอ
function reproTargetState_(m, RX) {
  const id = clean_(m.cattle_id), t = clean_(m['ประเภทโค']), s = clean_(m['สถานะ']);
  if (!id || t === 'ลูกโค' || OUT_STATUSES.indexOf(s) > -1) return null;
  const female = clean_(m['เพศ']).indexOf('เมีย') > -1;
  if (t !== 'แม่พันธุ์' && !female && BREEDING_STATUSES.indexOf(s) < 0) return null;
  const ais = RX.ai[id] || [], lb = RX.birth[id] || null, last = ais[ais.length - 1];
  const since = ais.filter(function(a) { return !lb || a.d > lb; });
  const fails = since.filter(function(a) { return a.res === 'ผสมไม่ติด' || a.pc === 'ไม่ท้อง'; }).length;
  const fmt = function(d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), 'dd/MM/yyyy'); };
  if (last && (!lb || last.d > lb) && last.res === 'ติดท้อง' && last.pc !== 'ไม่ท้อง')
    return { type: 'แม่พันธุ์', status: 'ตั้งท้อง', why: 'ผสม ' + fmt(last.d) + ' ผลติดท้อง ยังไม่คลอด' };
  if (fails >= REPRO_RULES.MAX_AI_FAILS)
    return { type: 'โคขุน', status: REPRO_RULES.FATTEN_STATUS, why: 'ผสมไม่ติด ' + fails + ' ครั้ง' + (lb ? ' หลังคลอด ' + fmt(lb) : '') };
  if (lb && since.length === 0) {
    const mo = (RX.today - lb) / 86400000 / (365.25 / 12);
    if (mo <= REPRO_RULES.NURSING_MONTHS) return { type: 'แม่พันธุ์', status: 'เลี้ยงลูก', why: 'คลอด ' + fmt(lb) + ' (' + mo.toFixed(1) + ' เดือน)' };
    return { type: 'โคขุน', status: REPRO_RULES.FATTEN_STATUS, why: 'คลอด ' + fmt(lb) + ' ผ่านมา ' + mo.toFixed(1) + ' เดือน ไม่มีการผสมหลังคลอด' };
  }
  // แม่พันธุ์มีได้เฉพาะสถานะ ตั้งท้อง / เลี้ยงลูก — สถานะอื่น (รอตรวจท้อง, ท้องว่าง, เข้าขุน ฯลฯ) → กลับเป็นโคขุน คงสถานะเดิม
  if (t === 'แม่พันธุ์' && s !== 'ตั้งท้อง' && s !== 'เลี้ยงลูก')
    return { type: 'โคขุน', status: s || REPRO_RULES.FATTEN_STATUS, why: 'ยังไม่พบว่าท้อง (สถานะ ' + (s || '-') + ')' };
  return null;
}
// จัดประเภทโคตัวเดียวตามกฎสืบพันธุ์ทันที (เรียกหลังบันทึกผสมเทียม/ตรวจท้อง) — ใช้กฎชุดเดียวกับ dailyReproRun
function reclassifyOne_(cid) {
  invalidate_();
  const id = clean_(cid);
  const m = getRecords_('master').find(function(r) { return clean_(r.cattle_id) === id; });
  if (!m) return;
  const tg = reproTargetState_(m, buildReproIndex_());
  if (!tg) return;
  const u = {};
  if (clean_(m['ประเภทโค']) !== tg.type) u['ประเภทโค'] = tg.type;
  if (clean_(m['สถานะ']) !== tg.status) u['สถานะ'] = tg.status;
  if (Object.keys(u).length) {
    updateMaster_(m.cattle_id, u);
    logAction_('RECLASSIFY', 'ทะเบียนโค', id + ': ' + tg.why);
  }
}

// ลูกโค: อายุครบ SALE_READY_MONTHS เดือน → สถานะ "พร้อมขาย" (ใช้วันคลอดจากบันทึกการเกิดก่อน ถ้าไม่มีใช้วันเกิดในทะเบียน — ข้ามตัวที่มีแค่ปีเกิด)
const CALF_RULES = { SALE_READY_MONTHS: 4, YOUNG_STATUS: '0-4 เดือน', READY_STATUS: 'พร้อมขาย' };
function calfTargetState_(m, RX) {
  if (clean_(m['ประเภทโค']) !== 'ลูกโค' || clean_(m['สถานะ']) !== CALF_RULES.YOUNG_STATUS) return null;
  let d = RX.calf[clean_(m.cattle_id)] || null, src = 'บันทึกการเกิด';
  if (!d) { const raw = m['วันเกิด']; if (!raw || /^\s*\d{4}\s*$/.test(String(raw))) return null; d = parseAnyDate_(raw); src = 'วันเกิดในทะเบียน'; }
  if (!d) return null;
  const mo = (RX.today - d) / 86400000 / (365.25 / 12);
  if (mo < CALF_RULES.SALE_READY_MONTHS) return null;
  return { type: 'ลูกโค', status: CALF_RULES.READY_STATUS, why: 'ลูกโคอายุ ' + mo.toFixed(1) + ' เดือน (' + src + ')' };
}
function previewReclassifyBreeding() {
  requireOwnerRun_(); return reclassifyBreeding_(false); }
function applyReclassifyBreeding() {
  requireOwnerRun_(); return reclassifyBreeding_(true); }
function reclassifyBreeding_(apply, reportName) {
  invalidate_();
  const RX = buildReproIndex_(); const sh = getSheet_('CATTLE_MASTER'); const log = [], ups = [];
  getRecords_('master').forEach(function(m) {
    const tg = reproTargetState_(m, RX) || calfTargetState_(m, RX); if (!tg) return;
    if (clean_(m['ประเภทโค']) === tg.type && clean_(m['สถานะ']) === tg.status) return;
    const u = {}, row = findRowIndex_(sh, 'cattle_id', m.cattle_id), tag = ' (เบอร์ ' + m.cow_tag_no + ')';
    if (clean_(m['ประเภทโค']) !== tg.type) { u['ประเภทโค'] = tg.type; log.push(['CATTLE_MASTER', row, 'ประเภทโค', m['ประเภทโค'], tg.type, tg.why + tag]); }
    if (clean_(m['สถานะ']) !== tg.status) { u['สถานะ'] = tg.status; log.push(['CATTLE_MASTER', row, 'สถานะ', m['สถานะ'], tg.status, tg.why + tag]); }
    if (Object.keys(u).length) ups.push([m.cattle_id, u]);
  });
  if (apply) { ups.forEach(function(x) { updateMaster_(x[0], x[1]); }); invalidate_(); logAction_('RECLASSIFY', 'ทะเบียนโค', ups.length + ' ตัว (กฎสืบพันธุ์)'); }
  writeReportSheet_(reportName || 'REPAIR_PREVIEW', ['ชีต', 'แถว', 'คอลัมน์', 'ค่าเดิม', 'ค่าใหม่', 'เหตุผล'], log);
  Logger.log((apply ? 'แก้แล้ว ' : 'ตัวอย่าง (ยังไม่แก้) ') + ups.length + ' ตัว / ' + log.length + ' เซลล์ → ชีต REPAIR_PREVIEW');
  return log.length;
}

// ---------- รันจัดประเภทอัตโนมัติทุกวัน (แม่พันธุ์/โคขุน + ลูกโคพร้อมขาย) ----------
// ผลแต่ละวันเขียนที่ชีต REPRO_DAILY_LOG (ไม่ทับ REPAIR_PREVIEW) และบันทึกใน USER_LOG ผ่าน logAction_
function dailyReproRun(e) {
  requireTriggerOrOwner_(e);
  // คำนวณยอดคงเหลือคลังน้ำเชื้อใหม่ทุกวัน (กันยอดค้างกรณีมีการลบ/แก้แถวในชีตโดยตรง)
  try { recomputeSemenUsage_(); } catch (err) { console.warn('recomputeSemenUsage_: ' + err); }
  return reclassifyBreeding_(true, 'REPRO_DAILY_LOG');
}

// รันเองจากหน้า Apps Script (เลือกฟังก์ชันนี้ > Run) หลังลบ/แก้แถวผสมเทียม คลังน้ำเชื้อ หรือการเบิกในชีตโดยตรง
function recalcSemenStock(e) {
  requireTriggerOrOwner_(e);
  recomputeSemenUsage_();
  return 'คำนวณยอดคงเหลือคลังน้ำเชื้อใหม่เรียบร้อย';
}
function installDailyReproTrigger() {
  requireOwnerRun_();
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'dailyReproRun').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('dailyReproRun').timeBased().everyDays(1).atHour(5).inTimezone('Asia/Bangkok').create();
  Logger.log('ตั้งเวลา dailyReproRun ทุกวันช่วง 05:00–06:00 น. (ก่อนแจ้งเตือน LINE 07:00) แล้ว');
}

// ---------- กู้ ledger ต้นทุน (คอลัมน์ "จำนวนเงิน" ที่กลายเป็นสูตร VLOOKUP) ----------
// แถว "ยกมา" = ต้นทุนรวมปัจจุบันในทะเบียนโค (ยอดยกมา ณ 31/3/2569)
// แถวที่ระบบกระจายต้นทุน = ยอดรวมใน USER_LOG (CREATE_GROUP_COST) ÷ จำนวนโคในรอบนั้น
// หลังกู้: ต้นทุนสะสม = ผลรวมแถวที่ไม่ใช่ยกมา, ต้นทุนรวม = ผลรวมทั้งหมด
const COST_BATCHES_2569 = [
  { from: 503, to: 754, total: 1129696.71, label: 'กระจายต้นทุน โคขุน 05/08/2026' },
  { from: 755, to: 783, total: 99290.16, label: 'กระจายต้นทุน ลูกโค 05/08/2026' },
  { from: 784, to: 933, total: 1114114.96, label: 'กระจายต้นทุน แม่พันธุ์ 05/08/2026' }
];
function previewCostLedgerRepair() {
  requireOwnerRun_(); return costLedgerRepair_(false); }
function applyCostLedgerRepair() {
  requireOwnerRun_(); return costLedgerRepair_(true); }
function costLedgerRepair_(apply) {
  invalidate_();
  const sh = getSheet_('บันทึกต้นทุนรายตัว'); const h = getHeaders_(sh); const n = sh.getLastRow() - 1; if (n < 1) return 0;
  const iAmt = h.indexOf('จำนวนเงิน'), iId = h.indexOf('cost_id'), iCid = h.indexOf('cattle_id'), iType = h.indexOf('ประเภทต้นทุน'), iTag = h.indexOf('cow_tag_no'), iP = h.indexOf('ประเภท');
  const rng = sh.getRange(2, 1, n, h.length); const disp = rng.getDisplayValues(); const forms = rng.getFormulas();
  const master = {}; getRecords_('master').forEach(m => { if (m.cattle_id) master[m.cattle_id] = m; });
  const priceByTag = {};
  const s11 = getSheetTh_(ss_(), 'ชีต11');
  if (s11 && s11.getLastRow() > 0) s11.getRange(1, 1, s11.getLastRow(), 2).getDisplayValues().forEach(r => { const t = clean_(r[0]), v = num_(r[1]); if (t && v !== null) priceByTag[t] = v; });
  const batchOf = function(id) { const mm = String(id).match(/^CO-\d{4}-(\d+)$/); if (!mm) return null; const k = Number(mm[1]); return COST_BATCHES_2569.find(b => k >= b.from && k <= b.to) || null; };
  const log = []; const newAmt = []; const opening = {}, acc = {}, unknown = {};
  disp.forEach(function(r, i) {
    let v = num_(r[iAmt]); let why = '';
    if (forms[i][iAmt] || v === null) {
      const b = batchOf(r[iId]);
      if (clean_(r[iType]) === 'ยกมา') {
        v = num_((master[r[iCid]] || {})['ต้นทุนรวม']); why = 'ยอดยกมา = ต้นทุนรวมในทะเบียน';
        if (v === null && priceByTag[clean_((master[r[iCid]] || {}).cow_tag_no)] !== undefined) { v = priceByTag[clean_(master[r[iCid]].cow_tag_no)]; why = 'ยอดยกมาจากชีต11 (ตารางราคาตามเบอร์หู) — โปรดตรวจ'; }
        if (v === null) why = 'ไม่ทราบยอดยกมา — ต้องกรอกเอง';
      }
      else if (b) { v = Math.round(b.total / (b.to - b.from + 1) * 100) / 100; why = b.label + ' ÷ ' + (b.to - b.from + 1) + ' ตัว'; }
      else { v = null; why = 'ไม่ทราบยอด — ต้องกรอกเอง'; }
      log.push(['บันทึกต้นทุนรายตัว', i + 2, 'จำนวนเงิน', forms[i][iAmt] || r[iAmt], v === null ? '(ว่าง)' : v, why]);
    }
    newAmt.push([v === null ? '' : v]);
    if (v === null) unknown[r[iCid]] = true;
    if (v !== null) { if (clean_(r[iType]) === 'ยกมา') opening[r[iCid]] = (opening[r[iCid]] || 0) + v; else acc[r[iCid]] = (acc[r[iCid]] || 0) + v; }
  });
  // สรุปผลต่อทะเบียนโค
  Object.keys(master).forEach(function(cid) {
    if (opening[cid] === undefined && acc[cid] === undefined) return;
    if (unknown[cid]) { log.push(['CATTLE_MASTER', '', 'ต้นทุนรวม (' + cid + ')', master[cid]['ต้นทุนรวม'], '(ไม่เปลี่ยน)', 'มีรายการต้นทุนที่ไม่ทราบยอด — กรอกยอดยกมาก่อนแล้วรันใหม่']); return; }
    const oldT = num_(master[cid]['ต้นทุนรวม']); const nt = Math.round(((opening[cid] || 0) + (acc[cid] || 0)) * 100) / 100;
    if (oldT !== nt) log.push(['CATTLE_MASTER', '', 'ต้นทุนรวม (' + cid + ')', oldT === null ? '' : oldT, nt, 'ยกมา ' + (opening[cid] || 0) + ' + ต้นทุนสะสม ' + Math.round((acc[cid] || 0) * 100) / 100]);
  });
  if (apply) {
    sh.getRange(2, iAmt + 1, n, 1).setValues(newAmt);
    if (iP > -1 && forms.some(f => f[iP])) sh.getRange(2, iP + 1, n, 1).setValues(disp.map((r, i) => [forms[i][iP] ? r[iTag] : r[iP]]));
    invalidate_();
    Object.keys(master).forEach(function(cid) {
      if ((opening[cid] === undefined && acc[cid] === undefined) || unknown[cid]) return;
      updateMaster_(cid, { 'ต้นทุนสะสม': Math.round((acc[cid] || 0) * 100) / 100, 'ต้นทุนรวม': Math.round(((opening[cid] || 0) + (acc[cid] || 0)) * 100) / 100 });
    });
    logAction_('COST_LEDGER_REPAIR', 'บันทึกต้นทุนรายตัว', log.length + ' รายการ');
  }
  writeReportSheet_('REPAIR_PREVIEW', ['ชีต', 'แถว', 'คอลัมน์', 'ค่าเดิม', 'ค่าใหม่', 'เหตุผล'], log);
  return log.length;
}
