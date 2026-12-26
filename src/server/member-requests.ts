import type { SessionUser } from "@/lib/auth";
import { isStaff } from "@/lib/permissions";
import { KINDS, bangkokToday, parseRequest, type MemberRequest, type RequestStatus } from "@/lib/requests";
import { db, deliver, friendly } from "./supabase-backend";

// เรื่องที่สมาชิกแจ้งเจ้าหน้าที่ (cattle.member_requests) — ไม่แก้ทะเบียนโคหรือบันทึกงานฟาร์มใด ๆ
type Who = Pick<SessionUser, "email" | "name" | "role" | "farm">;
type Fail = { ok: false; error: string; status: number };
const fail = (error: string, status = 400): Fail => ({ ok: false, error, status });
const DAILY_LIMIT = 20; // ต่อคนต่อวัน กันกดส่งรัวจน LINE เต็มโควตา
const GONE = ["ตาย", "คัดทิ้ง", "โอนออก"];

const canHandle = (u: Who) => u.role === "admin" || u.role === "vet";

export interface MyCow { cattle_id: string; tag: string; sex: string; status: string }

export async function listRequests(u: Who) {
  const sql = db();
  const staff = isStaff(u.role);
  const requests = await sql<MemberRequest[]>`
    select request_id::int as id, kind, coalesce(requester_name, '') as name, coalesce(farm_name, '') as farm, cattle_id, cow_label as cow,
      to_char(event_date, 'DD/MM/') || (extract(year from event_date)::int + 543) as date, coalesce(to_char(event_time, 'HH24:MI'), '') as time,
      calf_sex as "calfSex", calf_condition as "calfCondition", symptoms, is_urgent as urgent, phone, note, status,
      staff_reply as reply, handled_by as "handledBy",
      to_char(created_at at time zone 'Asia/Bangkok', 'DD/MM/') || (extract(year from created_at at time zone 'Asia/Bangkok')::int + 543)
        || to_char(created_at at time zone 'Asia/Bangkok', ' HH24:MI') as "createdAt"
    from cattle.member_requests
    where ${staff ? sql`true` : sql`requester_email = ${u.email}`}
    order by (status = 'done'), is_urgent desc, created_at desc limit 200`;
  const farm = u.farm.trim();
  const cows = staff || !farm ? [] : await sql<MyCow[]>`
    select cattle_id, coalesce(cow_tag_no, '') as tag, coalesce(sex, '') as sex, coalesce(status, '') as status from cattle.cattle
    where trim(farm_name) = ${farm} and coalesce(status, '') <> all(${GONE}) order by cow_tag_no nulls last, cattle_id`;
  return { ok: true as const, requests: [...requests], cows: [...cows], canHandle: canHandle(u) };
}

export async function countNew(): Promise<number> {
  const [r] = await db()`select count(*)::int as n from cattle.member_requests where status = 'new'`;
  return r.n;
}

