import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, type UserRole } from "@/lib/auth";

// คำสั่งที่อ่านอย่างเดียว — ผู้จัดการ/ฝ่ายบัญชีดูได้
const READ_FNS = ["dashboard", "repro", "semenHub", "syncBoard", "cattleOptions", "semenLots", "config", "list"];
// คำสั่งที่เปลี่ยนข้อมูล — เฉพาะผู้ดูแลระบบและสัตวบาล/เจ้าหน้าที่
const WRITE_FNS = ["save", "createSync", "confirmSync", "skipSync"];
const ADMIN_FNS = ["applyGrouping"];

function allowed(role: UserRole, fn: string): boolean {
  if (role === "member") return false; // สมาชิกไม่เห็นงานสืบพันธุ์/คลังน้ำเชื้อ
  if (READ_FNS.includes(fn)) return true;
  if (WRITE_FNS.includes(fn)) return role === "admin" || role === "vet";
  if (ADMIN_FNS.includes(fn)) return role === "admin";
  return false;
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "กรุณาเข้าสู่ระบบก่อนใช้งาน" }, { status: 401 });
  }

  let body: { fn?: string; args?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "ข้อมูลที่ส่งมาไม่ถูกต้อง" }, { status: 400 });
  }
  const fn = String(body.fn || "");
  if (!allowed(user.role, fn)) {
    return NextResponse.json({ ok: false, error: "สิทธิ์ของคุณไม่สามารถใช้งานส่วนนี้ได้" }, { status: 403 });
  }

  const gasUrl = process.env.GAS_API_URL;
  const gasKey = process.env.GAS_API_KEY;
  if (!gasUrl || !gasKey) {
    return NextResponse.json(
      { ok: false, error: "ยังไม่ได้ตั้งค่า GAS_API_URL หรือ GAS_API_KEY" },
      { status: 500 }
    );
  }

  try {
    const res = await fetch(gasUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: gasKey, action: "core", fn, args: body.args || {}, email: user.email }),
      cache: "no-store",
    });
    const text = await res.text();
    try {
      return NextResponse.json(JSON.parse(text));
    } catch {
      return NextResponse.json(
        { ok: false, error: "Apps Script ตอบกลับไม่ใช่ JSON — ตรวจว่าเพิ่ม Core.gs / Bridge.gs และ Deploy เวอร์ชันใหม่แล้ว" },
        { status: 502 }
      );
    }
  } catch {
    return NextResponse.json({ ok: false, error: "เชื่อมต่อ Apps Script ไม่สำเร็จ" }, { status: 502 });
  }
}
