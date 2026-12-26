"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { COST_ITEMS, COST_TYPES, baht, monthLabel, toSatang, type CostBatch, type CostType, type HerdRow } from "@/lib/costs";
import { newUid } from "@/lib/offline";
import { Banner, Card, Empty, Field, Loading, PageHeader, Tabs, btnGhost, btnPrimary, inputCls } from "../components/ui";

interface Data { month: string; months: string[]; closed: boolean; takenAt: string | null; herd: HerdRow[]; batches: CostBatch[]; canWrite: boolean }

async function api<T>(url: string, method = "GET", body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method, headers: body && { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  } catch {
    throw new Error("ไม่มีสัญญาณอินเทอร์เน็ต กรุณาลองใหม่");
  }
  const j = await res.json().catch(() => ({ ok: false }));
  if (!j.ok) throw new Error(j.error || "ทำรายการไม่สำเร็จ กรุณาลองใหม่");
  return j as T;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : "ทำรายการไม่สำเร็จ");
const money = (n: number) => baht(Math.round(n * 100));
const csvCell = (v: string | number) => `"${String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;

function BatchForm({ data, type, onSaved }: { data: Data; type: CostType; onSaved: (msg: string) => Promise<void> }) {
  const [uid, setUid] = useState(newUid);
  const herd = useMemo(() => data.herd.filter((h) => h.type === type), [data.herd, type]);
  const sites = useMemo(() => {
    const m = new Map<string, number>();
    herd.forEach((h) => m.set(h.site, (m.get(h.site) || 0) + 1));
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [herd]);
  const [offSites, setOffSites] = useState<Set<string>>(new Set());
  const [offCows, setOffCows] = useState<Set<string>>(new Set());
  const [items, setItems] = useState([{ name: "ค่าอาหาร", amount: "" }]);
  const [note, setNote] = useState("");
  const [showCows, setShowCows] = useState(false);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const inSites = herd.filter((h) => !offSites.has(h.site));
  const picked = inSites.filter((h) => !offCows.has(h.cattle_id));
  const filled = items.filter((i) => i.name.trim() || i.amount.trim());
  const bad = filled.some((i) => !i.name.trim() || toSatang(i.amount) === null);
  const total = filled.reduce((s, i) => s + (toSatang(i.amount) || 0), 0);
  const existing = data.batches.filter((b) => b.type === type && !b.voidedBy);
  const ready = data.closed && filled.length > 0 && !bad && picked.length > 0 && (!existing.length || ack);

  const toggle = (set: Set<string>, k: string) => {
    const n = new Set(set);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  };
  const setItem = (i: number, k: "name" | "amount", v: string) => setItems((a) => a.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  async function submit() {
    if (!window.confirm(`ยืนยันต้นทุน ${type} เดือน${monthLabel(data.month)}\nยอดรวม ${baht(total)} บาท ÷ ${picked.length} ตัว`)) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/costs", "POST", { clientUid: uid, month: data.month, type, items: filled, cattleIds: picked.map((h) => h.cattle_id), note });
      setUid(newUid());
      setItems([{ name: "ค่าอาหาร", amount: "" }]);
      setNote("");
      setAck(false);
      await onSaved(`บันทึกต้นทุน ${type} ${baht(total)} บาท ให้โค ${picked.length} ตัวแล้ว`);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!herd.length) return <Empty>ไม่มี{type}ในเดือนนี้</Empty>;
  return (
    <Card title={`บันทึกต้นทุนรวม · ${type} ${herd.length} ตัว`}>
      <div className="space-y-2">
        <p className="text-sm text-slate-600">1. โคที่ร่วมรับต้นทุนชุดนี้ (กดเพื่อเอาออก/ใส่กลับ)</p>
        <div className="flex flex-wrap gap-2">
          {sites.map(([s, n]) => {
            const on = !offSites.has(s);
            return (
              <button key={s} type="button" aria-pressed={on} onClick={() => setOffSites((x) => toggle(x, s))}
                className={`px-3 py-1.5 rounded-full text-sm border ${on ? "bg-emerald-600 border-emerald-600 text-white" : "bg-white border-slate-300 text-slate-500 line-through"}`}>
                {s} ({n})
              </button>
            );
          })}
        </div>
        <button type="button" className="text-sm text-emerald-700 underline" onClick={() => setShowCows((v) => !v)}>
          {showCows ? "ซ่อนรายตัว" : `ดู / ตัดออกรายตัว${offCows.size ? ` (ตัดออก ${offCows.size})` : ""}`}
        </button>
        {showCows && (
          <div className="max-h-56 overflow-auto border border-slate-200 rounded-xl p-2 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-1 text-sm">
            {inSites.map((h) => (
              <label key={h.cattle_id} className="flex items-center gap-1.5 px-1 py-0.5" title={h.site}>
                <input type="checkbox" checked={!offCows.has(h.cattle_id)} onChange={() => setOffCows((x) => toggle(x, h.cattle_id))} />
                {h.tag || h.cattle_id}
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm text-slate-600">2. ยอดรวมของแต่ละรายการ (บาท)</p>
        <datalist id="cost-items">{COST_ITEMS.map((o) => <option key={o} value={o} />)}</datalist>
        {items.map((it, i) => (
          <div key={i} className="flex gap-2">
            <input aria-label={`รายการที่ ${i + 1}`} list="cost-items" maxLength={100} placeholder="รายการ" className={`${inputCls} flex-1 min-w-0`} value={it.name} onChange={(e) => setItem(i, "name", e.target.value)} />
            <input aria-label={`จำนวนเงินรายการที่ ${i + 1}`} inputMode="decimal" placeholder="0.00"
              className={`${inputCls} !w-32 text-right ${it.amount && toSatang(it.amount) === null ? "!border-red-400" : ""}`} value={it.amount} onChange={(e) => setItem(i, "amount", e.target.value)} />
            <button type="button" aria-label={`ลบรายการที่ ${i + 1}`} disabled={items.length === 1} className="px-2 text-slate-400 disabled:opacity-30" onClick={() => setItems((a) => a.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <button type="button" className={btnGhost} disabled={items.length >= 30} onClick={() => setItems((a) => [...a, { name: "", amount: "" }])}>+ เพิ่มรายการ</button>
        <Field label="หมายเหตุ"><input aria-label="หมายเหตุ" maxLength={1000} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>

      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-sm grid grid-cols-3 gap-2" aria-live="polite">
        <div><p className="text-xs text-slate-600">ยอดรวม</p><p className="font-bold text-slate-900">{baht(total)}</p></div>
        <div><p className="text-xs text-slate-600">จำนวนโค</p><p className="font-bold text-slate-900">{picked.length} ตัว</p></div>
        <div><p className="text-xs text-slate-600">ต้นทุนต่อตัว</p><p className="font-bold text-emerald-800">{picked.length && total ? baht(Math.round(total / picked.length)) : "-"}</p></div>
      </div>

      {bad && <Banner kind="warn">ตรวจรายการต้นทุน: ต้องมีชื่อรายการ และจำนวนเงินมากกว่า 0</Banner>}
      {existing.length > 0 && (
        <label className="flex items-start gap-2 text-sm bg-amber-50 border border-amber-300 rounded-xl p-3 text-amber-900">
          <input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          <span>เดือนนี้บันทึก{type}ไว้แล้ว {existing.length} ชุด รวม {money(existing.reduce((s, b) => s + b.total, 0))} บาท — ยืนยันว่าชุดใหม่นี้ไม่ซ้ำกับของเดิม</span>
        </label>
      )}
      {error && <Banner kind="error">{error}</Banner>}
      <button type="button" disabled={!ready || busy} onClick={submit} className={btnPrimary + " w-full"}>
        {busy ? "กำลังบันทึก..." : data.closed ? "ยืนยันบันทึกต้นทุน" : "บันทึกได้หลังสิ้นเดือน"}
      </button>
    </Card>
  );
}

function BatchCard({ b, canWrite, reload }: { b: CostBatch; canWrite: boolean; reload: (msg: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function cancel() {
    setBusy(true);
    setError("");
    try {
      await api("/api/costs", "PATCH", { id: b.id, reason });
      await reload(`ยกเลิกชุดที่ ${b.id} แล้ว`);
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  }
  return (
    <div className={`border border-slate-200 rounded-xl p-3 text-sm space-y-1.5 ${b.voidedBy ? "bg-slate-50 text-slate-500" : ""}`}>
      <div className="flex justify-between gap-2">
        <p className="font-semibold">ชุดที่ {b.id} · {b.type} {b.heads} ตัว {b.voidedBy && <span className="text-red-600">(ยกเลิกแล้ว)</span>}</p>
        <p className={`font-bold whitespace-nowrap ${b.voidedBy ? "line-through" : ""}`}>{money(b.total)}</p>
      </div>
      <p>{b.items.map((i) => `${i.name} ${money(i.amount)}`).join(" · ")}</p>
      <p className="text-xs text-slate-500">เฉลี่ยตัวละ {money(b.total / b.heads)} · {b.sites}{b.note ? ` · ${b.note}` : ""}</p>
      <p className="text-xs text-slate-500">{b.createdBy} · {b.createdAt}{b.voidedBy ? ` · ยกเลิกโดย ${b.voidedBy}: ${b.voidReason}` : ""}</p>
      {canWrite && !b.voidedBy && (open ? (
        <div className="space-y-2">
          <input aria-label="เหตุผลที่ยกเลิก" maxLength={500} className={inputCls} placeholder="เหตุผลที่ยกเลิก" value={reason} onChange={(e) => setReason(e.target.value)} />
          {error && <Banner kind="error">{error}</Banner>}
          <div className="flex gap-2">
            <button type="button" disabled={busy || !reason.trim()} onClick={cancel} className="px-3 py-2 rounded-xl bg-red-600 text-white text-sm disabled:opacity-50">ยืนยันยกเลิกทั้งชุด</button>
            <button type="button" onClick={() => setOpen(false)} className={btnGhost}>ไม่ยกเลิก</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="text-red-600 underline text-xs">ยกเลิกชุดนี้</button>
      ))}
    </div>
  );
}

export default function CostsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [type, setType] = useState<CostType>("แม่พันธุ์");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const load = useCallback(async (month?: string) => {
    try {
      setData(await api<Data>("/api/costs" + (month ? `?month=${month}` : "")));
      setError("");
    } catch (e) {
      setError(errText(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function exportCsv(month: string) {
    try {
      const { rows } = await api<{ rows: { cattle_id: string; tag: string; type: string; site: string; batch: number; amount: number }[] }>(`/api/costs?shares=1&month=${month}`);
      const lines = [["รหัสโค", "เบอร์หู", "ประเภท ณ สิ้นเดือน", "สถานที่", "ชุดที่", "ต้นทุน (บาท)"], ...rows.map((r) => [r.cattle_id, r.tag, r.type, r.site, r.batch, r.amount.toFixed(2)])];
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\uFEFF" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
      a.download = `ต้นทุนรายตัว_${month}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setError(errText(e));
    }
  }

  if (!data) return error ? <Banner kind="error">{error}</Banner> : <Loading />;
  const reload = async (m: string) => {
    setMsg(m);
    await load(data.month);
    window.scrollTo(0, 0);
  };
  const active = data.batches.filter((b) => !b.voidedBy);
  return (
    <div className="space-y-4">
      <PageHeader title="💰 ต้นทุนรายเดือนตามประเภทโค" subtitle="กรอกยอดรวม ระบบหารเท่ากันต่อตัว ยึดประเภทโค ณ วันสิ้นเดือน" />
      {msg && <Banner kind="ok">✅ {msg}</Banner>}
      {error && <Banner kind="error">{error}</Banner>}
      <Field label="เดือน">
        <select aria-label="เดือน" className={inputCls} value={data.month} onChange={(e) => { setMsg(""); load(e.target.value); }}>
          {data.months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
      </Field>
      {data.closed
        ? <p className="text-xs text-slate-500">ใช้ประเภทโคที่เก็บไว้เมื่อ {data.takenAt} น.</p>
        : <Banner kind="info">เดือนนี้ยังไม่สิ้นเดือน — แสดงจำนวนโคปัจจุบันให้ลองคำนวณ แต่ยังบันทึกไม่ได้ ระบบจะเก็บประเภทโคให้เช้ามืดวันที่ 1 ของเดือนถัดไป</Banner>}
      <div className="grid grid-cols-3 gap-2">
        {COST_TYPES.map((t) => (
          <div key={t} className="bg-white border border-slate-200 rounded-2xl p-3">
            <p className="text-xs text-slate-500">{t} {data.herd.filter((h) => h.type === t).length} ตัว</p>
            <p className="font-bold text-slate-900 text-sm sm:text-lg break-words">{money(active.filter((b) => b.type === t).reduce((s, b) => s + b.total, 0))}</p>
          </div>
        ))}
      </div>
      {data.canWrite ? (
        <>
          <Tabs<CostType> value={type} onChange={(t) => { setType(t); setMsg(""); }} tabs={COST_TYPES.map((t) => ({ key: t, label: t }))} />
          <BatchForm key={data.month + type} data={data} type={type} onSaved={reload} />
        </>
      ) : <Banner kind="info">บทบาทของคุณดูข้อมูลได้อย่างเดียว</Banner>}
      <Card title={`รายการที่บันทึกแล้ว · ${monthLabel(data.month)}`}>
        {data.batches.length ? data.batches.map((b) => <BatchCard key={b.id} b={b} canWrite={data.canWrite} reload={reload} />) : <Empty>ยังไม่มีรายการ</Empty>}
        {active.length > 0 && <button type="button" className={btnGhost} onClick={() => exportCsv(data.month)}>⬇️ ส่งออกต้นทุนรายตัว (Excel)</button>}
      </Card>
    </div>
  );
}
