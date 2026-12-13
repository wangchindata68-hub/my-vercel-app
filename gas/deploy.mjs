// ส่งโค้ดในโฟลเดอร์ gas/ ขึ้นโปรเจกต์ Apps Script "WC_Beef_Vercel_API" แล้วอัปเดต deployment เดิม
// ใช้: npm run gas:deploy -- "ข้อความบอกว่าแก้อะไร"   (ข้อความไม่ใส่ก็ได้)
// URL /exec ไม่เปลี่ยน — Deployment ID อ่านจาก GAS_API_URL ใน .env.local (ไม่เก็บใน repo)
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const gasDir = dirname(fileURLToPath(import.meta.url));
const root = join(gasDir, "..");
const fail = (msg) => {
  console.error("\n❌ " + msg + "\n");
  process.exit(1);
};

// 1) กันลบ Code.gs บน Apps Script: clasp push จะแทนที่ทุกไฟล์ในโปรเจกต์ด้วยไฟล์ในโฟลเดอร์นี้
if (["Code.js", "Core.js", "Bridge.js"].some((f) => existsSync(join(gasDir, f))))
  fail("พบไฟล์ .js ในโฟลเดอร์ gas/ (clasp ดึงมาเป็น .js) — เปลี่ยนชื่อเป็น .gs ให้ตรงกับไฟล์เดิมก่อน แล้วลบ .js ทิ้ง");
const codePath = join(gasDir, "Code.gs");
if (!existsSync(codePath)) fail("ไม่พบ gas/Code.gs — รัน  npm run gas:pull  ครั้งแรกก่อน (ดึง Code.gs ที่มี API_KEY ลงเครื่อง)");
const code = readFileSync(codePath, "utf8");
if (!/function\s+doPost\s*\(/.test(code)) fail("gas/Code.gs ไม่มี doPost — ไฟล์ไม่ครบ ไม่ส่งขึ้นเพื่อกันเว็บพัง");
if (!code.includes("handleCore_(body)")) fail('gas/Code.gs ยังไม่มีบรรทัด  if (body.action === "core") return jsonResponse_(handleCore_(body));');
if (!existsSync(join(gasDir, "appsscript.json"))) fail("ไม่พบ gas/appsscript.json — รัน  npm run gas:pull  ก่อน");

// 2) Deployment ID จาก GAS_API_URL (https://script.google.com/macros/s/<ID>/exec)
let url = process.env.GAS_API_URL || "";
const envPath = join(root, ".env.local");
if (!url && existsSync(envPath)) {
  const m = readFileSync(envPath, "utf8").match(/^\s*GAS_API_URL\s*=\s*["']?([^"'\r\n]+)/m);
  if (m) url = m[1].trim();
}
const id = (url.match(/\/macros\/s\/([^/]+)\/exec/) || [])[1];
if (!id) fail("อ่าน Deployment ID ไม่ได้ — ตรวจว่า .env.local มี GAS_API_URL=https://script.google.com/macros/s/.../exec");

const desc = (process.argv.slice(2).join(" ") || "update " + new Date().toISOString().slice(0, 16)).replace(/"/g, "'");
const run = (cmd) => {
  console.log("\n> " + cmd.replace(id, id.slice(0, 10) + "…"));
  execSync(cmd, { cwd: gasDir, stdio: "inherit" });
};

run("clasp push -f");
run(`clasp deploy -i ${id} -d "${desc}"`);
console.log("\n✅ Deploy เสร็จ — URL /exec เดิม ใช้โค้ดใหม่แล้ว\n");
