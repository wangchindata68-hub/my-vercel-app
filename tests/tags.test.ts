import test from "node:test";
import assert from "node:assert/strict";
import { tagInUse } from "../src/lib/tags";

const recs = [
  { cattle_id: "A", cow_tag_no: "69062", "สถานะ": "0-4 เดือน" },
  { cattle_id: "B", cow_tag_no: "1498", "สถานะ": "ขายออก" },
  { cattle_id: "C", cow_tag_no: " 69062 ", "สถานะ": "เข้าขุน" },
];
const ids = (tag: string, own?: string) => tagInUse(recs, tag, own).map((r) => r.cattle_id);

test("เตือนเบอร์หูซ้ำเฉพาะโคที่ยังอยู่ในฝูง และไม่นับตัวเอง", () => {
  assert.deepEqual(ids("69062"), ["A", "C"]);
  assert.deepEqual(ids("69062", "A"), ["C"]);
  assert.deepEqual(ids("1498"), []);
  assert.deepEqual(ids("6906"), []);
  assert.deepEqual(ids(""), []);
});
