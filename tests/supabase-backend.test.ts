// ทดสอบการบันทึกผ่าน Supabase backend กับฐานข้อมูลทดสอบเท่านั้น (ห้ามชี้ไปที่ฐานข้อมูลจริง)
// ใช้: TEST_DATABASE_URL=postgres://cattle_app:...@127.0.0.1:5432/test npm test
import assert from "node:assert/strict";
import { after, test } from "node:test";
import postgres from "postgres";

const url = process.env.TEST_DATABASE_URL || "";
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error("TEST_DATABASE_URL ต้องเป็นฐานข้อมูลในเครื่อง (127.0.0.1)");
process.env.CATTLE_DATABASE_URL = url;
process.env.CRON_SECRET = "test"; // งานรายวันเปิดเมื่อมีค่านี้

type R = Record<string, unknown> & { ok: boolean; error?: string; id?: string };
const sql = postgres(url);
const mod = import("../src/server/supabase-backend");
const [ADMIN, VET, ACC, MEM] = ["admin@t.co", "vet@t.co", "acc@t.co", "mem@t.co"];
const call = async (fn: string, args: object = {}, email = ADMIN) => (await (await mod).supabaseCore({ fn, args: args as Record<string, unknown>, email })) as R;
const save = (module: string, record: object, email = ADMIN, clientUid?: string) => call("save", { module, record, clientUid }, email);
const cow = async (id: string) => (await sql`select * from cattle.cattle where cattle_id = ${id}`)[0];
after(async () => { await (await mod).closeDb(); await sql.end(); });

test("เข้าสู่ระบบ: รหัสถูก/ผิด/บัญชีระงับ และล็อกเมื่อผิด 5 ครั้ง", async () => {
  const login = (email: string, password: string) => call("login", { email, password }, "");
  const ok = await login(VET, "secret12");
  assert.equal((ok.user as { role: string }).role, "vet");
  assert.equal((await login("off@t.co", "secret12")).ok, false);
  for (let i = 0; i < 5; i++) assert.equal((await login(MEM, "wrong")).ok, false);
  assert.match(String((await login(MEM, "secret12")).error), /15 นาที/);
});

test("แก้โค: เปลี่ยนเฉพาะช่องที่แก้ และวันเกิดที่รู้แค่ปีไม่กลายเป็น 1 ม.ค.", async () => {
  const [y] = await sql`select * from cattle.cattle where birth_date_precision = 'year' and status = 'เข้าขุน' limit 1`;
  const r = await save("master", { cattle_id: y.cattle_id, "คอก/โรงเรือน": "A1" }, VET);
  assert.ok(r.ok, r.error);
  const a = await cow(y.cattle_id);
  assert.equal(a.pen, "A1");
  assert.equal(a.birth_date_precision, "year");
  // ผู้บันทึก/วันที่บันทึก: ระบบเดิมเติมให้เมื่อช่องยังว่าง
  for (const k of Object.keys(y)) if (!["pen", "updated_at", "recorded_by", "recorded_at"].includes(k)) assert.deepEqual(a[k], y[k], k);
});

test("ต้นทุน: บัญชีกรอกได้ สัตวบาลแก้ไม่ได้ บัญชีเพิ่มโคไม่ได้", async () => {
  const id = "WC-COW-0300";
  assert.ok((await save("master", { cattle_id: id, "ต้นทุนสะสม": "12,345.50", "สถานะ": "ตาย" }, ACC)).ok);
  let c = await cow(id);
  assert.equal(Number(c.accumulated_cost), 12345.5);
  assert.notEqual(c.status, "ตาย");
  await save("master", { cattle_id: id, "ต้นทุนสะสม": "1" }, VET);
  c = await cow(id);
  assert.equal(Number(c.accumulated_cost), 12345.5);
  assert.equal((await save("master", { cow_tag_no: "x" }, ACC)).ok, false);
});

