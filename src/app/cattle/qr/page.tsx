"use client";

import { Suspense, memo, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import QRCode from "qrcode";
import { Banner, Loading } from "../../components/ui";
import { TRACE_BASE, traceUrl } from "@/lib/trace";

interface Cow {
  cattle_id?: string;
  cow_tag_no?: string;
  "รหัสไมโครชิป"?: string;
  "ประเภทโค"?: string;
  "สายพันธุ์"?: string;
  "สถานะ"?: string;
}

// โคที่ออกจากฝูงแล้ว (ตรงกับ OUT_STATUSES ใน Core.gs) ไม่นำมาพิมพ์
const OUT = ["ขาย", "ขายออก", "จำหน่าย", "ตัดจำหน่าย", "ตาย", "คัดทิ้ง", "โอนออก", "สูญหาย"];

// พื้นที่พิมพ์ A4 แนวตั้ง ขอบ 8 มม. = 194 x 281 มม. (หน่วยเป็น มม., ตัวอักษรเป็น pt)
const SIZES = {
  large: { label: "ใหญ่ — 6 ดวง/แผ่น", cols: 2, rows: 3, h: 92, qr: 62, tag: 26, sub: 11 },
  medium: { label: "กลาง — 15 ดวง/แผ่น", cols: 3, rows: 5, h: 55, qr: 37, tag: 16, sub: 8 },
  small: { label: "เล็ก — 28 ดวง/แผ่น", cols: 4, rows: 7, h: 39.5, qr: 26, tag: 12, sub: 6.5 },
} as const;
type SizeKey = keyof typeof SIZES;

/** QR สร้างในเครื่อง ไม่ส่งข้อมูลไปเว็บภายนอก */
const Qr = memo(function Qr({ text, mm }: { text: string; mm: number }) {
  const { n, path } = useMemo(() => {
    const { modules } = QRCode.create(text, { errorCorrectionLevel: "Q" });
    let p = "";
    for (let y = 0; y < modules.size; y++)
      for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) p += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { n: modules.size + 8, path: p };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${n} ${n}`} style={{ width: `${mm}mm`, height: `${mm}mm` }} shapeRendering="crispEdges" role="img" aria-label="QR ตรวจสอบย้อนกลับ">
      <rect width={n} height={n} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
});

const noSubscribe = () => () => {};

function QrPrint() {
  const only = useSearchParams().get("id") || "";
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
  const base = TRACE_BASE || origin;
  const [cows, setCows] = useState<Cow[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(only ? [only] : []));
  const [size, setSize] = useState<SizeKey>(only ? "large" : "medium");

  useEffect(() => {
    fetch("/api/cattle")
      .then((r) => r.json())
      .then((j) => {
        if (!j.ok) throw new Error(j.error || "โหลดข้อมูลไม่สำเร็จ");
        const list = (j.data as Cow[]).filter((c) => c.cattle_id && !OUT.includes(String(c["สถานะ"] || "").trim()));
        list.sort((a, b) => String(a.cow_tag_no || "").localeCompare(String(b.cow_tag_no || ""), "th", { numeric: true }));
        setCows(list);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ"));
  }, []);

  const options = (key: "ประเภทโค" | "สถานะ") =>
    [...new Set((cows || []).map((c) => String(c[key] || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "th"));

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (cows || []).filter(
      (c) =>
        (!type || String(c["ประเภทโค"] || "").trim() === type) &&
        (!status || String(c["สถานะ"] || "").trim() === status) &&
        (!q || [c.cow_tag_no, c.cattle_id, c["รหัสไมโครชิป"]].some((v) => String(v || "").toLowerCase().includes(q)))
    );
  }, [cows, search, type, status]);

  const s = SIZES[size];
  const chosen = useMemo(() => (cows || []).filter((c) => picked.has(c.cattle_id!)), [cows, picked]);
  const sheets = useMemo(() => {
    const per = s.cols * s.rows;
    const out: Cow[][] = [];
    for (let i = 0; i < chosen.length; i += per) out.push(chosen.slice(i, i + per));
    return out;
  }, [chosen, s]);

  if (error) return <Banner kind="error">{error}</Banner>;
  if (!cows) return <Loading />;

  const change = (ids: string[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  const allShown = shown.length > 0 && shown.every((c) => picked.has(c.cattle_id!));
  const field = "border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white";

  return (
    <div>
      {/* หน้ารายงานใช้ A4 แนวนอน หน้านี้ใช้แนวตั้ง */}
      <style>{`@media print { @page { size: A4 portrait; margin: 8mm; } }`}</style>

      <div className="print:hidden space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-slate-900">พิมพ์ QR ติดตัวโค</h1>
            <p className="text-xs text-slate-500">เลือกโค เลือกขนาด แล้วกดพิมพ์ ลงกระดาษ A4</p>
          </div>
          <Link href="/cattle" className="text-sm px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50">
            ทะเบียนโค
          </Link>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex flex-col sm:flex-row gap-2.5">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาเบอร์หู / RFID / รหัสโค"
            aria-label="ค้นหาโค"
            className={`${field} flex-1`}
          />
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="ประเภทโค" className={field}>
            <option value="">ทุกประเภท</option>
            {options("ประเภทโค").map((v) => <option key={v}>{v}</option>)}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="สถานะ" className={field}>
            <option value="">ทุกสถานะ</option>
            {options("สถานะ").map((v) => <option key={v}>{v}</option>)}
          </select>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 text-sm">
            <label className="flex items-center gap-2.5 font-medium">
              <input
                type="checkbox"
                className="w-5 h-5 accent-emerald-600"
                checked={allShown}
                disabled={!shown.length}
                onChange={(e) => change(shown.map((c) => c.cattle_id!), e.target.checked)}
              />
              เลือกทั้งหมดที่แสดง ({shown.length} ตัว)
            </label>
            {picked.size > 0 && (
              <button type="button" onClick={() => setPicked(new Set())} className="text-emerald-700 hover:underline">
                ล้างที่เลือก
              </button>
            )}
          </div>
          <ul className="max-h-72 overflow-y-auto divide-y divide-slate-100">
            {shown.map((c) => (
              <li key={c.cattle_id}>
                <label className="flex items-center gap-2.5 px-4 py-2.5 text-sm hover:bg-emerald-50">
                  <input
                    type="checkbox"
                    className="w-5 h-5 accent-emerald-600"
                    checked={picked.has(c.cattle_id!)}
                    onChange={(e) => change([c.cattle_id!], e.target.checked)}
                  />
                  <span className="font-semibold w-20">{c.cow_tag_no || "-"}</span>
                  <span className="text-xs text-slate-500">
                    {c.cattle_id} · {c["ประเภทโค"] || "-"} · {c["สถานะ"] || "-"}
                  </span>
                </label>
              </li>
            ))}
            {!shown.length && <li className="px-4 py-6 text-center text-sm text-slate-500">ไม่พบโคตามที่ค้นหา</li>}
          </ul>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex flex-wrap items-center gap-2.5">
          <select value={size} onChange={(e) => setSize(e.target.value as SizeKey)} aria-label="ขนาดสติกเกอร์" className={field}>
            {(Object.keys(SIZES) as SizeKey[]).map((k) => <option key={k} value={k}>{SIZES[k].label}</option>)}
          </select>
          <button
            type="button"
            disabled={!chosen.length}
            onClick={() => window.print()}
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium"
          >
            พิมพ์ {chosen.length} ดวง ({sheets.length} แผ่น)
          </button>
          <p className="text-xs text-slate-500 w-full break-all">
            QR จะเปิดที่ <strong className="text-slate-700">{base}/trace/…</strong> ตรวจว่าเป็นที่อยู่เว็บจริงก่อนพิมพ์
          </p>
        </div>

        {sheets.length > 0 && <p className="text-sm font-medium text-slate-700">ตัวอย่างแผ่นที่ 1</p>}
      </div>

      <div className="mt-3 print:mt-0 overflow-x-auto print:overflow-visible">
        {sheets.map((sheet, i) => (
          <div
            key={i}
            className={`bg-white grid content-start ${i ? "hidden print:grid" : ""}`}
            style={{ width: "194mm", gridTemplateColumns: `repeat(${s.cols}, 1fr)`, breakAfter: i < sheets.length - 1 ? "page" : "auto" }}
          >
            {sheet.map((c) => (
              <div
                key={c.cattle_id}
                className="flex flex-col items-center justify-center text-center text-black border border-dashed border-slate-300 overflow-hidden"
                style={{ height: `${s.h}mm`, breakInside: "avoid" }}
              >
                <Qr text={traceUrl(base, c.cattle_id!)} mm={s.qr} />
                <div className="font-bold" style={{ fontSize: `${s.tag}pt`, lineHeight: 1.15 }}>{c.cow_tag_no || "-"}</div>
                <div style={{ fontSize: `${s.sub}pt`, lineHeight: 1.3 }}>{c.cattle_id}</div>
                {size !== "small" && <div style={{ fontSize: `${s.sub}pt`, lineHeight: 1.3 }}>สหกรณ์การเกษตรวังชิ้น จำกัด</div>}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function QrPrintPage() {
  return (
    <Suspense fallback={<Loading />}>
      <QrPrint />
    </Suspense>
  );
}
