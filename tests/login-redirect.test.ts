import test from "node:test";
import assert from "node:assert/strict";
import { nextAfterLogin } from "../src/lib/nav";

test("สมาชิกที่มาจากลิงก์หน้าเจ้าหน้าที่ ไปหน้าแรกแทน", () => {
  assert.equal(nextAfterLogin("/admin", "member"), "/");
  assert.equal(nextAfterLogin("/m/health?new=1", "member"), "/");
  assert.equal(nextAfterLogin("/hub/repro", "member"), "/");
});
test("ไปหน้าเดิมที่ตั้งใจเปิดถ้ามีสิทธิ์", () => {
  assert.equal(nextAfterLogin("/admin", "admin"), "/admin");
  assert.equal(nextAfterLogin("/cattle/WC-COW-0001", "member"), "/cattle/WC-COW-0001");
  assert.equal(nextAfterLogin("/m/health?new=1", "vet"), "/m/health?new=1");
  assert.equal(nextAfterLogin("/reports", "member"), "/reports");
  assert.equal(nextAfterLogin("/hub/cattle", "member"), "/hub/cattle");
});
test("ไม่พาออกนอกเว็บ และไม่วนกลับหน้า login", () => {
  for (const p of [null, "", "https://evil.com", "//evil.com", "/\\evil.com", "/\t/evil.com", "/login", "/login?next=/login"])
    assert.equal(nextAfterLogin(p, "admin"), "/");
});
