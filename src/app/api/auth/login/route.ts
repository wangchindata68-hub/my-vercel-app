import { NextRequest, NextResponse } from "next/server";
import { createSessionToken, SESSION_COOKIE, type SessionUser } from "@/lib/auth";
import { callCore, isSupabase } from "@/server/backend";

export async function POST(request: NextRequest) {
  try {
    const { email, password } = await request.json();
    const gasUrl = process.env.GAS_API_URL;
    const gasKey = process.env.GAS_API_KEY;

    if (!isSupabase() && (!gasUrl || !gasKey)) {
      return NextResponse.json(
        { ok: false, error: "ยังไม่ได้ตั้งค่า GAS_API_URL หรือ GAS_API_KEY" },
        { status: 500 }
      );
    }

    const call = async (payload: Record<string, unknown>) => {
      const res = await fetch(gasUrl!, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: gasKey, ...payload }),
        cache: "no-store",
      });
      try {
        return JSON.parse(await res.text());
      } catch {
        return null;
      }
    };

    // ใช้การตรวจรหัสของระบบหลัก (แฮชเติม salt + ล็อกเมื่อใส่ผิดหลายครั้ง) ผ่าน Bridge.gs
    // ถ้า Apps Script ยังไม่ได้ deploy Bridge รุ่นใหม่ จึงถอยไปใช้ login แบบเดิม
    let result = isSupabase()
      ? await callCore("login", { email, password })
      : await call({ action: "core", fn: "login", args: { email, password } });
    if (!isSupabase() && (!result || /ไม่รู้จักคำสั่ง|ไม่พบอีเมลผู้ใช้งาน|is not defined/.test(String(result.error || "")))) {
      result = await call({ action: "login", email, password });
    }
    if (!result) {
      return NextResponse.json({ ok: false, error: "Apps Script ตอบกลับไม่ถูกต้อง" }, { status: 502 });
    }
    if (!result.ok || !result.user) {
      return NextResponse.json(
        { ok: false, error: result.error || "เข้าสู่ระบบไม่สำเร็จ" },
        { status: 401 }
      );
    }

    const token = createSessionToken(result.user as Omit<SessionUser, "exp">);
    const response = NextResponse.json({ ok: true, user: result.user });
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return response;
  } catch {
    return NextResponse.json({ ok: false, error: "เกิดข้อผิดพลาดในการเชื่อมต่อ" }, { status: 500 });
  }
}