test("ผสมเทียม: ตัดสต็อก เปลี่ยนสถานะโค และตรวจท้องแล้วเป็นแม่พันธุ์", async () => {
  const [c] = await sql`select cattle_id, cow_tag_no from cattle.cattle where status = 'เข้าขุน' and sex = 'เพศเมีย' and cattle_type = 'โคขุน' limit 1`;
  const [lot] = await sql`select * from cattle.semen_lots where qty_remaining > 5 and expiry_date > now() limit 1`;
  const r = await save("ai", { cattle_id: c.cattle_id, cow_tag_no: c.cow_tag_no, "วันที่ผสมเทียม": "20/12/2569", "รหัสล็อตน้ำเชื้อ": lot.lot_code, "จำนวนหลอดที่ใช้": 2 }, VET);
  assert.ok(r.ok, r.error);
  assert.match(r.id!, /^AI-\d{4}-\d{4}$/);
  assert.equal((await cow(c.cattle_id)).status, "รอตรวจท้อง");
  const [l2] = await sql`select qty_used, qty_remaining from cattle.semen_lots where semen_id = ${lot.semen_id}`;
  assert.equal(l2.qty_remaining, lot.qty_remaining - 2);
  assert.ok((await save("ai", { ai_id: r.id, "ผลตรวจท้อง": "ท้อง" }, VET)).ok);
  const done = await cow(c.cattle_id);
  assert.deepEqual([done.status, done.cattle_type], ["ตั้งท้อง", "แม่พันธุ์"]);
});

test("คลอด: สร้างลูกโคในทะเบียนให้อัตโนมัติ และแม่เป็นเลี้ยงลูก", async () => {
  const [d] = await sql`select cattle_id, cow_tag_no from cattle.cattle where status = 'ตั้งท้อง' order by cattle_id limit 1`;
  const r = await save("birth", { cattle_id: d.cattle_id, cow_tag_no: d.cow_tag_no, "วันที่คลอด": "25/12/2569", "เบอร์หูลูกโค": "69099", "เพศลูกโค": "เพศผู้", "สภาพแรกเกิด": "สมบูรณ์" }, VET);
  assert.ok(r.ok, r.error);
  const [b] = await sql`select * from cattle.births where birth_id = ${r.id!}`;
  const calf = await cow(b.calf_id);
  assert.deepEqual([calf.cow_tag_no, calf.dam_id, calf.status], ["69099", d.cattle_id, "0-4 เดือน"]);
  assert.equal((await cow(d.cattle_id)).status, "เลี้ยงลูก");
});

test("ขาย: ต้นทุนยังว่าง → กำไร/ขาดทุนว่าง · มีต้นทุน → คำนวณและติดลบได้", async () => {
  const [a, b] = await sql`select cattle_id, cow_tag_no from cattle.cattle where status = 'เข้าขุน' and sex = 'เพศผู้' limit 2`;
  const sale = { "ประเภท": "โคขุน", "วันที่ขาย / ตัดจำหน่าย": "26/12/2569", "น้ำหนักขาย": "500", "ราคาต่อกิโลกรัม": "110" };
  const r1 = await save("sale", { ...a, ...sale }, ACC);
  assert.ok(r1.ok, r1.error);
  const [s1] = await sql`select * from cattle.disposals where disposal_id = ${r1.id!}`;
  assert.deepEqual([Number(s1.sale_total), s1.accumulated_cost, s1.profit_loss], [55000, null, null]);
  assert.equal((await cow(a.cattle_id)).status, "ขายออก");
  const r2 = await save("sale", { ...b, ...sale, "ต้นทุนสะสม": "60,000" }, ACC);
  const list = await call("list", { module: "sale", limit: 5 });
  const row = (list.data as { records: Record<string, string>[] }).records.find((x) => x["รหัสรายการ"] === r2.id)!;
  assert.equal(row["กำไร / ขาดทุน"], "-5,000.00"); // หน้ารายงานรวมยอดติดลบได้
});

