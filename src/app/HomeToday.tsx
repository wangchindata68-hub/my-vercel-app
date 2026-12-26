"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { daysUntil, getAlerts, type AlertItem } from "@/lib/core-client";
import { QUICK, type Role } from "@/lib/nav";

const KIND_ICON: Record<string, string> = {
  heat: "👀", preg_check: "🔬", exam: "🔬", calving: "🐮", vaccine: "💉", health: "🩺", sync: "⏱️", ln2: "🌡️", semen: "🧊", qc: "🧪",
};

export default function HomeToday({ role }: { role: Role }) {
  const [alerts, setAlerts] = useState<AlertItem[] | null>(null);
  const [error, setError] = useState("");
  const staff = role !== "member";
  const [newReq, setNewReq] = useState(0);

  useEffect(() => {
    if (!staff) return;
    fetch("/api/requests?count=1").then((r) => r.json()).then((j) => setNewReq(j.count || 0)).catch(() => {});
    getAlerts()
      .then(setAlerts)
      .catch((e) => setError(e instanceof Error ? e.message : "โหลดงานไม่สำเร็จ"));
  }, [staff]);

  const sorted = useMemo(
    () => (alerts || []).map((a) => ({ ...a, diff: daysUntil(a.date) ?? 0 })).sort((x, y) => x.diff - y.diff),
    [alerts]
  );
  const overdue = sorted.filter((a) => a.diff < 0).length;
  const today = sorted.filter((a) => a.diff === 0).length;
  const week = sorted.filter((a) => a.diff > 0 && a.diff <= 7).length;
  const next = sorted.filter((a) => a.diff <= 7).slice(0, 5);
  const quick = QUICK[role] || [];

  return (
    <>
      {newReq > 0 && (
        <Link href="/requests" className="flex items-center gap-3 bg-amber-50 border border-amber-300 rounded-2xl px-4 py-3 hover:bg-amber-100">
          <span className="text-2xl">📩</span>
          <span className="flex-1 text-sm font-semibold text-amber-900">สมาชิกแจ้งเรื่องใหม่ {newReq} เรื่อง</span>
          <span className="text-amber-700 text-lg">›</span>
        </Link>
      )}

      {staff && (
        <section className="space-y-2">
          <Link href="/tasks" className="grid grid-cols-3 gap-2">
            <div className="bg-red-50 border border-red-100 rounded-2xl p-3">
              <p className="text-xs text-red-700">เลยกำหนด</p>
              <p className="text-2xl font-bold text-red-700">{alerts ? overdue : "–"}</p>
            </div>
            <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-3">
              <p className="text-xs text-emerald-700">วันนี้</p>
              <p className="text-2xl font-bold text-emerald-700">{alerts ? today : "–"}</p>
            </div>
            <div className="bg-amber-50 border border-amber-100 rounded-2xl p-3">
              <p className="text-xs text-amber-800">ภายใน 7 วัน</p>
              <p className="text-2xl font-bold text-amber-700">{alerts ? week : "–"}</p>
            </div>
          </Link>
          {error && <p className="text-xs text-red-600">{error}</p>}
        </section>
      )}

      {quick.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-500 px-1">{staff ? "บันทึกด่วน" : "เมนู"}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {quick.map((q) => (
              <Link
                key={q.href}
                href={q.href}
                className="flex items-center gap-2.5 bg-white border border-slate-200 rounded-2xl px-3 py-3.5 shadow-sm hover:bg-emerald-50 active:scale-95 transition-all"
              >
                <span className="text-xl">{q.icon}</span>
                <span className="text-sm font-medium text-slate-800">{q.title}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {staff && (
        <section className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-semibold text-slate-500">งานที่ใกล้ถึง</h2>
            <Link href="/tasks" className="text-xs text-emerald-700 hover:underline">
              ดูทั้งหมด ›
            </Link>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm">
            {!alerts && !error ? (
              <p className="text-sm text-slate-400 text-center py-5">กำลังโหลดงาน...</p>
            ) : next.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-5">ไม่มีงานใน 7 วันนี้ 🎉</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {next.map((a, i) => (
                  <li key={i}>
                    <Link
                      href={a.cattle_id ? `/cattle/${encodeURIComponent(a.cattle_id)}` : "/tasks"}
                      className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50"
                    >
                      <span className="text-lg">{KIND_ICON[a.kind] || "•"}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm text-slate-800 truncate">{a.type}</span>
                        <span className="block text-xs text-slate-500 truncate">{a.detail}</span>
                      </span>
                      <span className={`text-xs whitespace-nowrap ${a.diff < 0 ? "text-red-600" : a.diff === 0 ? "text-emerald-700" : "text-slate-500"}`}>
                        {a.diff < 0 ? `เลย ${-a.diff} วัน` : a.diff === 0 ? "วันนี้" : `อีก ${a.diff} วัน`}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </>
  );
}
