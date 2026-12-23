// ลิงก์หน้าตรวจสอบย้อนกลับ (ฝังใน QR) และการคำนวณอายุจากวันเกิด

/** ที่อยู่เว็บถาวรที่ฝังใน QR — ตั้ง NEXT_PUBLIC_TRACE_BASE_URL ใน Vercel ถ้าไม่ตั้งจะใช้ที่อยู่ที่กำลังเปิดอยู่ */
export const TRACE_BASE = (process.env.NEXT_PUBLIC_TRACE_BASE_URL || "").trim().replace(/\/+$/, "");

export function traceUrl(base: string, cattleId: string): string {
  return `${base}/trace/${encodeURIComponent(cattleId)}`;
}

/** รับ 19/4/2565, 19/04/2022, 2022-04-19 (พ.ศ. หรือ ค.ศ.) — อ่านไม่ได้คืน null */
export function parseBirthDate(v: string): { y: number; m: number; d: number } | null {
  const s = String(v || "").trim();
  let y: number, m: number, d: number;
  let r = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\D|$)/.exec(s);
  if (r) [d, m, y] = [+r[1], +r[2], +r[3]];
  else {
    r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (!r) return null;
    [y, m, d] = [+r[1], +r[2], +r[3]];
  }
  if (y > 2400) y -= 543;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return { y, m, d };
}

/** อายุ ณ วันนี้ เช่น "4 ปี 8 เดือน" — คำนวณไม่ได้คืนค่าว่าง */
export function ageText(birth: string, now: Date = new Date()): string {
  const b = parseBirthDate(birth);
  if (!b) return "";
  let months = (now.getFullYear() - b.y) * 12 + (now.getMonth() + 1 - b.m);
  if (now.getDate() < b.d) months--;
  if (months < 0) return "";
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (!y) return `${m} เดือน`;
  return m ? `${y} ปี ${m} เดือน` : `${y} ปี`;
}
