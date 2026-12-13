"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { core, parseThaiDate } from "@/lib/core-client";
import { Banner, Card, Empty, Loading, PageHeader, Stat, Tabs } from "../components/ui";

interface Alert {
  type: string;
  date: string;
  detail: string;
  kind: string;
  cattle_id?: string;
  cow_tag_no?: string;
}

const KIND: Record<string, { icon: string; href: (a: Alert) => string; label: string }> = {
  heat: { icon: "👀", label: "เฝ้าระวังกลับสัด", href: () => "/breeding" },
  preg_check: { icon: "🔬", label: "ตรวจท้อง", href: () => "/repro" },
  exam: { icon: "🔬", label: "ตรวจระบบสืบพันธุ์", href: () => "/repro" },
  calving: { icon: "🐮", label: "ใกล้คลอด", href: () => "/birth" },
  vaccine: { icon: "💉", label: "วัคซีน", href: (a) => (a.cattle_id ? `/m/health?new=1&cattle_id=${encodeURIComponent(a.cattle_id)}` : "/m/health") },
  health: { icon: "🩺", label: "ติดตามสุขภาพ", href: (a) => (a.cattle_id ? `/m/health?new=1&cattle_id=${encodeURIComponent(a.cattle_id)}` : "/m/health") },
  sync: { icon: "⏱️", label: "เหนี่ยวนำการเป็นสัด", href: () => "/breeding" },
  ln2: { icon: "🌡️", label: "ไนโตรเจนเหลว", href: () => "/semen" },
  semen: { icon: "🧊", label: "น้ำเชื้อ", href: () => "/semen" },
  qc: { icon: "🧪", label: "QC อาหาร", href: () => "/m/feed_qc" },
};

type Bucket = "overdue" | "today" | "week" | "later";

function diffDays(s: string): number | null {
  const d = parseThaiDate(s);
  if (!d) return null;
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - t.getTime()) / 86400000);
}

export default function TasksPage() {
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Bucket>("today");
  const [kind, setKind] = useState("all");

  useEffect(() => {
    core<{ alerts: Alert[] }>("dashboard")
      .then((d) => setAlerts(d.alerts || []))
      .catch((e) => setError(e instanceof Error ? e.message : "โหลดงานไม่สำเร็จ"));
  }, []);

  const grouped = useMemo(() => {
    const g: Record<Bucket, (Alert & { diff: number })[]> = { overdue: [], today: [], week: [], later: [] };
    (alerts || []).forEach((a) => {
      const diff = diffDays(a.date) ?? 0;
      const b: Bucket = diff < 0 ? "overdue" : diff === 0 ? "today" : diff <= 7 ? "week" : "later";
      g[b].push({ ...a, diff });
    });
    (Object.keys(g) as Bucket[]).forEach((k) => g[k].sort((x, y) => x.diff - y.diff));
    return g;
  }, [alerts]);

  if (error)
    return (
      <div className="space-y-4">
        <PageHeader title="งานของฉัน" />
        <Banner kind="error">{error}</Banner>
      </div>
    );
  if (!alerts) return <Loading text="กำลังรวบรวมงานที่ต้องทำ..." />;

  const kinds = Array.from(new Set(grouped[tab].map((a) => a.kind)));
  const shown = grouped[tab].filter((a) => kind === "all" || a.kind === kind);

  return (
    <div className="space-y-4">
      <PageHeader title="✅ งานของฉัน" subtitle="รวมนัดตรวจท้อง กลับสัด ใกล้คลอด วัคซีน เหนี่ยวนำ ถัง LN2 และ QC อาหาร" />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="เลยกำหนด" value={grouped.overdue.length} tone="red" />
        <Stat label="วันนี้" value={grouped.today.length} tone="emerald" />
        <Stat label="ภายใน 7 วัน" value={grouped.week.length} tone="amber" />
        <Stat label="ถัดไป" value={grouped.later.length} />
      </div>
      <Tabs<Bucket>
        value={tab}
        onChange={(k) => {
          setTab(k);
          setKind("all");
        }}
        tabs={[
          { key: "overdue", label: `เลยกำหนด (${grouped.overdue.length})` },
          { key: "today", label: `วันนี้ (${grouped.today.length})` },
          { key: "week", label: `7 วัน (${grouped.week.length})` },
          { key: "later", label: `ถัดไป (${grouped.later.length})` },
        ]}
      />
      {kinds.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {["all", ...kinds].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`text-xs px-2.5 py-1 rounded-full border ${kind === k ? "bg-emerald-600 text-white border-emerald-600" : "bg-white border-slate-300 text-slate-600"}`}
            >
              {k === "all" ? "ทั้งหมด" : `${KIND[k]?.icon || "•"} ${KIND[k]?.label || k}`}
            </button>
          ))}
        </div>
      )}
      <Card>
        {shown.length === 0 ? (
          <Empty>ไม่มีงานในช่วงนี้ 🎉</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {shown.map((a, i) => {
              const k = KIND[a.kind] || { icon: "•", href: () => "/", label: a.kind };
              return (
                <li key={i} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800">
                      {k.icon} {a.type}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {a.detail} · {a.date}
                      {a.diff < 0 ? ` (เลย ${-a.diff} วัน)` : a.diff > 0 ? ` (อีก ${a.diff} วัน)` : ""}
                    </p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    {a.cattle_id && (
                      <Link href={`/cattle/${encodeURIComponent(a.cattle_id)}`} className="text-xs text-blue-600 hover:underline">
                        ประวัติ
                      </Link>
                    )}
                    <Link href={k.href(a)} className="text-xs px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700">
                      ไปทำ
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
