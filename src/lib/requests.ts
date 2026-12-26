// เรื่องที่สมาชิกแจ้งเจ้าหน้าที่ — ชนิดข้อมูลและการตรวจแบบฟอร์ม ใช้ร่วมกันทั้งหน้าเว็บและเซิร์ฟเวอร์
export type RequestKind = "ai" | "birth" | "health";
export type RequestStatus = "new" | "accepted" | "done";

export const KINDS: Record<RequestKind, { title: string; icon: string; dateLabel: string; recordHref: string }> = {
  ai: { title: "แจ้งเป็นสัด / ขอผสมเทียม", icon: "🧬", dateLabel: "วันที่เห็นอาการเป็นสัด", recordHref: "/breeding" },
  birth: { title: "แจ้งคลอด", icon: "🐮", dateLabel: "วันที่คลอด", recordHref: "/birth" },
  health: { title: "แจ้งโคป่วย", icon: "🩺", dateLabel: "วันที่เริ่มป่วย", recordHref: "/m/health?new=1" },
};
export const STATUS_LABEL: Record<RequestStatus, string> = { new: "รอรับเรื่อง", accepted: "รับเรื่องแล้ว", done: "เสร็จแล้ว" };
export const CALF_SEX = ["เพศผู้", "เพศเมีย"];
export const CALF_CONDITION = ["ปกติ / แข็งแรง", "อ่อนแอ", "ตายแรกคลอด"];

export interface MemberRequest {
  id: number;
  kind: RequestKind;
  name: string;
  farm: string;
  cattle_id: string | null;
  cow: string;
  date: string; // dd/mm/yyyy พ.ศ.
  time: string;
  calfSex: string | null;
  calfCondition: string | null;
  symptoms: string | null;
  urgent: boolean;
  phone: string | null;
  note: string | null;
  status: RequestStatus;
  reply: string | null;
  handledBy: string | null;
  createdAt: string;
}

export interface NewRequest {
  clientUid: string;
  kind: RequestKind;
  cattle_id: string | null;
  cow: string;
  date: string; // yyyy-mm-dd
  time: string | null;
  calfSex: string | null;
  calfCondition: string | null;
  symptoms: string | null;
  urgent: boolean;
  phone: string | null;
  note: string | null;
}

/** ตรวจข้อมูลที่ส่งมา คืนข้อความผิดพลาดภาษาไทยถ้าไม่ผ่าน (today = วันนี้ตามเวลาไทย yyyy-mm-dd) */
export function parseRequest(b: Record<string, unknown>, today: string): NewRequest | string {
  const s = (k: string, max: number) => String(b[k] ?? "").trim().slice(0, max) || null;
  const kind = String(b.kind) as RequestKind;
  if (!Object.hasOwn(KINDS, kind)) return "ไม่รู้จักประเภทเรื่องที่แจ้ง";
  const clientUid = String(b.clientUid || "");
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(clientUid)) return "ข้อมูลที่ส่งมาไม่ถูกต้อง กรุณาเปิดหน้านี้ใหม่";
  const cattle_id = s("cattle_id", 60);
  const cow = s("cow", 60);
  if (!cattle_id && !cow) return "กรุณาเลือกโค หรือพิมพ์เบอร์หู";
  const date = String(b.date || "");
  const d = new Date(date + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) return "กรุณาระบุวันที่ให้ถูกต้อง";
  if (date > today) return "วันที่ต้องไม่เกินวันนี้";
  const time = s("time", 5);
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return "เวลาไม่ถูกต้อง";
  const calfSex = kind === "birth" ? s("calfSex", 20) : null;
  if (calfSex && !CALF_SEX.includes(calfSex)) return "เพศลูกโคไม่ถูกต้อง";
  const calfCondition = kind === "birth" ? s("calfCondition", 60) : null;
  if (kind === "birth" && !calfCondition) return "กรุณาเลือกสภาพลูกโค";
  if (calfCondition && !CALF_CONDITION.includes(calfCondition)) return "สภาพลูกโคไม่ถูกต้อง";
  const symptoms = kind === "birth" ? null : s("symptoms", 1000);
  if (kind === "health" && !symptoms) return "กรุณาบอกอาการที่พบ";
  return {
    clientUid, kind, cattle_id, cow: cow || "", date, time, calfSex, calfCondition, symptoms,
    urgent: kind === "health" && b.urgent === true, phone: s("phone", 30), note: s("note", 1000),
  };
}

export function bangkokToday(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}