test("ซื้อคืนจากสมาชิก: กลับเข้าฝูงรหัสเดิม เก็บประวัติครบ และขายซ้ำได้หลังซื้อคืนเท่านั้น", async () => {
  const [c] = await sql`select cattle_id, cow_tag_no from cattle.cattle where status = 'เข้าขุน' and sex = 'เพศผู้' order by cattle_id desc limit 1`;
  const n = async () => (await sql`select count(*)::int n from cattle.cattle`)[0].n;
  const before = await n();
  const sale = { ...c, "ประเภท": "โคขุน", "ชื่อผู้ซื้อ": "กัลยาณี", "น้ำหนักขาย": "200", "ราคาต่อกิโลกรัม": "110" };
  const bb = { ...c, "วันที่ซื้อคืน": "20/12/2569", "น้ำหนักซื้อคืน": "350", "ราคาต่อกิโลกรัม": "100", "สถานที่เลี้ยงหลังซื้อคืน": "ศูนย์วังกวาง" };
  assert.match(String((await save("buyback", bb)).error), /อยู่ในฝูงของสหกรณ์อยู่แล้ว/);
  const s1 = await save("sale", { ...sale, "วันที่ขาย / ตัดจำหน่าย": "10/12/2569" }, ACC);
  assert.ok(s1.ok, s1.error);
  assert.match(String((await save("sale", { ...sale, "วันที่ขาย / ตัดจำหน่าย": "15/12/2569" }, ACC)).error), /มีบันทึกขาย/);
  assert.match(String((await save("buyback", { ...bb, "วันที่ซื้อคืน": "09/12/2569" })).error), /ไม่ก่อนวันที่ขาย/);
  assert.match(String((await save("buyback", { ...bb, "วันที่ซื้อคืน": "01/01/2580" })).error), /ไม่เกินวันนี้/);
  const cost = (await cow(c.cattle_id)).accumulated_cost;
  const b = await save("buyback", bb, VET);
  assert.ok(b.ok, b.error);
  const [row] = await sql`select * from cattle.member_buybacks where buyback_id = ${b.id!}`;
  assert.deepEqual([Number(row.total_price), row.seller_name, row.disposal_id], [35000, "กัลยาณี", s1.id]);
  let k = await cow(c.cattle_id);
  assert.deepEqual([k.status, k.owner_group, k.location, Number(k.latest_weight_kg), k.accumulated_cost], ["เข้าขุน", "สหกรณ์", "ศูนย์วังกวาง", 350, cost]);
  // แก้ใบขายเก่า โคต้องไม่กลับไปเป็นขายออก · แก้ราคาซื้อคืนได้
  assert.ok((await save("sale", { "รหัสรายการ": s1.id, "สถานะการชำระเงิน": "ชำระแล้ว" }, ACC)).ok);
  assert.equal((await cow(c.cattle_id)).status, "เข้าขุน");
  assert.ok((await save("buyback", { buyback_id: b.id, "ราคาซื้อคืน": "34,000" }, ACC)).ok);
  assert.match(String((await save("buyback", bb)).error), /อยู่ในฝูงของสหกรณ์อยู่แล้ว/);
  const s2 = await save("sale", { ...sale, "ชื่อผู้ซื้อ": "น.เนื้อ", "วันที่ขาย / ตัดจำหน่าย": "25/12/2569" }, ACC);
  assert.ok(s2.ok, s2.error);
  k = await cow(c.cattle_id);
  assert.equal(k.status, "ขายออก");
  assert.equal(await n(), before);
  const p = (await call("profile", { id: c.cattle_id })).data as { tradeHistory: Record<string, string>[] };
  assert.deepEqual(p.tradeHistory.map((x) => x["รายการ"]), ["โคขุน", "ซื้อคืน", "โคขุน"]);
  const l = (await call("list", { module: "buyback", limit: 5 })).data as { records: Record<string, string>[] };
  assert.equal(l.records[0]["ราคาซื้อคืน"], "34,000.00");
});

