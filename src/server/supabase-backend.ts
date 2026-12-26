import postgres from "postgres";
import { createGas, loginFailKey, type CRON_JOBS, type DbRow, type GasState, type LineMessage } from "./gas-runtime";
import { SHEETS } from "./sheet-map";

// อ่าน/บันทึกข้อมูลโคเนื้อใน Supabase (schema cattle) แทน Google Sheets
// ใช้บัญชี cattle_app ที่เข้าได้เฉพาะ schema cattle — ตั้งค่าใน CATTLE_DATABASE_URL

type Result = Record<string, unknown>;
type Tx = postgres.TransactionSql;

let client: postgres.Sql | null = null;
export function db() {
  const url = process.env.CATTLE_DATABASE_URL;
  if (!url) throw new Error("ยังไม่ได้ตั้งค่า CATTLE_DATABASE_URL");
  // prepare: false จำเป็นสำหรับ Transaction pooler ของ Supabase
  client ??= postgres(url, { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 10 });
  return client;
}

const READ_ONLY = new Set(["me", "repro", "semenHub", "syncBoard", "cattleOptions", "semenLots", "config", "module", "list", "profile", "pedigree",
  "feedHub", "pointBalances", "users", "settings", "dashboard"]);
const LOCK_ID = 2569001;

async function load(tx: Tx, cacheKeys: string[]): Promise<GasState> {
  const parts = SHEETS.filter((s) => !s.appendOnly).map((s) =>
    `'${s.table}', (select coalesce(jsonb_agg(to_jsonb(t) - 'source_row' - 'updated_at' order by t.created_at, (t.source_row->>'row')::int nulls last, t.${s.pk}), '[]') from cattle.${s.table} t)`
  );
  // ตารางที่ไม่มี source_row / created_at
  const sql = parts.join(",\n")
    .replace(/t\.created_at, \(t\.source_row->>'row'\)::int nulls last, t\.email/, "t.created_at, t.email");
  const [row] = await tx.unsafe(`select jsonb_build_object(${sql}) as tables,
    (select coalesce(jsonb_object_agg(key, value), '{}') from cattle.app_settings) as settings`);
  const cache = cacheKeys.length
    ? await tx`select key, value from cattle.app_cache where key = any(${cacheKeys}) and expires_at > now()`
    : [];
  return { tables: row.tables as Record<string, DbRow[]>, settings: row.settings as Record<string, string>, cache: Object.fromEntries(cache.map((c) => [c.key, c.value])) };
}

type Gas = ReturnType<typeof createGas>;

