"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { core } from "@/lib/core-client";
import { Banner, Card, Empty, Loading, PageHeader, Stat, Tabs, btnGhost } from "../components/ui";

interface Dash {
  overview: {
    total: number;
    readyToSell: number;
    sold: number;
    cow: { total: number; pregnant: number; waiting: number; empty: number; nursing: number; readyToBreed?: number };
    fat: { total: number };
    calf: { total: number; age0to4: number; readyToSell: number };
    memberStats: { total: number };
    /** โคสหกรณ์ที่จ้างสมาชิกเลี้ยง (รวมอยู่ใน total แล้ว) */
    hired?: { total: number; byFarm: { farm: string; n: number }[] };
  };
  aiStats: { rate: number; totalTested: number; pregnant: number; failed: number; waiting: number; fyLabel: string };
  alerts: { type: string; date: string; detail: string; kind?: string }[];
}
interface Cycle {
  label: string;
  eligible: number;
  submitted: number;
  services: number;
  pregnant: number;
  failed: number;
  waiting: number;
  sr: number | null;
  cr: number | null;
  pr: number | null;
}
interface Agg {
  key: string;
  n: number;
  P: number;
  F: number;
  cr: number | null;
}
interface CowRow {
  cattle_id: string;
  cow_tag_no: string;
  status: string;
  group: "A" | "B" | "C";
  reasons: string[];
  failed: number;
  daysOpen: number | null;
  pregnant: boolean;
}
interface Repro {
  generatedAt: string;
  summary: { window: string; eligible: number; submitted: number; pregnant: number; failed: number; waiting: number; sr: number | null; cr: number | null; pr: number | null; target: number };
  cycles: Cycle[];
  groups: { A: number; B: number; C: number };
  cows: CowRow[];
  attribution: { overallCr: number | null; n: number; byBull: Agg[]; byTech: Agg[]; byThaw: Agg[]; bySync: Agg[] };
  insights: { level: "good" | "warn" | "bad"; text: string }[];
}

type Tab = "overview" | "cycles" | "herd" | "factors";

export default function DashboardPage() {
  const [dash, setDash] = useState<Dash | null>(null);
  const [repro, setRepro] = useState<Repro | null>(null);
  const [role, setRole] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const [d, r, me] = await Promise.all([core<Dash>("dashboard"), core<Repro>("repro"), fetch("/api/auth/me").then((x) => x.json())]);
      setDash(d);
      setRepro(r);
      setRole(me?.user?.role || "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const applyGrouping = async () => {
    if (!window.confirm("บันทึกผลคัดกรอง A/B/C ลงคอลัมน์ “กลุ่มคัดกรอง” ในทะเบียนโค?")) return;
    setBusy(true);
    try {
      await core("applyGrouping");
      setMsg("บันทึกผลคัดกรองลงทะเบียนโคแล้ว");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="ภาพรวมการดำเนินงาน" subtitle={repro ? `ข้อมูล ณ ${repro.generatedAt}` : undefined}>
        <Link href="/reports" className={btnGhost}>
          🖨️ พิมพ์ / ส่งออกรายงาน
        </Link>
        <button type="button" className={btnGhost} onClick={() => { setLoading(true); load(); }}>
          รีเฟรช
        </button>
      </PageHeader>
      {loading ? (
        <Loading text="กำลังคำนวณสถิติ..." />
      ) : error || !dash || !repro ? (
        <Banner kind="error">{error || "โหลดข้อมูลไม่สำเร็จ"}</Banner>
      ) : (
        <>
          <FiscalCard dash={dash} target={repro.summary.target} />
          <Tabs<Tab>
            tabs={[
              { key: "overview", label: "📊 ภาพรวมฝูง" },
              { key: "cycles", label: "🔁 ผลผสมรายรอบ" },
              { key: "herd", label: `🏷️ คัดกรอง A/B/C` },
              { key: "factors", label: "🔍 ปัจจัยผสมติด" },
            ]}
            value={tab}
            onChange={setTab}
          />
          {msg && <Banner kind="info">{msg}</Banner>}
          {tab === "overview" && <Overview dash={dash} repro={repro} />}
          {tab === "cycles" && <Cycles repro={repro} />}
          {tab === "herd" && <Herd repro={repro} canApply={role === "admin"} busy={busy} onApply={applyGrouping} />}
          {tab === "factors" && <Factors repro={repro} />}
        </>
      )}
    </div>
  );
}

function pctTone(v: number | null, target: number): "emerald" | "amber" | "red" | "slate" {
  if (v === null) return "slate";
  if (v >= target) return "emerald";
  if (v >= target - 15) return "amber";
  return "red";
}

function FiscalCard({ dash, target }: { dash: Dash; target: number }) {
  const a = dash.aiStats;
  const rate = a.totalTested ? a.rate : null;
  const tone = pctTone(rate, target);
  const bar = { emerald: "bg-emerald-500", amber: "bg-amber-500", red: "bg-red-500", slate: "bg-slate-300" }[tone];
  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-xs text-slate-500">อัตราผสมติด {a.fyLabel}</p>
          <p className={`text-4xl font-bold ${tone === "emerald" ? "text-emerald-700" : tone === "amber" ? "text-amber-600" : tone === "red" ? "text-red-600" : "text-slate-400"}`}>
            {rate === null ? "-" : `${rate}%`}
          </p>
        </div>
        <p className="text-xs text-slate-600 text-right">
          ติดท้อง {a.pregnant} · ไม่ติด {a.failed} · รอตรวจ {a.waiting}
          <br />
          เป้าหมาย {target}%
        </p>
      </div>
      <div className="relative h-3 bg-slate-100 rounded-full overflow-hidden">
        <div className={`h-full ${bar}`} style={{ width: `${Math.min(100, rate || 0)}%` }} />
        <div className="absolute top-0 h-full w-0.5 bg-slate-800" style={{ left: `${target}%` }} title={`เป้าหมาย ${target}%`} />
      </div>
      <p className="text-[11px] text-slate-500">นับจากการผสมที่ “วันที่ผสมเทียม” อยู่ในปีบัญชีนี้และทราบผลแล้ว — ใช้ประเมินผลงานสัตวบาล</p>
    </Card>
  );
}