test("ซื้อคืน: โคตายซื้อคืนไม่ได้ · โคที่อยู่กับสมาชิกซื้อคืนได้และคงสถานะเดิม", async () => {
  const [d] = await sql`select cattle_id, cow_tag_no from cattle.cattle where status = 'ตาย' limit 1`;
  assert.match(String((await save("buyback", { ...d, "วันที่ซื้อคืน": "20/12/2569" })).error), /ซื้อคืนไม่ได้/);
  const [m] = await sql`update cattle.cattle set owner_group = 'สมาชิก', farm_name = 'กัลยาณี' where cattle_id = (select cattle_id from cattle.cattle where status = 'ตั้งท้อง' limit 1) returning cattle_id, cow_tag_no`;
  const r = await save("buyback", { ...m, "วันที่ซื้อคืน": "20/12/2569" });
  assert.ok(r.ok, r.error);
  const k = await cow(m.cattle_id);
  assert.deepEqual([k.status, k.owner_group], ["ตั้งท้อง", "สหกรณ์"]);
  assert.equal((await sql`select seller_name from cattle.member_buybacks where buyback_id = ${r.id!}`)[0].seller_name, "กัลยาณี");
});

test("ระยะหยุดยา: ขายไม่ได้ และไม่มีข้อมูลถูกบันทึกค้าง", async () => {
  const [c] = await sql`select cattle_id, cow_tag_no from cattle.cattle where status = 'เข้าขุน' and sex = 'เพศผู้' limit 1`;
  assert.ok((await save("health", { ...c, "วันที่บันทึก": "26/12/2569", "ประเภทการป่วย": "ป่วย", "ชื่อยา / วัคซีน": "ยาทดสอบ", "ระยะหยุดยา (วัน)": 30, "วันที่ให้ยาครั้งสุดท้าย": "26/12/2569" }, VET)).ok);
  const n = async () => (await sql`select (select count(*) from cattle.disposals)::int a, (select count(*) from cattle.activity_logs)::int b`)[0];
  const before = await n();
  const r = await save("sale", { ...c, "ประเภท": "ขายออก", "วันที่ขาย / ตัดจำหน่าย": "27/12/2569" }, ACC);
  assert.match(String(r.error), /ระยะหยุดยา/);
  assert.deepEqual(await n(), before);
  assert.equal((await cow(c.cattle_id)).status, "เข้าขุน");
});

test("ชั่งน้ำหนัก: เทียบครั้งก่อนให้ และอัปเดตน้ำหนักล่าสุด", async () => {
  const c = { cattle_id: "WC-COW-0003", cow_tag_no: "1509" };
  await save("weight", { ...c, "วันที่ชั่ง": "01/12/2569", "น้ำหนัก": 400 }, VET);
  const r = await save("weight", { ...c, "วันที่ชั่ง": "21/12/2569", "น้ำหนัก": 420 }, VET);
  const [w] = await sql`select * from cattle.weights where weight_id = ${r.id!}`;
  assert.deepEqual([Number(w.gain_kg), w.days_since_previous, w.avg_daily_gain_text], [20, 20, "1 กก./วัน"]);
  assert.equal(Number((await cow(c.cattle_id)).latest_weight_kg), 420);
});

test("โปรแกรมเหนี่ยวนำ: สร้าง ยืนยัน และข้ามขั้น", async () => {
  const [c] = await sql`select cattle_id, cow_tag_no from cattle.cattle where status = 'เข้าขุน' and sex = 'เพศเมีย' limit 1`;
  const r = await call("createSync", { protocol: "OVSYNCH", start: "2026-12-26T08:00", cattleIds: [c.cattle_id] }, VET);
  assert.ok(r.ok, r.error);
  const steps = await sql`select * from cattle.sync_program_steps where program_id = ${r.program_id as string} order by step_no`;
  assert.equal(steps.length, r.steps);
  assert.equal(steps[0].scheduled_at.toISOString(), "2026-12-26T01:00:00.000Z"); // 08:00 เวลาไทย
  assert.ok((await call("confirmSync", { stepId: steps[0].step_id, rfid: c.cattle_id }, VET)).ok);
  assert.ok((await call("skipSync", { stepId: steps[1].step_id, reason: "ทดสอบ", whole: true }, VET)).ok);
  const st = await sql`select step_status from cattle.sync_program_steps where program_id = ${r.program_id as string} order by step_no`;
  assert.deepEqual([st[0].step_status, st[1].step_status], ["เสร็จแล้ว", "ข้าม/ยกเลิก"]);
});

