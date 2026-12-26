"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getMe, type Me } from "@/lib/core-client";
import { activeGroup, groupHref, navFor } from "@/lib/nav";

const HIDDEN = ["/login", "/trace"];

/** แถบเมนูหลัก: มือถือ = ด้านล่าง, จอใหญ่ = ด้านซ้าย */
export default function AppNav() {
  const path = usePathname() || "/";
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const hidden = HIDDEN.some((h) => path === h || path.startsWith(h + "/"));

  useEffect(() => {
    if (hidden) return;
    let live = true;
    getMe().then((u) => {
      if (!live) return;
      setMe(u);
      // ยังไม่เข้าสู่ระบบ: พาไปหน้า login แทนที่จะค้างที่ข้อความแจ้งเตือน (ตอนไม่มีสัญญาณให้อยู่หน้าเดิม)
      if (!u && navigator.onLine) router.replace("/login?next=" + encodeURIComponent(path + window.location.search));
    });
    return () => {
      live = false;
    };
  }, [hidden, path, router]);

  if (hidden || !me) return null;
  const groups = navFor(me.role);
  const found = activeGroup(path);
  // บทบาทที่ไม่มีหมวดนั้น (เช่น สมาชิกเปิดหน้ารายงานจาก "เพิ่มเติม")
  const active = groups.some((g) => g.key === found) ? found : "more";

  return (
    <>
      <aside className="print:hidden hidden md:block w-44 lg:w-52 shrink-0">
        <nav className="sticky top-20 space-y-1">
          {groups.map((g) => {
            const on = g.key === active;
            return (
              <Link
                key={g.key}
                href={groupHref(g)}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm ${
                  on ? "bg-emerald-100 text-emerald-800 font-semibold" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <span className="text-lg w-6 text-center">{g.icon}</span>
                {g.label}
              </Link>
            );
          })}
        </nav>
      </aside>

      <nav
        className="print:hidden md:hidden fixed bottom-0 inset-x-0 z-20 bg-white border-t border-slate-200"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="max-w-md mx-auto grid" style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(0, 1fr))` }}>
          {groups.map((g) => {
            const on = g.key === active;
            return (
              <Link
                key={g.key}
                href={groupHref(g)}
                className={`flex flex-col items-center justify-center py-2 text-[11px] ${on ? "text-emerald-700 font-semibold" : "text-slate-500"}`}
              >
                <span className={`text-xl leading-6 ${on ? "" : "grayscale opacity-70"}`}>{g.icon}</span>
                {g.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
