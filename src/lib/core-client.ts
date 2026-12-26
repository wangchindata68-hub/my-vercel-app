// เรียกตรรกะหลักของระบบโคเนื้อ (Apps Script) ผ่าน /api/core — ใช้ฝั่งหน้าเว็บ
import {
  QUEUEABLE_FNS, enqueue, getCache, isOffline, markError, newUid, notify, putCache, readQueue, removeItem,
} from "./offline";

export type Row = Record<string, string>;

/** เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (ไม่มีสัญญาณ) */
export class NetworkError extends Error {}
/** หมดเวลาเข้าสู่ระบบ */
export class AuthError extends Error {}

/** ผลลัพธ์เมื่อบันทึกตอนไม่มีสัญญาณ — เก็บไว้ในเครื่องรอส่ง */
export interface QueuedResult {
  queued: true;
  id: string;
  record: Row;
  pending: number;
}

export function isQueued(r: unknown): r is QueuedResult {
  return !!r && typeof r === "object" && (r as { queued?: boolean }).queued === true;
}

export const QUEUED_MSG = "📥 ไม่มีสัญญาณ — เก็บรายการไว้ในเครื่องแล้ว ระบบจะส่งให้อัตโนมัติเมื่อกลับมามีสัญญาณ";

async function send(fn: string, args: Record<string, unknown>) {
  let res: Response;
  try {
    res = await fetch("/api/core", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fn, args }),
    });
  } catch {
    throw new NetworkError("ไม่มีสัญญาณอินเทอร์เน็ต");
  }
  const json = await res.json().catch(() => ({ ok: false, error: "เซิร์ฟเวอร์ตอบกลับไม่ถูกต้อง" }));
  if (res.status === 401) throw new AuthError(json.error || "กรุณาเข้าสู่ระบบอีกครั้ง");
  if (!json.ok) throw new Error(json.error || "ทำรายการไม่สำเร็จ");
  return json.data !== undefined ? json.data : json;
}

async function queue(fn: string, args: Record<string, unknown>): Promise<QueuedResult> {
  const me = await getMe();
  enqueue(fn, args, me?.email || "");
  return { queued: true, id: "รอส่ง", record: {}, pending: readQueue().length };
}

export async function core<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (QUEUEABLE_FNS.includes(fn)) {
    // clientUid กันบันทึกซ้ำ ถ้าส่งถึงเซิร์ฟเวอร์แล้วแต่สัญญาณหลุดก่อนได้คำตอบ
    const a = { ...args, clientUid: newUid() };
    if (isOffline()) return (await queue(fn, a)) as T;
    try {
      return (await send(fn, a)) as T;
    } catch (e) {
      if (e instanceof NetworkError) return (await queue(fn, a)) as T;
      throw e;
    }
  }
  try {
    const data = await send(fn, args);
    putCache(fn, args, data);
    return data as T;
  } catch (e) {
    if (e instanceof NetworkError) {
      const c = getCache<T>(fn, args);
      if (c) return c.data;
      throw new NetworkError("ไม่มีสัญญาณ และยังไม่เคยเปิดหน้านี้ตอนมีสัญญาณ — เปิดหน้านี้ครั้งหนึ่งตอนมีสัญญาณก่อน");
    }
    throw e;
  }
}

let flushing = false;
/** ส่งรายการที่รอในเครื่องทีละรายการตามลำดับเวลา */
export async function flushQueue(): Promise<{ sent: number; failed: number; stopped?: "offline" | "auth" }> {
  if (flushing) return { sent: 0, failed: 0 };
  flushing = true;
  let sent = 0;
  let failed = 0;
  try {
    const me = await getMe();
    for (const item of readQueue()) {
      if (item.error) continue;
      if (me && item.email && item.email !== me.email) continue; // ของผู้ใช้อื่นในเครื่องนี้
      try {
        await send(item.fn, item.args);
        removeItem(item.uid);
        sent++;
      } catch (e) {
        if (e instanceof NetworkError) return { sent, failed, stopped: "offline" };
        if (e instanceof AuthError) return { sent, failed, stopped: "auth" };
        markError(item.uid, e instanceof Error ? e.message : "ส่งไม่สำเร็จ");
        failed++;
      }
    }
    return { sent, failed };
  } finally {
    flushing = false;
    if (sent) resetAlertCache();
    notify();
  }
}

