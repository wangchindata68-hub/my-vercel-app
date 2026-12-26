// ใช้ฐานข้อมูลในเครื่องเท่านั้น เหมือน supabase-backend.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { parseBatch, prevMonth, splitEven, toSatang } from "../src/lib/costs";

const url = process.env.TEST_DATABASE_URL || "";
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error("TEST_DATABASE_URL ต้องเป็นฐานข้อมูลในเครื่อง (127.0.0.1)");
process.env.CATTLE_DATABASE_URL = url;
const sql = postgres(url);
const mod = import("../src/server/monthly-costs");
const acc = { email: "acc@t.co", name: "บัญชี", role: "accountant" as const };
const vet = { ...acc, role: "vet" as const };
// เดือนสุ่มในอดีตไกล ไม่ชนกับข้อมูลทดสอบอื่น
const Y = 2030 + Math.floor(Math.random() * 60);
const [M, NEXT] = [`${Y}-12`, `${Y + 1}-01-01`];
const t = randomUUID().slice(0, 6);
const id = (n: number) => `MC-${t}-${n}`;
const batch = (o: object = {}) => ({ clientUid: randomUUID(), month: M, type: "โคขุน", items: [{ name: "ค่าอาหาร", amount: "100.00" }], cattleIds: [id(1), id(2), id(3)], ...o });

before(async () => {
  for (const [n, type, status] of [[1, "โคขุน", "เข้าขุน"], [2, "โคขุน", "เข้าขุน"], [3, "โคขุน", "เข้าขุน"], [4, "แม่พันธุ์", "ตั้งท้อง"], [5, "โคขุน", "ขายออก"]] as const)
    await sql`insert into cattle.cattle (cattle_id, cow_tag_no, cattle_type, status, farm_name, location) values (${id(n)}, ${"T" + n}, ${type}, ${status}, 'ศูนย์ก', 'ศูนย์ก')`;
});
after(async () => { await (await import("../src/server/supabase-backend")).closeDb(); await sql.end(); });

test("การหารและตรวจตัวเลข", () => {
  assert.deepEqual(splitEven(10000, 3), [3334, 3333, 3333]);
  for (const [a, n] of [[111969671, 252], [9929016, 29], [1, 5]]) assert.equal(splitEven(a, n).reduce((x, y) => x + y, 0), a);
  assert.equal(toSatang("1,129,696.71"), 112969671);
  for (const b of ["", "0", "-5", "1.234", "abc", "1e5"]) assert.equal(toSatang(b), null, b);
  assert.equal(prevMonth("2027-01"), "2026-12");
  for (const b of [{ month: "2026-13" }, { type: "วัว" }, { items: [] }, { items: [{ name: "", amount: "5" }] }, { cattleIds: [] }, { clientUid: "x" }]) assert.equal(typeof parseBatch(batch(b)), "string");
});

test("เก็บประเภทโคสิ้นเดือนครั้งเดียว ไม่เก็บโคที่ออกแล้ว และไม่เก็บกลางเดือน", async () => {
  const m = await mod;
  assert.equal(await m.snapshotMonthEnd(`${Y + 1}-01-06`), 0);
  assert.equal((await m.createBatch(acc, batch())).ok, false); // ยังไม่ปิดเดือน
  assert.ok((await m.snapshotMonthEnd(NEXT)) >= 4);
  await sql`update cattle.cattle set cattle_type = 'แม่พันธุ์' where cattle_id = ${id(3)}`; // เปลี่ยนประเภทหลังสิ้นเดือน
  assert.equal(await m.snapshotMonthEnd(NEXT), 0);
  const d = await m.getCostMonth(acc, M);
  assert.equal(d.closed, true);
  assert.equal(d.herd.find((h) => h.cattle_id === id(3))!.type, "โคขุน"); // ยังยึดตามสิ้นเดือน
  assert.equal(d.herd.some((h) => h.cattle_id === id(5)), false);
});

test("บันทึก กดซ้ำ ยกเลิก และสิทธิ์", async () => {
  const m = await mod;
  assert.equal((await m.createBatch(vet, batch())).ok, false);
  assert.equal((await m.createBatch(acc, batch({ cattleIds: [id(1), id(4)] }))).ok, false); // ต่างประเภท
  const [before] = await sql`select * from cattle.cattle where cattle_id = ${id(1)}`;
  const b = batch();
  const r = await m.createBatch(acc, b);
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(await m.createBatch(acc, b), r);
  const mine = async () => (await m.getCostShares(M)).rows.filter((x) => x.cattle_id.startsWith("MC-" + t));
  assert.deepEqual((await mine()).map((x) => x.amount), [33.34, 33.33, 33.33]);
  assert.deepEqual((await sql`select * from cattle.cattle where cattle_id = ${id(1)}`)[0], before); // ไม่แตะทะเบียนโค
  const bid = (r as { id: number }).id;
  await assert.rejects(sql`update cattle.cost_batches set total = 1 where batch_id = ${bid}`); // แก้ยอดย้อนหลังไม่ได้
  assert.equal((await m.voidBatch(acc, { id: bid, reason: "" })).ok, false);
  assert.ok((await m.voidBatch(acc, { id: bid, reason: "ยอดผิด" })).ok);
  assert.equal((await m.voidBatch(acc, { id: bid, reason: "ซ้ำ" })).ok, false);
  assert.equal((await mine()).length, 0);
});
