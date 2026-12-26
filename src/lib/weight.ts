// คำนวณส่วนต่างน้ำหนัก/ADG ให้เห็นในฟอร์มก่อนบันทึก
// กติกาเดียวกับ bridgeWeightCalc_ ใน gas/Bridge.gs (ค่าที่บันทึกจริงคำนวณที่นั่น)
import { parseThaiDate, type Row } from "./core-client";

/** ช่องที่ระบบคำนวณเอง ผู้ใช้ไม่ต้องกรอก */
export const WEIGHT_AUTO_FIELDS = ["น้ำหนักครั้งก่อน", "น้ำหนักเพิ่ม", "จำนวนวันจากการชั่งครั้งก่อน", "น้ำหนักเพิ่มเฉลี่ยต่อวัน"];
export const WEIGHT_LIST_COLUMNS = ["weight_id", "cow_tag_no", "วันที่ชั่ง", "น้ำหนัก", ...WEIGHT_AUTO_FIELDS];

export interface WeightPreview {
  prev: { kg: number; date: string } | null;
  days: number | null;
  gain: number | null;
  adg: number | null;
  /** ชั่งวันเดียวกันไปแล้ว (ไม่นำมาเทียบ เพราะห่างกัน 0 วัน) */
  sameDay: number | null;
}

export function toKg(v: unknown): number | null {
  const s = String(v ?? "").replace(/,/g, "").trim();
  if (!s) return null;
  const n = Number(s);
  return isNaN(n) ? null : n;
}

export function weightPreview(records: Row[], cattleId: string, isoDate: string, kgText: string, ignoreId = ""): WeightPreview {
  const out: WeightPreview = { prev: null, days: null, gain: null, adg: null, sameDay: null };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate || "");
  if (!cattleId || !m) return out;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  let best = -Infinity;
  for (const r of records) {
    if (r.cattle_id !== cattleId || (ignoreId && r.weight_id === ignoreId)) continue;
    const d = parseThaiDate(r["วันที่ชั่ง"])?.getTime();
    const kg = toKg(r["น้ำหนัก"]);
    if (d === undefined || kg === null) continue;
    if (d === t) out.sameDay = kg;
    if (d < t && d > best) {
      best = d;
      out.prev = { kg, date: r["วันที่ชั่ง"] };
    }
  }
  if (!out.prev) return out;
  out.days = Math.round((t - best) / 86400000);
  const kg = toKg(kgText);
  if (kg === null) return out;
  out.gain = Math.round((kg - out.prev.kg) * 10) / 10;
  out.adg = Math.round(((kg - out.prev.kg) / out.days) * 100) / 100;
  return out;
}
