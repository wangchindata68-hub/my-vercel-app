// ต้นทุนรวมรายเดือนแยกตามประเภทโค — ใช้ร่วมกันทั้งหน้าเว็บและเซิร์ฟเวอร์
export const COST_TYPES = ["แม่พันธุ์", "โคขุน", "ลูกโค"] as const;
export type CostType = (typeof COST_TYPES)[number];
export const COST_ITEMS = ["ค่าอาหาร", "ค่าแรงงาน", "ค่ายา / เวชภัณฑ์", "ค่าน้ำ / ค่าไฟ", "ค่าจ้างเลี้ยง", "ค่าเสื่อมราคา", "อื่นๆ"];
const HIRED = "ฟาร์มสมาชิก";

export interface HerdRow { cattle_id: string; tag: string; type: string; site: string }
export interface CostItem { name: string; amount: number }
export interface CostBatch {
  id: number; month: string; type: CostType; sites: string; items: CostItem[]; total: number; heads: number;
  note: string | null; createdBy: string; createdAt: string; voidedBy: string | null; voidReason: string | null;
}

/** กลุ่มสถานที่: ศูนย์ หรือ "จ้างเลี้ยง: ชื่อผู้เลี้ยง" */
export function siteOf(location: string | null, farm: string | null): string {
  if (location === HIRED) return `จ้างเลี้ยง: ${farm || "ไม่ระบุผู้เลี้ยง"}`;
  return location || "ไม่ระบุสถานที่";
}

/** บาท → สตางค์ (จำนวนเต็ม) คืน null ถ้าไม่ใช่ตัวเลขมากกว่า 0 หรือมีทศนิยมเกิน 2 ตำแหน่ง */
export function toSatang(v: unknown): number | null {
  const s = String(v ?? "").replace(/[,\s]/g, "");
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(s)) return null;
  const n = Math.round(Number(s) * 100);
  return n > 0 ? n : null;
}

/** หารเท่ากันเป็นสตางค์ เศษกระจายทีละสตางค์ให้ตัวแรกๆ ผลรวมจึงเท่ายอดจริงเสมอ */
export function splitEven(total: number, n: number): number[] {
  if (n < 1) return [];
  const base = Math.floor(total / n);
  const extra = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

export const baht = (satang: number) => (satang / 100).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
/** "2026-12" → "ธันวาคม 2569" */
export function monthLabel(m: string): string {
  const [y, mm] = m.split("-").map(Number);
  return `${MONTHS[mm - 1]} ${y + 543}`;
}
/** เดือนก่อนหน้า "2027-01" → "2026-12" */
export function prevMonth(m: string): string {
  const [y, mm] = m.split("-").map(Number);
  return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, "0")}`;
}
export const isMonth = (m: string) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(m);

export interface NewBatch { clientUid: string; month: string; type: CostType; items: { name: string; satang: number }[]; cattleIds: string[]; note: string | null }

export function parseBatch(b: Record<string, unknown>): NewBatch | string {
  const clientUid = String(b.clientUid || "");
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(clientUid)) return "ข้อมูลที่ส่งมาไม่ถูกต้อง กรุณาเปิดหน้านี้ใหม่";
  const month = String(b.month || "");
  if (!isMonth(month)) return "กรุณาเลือกเดือน";
  const type = String(b.type) as CostType;
  if (!COST_TYPES.includes(type)) return "กรุณาเลือกประเภทโค";
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 30) return "กรุณากรอกรายการต้นทุนอย่างน้อย 1 รายการ";
  const items: NewBatch["items"] = [];
  for (const it of b.items as Record<string, unknown>[]) {
    const name = String(it?.name ?? "").trim().slice(0, 100);
    const satang = toSatang(it?.amount);
    if (!name || satang === null) return "ตรวจรายการต้นทุน: ต้องมีชื่อรายการ และจำนวนเงินมากกว่า 0 (ทศนิยมไม่เกิน 2 ตำแหน่ง)";
    items.push({ name, satang });
  }
  const ids = Array.isArray(b.cattleIds) ? [...new Set((b.cattleIds as unknown[]).map(String))] : [];
  if (!ids.length || ids.length > 5000) return "กรุณาเลือกโคอย่างน้อย 1 ตัว";
  return { clientUid, month, type, items, cattleIds: ids, note: String(b.note ?? "").trim().slice(0, 1000) || null };
}
