import { NextRequest, NextResponse } from "next/server";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";

export async function POST(request: NextRequest) {
  try {
    const { email, password } = await request.json();
    const gasUrl = process.env.GAS_API_URL;
    const gasKey = process.env.GAS_API_KEY;

    if (!gasUrl || !gasKey) {
      return NextResponse.json(
        { ok: false, error: "ยังไม่ได้ตั้งค่า GAS_API_URL หรือ GAS_API_KEY" },
        { status: 500 }
      );
    }

    const res = await fetch(gasUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: gasKey, action: "login", email, password }),
    });

    const result = await res.json();
    if (!result.ok || !result.user) {
      return NextResponse.json(
        { ok: false, error: result.error || "เข้าสู่ระบบไม่สำเร็จ" },
        { status: 401 }
      );
    }

    const token = createSessionToken(result.user);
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
