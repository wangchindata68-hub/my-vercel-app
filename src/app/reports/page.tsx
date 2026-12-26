"use client";

// หน้าส่งออกรายงาน: เลือกรายงาน → กรองช่วงวันที่ / คำค้น / สถานะ → ดาวน์โหลด CSV หรือพิมพ์ / บันทึกเป็น PDF
// ข้อมูลมาจาก /api/core ("module" + "list") จึงใช้สิทธิ์เดียวกับหน้าตารางโมดูล (สมาชิกเห็นเฉพาะโคตัวเอง ไม่เห็นต้นทุน)
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  core, getMe, isoToThai, parseThaiDate, todayIso,
  type ListResult, type Me, type ModuleInfo,
} from "@/lib/core-client";
import { canReadModule, hiddenFields } from "@/lib/permissions";
import { Banner, Card, Empty, Field, Loading, PageHeader, btnGhost, btnPrimary, inputCls } from "../components/ui";

/** รายงานที่เลือกได้ (กรองตามสิทธิ์อ่านของแต่ละบทบาทอีกชั้น) */
const REPORTS: { key: string; title: string }[] = [
  { key: "master", title: "🐂 ทะเบียนโค" },
  { key: "ai", title: "🧬 บันทึกผสมเทียม" },
  { key: "repro_exam", title: "🔬 ตรวจระบบสืบพันธุ์" },
  { key: "birth", title: "🐮 บันทึกการเกิด" },
  { key: "health", title: "🩺 สุขภาพ / วัคซีน" },
  { key: "weight", title: "⚖️ น้ำหนัก / BCS" },
  { key: "sale", title: "🧾 ขาย / ตัดจำหน่าย" },
  { key: "buyback", title: "🔁 ซื้อคืนจากสมาชิก" },
  { key: "cost", title: "💰 ต้นทุนรายตัว" },
  { key: "semen", title: "🧊 คลังน้ำเชื้อ" },
  { key: "semen_tx", title: "🧳 เบิก/คืนน้ำเชื้อ" },
  { key: "ln2", title: "🌡️ ระดับไนโตรเจนเหลว" },
  { key: "feed_ing", title: "🌽 วัตถุดิบอาหารสัตว์" },
  { key: "feed_qc", title: "🧪 QC วัตถุดิบ" },
  { key: "tmr", title: "🌾 สูตรอาหาร TMR" },
  { key: "farmer", title: "👨‍🌾 ทะเบียนเกษตรกร" },
  { key: "mou", title: "🤝 MOU รับซื้อลูกโค" },
  { key: "points", title: "♻️ แต้มหมุนเวียน" },
];

// ช่องสถานะที่ใช้กรองได้ (ถ้ามีในรายงานนั้น)
const STATUS_FIELDS = ["สถานะ", "ประเภทโค", "ประเภท", "ประเภทการป่วย", "ประเภทรายการ", "ผลตรวจท้อง", "ผลการตรวจ", "ผล QC"];

// ทะเบียนโค: ตัวเลือก "เฉพาะโคที่อยู่ในฝูง" (ตรงกับ OUT_STATUSES ใน Core.gs)
const IN_HERD = "เฉพาะโคที่อยู่ในฝูง";
const OUT_STATUSES = ["ขาย", "ขายออก", "จำหน่าย", "ตัดจำหน่าย", "ตาย", "คัดทิ้ง", "โอนออก", "สูญหาย"];

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

/** ช่องเงินที่รวมยอดท้ายรายงาน (แสดงผลอย่างเดียว ไม่บันทึกกลับชีต) */
function isMoneyField(name: string) {
  // ไม่รวมช่องราคาต่อหน่วย (ต่อกก./ต่อหลอด) เพราะบวกกันไม่มีความหมาย
  return /จำนวนเงิน|ยอดขาย|กำไร|ต้นทุนรวม|ต้นทุนสะสม|ราคาซื้อเข้า|ราคารับซื้อรวม/.test(name) && !/ต่อ/.test(name);
}

function toNum(v: unknown): number | null {
  const n = Number(String(v ?? "").replace(/,/g, "").trim());
  return String(v ?? "").trim() !== "" && isFinite(n) ? n : null;
}

