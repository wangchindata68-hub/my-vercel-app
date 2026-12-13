"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { core } from "@/lib/core-client";
import { Banner, Card, Empty, Field, Loading, PageHeader, Tabs, btnGhost, btnPrimary, inputCls } from "../components/ui";

interface User {
  email: string;
  name: string;
  role: string;
  rawRole: string;
  status: string;
  farm: string;
  hashed: boolean;
}

interface Settings {
  lineTargetId: string;
  lineOfficerIds: string;
  tokenSet: boolean;
  tokenHint: string;
  triggers: string[];
}

type Tab = "users" | "line" | "triggers" | "data";

const ROLES = [
  { key: "admin", label: "ผู้ดูแลระบบ" },
  { key: "vet", label: "สัตวบาล / เจ้าหน้าที่" },
  { key: "manager", label: "ผู้จัดการ (ดูอย่างเดียว)" },
  { key: "accountant", label: "ฝ่ายบัญชี" },
  { key: "member", label: "เกษตรกรสมาชิก" },
];
const roleLabel = (k: string) => ROLES.find((r) => r.key === k)?.label || k;
const BLANK = { email: "", name: "", role: "vet", farm: "", password: "", active: true };

export default function AdminPage() {
  const [tab, setTab] = useState<Tab>("users");
  const [users, setUsers] = useState<User[] | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<typeof BLANK | null>(null);
  const [isNew, setIsNew] = useState(true);
  const [line, setLine] = useState({ lineTargetId: "", lineOfficerIds: "", lineToken: "" });

  const load = useCallback(async () => {
    setError("");
    try {
      const [u, s] = await Promise.all([core<User[]>("users"), core<Settings>("settings")]);
      setUsers(u);
      setSettings(s);
      setLine({ lineTargetId: s.lineTargetId || "", lineOfficerIds: s.lineOfficerIds || "", lineToken: "" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: string, args: Record<string, unknown>, ok: string) {
    setBusy(true);
    setMsg("");
    try {
      await core(fn, args);
      setMsg(ok);
      await load();
      return true;
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "ทำรายการไม่สำเร็จ");
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (error)
    return (
      <div className="space-y-4">
        <PageHeader title="ผู้ดูแลระบบ" />
        <Banner kind="error">{error}</Banner>
      </div>
    );
  if (!users || !settings) return <Loading />;

  const hasTrig = (h: string) => settings.triggers.includes(h);

  return (
    <div className="space-y-4">
      <PageHeader title="⚙️ ผู้ดูแลระบบ" subtitle="ผู้ใช้งาน · แจ้งเตือน LINE · งานอัตโนมัติรายวัน · ข้อมูลตั้งค่า" />
      <Tabs<Tab>
        value={tab}
        onChange={(k) => {
          setTab(k);
          setMsg("");
        }}
        tabs={[
          { key: "users", label: `ผู้ใช้งาน (${users.length})` },
          { key: "line", label: "LINE" },
          { key: "triggers", label: "งานอัตโนมัติ" },
          { key: "data", label: "ข้อมูลตั้งค่า" },
        ]}
      />
      {msg && <Banner kind={/สำเร็จ|แล้ว/.test(msg) ? "ok" : "warn"}>{msg}</Banner>}

      {tab === "users" && (
        <>
          {form ? (
            <Card title={isNew ? "เพิ่มผู้ใช้งาน" : `แก้ไข ${form.email}`}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="อีเมล *">
                  <input className={inputCls} type="email" value={form.email} disabled={!isNew} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </Field>
                <Field label="ชื่อ">
                  <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </Field>
                <Field label="บทบาท *">
                  <select className={inputCls} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                    {ROLES.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={`ชื่อฟาร์ม${form.role === "member" ? " *" : ""}`} hint="สมาชิกจะเห็นเฉพาะโคที่ ‘ชื่อฟาร์ม/สมาชิก’ ตรงกับช่องนี้">
                  <input className={inputCls} value={form.farm} onChange={(e) => setForm({ ...form, farm: e.target.value })} />
                </Field>
                <Field label={isNew ? "รหัสผ่าน * (อย่างน้อย 6 ตัว)" : "ตั้งรหัสผ่านใหม่ (เว้นว่าง = ไม่เปลี่ยน)"} hint="ผู้ใช้ควรเปลี่ยนเองหลังเข้าใช้ครั้งแรก — ระบบเก็บเป็นแฮช">
                  <input className={inputCls} type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                </Field>
                <Field label="สถานะ">
                  <select className={inputCls} value={form.active ? "1" : "0"} onChange={(e) => setForm({ ...form, active: e.target.value === "1" })}>
                    <option value="1">ใช้งาน (Active)</option>
                    <option value="0">ระงับ (Inactive)</option>
                  </select>
                </Field>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={busy}
                  onClick={async () => {
                    if (await run("saveUser", form, isNew ? "เพิ่มผู้ใช้สำเร็จ" : "บันทึกผู้ใช้สำเร็จ")) setForm(null);
                  }}
                >
                  {busy ? "กำลังบันทึก..." : "บันทึก"}
                </button>
                <button type="button" className={btnGhost} onClick={() => setForm(null)}>
                  ยกเลิก
                </button>
              </div>
            </Card>
          ) : (
            <button
              type="button"
              className={btnPrimary}
              onClick={() => {
                setForm({ ...BLANK });
                setIsNew(true);
              }}
            >
              + เพิ่มผู้ใช้งาน
            </button>
          )}
          <Card>
            {users.length === 0 ? (
              <Empty>ยังไม่มีผู้ใช้</Empty>
            ) : (
              <ul className="divide-y divide-slate-100">
                {users.map((u) => {
                  const active = String(u.status).trim().toLowerCase() === "active";
                  return (
                    <li key={u.email} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">
                          {u.name || "-"} <span className="text-xs text-slate-400">{u.email}</span>
                        </p>
                        <p className="text-xs text-slate-500">
                          {roleLabel(u.role)}
                          {u.rawRole && u.rawRole !== u.role ? ` (${u.rawRole})` : ""}
                          {u.farm ? ` · ${u.farm}` : ""} ·{" "}
                          <span className={active ? "text-emerald-700" : "text-red-600"}>{active ? "ใช้งาน" : u.status || "ไม่ระบุสถานะ"}</span>
                          {!u.hashed && <span className="text-amber-600"> · รหัสยังไม่เข้ารหัส (จะเข้ารหัสเมื่อเข้าระบบครั้งถัดไป)</span>}
                        </p>
                      </div>
                      <button
                        type="button"
                        className={btnGhost}
                        onClick={() => {
                          setForm({ email: u.email, name: u.name, role: u.role, farm: u.farm, password: "", active });
                          setIsNew(false);
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      >
                        แก้ไข
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </>
      )}

      {tab === "line" && (
        <Card title="แจ้งเตือน LINE (Messaging API)">
          <Banner kind="info">
            Token: {settings.tokenSet ? `ตั้งค่าแล้ว (${settings.tokenHint})` : "ยังไม่ได้ตั้งค่า"} — ค่าเหล่านี้เก็บใน Script Properties ของโปรเจกต์ API
            (คนละที่กับแอป Apps Script เดิม จึงต้องกรอกครั้งแรกที่นี่)
          </Banner>
          <div className="grid grid-cols-1 gap-3">
            <Field label="LINE Group ID (ขึ้นต้นด้วย C หรือ U)">
              <input className={inputCls} value={line.lineTargetId} onChange={(e) => setLine({ ...line, lineTargetId: e.target.value })} />
            </Field>
            <Field label="LINE User ID เจ้าหน้าที่ (บรรทัดละ 1 คน) — รับแจ้งงานเลยกำหนด">
              <textarea className={inputCls} rows={3} value={line.lineOfficerIds} onChange={(e) => setLine({ ...line, lineOfficerIds: e.target.value })} />
            </Field>
            <Field label="Channel Access Token ใหม่" hint="เว้นว่าง = ใช้ค่าเดิม">
              <input className={inputCls} type="password" autoComplete="off" value={line.lineToken} onChange={(e) => setLine({ ...line, lineToken: e.target.value })} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => run("saveSettings", line, "บันทึกการตั้งค่า LINE สำเร็จ")}>
              บันทึก
            </button>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => run("testLine", {}, "ส่งข้อความทดสอบแล้ว — ตรวจในกลุ่ม LINE")}>
              ทดสอบส่ง
            </button>
          </div>
        </Card>
      )}

      {tab === "triggers" && (
        <Card title="งานอัตโนมัติรายวัน (เวลาไทย)">
          <ul className="text-sm space-y-2">
            <li>
              {hasTrig("vercelDailyReproRun") ? "✅" : "⬜"} 05:00 — จัดประเภทโค (โคขุน ↔ แม่พันธุ์, ลูกโค 4 เดือน → พร้อมขาย) + จัดกลุ่ม A/B/C
            </li>
            <li>{hasTrig("vercelDailyLineAlerts") ? "✅" : "⬜"} 07:00 — ส่งสรุปงานประจำวันเข้า LINE</li>
          </ul>
          <Banner kind="warn">
            ถ้าแอป Apps Script เดิมยังตั้งเวลาไว้ ให้ลบตัวตั้งเวลาในโปรเจกต์เดิมก่อน (หน้า Triggers ⏰) ไม่เช่นนั้น LINE จะส่งซ้ำวันละ 2 ครั้ง
          </Banner>
          <button
            type="button"
            className={btnPrimary}
            disabled={busy}
            onClick={() => run("installTriggers", {}, "ตั้งเวลางานอัตโนมัติแล้ว")}
          >
            {hasTrig("vercelDailyReproRun") && hasTrig("vercelDailyLineAlerts") ? "ตั้งเวลาใหม่" : "เปิดงานอัตโนมัติ"}
          </button>
        </Card>
      )}

      {tab === "data" && (
        <Card title="ข้อมูลตั้งค่า">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {[
              { href: "/m/breed", label: "🧬 สายพันธุ์" },
              { href: "/m/farmer", label: "👨‍🌾 ทะเบียนเกษตรกร (PDPA)" },
              { href: "/m/feed_ing", label: "🌽 วัตถุดิบอาหาร" },
            ].map((l) => (
              <Link key={l.href} href={l.href} className="p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-sm">
                {l.label}
              </Link>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
