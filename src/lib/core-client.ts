// เรียกตรรกะหลักของระบบโคเนื้อ (Apps Script) ผ่าน /api/core — ใช้ฝั่งหน้าเว็บ
export type Row = Record<string, string>;

export async function core<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch("/api/core", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fn, args }),
  });
  const json = await res.json().catch(() => ({ ok: false, error: "เซิร์ฟเวอร์ตอบกลับไม่ถูกต้อง" }));
  if (!json.ok) throw new Error(json.error || "ทำรายการไม่สำเร็จ");
  return (json.data !== undefined ? json.data : json) as T;
}

export interface CattleOption {
  cattle_id: string;
  cow_tag_no: string;
  microchip: string;
  type: string;
  status: string;
  sex: string;
  pen: string;
  breeding: boolean;
}

export interface SemenLot {
  lot: string;
  sire: string;
  sireCode: string;
  breed: string;
  left: number;
  tank: string;
  canister: string;
  exp: string;
}

export interface CoreConfig {
  tanks: string[];
  fieldTanks: string[];
  allTanks: string[];
  thaw: { waterMin: number; waterMax: number; secMin: number; secMax: number; maxMinutesToAI: number };
  ln2: { defaultMinCm: number; warnDays: number; staleDays: number };
  targetConceptionRate: number;
  protocols: { key: string; name: string; steps: { h: number; step: string; drug: string; dose: string; route: string; tol: number; isAI?: boolean }[] }[];
  options: Record<string, string[]>;
  fiscalYear: string;
}

/** วันนี้ในรูปแบบ yyyy-mm-dd (เวลาไทย) สำหรับ input type=date */
export function todayIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** yyyy-mm-dd → dd/mm/yyyy (พ.ศ.) ตามรูปแบบที่ชีตใช้ */
export function isoToThai(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return iso || "";
  return `${m[3]}/${m[2]}/${Number(m[1]) + 543}`;
}

/** dd/mm/yyyy (พ.ศ. หรือ ค.ศ.) → Date */
export function parseThaiDate(s: string): Date | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(s || "").trim());
  if (!m) return null;
  let y = Number(m[3]);
  if (y > 2400) y -= 543;
  const d = new Date(y, Number(m[2]) - 1, Number(m[1]));
  return isNaN(d.getTime()) ? null : d;
}

export function daysSince(s: string): number | null {
  const d = parseThaiDate(s);
  if (!d) return null;
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.floor((t.getTime() - d.getTime()) / 86400000);
}
