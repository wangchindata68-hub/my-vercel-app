import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { isStaff } from "@/lib/permissions";
import { isSupabase } from "@/server/backend";
import { countNew, createRequest, listRequests, updateRequest } from "@/server/member-requests";

type Out = { ok: boolean; status?: number };
const send = (o: Out) => {
  const { status, ...rest } = o;
  return NextResponse.json(rest, { status: status || 200 });
};

async function guard() {
  const user = await getSessionUser();
  if (!user) return { res: send({ ok: false, error: "กรุณาเข้าสู่ระบบก่อนใช้งาน", status: 401 } as Out) };
  if (!isSupabase()) return { res: send({ ok: false, error: "หน้านี้ใช้ได้เมื่อระบบใช้ฐานข้อมูล Supabase", status: 503 } as Out) };
  return { user };
}

export async function GET(request: NextRequest) {
  const countOnly = request.nextUrl.searchParams.has("count");
  const g = await guard();
  if (!g.user) return g.res;
  try {
    if (countOnly) return send({ ok: true, count: isStaff(g.user.role) ? await countNew() : 0 } as Out);
    return send(await listRequests(g.user));
  } catch (e) {
    console.error("requests", e);
    return send({ ok: false, error: "โหลดเรื่องแจ้งไม่สำเร็จ กรุณาลองใหม่", status: 500 } as Out);
  }
}

async function write(request: NextRequest, fn: typeof createRequest | typeof updateRequest) {
  const g = await guard();
  if (!g.user) return g.res;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return send({ ok: false, error: "ข้อมูลที่ส่งมาไม่ถูกต้อง", status: 400 } as Out);
  return send(await fn(g.user, body));
}

export const POST = (request: NextRequest) => write(request, createRequest);
export const PATCH = (request: NextRequest) => write(request, updateRequest);