test("โมดูลอื่นบันทึกได้: LN2 ตรวจระบบสืบพันธุ์ QC เกษตรกร MOU แต้ม ต้นทุน สายพันธุ์ TMR เบิกน้ำเชื้อ", async () => {
  const [lot] = await sql`select * from cattle.semen_lots where qty_remaining > 5 and expiry_date > now() limit 1`;
  const f = await save("farmer", { "ชื่อ-สกุล": "ทดสอบ", "ชื่อฟาร์ม": "ฟ.", pdpa_agree: "yes" });
  assert.ok(f.ok, f.error);
  const cases: [string, object][] = [
    ["ln2", { "วันที่วัด": "20/12/2569", "ถังไนโตรเจน": "ถัง LN2-1", "ระดับ LN2 (ซม.)": 40 }],
    ["ln2", { "วันที่วัด": "26/12/2569", "ถังไนโตรเจน": "ถัง LN2-1", "ระดับ LN2 (ซม.)": 34 }],
    ["repro_exam", { cattle_id: "WC-COW-0001", cow_tag_no: "1496", "วันที่ตรวจ": "26/12/2569", fit_for_breeding: "ใช่" }],
    ["feed_qc", { "วันที่ตรวจ": "26/12/2569", "วัตถุดิบ": "มันเส้น", "ใช้กับกลุ่มโค": "โคขุน", "ความชื้น (%)": 12 }],
    ["mou", { "วันที่รับซื้อ": "26/12/2569", farmer_id: f.id, "สายพันธุ์ตาม MOU": "แองกัส", "เกรดลูกโค": "A", "น้ำหนักหย่านม (กก.)": 120 }],
    ["points", { "วันที่ทำรายการ": "26/12/2569", farmer_id: f.id, "ประเภทรายการ": "สะสม", "รายการ": "มูลโคแห้ง", "ปริมาณ": 10 }],
    ["cost", { cattle_id: "WC-COW-0003", cow_tag_no: "1509", "วันที่เกิดต้นทุน": "26/12/2569", "ประเภทต้นทุน": "อาหาร", "จำนวนเงิน": "1,000" }],
    ["breed", { "สายพันธุ์": "ทดสอบ", "ใช้งาน": "ใช่" }],
    ["feed_ing", { "ชื่อวัตถุดิบ": "ทดสอบ", "วัตถุแห้ง DM (%)": 90, "โปรตีน CP (%DM)": 10, "ราคาต่อกก. (บาท)": 5 }],
    ["semen_tx", { "วันที่เบิก": "26/12/2569", "ประเภทการเบิก": "เบิกไปถังสนาม", "รหัสล็อตน้ำเชื้อ": lot.lot_code, "จำนวน (หลอด)": 2, "ไปถัง": "ถังสนาม 1" }],
  ];
  const errors: string[] = [];
  for (const [m, r] of cases) { const x = await save(m, r); if (!x.ok) errors.push(`${m}: ${x.error}`); }
  assert.deepEqual(errors, []);
  assert.equal((await sql`select qty_field_tank from cattle.semen_lots where semen_id = ${lot.semen_id}`)[0].qty_field_tank, 2);
  const [t] = await sql`select formula_id from cattle.tmr_formulas limit 1`;
  assert.ok(t);
});

