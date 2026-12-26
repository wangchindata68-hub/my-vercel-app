// สิทธิ์การใช้งานรายบทบาท — ใช้ทั้งฝั่งเซิร์ฟเวอร์ (/api/core) และหน้าเว็บ (ซ่อนปุ่ม/เมนู)
import type { UserRole } from "./auth";

export type ModuleKey =
  | "master" | "ai" | "health" | "birth" | "weight" | "cost" | "sale" | "buyback" | "repro_exam" | "sync"
  | "semen" | "ln2" | "semen_tx" | "tmr" | "feed_ing" | "feed_qc" | "farmer" | "mou" | "points" | "breed";

export const STAFF_ROLES: UserRole[] = ["admin", "vet", "manager", "accountant"];

/** โมดูลที่ "บันทึก/แก้ไข" ได้ (นอกเหนือจากนี้ดูอย่างเดียว) */
const WRITE: Record<UserRole, ModuleKey[]> = {
  admin: ["master", "ai", "health", "birth", "weight", "cost", "sale", "buyback", "repro_exam", "semen", "ln2", "semen_tx",
    "feed_ing", "feed_qc", "farmer", "mou", "points", "breed"],
  vet: ["master", "ai", "health", "birth", "weight", "sale", "buyback", "repro_exam", "semen", "ln2", "semen_tx",
    "feed_ing", "feed_qc", "farmer", "mou", "points"],
  accountant: ["cost", "sale", "buyback", "master"], // master: เฉพาะช่องต้นทุน (Apps Script บังคับอีกชั้น)
  manager: [],
  member: [],
};

/** ช่องต้นทุนในทะเบียนโค — ฝ่ายบัญชีกรอกเอง สมาชิกไม่เห็น */
export const COST_FIELDS = ["ต้นทุนรวม", "ต้นทุนสะสม", "ราคาซื้อเข้า"];

export function canReadModule(role: UserRole, key: string): boolean {
  if (role === "member") return key === "master";
  return STAFF_ROLES.includes(role);
}

export function canWriteModule(role: UserRole, key: string): boolean {
  return (WRITE[role] || []).includes(key as ModuleKey);
}

export function isAdmin(role: UserRole) {
  return role === "admin";
}

export function isStaff(role: UserRole) {
  return STAFF_ROLES.includes(role);
}

/** ช่องที่บทบาทนี้แก้ได้ในโมดูลนั้น (null = ทุกช่อง) */
export function editableFields(role: UserRole, key: string): string[] | null {
  if (key === "master" && role === "accountant") return COST_FIELDS;
  return null;
}

export function hiddenFields(role: UserRole, key: string): string[] {
  if (key === "master" && role === "member") return COST_FIELDS;
  return [];
}