function Overview({ dash, repro }: { dash: Dash; repro: Repro }) {
  const o = dash.overview;
  const s = repro.summary;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="โคของสหกรณ์" value={o.total} sub={`ให้สมาชิกเลี้ยง ${o.hired?.total ?? "-"} ตัว${o.memberStats.total ? ` · โคของสมาชิกเอง ${o.memberStats.total} ตัว (ไม่รวม)` : ""}`} />
        <Stat
          label="แม่พันธุ์"
          value={o.cow.total}
          sub={`ตั้งท้อง ${o.cow.pregnant} · เลี้ยงลูก ${o.cow.nursing}${o.cow.readyToBreed !== undefined ? ` (พร้อมผสม ${o.cow.readyToBreed})` : ""}`}
          tone="emerald"
        />
        <Stat label="โคขุน" value={o.fat.total} sub={`พร้อมขาย ${o.readyToSell}`} />
        <Stat label="ลูกโค" value={o.calf.total} sub={`0–4 เดือน ${o.calf.age0to4} · พร้อมขาย ${o.calf.readyToSell}`} />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="อัตราการได้ผสม (3 รอบล่าสุด)" value={s.sr === null ? "-" : `${s.sr}%`} sub={`โคพร้อมผสม ได้ผสมแล้ว ${s.submitted} จาก ${s.eligible} (นับรวมทุกรอบ)`} tone={s.sr !== null && s.sr < 60 ? "amber" : "blue"} />
        <Stat label="ผสมแล้วติดท้อง (3 รอบล่าสุด)" value={s.cr === null ? "-" : `${s.cr}%`} sub={`ติด ${s.pregnant} · ไม่ติด ${s.failed} · รอผล ${s.waiting}${s.pregnant + s.failed > 0 && s.pregnant + s.failed < 10 ? " — รู้ผลน้อย ยังสรุปไม่ได้" : ""}`} tone={pctTone(s.cr, s.target)} />
        <Stat label="อัตราการตั้งท้องต่อรอบ" value={s.pr === null ? "-" : `${s.pr}%`} sub={s.pr === null ? s.window : `โคพร้อมผสม 100 ตัว ท้องราว ${Math.round(s.pr)} ตัวต่อรอบ 21 วัน`} />
        <Stat label="กลุ่มคัดกรอง" value={`${repro.groups.A}/${repro.groups.B}/${repro.groups.C}`} sub="A ปกติ / B เฝ้าดู / C พิจารณาคัดออก" tone={repro.groups.C ? "red" : "slate"} />
      </div>
      <details className="bg-white rounded-2xl border border-slate-200 px-4 py-3 text-sm text-slate-700">
        <summary className="cursor-pointer font-medium text-slate-800">ตัวเลขผสมพันธุ์เหล่านี้หมายถึงอะไร</summary>
        <ul className="mt-2 space-y-1.5 list-disc pl-5">
          <li><b>อัตราการได้ผสม</b> (Submission Rate): โคที่พร้อมผสม ได้ผสมจริงกี่ % ในแต่ละรอบ 21 วัน โคที่ยังไม่ได้ผสมจะถูกนับซ้ำทุกรอบ</li>
          <li><b>ผสมแล้วติดท้อง</b> (Conception Rate): นับเฉพาะครั้งที่รู้ผลตรวจท้องแล้ว เป้าหมาย {s.target}%</li>
          <li><b>อัตราการตั้งท้องต่อรอบ</b> (Pregnancy Rate): สองค่าแรกคูณกัน</li>
          <li><b>กลุ่มคัดกรอง</b>: ดูจากจำนวนครั้งที่ผสมไม่ติด วันท้องว่าง คะแนนร่างกาย (BCS) ผลตรวจ และต้นทุน ดูรายตัวได้ที่แท็บ “คัดกรอง A/B/C”</li>
        </ul>
        <p className="mt-2 text-xs text-slate-500">ช่วงข้อมูล {s.window}</p>
      </details>
      {o.hired && o.hired.total > 0 && (
        <Card title={`🤝 โคที่ให้สมาชิกเลี้ยง ${o.hired.total} ตัว (${o.hired.byFarm.length} ราย)`}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {o.hired.byFarm.map((f) => (
              <div key={f.farm} className="flex items-center justify-between gap-2 bg-slate-50 rounded-xl px-3 py-2 text-sm">
                <span className="text-slate-700 truncate">{f.farm}</span>
                <span className="font-bold text-slate-900 whitespace-nowrap">{f.n} ตัว</span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">โคของสหกรณ์ที่จ้างเลี้ยง (สถานที่เลี้ยง = ฟาร์มสมาชิก) นับรวมอยู่ในโคของสหกรณ์แล้ว</p>
        </Card>
      )}
      <Card title={`งานที่ต้องติดตาม (${dash.alerts.length})`}>
        {dash.alerts.length === 0 ? (
          <Empty>ไม่มีงานค้าง</Empty>
        ) : (
          <div className="space-y-1.5 max-h-80 overflow-auto">
            {dash.alerts.slice(0, 60).map((a, i) => (
              <p key={i} className="text-sm border-b border-slate-100 pb-1.5">
                <span className="text-xs bg-slate-100 px-2 py-0.5 rounded-full mr-2">{a.type}</span>
                {a.detail} <span className="text-xs text-slate-500">· {a.date}</span>
              </p>
            ))}
          </div>
        )}
      </Card>
      {repro.insights.length > 0 && (
        <Card title="ข้อสังเกตจากระบบ">
          <div className="space-y-2">
            {repro.insights.map((x, i) => (
              <Banner key={i} kind={x.level === "good" ? "ok" : x.level === "bad" ? "error" : "warn"}>
                {x.text}
              </Banner>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function Cycles({ repro }: { repro: Repro }) {
  const target = repro.summary.target;
  return (
    <Card title="รอบ 21 วัน ย้อนหลัง 6 รอบ">
      <div className="space-y-3">
        {repro.cycles.map((c) => (
          <div key={c.label} className="text-sm">
            <div className="flex justify-between text-xs text-slate-600 mb-1">
              <span className="font-medium text-slate-800">{c.label}</span>
              <span>
                พร้อมผสม {c.eligible} · ผสม {c.submitted} ตัว ({c.services} ครั้ง) · ติด {c.pregnant} / ไม่ติด {c.failed} / รอ {c.waiting}
              </span>
            </div>
            <Bar label="ได้ผสม" value={c.sr} color="bg-blue-500" />
            <Bar label="ติดท้อง" value={c.cr} color={c.cr !== null && c.cr >= target ? "bg-emerald-500" : "bg-amber-500"} target={target} />
            <Bar label="ตั้งท้อง" value={c.pr} color="bg-violet-500" />
          </div>
        ))}
      </div>
      <p className="text-[11px] text-slate-500">
        ได้ผสม = แม่โคที่ได้ผสมในรอบ ÷ แม่โคพร้อมผสม · ติดท้อง = ครั้งที่ติด ÷ ครั้งที่ทราบผล · ตั้งท้อง = ได้ผสม × ติดท้อง · เส้นดำ = เป้าหมาย {target}%
      </p>
    </Card>
  );
}

function Bar({ label, value, color, target }: { label: string; value: number | null; color: string; target?: number }) {
  return (
    <div className="flex items-center gap-2 mb-0.5">
      <span className="w-12 text-[11px] text-slate-500">{label}</span>
      <div className="relative flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
        <div className={`h-full ${color}`} style={{ width: `${Math.min(100, value || 0)}%` }} />
        {target !== undefined && <div className="absolute top-0 h-full w-0.5 bg-slate-800" style={{ left: `${target}%` }} />}
      </div>
      <span className="w-12 text-right text-xs">{value === null ? "-" : `${value}%`}</span>
    </div>
  );
}

function Herd({ repro, canApply, busy, onApply }: { repro: Repro; canApply: boolean; busy: boolean; onApply: () => void }) {
  const [g, setG] = useState<"C" | "B" | "A">("C");
  const rows = repro.cows.filter((c) => c.group === g);
  return (
    <Card
      title={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>คัดกรองแม่พันธุ์</span>
          {canApply && (
            <button type="button" disabled={busy} className={btnGhost} onClick={onApply}>
              {busy ? "กำลังบันทึก..." : "บันทึกกลุ่มลงทะเบียนโค"}
            </button>
          )}
        </div>
      }
    >
      <div className="flex gap-2">
        {(["C", "B", "A"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setG(k)}
            className={`px-3 py-2 rounded-lg border text-sm ${
              g === k ? (k === "C" ? "bg-red-50 border-red-400 text-red-700" : k === "B" ? "bg-amber-50 border-amber-400 text-amber-800" : "bg-emerald-50 border-emerald-400 text-emerald-800") + " font-semibold" : "border-slate-300 bg-white"
            }`}
          >
            กลุ่ม {k} ({repro.groups[k]})
          </button>
        ))}
      </div>
      <p className="text-[11px] text-slate-500">C = ควรพิจารณาคัดออก · B = เฝ้าระวัง · A = ปกติ</p>
      {rows.length === 0 ? (
        <Empty>ไม่มีโคในกลุ่มนี้</Empty>
      ) : (
        <div className="space-y-1.5 max-h-[28rem] overflow-auto">
          {rows.map((c) => (
            <div key={c.cattle_id} className="text-sm border-b border-slate-100 pb-1.5">
              <p className="font-semibold">
                เบอร์หู {c.cow_tag_no} <span className="text-xs font-normal text-slate-500">· {c.status}{c.daysOpen !== null ? ` · ท้องว่าง ${c.daysOpen} วัน` : ""}</span>
              </p>
              {c.reasons.length > 0 && <p className="text-xs text-slate-600">{c.reasons.join(" · ")}</p>}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function AggTable({ title, rows, overall }: { title: string; rows: Agg[]; overall: number | null }) {
  return (
    <Card title={title}>
      {rows.length === 0 ? (
        <Empty>ยังไม่มีข้อมูลที่ทราบผล</Empty>
      ) : (
        <table className="w-full text-xs">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="py-1">รายการ</th>
              <th className="text-right">ครั้ง</th>
              <th className="text-right">ติด</th>
              <th className="text-right">อัตรา</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-slate-100">
                <td className="py-1.5 pr-2">{r.key}</td>
                <td className="text-right">{r.n}</td>
                <td className="text-right">{r.P}</td>
                <td className={`text-right font-semibold ${overall !== null && r.cr !== null && r.n >= 5 && r.cr <= overall - 15 ? "text-red-600" : ""}`}>
                  {r.cr === null ? "-" : `${r.cr}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function Factors({ repro }: { repro: Repro }) {
  const a = repro.attribution;
  return (
    <div className="space-y-4">
      <Banner kind="info">
        อัตราผสมติดรวม 12 เดือน {a.overallCr === null ? "-" : `${a.overallCr}%`} จาก {a.n} ครั้งที่ทราบผล · ตัวเลขสีแดง = ต่ำกว่าค่าเฉลี่ย ≥15% (อย่างน้อย 5 ครั้ง)
      </Banner>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <AggTable title="แยกตามผู้ผสมเทียม" rows={a.byTech} overall={a.overallCr} />
        <AggTable title="แยกตามน้ำเชื้อ / ล็อต" rows={a.byBull} overall={a.overallCr} />
        <AggTable title="แยกตามเทคนิคการละลาย" rows={a.byThaw} overall={a.overallCr} />
        <AggTable title="สัดธรรมชาติ vs เหนี่ยวนำ + TAI" rows={a.bySync} overall={a.overallCr} />
      </div>
    </div>
  );
}
