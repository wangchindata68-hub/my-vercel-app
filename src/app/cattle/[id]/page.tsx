"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { core, getMe, type Me, type Row } from "@/lib/core-client";
import { canWriteModule } from "@/lib/permissions";
import { Banner, Card, Empty, Loading, PageHeader, Stat, Tabs } from "../../components/ui";

interface Profile {
  found: boolean;
  master: Row;
  latestAi: Row;
  latestHealth: Row;
  latestWeight: Row;
  latestExam: Row;
  aiHistory: Row[];
  healthHistory: Row[];
  weightHistory: Row[];
  birthHistory: Row[];
  examHistory: Row[];
  tradeHistory?: Row[];
  costTotal?: number;
  withdrawal: { clear: boolean; until: string; drug: string; daysLeft: number };
}

type Tab = "info" | "ai" | "exam" | "health" | "weight" | "birth" | "trade";

const HISTORY: Record<Exclude<Tab, "info">, { key: keyof Profile; cols: string[]; empty: string }> = {
  ai: { key: "aiHistory", cols: ["วันที่ผสมเทียม", "ผู้ผสมเทียม", "รหัสล็อตน้ำเชื้อ", "รหัสน้ำเชื้อพ่อพันธุ์", "ผลตรวจท้อง", "อายุครรภ์"], empty: "ยังไม่มีประวัติผสมเทียม" },
  exam: { key: "examHistory", cols: ["วันที่ตรวจ", "สภาพมดลูก", "ผลตรวจท้องอัลตราซาวด์", "fit_for_breeding", "หมายเหตุ"], empty: "ยังไม่มีประวัติตรวจระบบสืบพันธุ์" },
  health: { key: "healthHistory", cols: ["วันที่บันทึก", "ประเภทการป่วย", "อาการ", "ชื่อยา / วัคซีน", "ระยะหยุดยา (วัน)", "วันพ้นระยะหยุดยา"], empty: "ยังไม่มีประวัติสุขภาพ" },
  weight: { key: "weightHistory", cols: ["วันที่ชั่ง", "น้ำหนัก", "น้ำหนักเพิ่ม", "จำนวนวันจากการชั่งครั้งก่อน", "น้ำหนักเพิ่มเฉลี่ยต่อวัน", "บอดี้สกอร์"], empty: "ยังไม่มีประวัติชั่งน้ำหนัก" },
  birth: { key: "birthHistory", cols: ["วันที่คลอด", "เบอร์หูลูกโค", "รหัสลูกโค", "เพศลูกโค", "น้ำหนักแรกเกิด", "สภาพแรกเกิด"], empty: "ยังไม่มีประวัติการคลอด" },
  trade: { key: "tradeHistory", cols: ["วันที่", "รายการ", "คู่ค้า", "น้ำหนัก", "จำนวนเงิน", "เลขที่"], empty: "ยังไม่มีประวัติขายหรือซื้อคืน" },
};

const INFO_SKIP = ["cattle_id", "cow_tag_no"];

