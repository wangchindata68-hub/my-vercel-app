import { supabaseCore } from "./supabase-backend";

/** DATA_BACKEND=supabase → ใช้ Supabase · ไม่ตั้งหรือค่าอื่น → ใช้ Apps Script + Google Sheets เหมือนเดิม */
export const isSupabase = () => process.env.DATA_BACKEND === "supabase";

type Json = Record<string, unknown>;

export function gasConfig(): { url: string; key: string } | null {
  const url = process.env.GAS_API_URL;
  const key = process.env.GAS_API_KEY;
  return url && key ? { url, key } : null;
}

export class BackendError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function callCore(fn: string, args: Json, email?: string): Promise<Json> {
  if (isSupabase()) return supabaseCore({ fn, args, email });
  const cfg = gasConfig();
  if (!cfg) throw new BackendError("ยังไม่ได้ตั้งค่า GAS_API_URL หรือ GAS_API_KEY", 500);
  let text: string;
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: cfg.key, action: "core", fn, args, email }),
      cache: "no-store",
    });
    text = await res.text();
  } catch {
    throw new BackendError("เชื่อมต่อ Apps Script ไม่สำเร็จ", 502);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new BackendError("Apps Script ตอบกลับไม่ใช่ JSON — ตรวจว่าเพิ่ม Core.gs / Bridge.gs และ Deploy เวอร์ชันใหม่แล้ว", 502);
  }
}
