"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import type { CattleOption } from "@/lib/core-client";

export const inputCls =
  "w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500";
export const btnPrimary =
  "px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium";
export const btnGhost =
  "px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm text-slate-700";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h1 className="text-xl font-bold text-slate-900">{title}</h1>
        {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {children}
        <Link href="/" className={btnGhost}>
          กลับหน้าหลัก
        </Link>
      </div>
    </div>
  );
}

export function Card({ title, children, className = "" }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3 ${className}`}>
      {title && <h2 className="font-semibold text-slate-800">{title}</h2>}
      {children}
    </section>
  );
}

export function Field({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : ""}>
      <label className="block text-slate-600 text-sm mb-1">{label}</label>
      {children}
      {hint && <p className="text-[11px] text-slate-400 mt-1">{hint}</p>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string }[]; value: T; onChange: (k: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto bg-slate-100 p-1 rounded-xl">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onChange(t.key)}
          className={`whitespace-nowrap px-3 py-2 rounded-lg text-sm font-medium ${
            value === t.key ? "bg-white shadow-sm text-emerald-700" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Banner({ kind, children }: { kind: "error" | "ok" | "warn" | "info"; children: ReactNode }) {
  const cls = {
    error: "bg-red-50 text-red-700 border-red-200",
    ok: "bg-emerald-50 text-emerald-800 border-emerald-200",
    warn: "bg-amber-50 text-amber-800 border-amber-200",
    info: "bg-blue-50 text-blue-800 border-blue-200",
  }[kind];
  return <div className={`p-3 rounded-xl border text-sm ${cls}`}>{children}</div>;
}

export function Loading({ text = "กำลังโหลดข้อมูล..." }: { text?: string }) {
  return <div className="bg-white p-6 rounded-2xl text-center text-slate-500 border border-slate-200 text-sm">{text}</div>;
}

export function Stat({ label, value, sub, tone = "slate" }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "slate" | "emerald" | "amber" | "red" | "blue" }) {
  const t = {
    slate: "text-slate-900",
    emerald: "text-emerald-700",
    amber: "text-amber-600",
    red: "text-red-600",
    blue: "text-blue-700",
  }[tone];
  return (
    <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-2xl font-bold mt-1 ${t}`}>{value}</p>
      {sub && <p className="text-[11px] text-slate-500 mt-1">{sub}</p>}
    </div>
  );
}

/**
 * เลือกโคด้วยการยิง RFID / พิมพ์เบอร์หู — ถ้าตรงตัวเดียวจะเลือกให้อัตโนมัติ
 */
export function CowPicker({
  cows,
  value,
  onChange,
  filter,
  placeholder = "ยิง RFID หรือพิมพ์เบอร์หู",
}: {
  cows: CattleOption[];
  value: CattleOption | null;
  onChange: (c: CattleOption | null) => void;
  filter?: (c: CattleOption) => boolean;
  placeholder?: string;
}) {
  const [q, setQ] = useState("");
  const pool = useMemo(() => (filter ? cows.filter(filter) : cows), [cows, filter]);
  const matches = useMemo(() => {
    const s = q.replace(/\s+/g, "").toLowerCase();
    if (!s) return [];
    return pool
      .filter(
        (c) =>
          String(c.microchip).toLowerCase() === s ||
          String(c.cow_tag_no).toLowerCase().includes(s) ||
          String(c.cattle_id).toLowerCase().includes(s) ||
          (s.length >= 4 && String(c.microchip).toLowerCase().endsWith(s))
      )
      .slice(0, 8);
  }, [q, pool]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 border border-emerald-300 bg-emerald-50 rounded-lg px-3 py-2 text-sm">
        <div>
          <span className="font-bold text-emerald-800">เบอร์หู {value.cow_tag_no}</span>
          <span className="text-xs text-slate-500 ml-2">
            {value.cattle_id} · {value.type} · {value.status}
          </span>
          {value.microchip && <p className="text-[11px] text-slate-500">RFID: {value.microchip}</p>}
        </div>
        <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => onChange(null)}>
          เปลี่ยน
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <input
        className={inputCls}
        value={q}
        placeholder={placeholder}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const s = q.replace(/\s+/g, "");
            const exact = pool.find((c) => c.microchip === s || c.cow_tag_no === s || c.cattle_id === s);
            const pick = exact || (matches.length === 1 ? matches[0] : null);
            if (pick) {
              onChange(pick);
              setQ("");
            }
          }
        }}
      />
      {matches.length > 0 && (
        <div className="absolute z-20 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-64 overflow-auto">
          {matches.map((c) => (
            <button
              key={c.cattle_id}
              type="button"
              className="w-full text-left px-3 py-2 text-sm hover:bg-emerald-50 border-b border-slate-100 last:border-0"
              onClick={() => {
                onChange(c);
                setQ("");
              }}
            >
              <span className="font-semibold">เบอร์หู {c.cow_tag_no}</span>
              <span className="text-xs text-slate-500 ml-2">
                {c.cattle_id} · {c.type} · {c.status}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-slate-400 text-center py-4">{children}</p>;
}
