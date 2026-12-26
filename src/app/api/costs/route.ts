import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { isMonth } from "@/lib/costs";
import { isStaff } from "@/lib/permissions";
import { isSupabase } from "@/server/backend";
import { createBatch, getCostMonth, getCostShares, voidBatch } from "@/server/monthly-costs";

const send = (o: { ok: boolean; status?: number; error?: string }) => {
  const { status, ...rest } = o;
  return NextResponse.json(rest, { status: status || 200 });
};

async function guard() {
  const user = await getSessionUser();
  if (!user) return { res: send({ ok: false, error: "กรุณาเข้าสู่ระบบก่อนใช้งาน", status: 401 }) };
  if (!isStaff(user.role)) return { res: send({ ok: false, error: "สิทธิ์ของคุณดูข้อมูลส่วนนี้ไม่ได้", status: 403 }) };
  if (!isSupabase()) return { res: send({ ok: false, error: "หน้านี้ใช้ได้เมื่อระบบใช้ฐานข้อมูล Supabase", status: 503 }) };
  return { user };
}

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const month = q.get("month");
  const shares = q.has("shares");
  const g = await guard();
  if (!g.user) return g.res;
  try {
    if (shares) return isMonth(month || "") ? send(await getCostShares(month!)) : send({ ok: false, error: "กรุณาเลือกเดือน", status: 400 });
    return send(await getCostMonth(g.user, month));
  } catch (e) {
    console.error("costs", e);
    return send({ ok: false, error: "โหลดข้อมูลต้นทุนไม่สำเร็จ กรุณาลองใหม่", status: 500 });
  }
}

async function write(request: NextRequest, fn: typeof createBatch | typeof voidBatch) {
  const g = await guard();
  if (!g.user) return g.res;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return send({ ok: false, error: "ข้อมูลที่ส่งมาไม่ถูกต้อง", status: 400 });
  return send(await fn(g.user, body));
}
export const POST = (request: NextRequest) => write(request, createBatch);
export const PATCH = (request: NextRequest) => write(request, voidBatch);
