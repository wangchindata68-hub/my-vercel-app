"use client";

import { useCallback, useEffect, useState } from "react";
import { flushQueue } from "@/lib/core-client";
import { clearError, onOfflineChange, readQueue, removeItem, type QueueItem } from "@/lib/offline";

function fmt(at: number) {
  return new Date(at).toLocaleString("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** ป้ายสถานะ ออนไลน์/ออฟไลน์ + รายการรอส่ง และตัวส่งอัตโนมัติ */
export default function OfflineSync() {
  const [online, setOnline] = useState(true);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const refresh = useCallback(() => {
    setOnline(navigator.onLine);
    setQueue(readQueue());
  }, []);

  const sync = useCallback(async () => {
    if (!navigator.onLine || readQueue().filter((i) => !i.error).length === 0) return;
    setBusy(true);
    const r = await flushQueue();
    setBusy(false);
    if (r.stopped === "auth") setNote("หมดเวลาเข้าสู่ระบบ — เข้าสู่ระบบอีกครั้งเพื่อส่งรายการที่รอ");
    else if (r.sent || r.failed) setNote(`ส่งแล้ว ${r.sent} รายการ${r.failed ? ` · ระบบปฏิเสธ ${r.failed} รายการ (ตรวจด้านล่าง)` : ""}`);
    refresh();
  }, [refresh]);

  useEffect(() => {
    refresh();
    const off = onOfflineChange(refresh);
    const goOnline = () => sync();
    window.addEventListener("online", goOnline);
    sync();
    const t = window.setInterval(sync, 30000);
    // ลงทะเบียน service worker ให้เปิดหน้าที่เคยเปิดได้ตอนไม่มีสัญญาณ
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    }
    return () => {
      off();
      window.removeEventListener("online", goOnline);
      window.clearInterval(t);
    };
  }, [refresh, sync]);

  const pending = queue.filter((i) => !i.error);
  const failed = queue.filter((i) => i.error);
  const showBar = !online || queue.length > 0 || !!note;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`text-xs px-2.5 py-1 rounded-full font-medium ${
          online ? (queue.length ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800") : "bg-slate-700 text-white"
        }`}
      >
        {online ? (busy ? "กำลังส่ง..." : queue.length ? `รอส่ง ${queue.length}` : "Online") : `ออฟไลน์${queue.length ? ` · รอส่ง ${queue.length}` : ""}`}
      </button>

      {showBar && (
        <div className="fixed top-14 inset-x-0 z-20 px-3 pt-2 pointer-events-none">
          <div className="max-w-[1600px] mx-auto pointer-events-auto">
            <div
              className={`rounded-xl border px-3 py-2 text-sm shadow-sm ${
                !online ? "bg-slate-800 text-white border-slate-700" : failed.length ? "bg-red-50 border-red-200 text-red-800" : "bg-amber-50 border-amber-200 text-amber-900"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span>
                  {!online
                    ? `ไม่มีสัญญาณ — บันทึกต่อได้ ระบบเก็บไว้ในเครื่อง${pending.length ? ` (รอส่ง ${pending.length} รายการ)` : ""} และแสดงข้อมูลล่าสุดที่เคยเปิด`
                    : busy
                    ? `กำลังส่งรายการที่รอ ${pending.length} รายการ...`
                    : note || `มีรายการรอส่ง ${pending.length} รายการ`}
                </span>
                <span className="flex gap-2 shrink-0">
                  {queue.length > 0 && (
                    <button type="button" className="underline text-xs" onClick={() => setOpen((v) => !v)}>
                      {open ? "ซ่อน" : "ดูรายการ"}
                    </button>
                  )}
                  {online && pending.length > 0 && !busy && (
                    <button type="button" className="underline text-xs font-semibold" onClick={sync}>
                      ส่งตอนนี้
                    </button>
                  )}
                  {online && note && !queue.length && (
                    <button type="button" className="text-xs" onClick={() => setNote("")}>
                      ✕
                    </button>
                  )}
                </span>
              </div>
              {open && queue.length > 0 && (
                <ul className="mt-2 divide-y divide-black/10 text-xs">
                  {queue.map((i) => (
                    <li key={i.uid} className="py-1.5 flex items-start justify-between gap-2">
                      <span>
                        {i.label} · {fmt(i.at)}
                        {i.error && <span className="block text-red-700">ระบบปฏิเสธ: {i.error}</span>}
                      </span>
                      <span className="flex gap-2 shrink-0">
                        {i.error && (
                          <button type="button" className="underline" onClick={() => { clearError(i.uid); sync(); }}>
                            ลองใหม่
                          </button>
                        )}
                        <button
                          type="button"
                          className="underline"
                          onClick={() => {
                            if (window.confirm(`ลบรายการ "${i.label}" ออกจากเครื่อง? ข้อมูลนี้จะไม่ถูกส่งเข้าระบบ`)) removeItem(i.uid);
                          }}
                        >
                          ลบ
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
