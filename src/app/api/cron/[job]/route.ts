import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isSupabase } from "@/server/backend";
import { snapshotMonthEnd } from "@/server/monthly-costs";
import { supabaseJob } from "@/server/supabase-backend";

// งานรายวัน (ตั้งเวลาใน vercel.json เป็น UTC): repro = จัดประเภทโค 05:00 น. · line = แจ้งเตือน LINE 07:00 น.
// ทำงานเฉพาะเมื่อใช้ Supabase — ระหว่างใช้ Google Sheets งานนี้ยังรันบน Apps Script จึงไม่ส่งซ้ำ
const JOBS = { repro: "vercelDailyReproRun", line: "vercelDailyLineAlerts" } as const;

export async function GET(request: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(request.headers.get("authorization") || "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== want.length || !timingSafeEqual(given, want)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const { job } = await params;
  const fn = JOBS[job as keyof typeof JOBS];
  if (!fn) return NextResponse.json({ ok: false }, { status: 404 });
  if (!isSupabase()) return NextResponse.json({ ok: true, skipped: "ยังใช้ Google Sheets" });
  // เก็บประเภทโค ณ สิ้นเดือน ก่อนจัดประเภทของวันใหม่ (ทำเฉพาะต้นเดือน) — พลาดก็ไม่ให้กระทบงานจัดประเภท
  if (job === "repro") await snapshotMonthEnd().catch((e) => console.error("herd snapshot", e));
  try {
    return NextResponse.json(await supabaseJob(fn));
  } catch (e) {
    console.error("cron", job, e);
    return NextResponse.json({ ok: false, error: "งานรายวันไม่สำเร็จ" }, { status: 500 });
  }
}
