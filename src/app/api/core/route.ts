import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, type SessionUser } from "@/lib/auth";
import { canReadModule, canWriteModule, COST_FIELDS, isStaff } from "@/lib/permissions";

// คำสั่งอ่านอย่างเดียวของเจ้าหน้าที่ (ผู้จัดการ/ฝ่ายบัญชีดูได้)
const STAFF_READ = ["dashboard", "repro", "semenHub", "syncBoard", "cattleOptions", "semenLots", "config", "feedHub", "pointBalances", "pedigree", "me"];
// คำสั่งงานฟาร์มที่เปลี่ยนข้อมูล — ผู้ดูแลระบบและสัตวบาล
const FARM_WRITE = ["createSync", "confirmSync", "skipSync", "saveTmr"];
// ผู้ดูแลระบบเท่านั้น
const ADMIN_FNS = ["applyGrouping", "users", "saveUser", "settings", "saveSettings", "testLine", "installTriggers"];

type Args = Record<string, unknown>;

function check(user: SessionUser, fn: string, args: Args): string | null {
  const role = user.role;
  const mod = String(args.module || "");
  if (fn === "list" || fn === "module") return canReadModule(role, mod) ? null : "สิทธิ์ของคุณดูข้อมูลส่วนนี้ไม่ได้";
  if (fn === "save") return canWriteModule(role, mod) ? null : "สิทธิ์ของคุณบันทึกข้อมูลส่วนนี้ไม่ได้";
  if (fn === "profile") return null; // สมาชิกตรวจฟาร์มหลังได้ผลลัพธ์
  if (role === "member") return "สิทธิ์ของคุณไม่สามารถใช้งานส่วนนี้ได้";
  if (STAFF_READ.includes(fn)) return isStaff(role) ? null : "สิทธิ์ไม่พอ";
  if (FARM_WRITE.includes(fn)) return role === "admin" || role === "vet" ? null : "สิทธิ์ของคุณดูได้อย่างเดียว";
  if (ADMIN_FNS.includes(fn)) return role === "admin" ? null : "เฉพาะผู้ดูแลระบบ";
  return "ไม่รู้จักคำสั่งนี้";
}

function stripCost(o: Record<string, unknown>) {
  COST_FIELDS.forEach((f) => delete o[f]);
  return o;
}

/** สมาชิก: เห็นเฉพาะโคฟาร์มตัวเอง และไม่เห็นต้นทุน/การขาย */
function filterForMember(user: SessionUser, fn: string, json: Record<string, unknown>) {
  const farm = user.farm.trim();
  const data = json.data as Record<string, unknown> | undefined;
  if (!data) return json;
  if (fn === "list" && Array.isArray(data.records)) {
    data.records = (data.records as Record<string, unknown>[]).map(stripCost);
  }
  if (fn === "module" && Array.isArray(data.fields)) {
    data.fields = (data.fields as { name: string }[]).filter((f) => !COST_FIELDS.includes(f.name));
  }
  if (fn === "profile" && data.found) {
    const m = (data.master || {}) as Record<string, unknown>;
    const owner = String(m["ชื่อฟาร์ม/สมาชิก"] || m["ชื่อฟาร์ม"] || "").trim();
    if (!farm || owner !== farm) return { ok: false, error: "ไม่พบโคตัวนี้ในฟาร์มของคุณ", _status: 403 };
    stripCost(m);
    delete data.costTotal;
  }
  return json;
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "กรุณาเข้าสู่ระบบก่อนใช้งาน" }, { status: 401 });
  }

  let body: { fn?: string; args?: Args };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "ข้อมูลที่ส่งมาไม่ถูกต้อง" }, { status: 400 });
  }
  const fn = String(body.fn || "");
  const args = (body.args || {}) as Args;
  const denied = check(user, fn, args);
  if (denied) return NextResponse.json({ ok: false, error: denied }, { status: 403 });

  const gasUrl = process.env.GAS_API_URL;
  const gasKey = process.env.GAS_API_KEY;
  if (!gasUrl || !gasKey) {
    return NextResponse.json({ ok: false, error: "ยังไม่ได้ตั้งค่า GAS_API_URL หรือ GAS_API_KEY" }, { status: 500 });
  }

  try {
    const res = await fetch(gasUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: gasKey, action: "core", fn, args, email: user.email }),
      cache: "no-store",
    });
    const text = await res.text();
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(text);
    } catch {
      return NextResponse.json(
        { ok: false, error: "Apps Script ตอบกลับไม่ใช่ JSON — ตรวจว่าเพิ่ม Core.gs / Bridge.gs และ Deploy เวอร์ชันใหม่แล้ว" },
        { status: 502 }
      );
    }
    if (user.role === "member" && json.ok) {
      const out = filterForMember(user, fn, json) as Record<string, unknown>;
      const status = (out._status as number) || 200;
      delete out._status;
      return NextResponse.json(out, { status });
    }
    return NextResponse.json(json);
  } catch {
    return NextResponse.json({ ok: false, error: "เชื่อมต่อ Apps Script ไม่สำเร็จ" }, { status: 502 });
  }
}