async function saveSheets(tx: Tx, gas: Gas) {
  for (const def of SHEETS) {
    const sheet = gas.sheets.find((s) => s.def === def)!;
    const jsonCols = new Set(def.cols.filter((c) => c.t === "json").map((c) => c.c));
    const seen = new Set<string>();
    for (const ch of sheet.changes()) {
      const v = ch.values;
      if (def.table === "activity_logs" && v.log_id) {
        // หลายรายการในมิลลิวินาทีเดียวกันจะได้เลขซ้ำ
        let id = v.log_id; for (let i = 2; seen.has(id); i++) id = `${v.log_id}-${i}`;
        seen.add(id); v.log_id = id;
      }
      const cols = Object.keys(v).map((c) => `"${c}"`).join(", ");
      const json = JSON.stringify(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x !== null && jsonCols.has(k) ? JSON.parse(x) : x])));
      const src = `from jsonb_populate_record(null::cattle."${def.table}", $1::text::jsonb)`;
      if (ch.isNew) {
        if (!def.appendOnly && !v[def.pk]) throw new Error(`รายการใหม่ใน "${def.sheet}" ไม่มีรหัส`);
        await tx.unsafe(`insert into cattle."${def.table}" (${cols}) select ${cols} ${src}`, [json]);
      } else {
        await tx.unsafe(`update cattle."${def.table}" set (${cols}) = (select ${cols} ${src}) where "${def.pk}" = $2`, [json, String(ch.row.db![def.pk])]);
      }
    }
  }
  for (const [k, val] of gas.setChanged) {
    if (val === null) await tx`delete from cattle.app_settings where key = ${k}`;
    else await tx`insert into cattle.app_settings (key, value) values (${k}, ${val}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
  }
}

async function saveCache(tx: Tx, gas: Gas) {
  if (!gas.cacheChanged.size) return;
  await tx`delete from cattle.app_cache where expires_at < now()`;
  for (const [k, e] of gas.cacheChanged) {
    if (!e) await tx`delete from cattle.app_cache where key = ${k}`;
    else await tx`insert into cattle.app_cache (key, value, expires_at) values (${k}, ${e.value}, now() + make_interval(secs => ${e.seconds}))
      on conflict (key) do update set value = excluded.value, expires_at = excluded.expires_at`;
  }
}

/** ส่ง LINE หลังบันทึกสำเร็จ คืนจำนวนที่ส่งไม่ผ่าน */
export async function deliver(outbox: LineMessage[]): Promise<number> {
  let failed = 0;
  for (const m of outbox) {
    let why = "";
    try {
      const res = await fetch(m.url, { method: "POST", headers: m.headers, body: m.payload });
      if (!res.ok) why = `${res.status} ${(await res.text()).slice(0, 250)}`;
    } catch (e) { why = "fetch error: " + String(e); }
    if (!why) continue;
    failed++;
    await db()`insert into cattle.notification_logs (sent_at, role, recipient, item_count, message, result) values (now(), 'LINE-ERROR', ${m.to}, 0, ${why}, 'ไม่สำเร็จ')`;
  }
  return failed;
}

export function friendly(e: unknown): string {
  const err = e as { code?: string; message?: string };
  if (err.code === "23503") return "รหัสที่อ้างถึง (เช่น รหัสโค) ไม่มีในทะเบียน กรุณาตรวจสอบก่อนบันทึก";
  if (err.code === "23505") return "รหัสรายการนี้มีอยู่แล้ว กรุณาลองบันทึกอีกครั้ง";
  if (err.code === "23502") return "ข้อมูลไม่ครบ กรุณาระบุรหัสโคและช่องที่จำเป็น";
  if (err.code) { console.error("cattle db", err.code, err.message); return "บันทึกหรืออ่านฐานข้อมูลไม่สำเร็จ กรุณาลองใหม่"; }
  return err.message || String(e);
}

async function run<T>(opt: { write: boolean; cacheKeys?: string[] }, fn: (gas: Gas) => T): Promise<{ value: T; failed: number }> {
  const { value, outbox } = await db().begin(async (tx) => {
    if (opt.write) await tx`select pg_advisory_xact_lock(${LOCK_ID})`; // แทน LockService: บันทึกทีละคน รหัสจึงไม่ซ้ำ
    const gas = createGas(await load(tx, opt.cacheKeys || []));
    const value = fn(gas);
    const failed = !!value && typeof value === "object" && (value as Result).ok === false;
    if (!failed) await saveSheets(tx, gas); // ผลไม่สำเร็จ → ไม่บันทึกข้อมูลครึ่ง ๆ กลาง ๆ
    await saveCache(tx, gas);
    return { value, outbox: failed ? [] : gas.outbox };
  });
  return { value: value as T, failed: await deliver(outbox) };
}

/** เทียบเท่า handleCore_ บน Apps Script */
export async function supabaseCore(body: { fn: string; args: Record<string, unknown>; email?: string }): Promise<Result> {
  const keys = [];
  if (body.fn === "login") keys.push(loginFailKey(String(body.args.email || "")));
  if (body.args.clientUid) keys.push("cu_" + String(body.args.clientUid).trim());
  try {
    const { value, failed } = await run({ write: !READ_ONLY.has(body.fn), cacheKeys: keys }, (g) => g.api.handleCore_(body));
    if (body.fn === "testLine" && failed) return { ok: false, error: "ส่งข้อความ LINE ไม่สำเร็จ — ตรวจ Token / Group ID" };
    return value;
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function supabaseCattleList(): Promise<Result> {
  try {
    const { value } = await run({ write: false }, (g) => g.api.getRecords_("master"));
    return { ok: true, data: value };
  } catch (e) { return { ok: false, error: friendly(e) }; }
}

/** หน้า QR สาธารณะ: ส่งเฉพาะข้อมูลที่ลูกค้าเห็นได้ (ไม่มีต้นทุน เจ้าของ หรือผู้ซื้อ) */
export async function supabaseTrace(id: string): Promise<Result> {
  try {
    const { value } = await run({ write: false }, ({ api }) => {
      const cid = api.resolveTraceId_(id);
      const m = api.getRecords_("master").find((r) => r.cattle_id === cid);
      if (!id || !m) return null;
      return {
        cattle_id: m.cattle_id, cow_tag_no: m.cow_tag_no, breed: m["สายพันธุ์"], gender: m["เพศ"], color: m["สี/ลักษณะเด่น"],
        birth_date: api.traceBirth_(m["วันเกิด"]), age: m["อายุ (ปี/เดือน)"], bcs: m["บอดี้สกอร์"], bcs_scale: "1–5",
        status: m["สถานะ"], sire: m["พ่อพันธุ์"], latest_weight: m["น้ำหนักล่าสุด"],
      };
    });
    return value ? { ok: true, data: value } : { ok: false, error: "ไม่พบข้อมูลโค" };
  } catch (e) { return { ok: false, error: friendly(e) }; }
}

export async function supabaseJob(job: (typeof CRON_JOBS)[number]): Promise<Result> {
  const { failed } = await run({ write: true }, (g) => { g.api[job]({ triggerUid: job }); return null; });
  return { ok: true, job, lineFailed: failed };
}

/** ปิดการเชื่อมต่อ (ใช้ในชุดทดสอบ) */
export async function closeDb() { await client?.end(); client = null; }
