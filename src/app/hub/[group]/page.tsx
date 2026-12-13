"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { daysUntil, getAlerts, getMe, type AlertItem, type Me } from "@/lib/core-client";
import { navFor } from "@/lib/nav";
import LogoutButton from "../../LogoutButton";
import { Banner, Loading } from "../../components/ui";

function Hub() {
  const { group } = useParams<{ group: string }>();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);

  useEffect(() => {
    getMe().then((u) => {
      setMe(u);
      if (u && u.role !== "member") getAlerts().then(setAlerts).catch(() => {});
    });
  }, []);

  if (me === undefined) return <Loading />;
  if (!me) return <Banner kind="error">กรุณาเข้าสู่ระบบก่อนใช้งาน</Banner>;
  const g = navFor(me.role).find((x) => x.key === group);
  if (!g) return <Banner kind="warn">ไม่พบเมนูนี้ หรือบทบาทของคุณไม่มีสิทธิ์ใช้งาน</Banner>;

  const badge = (kinds?: string[]) => {
    if (!kinds) return null;
    let overdue = 0;
    let soon = 0;
    alerts.forEach((a) => {
      if (!kinds.includes(a.kind)) return;
      const d = daysUntil(a.date) ?? 0;
      if (d < 0) overdue++;
      else if (d <= 7) soon++;
    });
    if (overdue) return <span className="text-[11px] bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-medium">เลยกำหนด {overdue}</span>;
    if (soon) return <span className="text-[11px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-medium">ภายใน 7 วัน {soon}</span>;
    return null;
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">
        {g.icon} {g.label}
      </h1>
      <ul className="bg-white rounded-2xl border border-slate-200 shadow-sm divide-y divide-slate-100 overflow-hidden">
        {g.items.map((i) => (
          <li key={i.href}>
            <Link href={i.href} className="flex items-center gap-3 px-4 py-3.5 hover:bg-emerald-50 active:bg-emerald-100">
              <span className="text-2xl w-8 text-center">{i.icon}</span>
              <span className="flex-1 min-w-0">
                <span className="block font-medium text-slate-800 text-sm">{i.title}</span>
                <span className="block text-xs text-slate-500">{i.subtitle}</span>
              </span>
              {badge(i.badgeKinds)}
              <span className="text-slate-300 text-lg">›</span>
            </Link>
          </li>
        ))}
      </ul>
      {g.key === "more" && (
        <div className="flex items-center justify-between bg-white rounded-2xl border border-slate-200 px-4 py-3">
          <div className="text-sm">
            <p className="font-medium text-slate-800">{me.name}</p>
            <p className="text-xs text-slate-500">{me.email}</p>
          </div>
          <LogoutButton />
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Hub />
    </Suspense>
  );
}