test("บันทึกพร้อมกัน 8 คน รหัสไม่ซ้ำ", async () => {
  const rs = await Promise.all(Array.from({ length: 8 }, (_, i) =>
    save("master", { cow_tag_no: `T${i}`, "ประเภทโค": "โคขุน", "เพศ": "เพศผู้", "สถานะ": "เข้าขุน" }, VET)));
  assert.deepEqual(rs.filter((r) => !r.ok).map((r) => r.error), []);
  assert.equal(new Set(rs.map((r) => r.id)).size, 8);
});

test("กดบันทึกซ้ำเพราะสัญญาณหลุด ได้รายการเดียว", async () => {
  const rec = { cow_tag_no: "DUP", "ประเภทโค": "โคขุน", "เพศ": "เพศผู้", "สถานะ": "เข้าขุน" };
  const [a, b] = await Promise.all([save("master", rec, VET, "uid-1"), save("master", rec, VET, "uid-1")]);
  assert.equal(a.id, b.id);
  assert.equal((await sql`select count(*)::int n from cattle.cattle where cow_tag_no = 'DUP'`)[0].n, 1);
});

test("ข้อมูลผิด: รหัสโคที่ไม่มี และวันที่ผิดรูปแบบ แจ้งเป็นภาษาไทย", async () => {
  assert.match(String((await save("weight", { cattle_id: "WC-COW-9999", cow_tag_no: "x", "วันที่ชั่ง": "01/12/2569", "น้ำหนัก": 1 }, VET)).error), /ไม่มีในทะเบียน/);
  assert.match(String((await save("weight", { cattle_id: "WC-COW-0003", cow_tag_no: "x", "วันที่ชั่ง": "31/02/2569x", "น้ำหนัก": "ห้าร้อย" }, VET)).error), /รูปแบบ/);
});

test("สมาชิกเห็นเฉพาะฟาร์มตัวเอง และเรียกงานผู้ดูแลไม่ได้", async () => {
  const r = await call("list", { module: "master", limit: 9999 }, MEM);
  const recs = (r.data as { records: Record<string, string>[] }).records;
  assert.ok(recs.length > 0 && recs.every((x) => x["ชื่อฟาร์ม/สมาชิก"] === "ประทีป"));
  assert.equal((await call("users", {}, VET)).ok, false);
});

test("ผู้ใช้และค่าตั้งค่า LINE บันทึกได้", async () => {
  assert.ok((await call("saveUser", { email: "new@t.co", name: "ใหม่", role: "vet", password: "abcdef1" })).ok);
  assert.ok((await call("login", { email: "new@t.co", password: "abcdef1" }, "")).ok);
  const gid = "C" + "a".repeat(32);
  assert.ok((await call("saveSettings", { lineTargetId: gid, lineToken: "tok-1234" })).ok);
  assert.equal(((await call("settings")).data as { lineTargetId: string }).lineTargetId, gid);
});

test("งานรายวัน: จัดประเภทโค และส่ง LINE พร้อมบันทึกเมื่อส่งไม่ผ่าน", async () => {
  const { supabaseJob } = await mod;
  await sql`update cattle.births set calving_date = '2026-08-20' where calf_id = 'WC-COW-0654'`; // กฎยึดวันคลอดจากบันทึกการเกิด
  assert.ok((await supabaseJob("vercelDailyReproRun")).ok);
  assert.equal((await cow("WC-COW-0654")).status, "พร้อมขาย");
  const real = globalThis.fetch; const sent: string[] = [];
  globalThis.fetch = (async (u: string) => { sent.push(u); return new Response("bad", { status: 401 }); }) as typeof fetch;
  try {
    const r = await supabaseJob("vercelDailyLineAlerts");
    assert.ok(sent.length > 0);
    assert.equal(r.lineFailed, sent.length);
    assert.equal((await call("testLine")).ok, false);
  } finally { globalThis.fetch = real; }
  assert.ok((await sql`select count(*)::int n from cattle.notification_logs where role = 'LINE-ERROR'`)[0].n > 0);
});
