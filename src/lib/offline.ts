// โหมดออฟไลน์: เก็บรายการบันทึกไว้ในเครื่องเมื่อไม่มีสัญญาณ แล้วส่งอัตโนมัติเมื่อกลับมาออนไลน์
// + จำข้อมูลที่อ่านล่าสุดไว้ใช้ตอนไม่มีสัญญาณ (เฉพาะในเครื่องนี้ ล้างเมื่อออกจากระบบ)

export const QUEUEABLE_FNS = ["save", "confirmSync", "skipSync"];

export interface QueueItem {
  uid: string;
  fn: string;
  args: Record<string, unknown>;
  label: string;
  at: number; // เวลาที่บันทึกในเครื่อง
  email: string;
  error?: string; // ส่งแล้วระบบปฏิเสธ (ต้องให้ผู้ใช้ตรวจ)
}

const QKEY = "wc_offline_queue_v1";
const CKEY = "wc_cache_v1:";
const EVT = "wc-offline-change";

function ls(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function newUid(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
  }
}

export function readQueue(): QueueItem[] {
  try {
    return JSON.parse(ls()?.getItem(QKEY) || "[]");
  } catch {
    return [];
  }
}

function writeQueue(q: QueueItem[]) {
  try {
    ls()?.setItem(QKEY, JSON.stringify(q));
  } catch {
    /* พื้นที่เต็ม */
  }
  notify();
}

export function notify() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVT));
}

export function onOfflineChange(cb: () => void): () => void {
  window.addEventListener(EVT, cb);
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVT, cb);
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
    window.removeEventListener("storage", cb);
  };
}

/** คำอธิบายสั้นๆ ของรายการ สำหรับแสดงในรายการรอส่ง */
export function describe(fn: string, args: Record<string, unknown>): string {
  const MOD: Record<string, string> = {
    ai: "ผสมเทียม", repro_exam: "ตรวจท้อง", birth: "แจ้งเกิด", health: "สุขภาพ/วัคซีน", weight: "ชั่งน้ำหนัก",
    sale: "ขาย/ตัดจำหน่าย", cost: "ต้นทุน", master: "ทะเบียนโค", semen: "รับน้ำเชื้อ", semen_tx: "เบิก/คืนน้ำเชื้อ",
    ln2: "ระดับ LN2", feed_ing: "วัตถุดิบ", feed_qc: "QC วัตถุดิบ", farmer: "เกษตรกร", mou: "MOU", points: "แต้ม", breed: "สายพันธุ์",
  };
  if (fn === "confirmSync") return `ยืนยันขั้นเหนี่ยวนำ (RFID ${String(args.rfid || "")})`;
  if (fn === "skipSync") return "ข้ามขั้นเหนี่ยวนำ";
  const rec = (args.record || {}) as Record<string, string>;
  const tag = rec.cow_tag_no || rec["เบอร์หูแม่โค"] || rec.cattle_id || "";
  return `${MOD[String(args.module)] || String(args.module)}${tag ? " · เบอร์หู " + tag : ""}`;
}

/** เพิ่มเข้าคิว — ถ้ามีรายการเดียวกันทุกประการรออยู่แล้ว ไม่เพิ่มซ้ำ */
export function enqueue(fn: string, args: Record<string, unknown>, email: string): { item: QueueItem; dup: boolean } {
  const q = readQueue();
  const body = JSON.stringify({ fn, args });
  const same = q.find((i) => JSON.stringify({ fn: i.fn, args: i.args }) === body && !i.error);
  if (same) return { item: same, dup: true };
  const item: QueueItem = { uid: newUid(), fn, args, label: describe(fn, args), at: Date.now(), email };
  q.push(item);
  writeQueue(q);
  return { item, dup: false };
}

export function removeItem(uid: string) {
  writeQueue(readQueue().filter((i) => i.uid !== uid));
}

export function markError(uid: string, error: string) {
  writeQueue(readQueue().map((i) => (i.uid === uid ? { ...i, error } : i)));
}

export function clearError(uid: string) {
  writeQueue(readQueue().map((i) => (i.uid === uid ? { ...i, error: undefined } : i)));
}

// ---------- ข้อมูลที่อ่านล่าสุด ----------
export function cacheKey(fn: string, args: Record<string, unknown>) {
  return CKEY + fn + ":" + JSON.stringify(args);
}

export function putCache(fn: string, args: Record<string, unknown>, data: unknown) {
  const s = ls();
  if (!s) return;
  const v = JSON.stringify({ at: Date.now(), data });
  if (v.length > 1_500_000) return; // ข้อมูลใหญ่เกินไป ไม่เก็บ
  try {
    s.setItem(cacheKey(fn, args), v);
  } catch {
    // พื้นที่เต็ม: ล้างแคชเก่าทั้งหมดแล้วลองใหม่ครั้งเดียว
    clearCache();
    try {
      s.setItem(cacheKey(fn, args), v);
    } catch {
      /* ข้าม */
    }
  }
}

export function getCache<T>(fn: string, args: Record<string, unknown>): { at: number; data: T } | null {
  try {
    const v = ls()?.getItem(cacheKey(fn, args));
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}

export function clearCache() {
  const s = ls();
  if (!s) return;
  const keys: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k && k.startsWith(CKEY)) keys.push(k);
  }
  keys.forEach((k) => s.removeItem(k));
}

/** ล้างข้อมูลออฟไลน์ทั้งหมดของเครื่องนี้ (ตอนออกจากระบบ) */
export async function clearOfflineData() {
  clearCache();
  try {
    if ("caches" in window) {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith("wc-")).map((n) => caches.delete(n)));
    }
  } catch {
    /* ข้าม */
  }
}

export function isOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}