export interface CattleOption {
  cattle_id: string;
  cow_tag_no: string;
  microchip: string;
  type: string;
  status: string;
  sex: string;
  pen: string;
  owner?: string;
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

/** dd/mm/yyyy (พ.ศ./ค.ศ.) → yyyy-mm-dd สำหรับ input type=date */
export function thaiToIso(s: string): string {
  const d = parseThaiDate(s);
  if (!d) return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) ? String(s) : "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export type OptionItem = string | { value: string; label: string; [k: string]: unknown };

export interface FieldDef {
  name: string;
  label: string;
  type: "text" | "number" | "date" | "time" | "select" | "textarea" | "file" | string;
  required: boolean;
  readonly: boolean;
  options: OptionItem[] | null;
}

export interface ModuleInfo {
  key: string;
  title: string;
  icon: string;
  primaryKey: string;
  listColumns: string[];
  required: string[];
  noCreate: boolean;
  fields: FieldDef[];
}

export interface ListResult {
  module: { key: string; title: string };
  records: Row[];
  total: number;
}

export interface Me {
  email: string;
  name: string;
  role: "admin" | "vet" | "manager" | "accountant" | "member";
  rawRole: string;
  farm: string;
}

let meCache: Promise<Me | null> | null = null;
/** ผู้ใช้ที่ล็อกอินอยู่ (จาก cookie session ของ Vercel) — จำไว้เฉพาะเมื่อพบผู้ใช้ */
export function getMe(): Promise<Me | null> {
  if (!meCache) {
    const p: Promise<Me | null> = fetch("/api/auth/me")
      .then((r) => r.json())
      .then((j) => {
        const u = j.ok ? (j.user as Me) : null;
        try {
          if (u) localStorage.setItem("wc_me", JSON.stringify(u));
          else localStorage.removeItem("wc_me");
        } catch {}
        return u;
      })
      .catch(() => {
        // ไม่มีสัญญาณ: ใช้ผู้ใช้ล่าสุดที่เข้าสู่ระบบในเครื่องนี้
        try {
          return JSON.parse(localStorage.getItem("wc_me") || "null") as Me | null;
        } catch {
          return null;
        }
      });
    meCache = p;
    p.then((u) => {
      if (!u && meCache === p) meCache = null;
    });
  }
  return meCache;
}

/** ล้างข้อมูลผู้ใช้ที่จำไว้ (เรียกตอนออกจากระบบ) */
export function clearMe() {
  meCache = null;
  try {
    localStorage.removeItem("wc_me");
  } catch {}
}

export function optValue(o: OptionItem): string {
  return typeof o === "string" ? o : String(o.value);
}
export function optLabel(o: OptionItem): string {
  return typeof o === "string" ? o : String(o.label || o.value);
}

export interface AlertItem {
  type: string;
  date: string;
  detail: string;
  kind: string;
  cattle_id?: string;
  cow_tag_no?: string;
}

let alertCache: { at: number; p: Promise<AlertItem[]> } | null = null;
export function resetAlertCache() {
  alertCache = null;
}
/** รายการแจ้งเตือน/งานจากระบบหลัก (จำไว้ 2 นาที ใช้ร่วมกันหลายหน้า) */
export function getAlerts(force = false): Promise<AlertItem[]> {
  if (force || !alertCache || Date.now() - alertCache.at > 120000) {
    const p = core<{ alerts?: AlertItem[] }>("dashboard").then((d) => d.alerts || []);
    alertCache = { at: Date.now(), p };
    p.catch(() => {
      if (alertCache && alertCache.p === p) alertCache = null;
    });
  }
  return alertCache.p;
}

/** จำนวนวันจากวันนี้ถึงวันที่ (ติดลบ = ผ่านมาแล้ว) */
export function daysUntil(s: string): number | null {
  const d = parseThaiDate(s);
  if (!d) return null;
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - t.getTime()) / 86400000);
}