export async function createRequest(u: Who, body: Record<string, unknown>) {
  if (u.role !== "member") return fail("หน้านี้สำหรับสมาชิกแจ้งเรื่อง เจ้าหน้าที่บันทึกในเมนูงานได้เลย", 403);
  const r = parseRequest(body, bangkokToday());
  if (typeof r === "string") return fail(r);
  const sql = db();
  const farm = u.farm.trim();
  let label = r.cow;
  if (r.cattle_id) {
    const [c] = farm ? await sql`select cow_tag_no from cattle.cattle where cattle_id = ${r.cattle_id} and trim(farm_name) = ${farm}` : [];
    if (!c) return fail("ไม่พบโคตัวนี้ในฟาร์มของคุณ", 403);
    label = c.cow_tag_no || r.cattle_id;
  }
  try {
    const id = await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext(${"req:" + u.email}))`; // กดส่งพร้อมกันหลายครั้งต้องนับทีละรายการ
      const [dup] = await tx`select request_id::int as id from cattle.member_requests where client_uid = ${r.clientUid} and requester_email = ${u.email}`;
      if (dup) return -dup.id;
      const [n] = await tx`select count(*)::int as n from cattle.member_requests where requester_email = ${u.email} and created_at > now() - interval '1 day'`;
      if (n.n >= DAILY_LIMIT) return 0;
      const [row] = await tx`insert into cattle.member_requests
        (client_uid, kind, requester_email, requester_name, farm_name, cattle_id, cow_label, event_date, event_time, calf_sex, calf_condition, symptoms, is_urgent, phone, note)
        values (${r.clientUid}, ${r.kind}, ${u.email}, ${u.name}, ${farm || null}, ${r.cattle_id}, ${label}, ${r.date}, ${r.time}, ${r.calfSex}, ${r.calfCondition}, ${r.symptoms}, ${r.urgent}, ${r.phone}, ${r.note})
        returning request_id::int as id`;
      return row.id as number;
    });
    if (id === 0) return fail("วันนี้แจ้งครบจำนวนที่กำหนดแล้ว ถ้าเร่งด่วนกรุณาโทรหาเจ้าหน้าที่", 429);
    if (id < 0) return { ok: true as const, id: -id }; // กดซ้ำ: บันทึกไว้แล้ว ไม่ส่ง LINE อีก
    const [y, m, d] = r.date.split("-");
    await notifyStaff([
      `${r.urgent ? "🚨 ด่วน! " : "📩 "}สมาชิกแจ้งเรื่องใหม่`,
      `${KINDS[r.kind].icon} ${KINDS[r.kind].title}`,
      `ผู้แจ้ง: ${u.name || "-"}${farm ? ` (${farm})` : ""}`,
      `โคเบอร์: ${label}`,
      `${KINDS[r.kind].dateLabel}: ${d}/${m}/${Number(y) + 543}${r.time ? ` เวลา ${r.time} น.` : ""}`,
      r.calfCondition && `ลูกโค: ${[r.calfSex, r.calfCondition].filter(Boolean).join(" · ")}`,
      r.symptoms && `อาการ: ${r.symptoms.slice(0, 300)}`,
      r.phone && `โทร: ${r.phone}`,
      "เปิดเว็บ → โค → เรื่องแจ้งจากสมาชิก เพื่อรับเรื่อง",
    ].filter(Boolean).join("\n"));
    return { ok: true as const, id };
  } catch (e) {
    return fail(friendly(e), 500);
  }
}

/** แจ้งกลุ่ม LINE เจ้าหน้าที่ — ส่งไม่ได้ก็ไม่ทำให้การแจ้งเรื่องล้มเหลว (เรื่องยังอยู่ในหน้าเว็บ) */
async function notifyStaff(text: string) {
  try {
    const rows = await db()`select key, value from cattle.app_settings where key in ('LINE_TARGET_ID', 'LINE_CHANNEL_ACCESS_TOKEN')`;
    const set = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const token = set.LINE_CHANNEL_ACCESS_TOKEN || process.env.LINE_CHANNEL_ACCESS_TOKEN;
    const to = set.LINE_TARGET_ID;
    if (!token || !to) return;
    await deliver([{
      url: "https://api.line.me/v2/bot/message/push", to,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      payload: JSON.stringify({ to, messages: [{ type: "text", text }] }),
    }]);
  } catch (e) {
    console.error("member request LINE", e);
  }
}

export async function updateRequest(u: Who, body: Record<string, unknown>) {
  if (!canHandle(u)) return fail("รับเรื่องได้เฉพาะสัตวบาล/เจ้าหน้าที่ และผู้ดูแลระบบ", 403);
  const id = Number(body.id);
  const to = String(body.status) as RequestStatus;
  if (!Number.isInteger(id) || id < 1 || !["accepted", "done"].includes(to)) return fail("ข้อมูลที่ส่งมาไม่ถูกต้อง");
  const reply = String(body.reply ?? "").trim().slice(0, 1000) || null;
  const from = to === "accepted" ? ["new"] : ["new", "accepted"];
  try {
    const rows = await db()`update cattle.member_requests set status = ${to}, handled_by = ${u.name || u.email},
        staff_reply = coalesce(${reply}, staff_reply),
        accepted_at = coalesce(accepted_at, now()), done_at = ${to === "done" ? new Date() : null}
      where request_id = ${id} and status = any(${from}) returning request_id`;
    return rows.length ? { ok: true as const } : fail("เรื่องนี้มีคนรับหรือปิดไปแล้ว กรุณาโหลดหน้าใหม่", 409);
  } catch (e) {
    return fail(friendly(e), 500);
  }
}
