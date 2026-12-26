// ใช้ฐานข้อมูลในเครื่องเท่านั้น เหมือน supabase-backend.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { parseRequest, bangkokToday } from "../src/lib/requests";

const url = process.env.TEST_DATABASE_URL || "";
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error("TEST_DATABASE_URL ต้องเป็นฐานข้อมูลในเครื่อง (127.0.0.1)");
process.env.CATTLE_DATABASE_URL = url;
process.env.LINE_CHANNEL_ACCESS_TOKEN = "test";

const sql = postgres(url);
const mod = import("../src/server/member-requests");
const tail = randomUUID().slice(0, 8);
const FARM = "ฟาร์มทดสอบ" + tail;
const mem = { email: `m-${tail}@t.co`, name: "สมชาย", role: "member" as const, farm: FARM };
const other = { email: `o-${tail}@t.co`, name: "สมหญิง", role: "member" as const, farm: "" };
const vet = { email: "vet@t.co", name: "หมอ", role: "vet" as const, farm: "" };
const manager = { ...vet, role: "manager" as const };
const MINE = "T-MINE-" + tail, THEIRS = "T-OTHER-" + tail;
const base = (o: object = {}) => ({ clientUid: randomUUID(), kind: "health", cattle_id: MINE, date: bangkokToday(), symptoms: "ซึม", ...o });
const sent: { to: string; messages: { text: string }[] }[] = [];
const realFetch = globalThis.fetch;

before(async () => {
  globalThis.fetch = (async (_u: string, o: { body: string }) => { sent.push(JSON.parse(o.body)); return new Response("{}"); }) as unknown as typeof fetch;
  await sql`insert into cattle.cattle (cattle_id, cow_tag_no, farm_name, sex, status) values (${MINE}, '900', ${FARM}, 'เพศเมีย', 'เข้าขุน'), (${THEIRS}, '901', 'คนอื่น', 'เพศเมีย', 'เข้าขุน')`;
  await sql`insert into cattle.app_settings (key, value) values ('LINE_TARGET_ID', 'Ctest') on conflict (key) do nothing`;
});
after(async () => { globalThis.fetch = realFetch; await (await import("../src/server/supabase-backend")).closeDb(); await sql.end(); });

test("ตรวจแบบฟอร์ม", () => {
  const t = "2026-12-26";
  const p = (o: object) => parseRequest(base({ date: t, ...o }) as Record<string, unknown>, t);
  assert.equal(typeof p({}), "object");
  for (const bad of [{ kind: "sale" }, { kind: "constructor" }, { clientUid: "x" }, { cattle_id: "", cow: " " }, { date: "2026-12-27" }, { date: "2026-02-31" }, { time: "25:00" }, { symptoms: "" }, { kind: "birth" }, { kind: "birth", calfCondition: "อื่น" }])
    assert.equal(typeof p(bad), "string", JSON.stringify(bad));
});

test("แจ้ง → เจ้าหน้าที่รับ → ปิด และไม่แก้ทะเบียนโค", async () => {
  const m = await mod;
  const [b4] = await sql`select * from cattle.cattle where cattle_id = ${MINE}`;
  const body = base({ urgent: true, time: "08:30" });
  const a = await m.createRequest(mem, body);
  assert.ok(a.ok);
  const again = await m.createRequest(mem, body);
  assert.deepEqual(again, a); // กดซ้ำไม่เพิ่มแถว ไม่ส่ง LINE ซ้ำ
  assert.equal(sent.length, 1);
  assert.match(sent[0].messages[0].text, /ด่วน[\s\S]*สมชาย[\s\S]*900/);
  const id = (a as { id: number }).id;
  const l = await m.listRequests(mem);
  assert.deepEqual([l.requests.length, l.requests[0].cow, l.requests[0].time, l.requests[0].status], [1, "900", "08:30", "new"]);
  assert.deepEqual(l.cows.map((c) => c.cattle_id), [MINE]);
  assert.equal((await m.updateRequest(mem, { id, status: "done" })).ok, false);
  assert.equal((await m.updateRequest(manager, { id, status: "accepted" })).ok, false);
  assert.ok((await m.updateRequest(vet, { id, status: "accepted", reply: "จะไปบ่ายนี้" })).ok);
  assert.equal((await m.updateRequest(vet, { id, status: "accepted" })).ok, false); // มีคนรับแล้ว
  assert.ok((await m.updateRequest(vet, { id, status: "done" })).ok);
  const r = (await m.listRequests(mem)).requests[0];
  assert.deepEqual([r.status, r.reply, r.handledBy], ["done", "จะไปบ่ายนี้", "หมอ"]);
  assert.deepEqual((await sql`select * from cattle.cattle where cattle_id = ${MINE}`)[0], b4);
});

test("สมาชิกเห็นเฉพาะของตัวเอง และเลือกโคคนอื่นไม่ได้", async () => {
  const m = await mod;
  assert.equal((await m.createRequest(mem, base({ cattle_id: THEIRS }))).ok, false);
  assert.equal((await m.createRequest(other, base())).ok, false);
  assert.ok((await m.createRequest(other, base({ cattle_id: "", cow: "ไม่มีเบอร์ สีแดง" }))).ok); // โคไม่อยู่ในทะเบียน
  const l = await m.listRequests(other);
  assert.deepEqual([l.requests.length, l.cows.length], [1, 0]);
  assert.ok((await m.listRequests(vet)).requests.length >= 2);
  assert.equal((await m.createRequest(vet, base())).ok, false);
});

test("จำกัด 20 เรื่องต่อวัน", async () => {
  const m = await mod;
  const rs = await Promise.all(Array.from({ length: 25 }, () => m.createRequest(mem, base())));
  assert.equal(rs.filter((r) => r.ok).length, 19); // ใช้ไปแล้ว 1
});