function HistoryTable({ rows, cols, empty }: { rows: Row[]; cols: string[]; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const use = cols.filter((c) => rows.some((r) => r[c] !== undefined && r[c] !== ""));
  return (
    <div className="overflow-x-auto -mx-4">
      <table className="w-full text-xs sm:text-sm">
        <thead className="bg-slate-50 text-slate-500">
          <tr>
            {use.map((c) => (
              <th key={c} className="text-left font-medium px-3 py-2 whitespace-nowrap">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-slate-100">
              {use.map((c) => (
                <td key={c} className="px-3 py-2 whitespace-nowrap">
                  {String(r[c] ?? "")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CowProfile() {
  const { id } = useParams<{ id: string }>();
  const cid = decodeURIComponent(String(id || ""));
  const [p, setP] = useState<Profile | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("info");

  useEffect(() => {
    Promise.all([getMe(), core<Profile>("profile", { id: cid })])
      .then(([u, data]) => {
        setMe(u);
        if (!data.found) setError("ไม่พบโครหัส " + cid);
        else setP(data);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ"));
  }, [cid]);

  if (error)
    return (
      <div className="space-y-4">
        <PageHeader title="ประวัติโค" />
        <Banner kind="error">{error}</Banner>
      </div>
    );
  if (!p) return <Loading />;

  const m = p.master;
  const role = me?.role || "member";
  const q = `cattle_id=${encodeURIComponent(cid)}`;
  const actions = [
    { label: "🩺 สุขภาพ/วัคซีน", href: `/m/health?new=1&${q}`, mod: "health" },
    { label: "⚖️ ชั่งน้ำหนัก", href: `/m/weight?new=1&${q}`, mod: "weight" },
    { label: "🧬 ผสมเทียม", href: `/breeding`, mod: "ai" },
    { label: "🔬 ตรวจท้อง", href: `/repro`, mod: "repro_exam" },
    { label: "🐮 แจ้งเกิด", href: `/birth`, mod: "birth" },
    { label: "💰 ต้นทุน", href: `/m/cost?new=1&${q}`, mod: "cost" },
    { label: "🧾 ขาย/ตัดจำหน่าย", href: `/m/sale?new=1&${q}`, mod: "sale" },
    { label: "🔁 ซื้อคืน", href: `/m/buyback?new=1&${q}`, mod: "buyback" },
  ].filter((a) => canWriteModule(role, a.mod) && (a.mod !== "buyback" || m["สถานะ"] === "ขายออก" || m["กลุ่มเจ้าของ"] === "สมาชิก"));

  return (
    <div className="space-y-4">
      <PageHeader title={`🐂 เบอร์หู ${m.cow_tag_no || "-"}`} subtitle={`${m.cattle_id} · ${m["ประเภทโค"] || ""} · ${m["สถานะ"] || ""}`}>
        {role !== "member" && (
          <Link href="/m/master" className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm text-slate-700">
            ทะเบียนโค
          </Link>
        )}
      </PageHeader>

      {!p.withdrawal.clear && (
        <Banner kind="warn">
          ⚠️ อยู่ในระยะหยุดยา ({p.withdrawal.drug}) ถึง {p.withdrawal.until} — อีก {p.withdrawal.daysLeft} วัน ห้ามขาย/ส่งเชือด
        </Banner>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="น้ำหนักล่าสุด" value={p.latestWeight["น้ำหนัก"] || m["น้ำหนักล่าสุด"] || "-"} sub={p.latestWeight["วันที่ชั่ง"] || ""} />
        <Stat label="BCS" value={m["บอดี้สกอร์"] || "-"} />
        <Stat label="ผสมล่าสุด" value={p.latestAi["วันที่ผสมเทียม"] || "-"} sub={p.latestAi["ผลตรวจท้อง"] || ""} tone="blue" />
        {p.costTotal !== undefined ? (
          <Stat label="ต้นทุนรวม (บัญชี)" value={m["ต้นทุนรวม"] || "-"} sub={`รายการต้นทุน ${Number(p.costTotal || 0).toLocaleString()} บาท`} tone="amber" />
        ) : (
          <Stat label="อายุครรภ์" value={m["อายุครรภ์"] || "-"} />
        )}
      </div>

      {role === "member" && (
        <div className="flex flex-wrap gap-2">
          {[["ai", "🧬 ขอผสมเทียม"], ["birth", "🐮 แจ้งคลอด"], ["health", "🩺 แจ้งโคป่วย"]]
            .filter(([k]) => k === "health" || m["เพศ"] !== "เพศผู้")
            .map(([k, label]) => (
              <Link key={k} href={`/requests?new=${k}&${q}`} className="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-sm text-emerald-800">
                {label}
              </Link>
            ))}
        </div>
      )}

      {actions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <Link key={a.label} href={a.href} className="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-sm text-emerald-800">
              {a.label}
            </Link>
          ))}
        </div>
      )}

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "info", label: "ข้อมูลโค" },
          { key: "ai", label: `ผสมเทียม (${p.aiHistory.length})` },
          { key: "exam", label: `ตรวจ (${p.examHistory.length})` },
          { key: "health", label: `สุขภาพ (${p.healthHistory.length})` },
          { key: "weight", label: `น้ำหนัก (${p.weightHistory.length})` },
          { key: "birth", label: `คลอด (${p.birthHistory.length})` },
          ...(p.tradeHistory ? [{ key: "trade" as const, label: `ขาย/ซื้อคืน (${p.tradeHistory.length})` }] : []),
        ]}
      />

      <Card>
        {tab === "info" ? (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
            {Object.keys(m)
              .filter((k) => !INFO_SKIP.includes(k) && String(m[k] ?? "").trim() !== "")
              .map((k) => (
                <div key={k} className="flex justify-between gap-3 border-b border-slate-100 py-1">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="font-medium text-right">{String(m[k])}</dd>
                </div>
              ))}
          </dl>
        ) : (
          <HistoryTable rows={(p[HISTORY[tab].key] as Row[]) || []} cols={HISTORY[tab].cols} empty={HISTORY[tab].empty} />
        )}
      </Card>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <CowProfile />
    </Suspense>
  );
}
