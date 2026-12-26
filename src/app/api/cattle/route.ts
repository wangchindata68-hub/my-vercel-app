import { NextRequest, NextResponse } from "next/server";
import { canEditCattle, getSessionUser } from "@/lib/auth";
import { COST_FIELDS } from "@/lib/permissions";
import { callCore, isSupabase } from "@/server/backend";
import { supabaseCattleList, supabaseTrace } from "@/server/supabase-backend";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action") || "cattle";
  const id = searchParams.get("id") || "";

  const gasUrl = process.env.GAS_API_URL;
  const gasKey = process.env.GAS_API_KEY;

  if (!isSupabase() && (!gasUrl || !gasKey)) {
    return NextResponse.json(
      { ok: false, error: "ยังไม่ได้ตั้งค่า GAS_API_URL หรือ GAS_API_KEY" },
      { status: 500 }
    );
  }

  // หน้า QR Trace เปิดสาธารณะได้ (คัดกรอง PDPA แล้ว)
  let user = null;
  if (action !== "trace") {
    user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ ok: false, error: "กรุณาเข้าสู่ระบบก่อนใช้งาน" }, { status: 401 });
    }
  }

  let data;
  if (isSupabase()) {
    if (action === "trace") return NextResponse.json(await supabaseTrace(id));
    if (action !== "cattle") return NextResponse.json({ ok: false, error: "ไม่รู้จักคำสั่งนี้" }, { status: 400 });
    data = await supabaseCattleList();
    if (user?.role === "member" && Array.isArray(data.data)) {
      data.data.forEach((cow: Record<string, string>) => COST_FIELDS.forEach((f) => delete cow[f]));
    }
  } else {
    const targetUrl = `${gasUrl}?action=${encodeURIComponent(action)}&key=${encodeURIComponent(gasKey!)}&id=${encodeURIComponent(id)}`;
    const res = await fetch(targetUrl, { cache: "no-store" });
    data = await res.json();
  }

  // หากเป็นสมาชิก กรองให้เห็นเฉพาะโคของฟาร์มตนเอง
  if (action === "cattle" && user?.role === "member" && Array.isArray(data.data)) {
    const farmName = user.farm.trim();
    data.data = data.data.filter(
      (cow: Record<string, string>) =>
        farmName !== "" &&
        (String(cow["ชื่อฟาร์ม/สมาชิก"] || "").trim() === farmName ||
          String(cow["สถานที่เลี้ยง"] || "").trim() === farmName)
    );
  }

  return NextResponse.json(data);
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "กรุณาเข้าสู่ระบบก่อนใช้งาน" }, { status: 401 });
  }
  if (!canEditCattle(user.role)) {
    return NextResponse.json(
      { ok: false, error: "สิทธิ์ของคุณไม่สามารถเพิ่มหรือแก้ไขข้อมูลโคได้" },
      { status: 403 }
    );
  }

  const body = await request.json();
  if (isSupabase()) {
    const record = { ...(body.data || {}) };
    delete record.cattle_id; // เส้นทางนี้เพิ่มโคใหม่เท่านั้น
    const out = await callCore("save", { module: "master", record }, user.email);
    return NextResponse.json(out.ok ? { ok: true, cattle_id: out.id } : out);
  }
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
    body: JSON.stringify({
      key: gasKey,
      action: body.action || "addCattle",
      data: { ...(body.data || {}), "ผู้บันทึก": user.name },
    }),
  });

  const result = await res.json();
  return NextResponse.json(result);
}
