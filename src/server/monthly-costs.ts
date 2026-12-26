import type { SessionUser } from "@/lib/auth";
import { canWriteModule } from "@/lib/permissions";
import { parseBatch, prevMonth, siteOf, splitEven, type CostBatch, type HerdRow } from "@/lib/costs";
import { bangkokToday } from "@/lib/requests";
import { db, friendly } from "./supabase-backend";

// ต้นทุนรวมรายเดือนตามประเภทโค — ฝ่ายบัญชีกรอกและยืนยันเอง ไม่แตะช่องต้นทุนในทะเบียนโค
type Who = Pick<SessionUser, "email" | "name" | "role">;
const fail = (error: string, status = 400) => ({ ok: false as const, error, status });
const GONE = ["ขายออก", "ตาย", "คัดทิ้ง", "โอนออก"];
const LATE_DAYS = 5; // ถ้างานตี 5 ของวันที่ 1 พลาด ยังเก็บย้อนให้ได้ถึงวันที่ 5

/** เก็บประเภทโค ณ สิ้นเดือนที่ผ่านมา (เรียกตอนตี 5 ของวันที่ 1 ก่อนจัดประเภทโคของวันใหม่) — เก็บครั้งเดียว ไม่เขียนทับ */
export async function snapshotMonthEnd(today = bangkokToday()): Promise<number> {
  if (Number(today.slice(8)) > LATE_DAYS) return 0;
  const month = prevMonth(today.slice(0, 7)) + "-01";
  return db().begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('herd_snapshot'))`;
    const [has] = await tx`select 1 from cattle.herd_snapshots where month = ${month} limit 1`;
    if (has) return 0;
    const r = await tx`insert into cattle.herd_snapshots (month, cattle_id, cow_tag_no, cattle_type, farm_name, location)
      select ${month}::date, cattle_id, cow_tag_no, cattle_type, nullif(trim(farm_name), ''), nullif(trim(location), '')
      from cattle.cattle where coalesce(status, '') <> all(${GONE})`;
    return r.count;
  });
}

type Raw = { cattle_id: string; tag: string; type: string; farm: string | null; loc: string | null };
const toHerd = (r: Raw): HerdRow => ({ cattle_id: r.cattle_id, tag: r.tag, type: r.type, site: siteOf(r.loc, r.farm) });

export async function getCostMonth(u: Who, wanted: string | null) {
  const sql = db();
  const current = bangkokToday().slice(0, 7);
  const snaps = await sql<{ m: string; at: string }[]>`
    select to_char(month, 'YYYY-MM') as m, to_char((min(taken_at) at time zone 'Asia/Bangkok') + interval '543 years', 'DD/MM/YYYY HH24:MI') as at
    from cattle.herd_snapshots group by month order by month desc limit 36`;
  const months = [...new Set([current, ...snaps.map((s) => s.m)])];
  const month = wanted && months.includes(wanted) ? wanted : snaps[0]?.m || current;
  const snap = snaps.find((s) => s.m === month);
  const herd = snap
    ? await sql<Raw[]>`select cattle_id, coalesce(cow_tag_no, '') as tag, coalesce(cattle_type, '') as type, farm_name as farm, location as loc
        from cattle.herd_snapshots where month = ${month + "-01"} order by cow_tag_no, cattle_id`
    : await sql<Raw[]>`select cattle_id, coalesce(cow_tag_no, '') as tag, coalesce(cattle_type, '') as type, nullif(trim(farm_name), '') as farm, nullif(trim(location), '') as loc
        from cattle.cattle where coalesce(status, '') <> all(${GONE}) order by cow_tag_no, cattle_id`;
  const batches = await sql<CostBatch[]>`
    select batch_id::int as id, to_char(month, 'YYYY-MM') as month, cattle_type as type, sites, items, total::float8 as total, head_count as heads, note,
      created_by as "createdBy", to_char((created_at at time zone 'Asia/Bangkok') + interval '543 years', 'DD/MM/YYYY HH24:MI') as "createdAt", voided_by as "voidedBy", void_reason as "voidReason"
    from cattle.cost_batches where month = ${month + "-01"} order by batch_id desc`;
  return { ok: true as const, month, months, closed: !!snap, takenAt: snap?.at || null, herd: herd.map(toHerd), batches: [...batches], canWrite: canWriteModule(u.role, "cost") };
}

/** ต้นทุนรายตัวของเดือน (รวมทุกชุดที่ไม่ถูกยกเลิก) สำหรับส่งออก Excel */
export async function getCostShares(month: string) {
  const rows = await db()`
    select s.cattle_id, coalesce(h.cow_tag_no, '') as tag, b.cattle_type as type, h.farm_name as farm, h.location as loc, b.batch_id::int as batch, s.amount::float8 as amount
    from cattle.cost_shares s join cattle.cost_batches b using (batch_id)
      left join cattle.herd_snapshots h on h.month = b.month and h.cattle_id = s.cattle_id
    where b.month = ${month + "-01"} and b.voided_at is null order by b.cattle_type, h.cow_tag_no, s.cattle_id, b.batch_id`;
  return { ok: true as const, rows: rows.map((r) => ({ cattle_id: r.cattle_id, tag: r.tag, type: r.type, site: siteOf(r.loc, r.farm), batch: r.batch, amount: r.amount })) };
}

export async function createBatch(u: Who, body: Record<string, unknown>) {
  if (!canWriteModule(u.role, "cost")) return fail("บันทึกต้นทุนได้เฉพาะฝ่ายบัญชีและผู้ดูแลระบบ", 403);
  const b = parseBatch(body);
  if (typeof b === "string") return fail(b);
  const m = b.month + "-01";
  try {
    return await db().begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('cost_batch'))`;
      const [dup] = await tx`select batch_id::int as id from cattle.cost_batches where client_uid = ${b.clientUid}`;
      if (dup) return { ok: true as const, id: dup.id as number };
      const herd = await tx<Raw[]>`select cattle_id, coalesce(cow_tag_no, '') as tag, cattle_type as type, farm_name as farm, location as loc
        from cattle.herd_snapshots where month = ${m} and cattle_type = ${b.type} and cattle_id = any(${b.cattleIds}) order by cow_tag_no, cattle_id`;
      if (!herd.length) return fail("เดือนนี้ยังไม่ปิดสิ้นเดือน จึงยังบันทึกไม่ได้");
      if (herd.length !== b.cattleIds.length) return fail("มีโคที่ไม่ได้เป็นประเภทนี้ ณ สิ้นเดือน กรุณาโหลดหน้าใหม่", 409);
      const total = b.items.reduce((s, i) => s + i.satang, 0);
      const shares = splitEven(total, herd.length);
      const sites = [...new Set(herd.map((h) => siteOf(h.loc, h.farm)))].sort().join(", ").slice(0, 1000);
      const [row] = await tx`insert into cattle.cost_batches (client_uid, month, cattle_type, sites, items, total, head_count, note, created_by)
        values (${b.clientUid}, ${m}, ${b.type}, ${sites}, ${tx.json(b.items.map((i) => ({ name: i.name, amount: i.satang / 100 })))}, ${(total / 100).toFixed(2)}, ${herd.length}, ${b.note}, ${u.name || u.email})
        returning batch_id::int as id`;
      await tx`insert into cattle.cost_shares (batch_id, cattle_id, amount)
        select ${row.id}, x.id, x.satang / 100.0 from unnest(${herd.map((h) => h.cattle_id)}::text[], ${shares}::bigint[]) as x(id, satang)`;
      return { ok: true as const, id: row.id as number };
    });
  } catch (e) {
    return fail(friendly(e), 500);
  }
}

export async function voidBatch(u: Who, body: Record<string, unknown>) {
  if (!canWriteModule(u.role, "cost")) return fail("ยกเลิกได้เฉพาะฝ่ายบัญชีและผู้ดูแลระบบ", 403);
  const id = Number(body.id);
  const reason = String(body.reason ?? "").trim().slice(0, 500);
  if (!Number.isInteger(id) || id < 1) return fail("ข้อมูลที่ส่งมาไม่ถูกต้อง");
  if (!reason) return fail("กรุณาระบุเหตุผลที่ยกเลิก");
  try {
    const r = await db()`update cattle.cost_batches set voided_by = ${u.name || u.email}, voided_at = now(), void_reason = ${reason} where batch_id = ${id} and voided_at is null returning batch_id`;
    return r.length ? { ok: true as const } : fail("ชุดนี้ถูกยกเลิกไปแล้ว กรุณาโหลดหน้าใหม่", 409);
  } catch (e) {
    return fail(friendly(e), 500);
  }
}
