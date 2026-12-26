import type { Row } from "./core-client";

const OUT = ["ขาย", "ขายออก", "จำหน่าย", "ตัดจำหน่าย", "ตาย", "คัดทิ้ง", "โอนออก", "สูญหาย"];
const norm = (v: unknown) => String(v ?? "").replace(/\s+/g, "").toLowerCase();

/** โคที่ยังอยู่ในฝูงและใช้เบอร์หูนี้อยู่แล้ว (ไม่นับตัวที่กำลังแก้) */
export function tagInUse(records: Row[], tag: string, ownId = ""): Row[] {
  const t = norm(tag);
  if (!t) return [];
  return records.filter((r) => r.cattle_id !== ownId && norm(r.cow_tag_no) === t && !OUT.includes(String(r["สถานะ"] ?? "").trim()));
}