function rowDate(v: unknown): Date | null {
  const s = cellText(v).trim();
  const d = parseThaiDate(s);
  if (d) return d;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

function isoDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

function csvCell(v: string) {
  return /[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function money(n: number) {
  return n.toLocaleString("th-TH", { maximumFractionDigits: 2 });
}

function ReportsPage() {
  const search = useSearchParams();
  const [me, setMe] = useState<Me | null>(null);
  // รายงานที่เลือกอยู่ใน URL (?module=) เพื่อให้ลิงก์จากเมนูเปิดตรงรายงานเสมอ แม้ Next จะเก็บ state ของหน้านี้ไว้
  const router = useRouter();
  const chosen = search.get("module") || "";
  const setKey = (k: string) => router.replace(`/reports?module=${encodeURIComponent(k)}`, { scroll: false });
  // ข้อมูลที่โหลดแล้ว ผูกกับรหัสรายงาน (รายงานที่เลือกยังไม่ตรง = กำลังโหลด)
  const [data, setData] = useState<{ key: string; info: ModuleInfo | null; list: ListResult | null; error: string } | null>(null);
  const [dateField, setDateField] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [statusField, setStatusField] = useState("");
  const [status, setStatus] = useState("");
  const [allCols, setAllCols] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    getMe().then(setMe);
  }, []);

  const reports = useMemo(() => (me ? REPORTS.filter((r) => canReadModule(me.role, r.key)) : []), [me]);
  // รายงานที่ไม่มีสิทธิ์หรือยังไม่ได้เลือก → ใช้รายงานแรกที่ดูได้
  const key = reports.some((r) => r.key === chosen) ? chosen : reports[0]?.key || "";

  useEffect(() => {
    if (!key) return;
    let alive = true;
    Promise.all([core<ModuleInfo>("module", { module: key }), core<ListResult>("list", { module: key, limit: 20000 })])
      .then(([m, l]) => {
        if (!alive) return;
        setData({ key, info: m, list: l, error: "" });
        const dates = m.fields.filter((f) => f.type === "date").map((f) => f.name);
        // วันที่หลักของรายงาน (ช่องที่อยู่ในตาราง) เช่น วันที่ผสมเทียม วันที่คลอด
        setDateField(dates.find((d) => m.listColumns.some((c) => c.trim() === d)) || dates[0] || "");
        setStatusField(STATUS_FIELDS.find((s) => m.fields.some((f) => f.name === s)) || "");
        setStatus("");
        setPicked([]);
        setAllCols(false);
      })
      .catch((e) => alive && setData({ key, info: null, list: null, error: e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ" }));
    return () => {
      alive = false;
    };
  }, [key]);

  const loading = !!key && data?.key !== key;
  const info = loading ? null : data?.info || null;
  const list = loading ? null : data?.list || null;
  const error = loading ? "" : data?.error || "";

  const hidden = useMemo(() => (me ? hiddenFields(me.role, key) : []), [me, key]);

  /** ทุกช่องที่มีในรายงานนี้ (ตามลำดับหัวคอลัมน์ชีต) */
  const fieldNames = useMemo(() => {
    if (!info) return [];
    const names = info.fields.map((f) => f.name);
    const first = list?.records[0];
    if (first) Object.keys(first).forEach((k) => !names.includes(k) && names.push(k));
    return names.filter((n) => !hidden.includes(n));
  }, [info, list, hidden]);

  const defaultCols = useMemo(() => {
    if (!info) return [];
    const first = list?.records[0];
    return info.listColumns.map((c) => c.trim()).filter((c) => !hidden.includes(c) && (!first || c in first || c === info.primaryKey));
  }, [info, list, hidden]);

  const cols = picked.length ? picked : allCols ? fieldNames : defaultCols;
  const label = (c: string) => info?.fields.find((f) => f.name === c)?.label || c;
  const dateFields = info ? info.fields.filter((f) => f.type === "date" && !hidden.includes(f.name)) : [];

  const statusOptions = useMemo(() => {
    if (!list || !statusField) return [];
    const vals = Array.from(new Set(list.records.map((r) => cellText(r[statusField]).trim()).filter(Boolean))).sort();
    return key === "master" ? [IN_HERD, ...vals] : vals;
  }, [list, statusField, key]);

  const rows = useMemo(() => {
    let recs = list?.records || [];
    const f = isoDate(from);
    const t = isoDate(to);
    if (dateField && (f || t)) {
      recs = recs.filter((r) => {
        const d = rowDate(r[dateField]);
        if (!d) return false;
        return (!f || d >= f) && (!t || d <= t);
      });
    }
    if (statusField && status === IN_HERD) recs = recs.filter((r) => cellText(r.cattle_id) && !OUT_STATUSES.includes(cellText(r[statusField]).trim()));
    else if (statusField && status) recs = recs.filter((r) => cellText(r[statusField]).trim() === status);
    const s = q.trim().toLowerCase();
    if (s) recs = recs.filter((r) => Object.values(r).some((v) => cellText(v).toLowerCase().includes(s)));
    return recs;
  }, [list, dateField, from, to, statusField, status, q]);

  const totals = useMemo(() => {
    const out: Record<string, number> = {};
    cols.filter(isMoneyField).forEach((c) => {
      let sum = 0;
      let any = false;
      rows.forEach((r) => {
        const n = toNum(r[c]);
        if (n !== null) {
          sum += n;
          any = true;
        }
      });
      if (any) out[c] = sum;
    });
    return out;
  }, [cols, rows]);

  const title = REPORTS.find((r) => r.key === key)?.title.replace(/^\S+\s/, "") || info?.title || "รายงาน";
  const filterText = [
    dateField && (from || to) ? `${label(dateField)} ${from ? isoToThai(from) : "…"} – ${to ? isoToThai(to) : "…"}` : "",
    statusField && status ? `${label(statusField)}: ${status}` : "",
    q.trim() ? `คำค้น: ${q.trim()}` : "",
  ].filter(Boolean).join(" · ");

  function fileName(ext: string) {
    return `รายงาน_${title}_${todayIso()}.${ext}`.replace(/[\\/:*?"<>|\s]+/g, "_");
  }

  function downloadCsv() {
    const lines = [cols.map((c) => csvCell(label(c))).join(",")];
    rows.forEach((r) => lines.push(cols.map((c) => csvCell(cellText(r[c]))).join(",")));
    if (Object.keys(totals).length) {
      lines.push(cols.map((c, i) => (c in totals ? String(totals[c]) : i === 0 ? "รวม" : "")).map(csvCell).join(","));
    }
    // ใส่ BOM ให้ Excel อ่านภาษาไทย (UTF-8) ได้ถูกต้อง
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName("csv");
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function printPdf() {
    const old = document.title;
    document.title = fileName("pdf").replace(/\.pdf$/, ""); // ชื่อไฟล์ตั้งต้นตอนบันทึกเป็น PDF
    window.print();
    setTimeout(() => (document.title = old), 500);
  }

  function toggleCol(c: string) {
    const base = cols;
    setPicked(base.includes(c) ? base.filter((x) => x !== c) : fieldNames.filter((n) => base.includes(n) || n === c));
  }

  if (!me) return <Loading />;
  if (!reports.length) return <Banner kind="error">สิทธิ์ของคุณยังไม่มีรายงานให้ส่งออก</Banner>;

  const printedAt = new Date().toLocaleString("th-TH", { dateStyle: "long", timeStyle: "short" });

  return (
    <div className="space-y-4 report-page">
      <div className="print:hidden space-y-4">
        <PageHeader title="🖨️ พิมพ์ / ส่งออกรายงาน" subtitle="เลือกรายงาน กรองข้อมูล แล้วดาวน์โหลดเป็น CSV (เปิดใน Excel) หรือบันทึกเป็น PDF">
          <button type="button" className={btnGhost} disabled={!info || loading} onClick={downloadCsv}>
            ⬇️ ดาวน์โหลด CSV
          </button>
          <button type="button" className={btnPrimary} disabled={!info || loading} onClick={printPdf}>
            🖨️ พิมพ์ / บันทึก PDF
          </button>
        </PageHeader>

        <Card>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Field label="รายงาน">
              <select className={inputCls} value={key} onChange={(e) => setKey(e.target.value)}>
                {reports.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.title}
                  </option>
                ))}
              </select>
            </Field>
            {dateFields.length > 0 && (
              <Field label="กรองตามวันที่ในช่อง">
                <select className={inputCls} value={dateField} onChange={(e) => setDateField(e.target.value)}>
                  {dateFields.map((f) => (
                    <option key={f.name} value={f.name}>
                      {f.label || f.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {dateFields.length > 0 && (
              <Field label="ตั้งแต่วันที่">
                <input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
            )}
            {dateFields.length > 0 && (
              <Field label="ถึงวันที่">
                <input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
            )}
            {statusOptions.length > 0 && (
              <Field label={label(statusField)}>
                <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">ทั้งหมด</option>
                  {statusOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="คำค้น" wide>
              <input className={inputCls} placeholder="เบอร์หู / รหัส / ชื่อฟาร์ม / ข้อความ" value={q} onChange={(e) => setQ(e.target.value)} />
            </Field>
          </div>

          {info && (
            <details className="text-sm">
              <summary className="cursor-pointer text-emerald-700">เลือกคอลัมน์ที่จะแสดง ({cols.length})</summary>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="text-xs underline text-slate-500" onClick={() => { setPicked([]); setAllCols(false); }}>
                  คอลัมน์หลัก
                </button>
                <button type="button" className="text-xs underline text-slate-500" onClick={() => { setPicked([]); setAllCols(true); }}>
                  ทุกคอลัมน์
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1">
                {fieldNames.map((c) => (
                  <label key={c} className="flex items-center gap-2 text-xs">
                    <input type="checkbox" checked={cols.includes(c)} onChange={() => toggleCol(c)} />
                    {label(c)}
                  </label>
                ))}
              </div>
            </details>
          )}
          {(from || to || status || q) && (
            <button type="button" className="text-xs underline text-slate-500" onClick={() => { setFrom(""); setTo(""); setStatus(""); setQ(""); }}>
              ล้างตัวกรอง
            </button>
          )}
        </Card>

        <p className="text-xs text-slate-500">
          ทิป: ปุ่ม “พิมพ์ / บันทึก PDF” จะเปิดหน้าพิมพ์ของเบราว์เซอร์ ให้เลือกเครื่องพิมพ์เป็น “บันทึกเป็น PDF” (Save as PDF)
          ถ้าคอลัมน์เยอะ แนะนำให้ตั้งแนวกระดาษเป็นแนวนอน
        </p>
      </div>

      {error && <Banner kind="error">{error}</Banner>}
      {loading && <Loading text="กำลังดึงข้อมูลรายงานจาก Google Sheets..." />}

      {info && list && !loading && (
        <Card className="print:border-0 print:shadow-none print:p-0">
          <div className="hidden print:block mb-2">
            <p className="text-xs">สหกรณ์การเกษตรวังชิ้น จำกัด · ระบบบริหารจัดการโคเนื้อ WC</p>
            <h1 className="text-lg font-bold">รายงาน{title}</h1>
            <p className="text-xs">
              {filterText ? `เงื่อนไข: ${filterText} · ` : ""}
              จำนวน {rows.length.toLocaleString("th-TH")} รายการ · พิมพ์เมื่อ {printedAt} โดย {me.name || me.email}
            </p>
          </div>
          <p className="text-xs text-slate-500 print:hidden">
            พบ {rows.length.toLocaleString("th-TH")} จาก {list.total.toLocaleString("th-TH")} รายการ
            {list.total > list.records.length ? ` (ดึงมา ${list.records.length.toLocaleString("th-TH")} รายการล่าสุด)` : ""}
          </p>
          {rows.length === 0 ? (
            <Empty>ไม่มีข้อมูลตามเงื่อนไขที่เลือก</Empty>
          ) : (
            <div className="overflow-auto max-h-[65vh] -mx-4 print:mx-0 print:max-h-none print:overflow-visible">
              <table className="w-full text-xs sm:text-sm report-table">
                <thead className="bg-slate-50 text-slate-500 sticky top-0 print:static">
                  <tr>
                    <th className="text-left font-medium px-3 py-2 whitespace-nowrap">#</th>
                    {cols.map((c) => (
                      <th key={c} className="text-left font-medium px-3 py-2 whitespace-nowrap">
                        {label(c)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={(info.primaryKey && r[info.primaryKey]) || i} className="border-t border-slate-100">
                      <td className="px-3 py-1.5 text-slate-400">{i + 1}</td>
                      {cols.map((c) => (
                        <td key={c} className={`px-3 py-1.5 ${c in totals ? "text-right" : ""} whitespace-nowrap print:whitespace-normal`}>
                          {cellText(r[c])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                {Object.keys(totals).length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 font-semibold">
                      <td className="px-3 py-2">รวม</td>
                      {cols.map((c) => (
                        <td key={c} className="px-3 py-2 text-right whitespace-nowrap">
                          {c in totals ? money(totals[c]) : ""}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <ReportsPage />
    </Suspense>
  );
}
