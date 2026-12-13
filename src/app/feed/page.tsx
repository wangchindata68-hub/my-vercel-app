"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { core, getMe, type Me, type Row } from "@/lib/core-client";
import { Banner, Card, Empty, Field, Loading, PageHeader, Stat, Tabs, btnGhost, btnPrimary, inputCls } from "../components/ui";

interface Hub {
  ingredients: Row[];
  qcLatest: Record<string, { result: string; reason: string; date: string; lot: string }>;
  formulas: Row[];
  groups: string[];
}

interface Ing {
  name: string;
  type: string;
  dm: number;
  cp: number;
  tdn: number;
  price: number;
  max: number | null;
}

type Tab = "calc" | "formulas";

const n = (v: unknown) => {
  const x = Number(String(v ?? "").replace(/,/g, ""));
  return isFinite(x) ? x : 0;
};
const r1 = (x: number) => Math.round(x * 10) / 10;

function mix(items: { name: string; pct: number }[], map: Record<string, Ing>) {
  let tot = 0, dmW = 0, cpW = 0, tdnW = 0, cost = 0;
  items.forEach((it) => {
    const ing = map[it.name];
    if (!ing || it.pct <= 0) return;
    tot += it.pct;
    const dmPart = (it.pct * ing.dm) / 100;
    dmW += dmPart;
    cpW += (dmPart * ing.cp) / 100;
    tdnW += (dmPart * ing.tdn) / 100;
    cost += it.pct * ing.price;
  });
  return {
    total: r1(tot),
    dm: tot ? r1((dmW / tot) * 100) : 0,
    cp: dmW ? r1((cpW / dmW) * 100) : 0,
    tdn: dmW ? r1((tdnW / dmW) * 100) : 0,
    costPerKg: tot ? Math.round((cost / tot) * 100) / 100 : 0,
  };
}

export default function FeedPage() {
  const [hub, setHub] = useState<Hub | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState<Tab>("calc");
  const [pct, setPct] = useState<Record<string, string>>({});
  const [meta, setMeta] = useState({ formula_id: "", name: "", targetCp: "12", group: "", status: "ใช้งาน", note: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [u, h] = await Promise.all([getMe(), core<Hub>("feedHub")]);
      setMe(u);
      setHub(h);
    } catch (e) {
      setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const ings = useMemo<Ing[]>(
    () =>
      (hub?.ingredients || [])
        .map((r) => ({
          name: String(r["ชื่อวัตถุดิบ"] || "").trim(),
          type: String(r["ประเภทวัตถุดิบ"] || ""),
          dm: n(r["วัตถุแห้ง DM (%)"]),
          cp: n(r["โปรตีน CP (%DM)"]),
          tdn: n(r["TDN (%DM)"]),
          price: n(r["ราคาต่อกก. (บาท)"]),
          max: String(r["ใช้ได้สูงสุด (%)"] ?? "").trim() ? n(r["ใช้ได้สูงสุด (%)"]) : null,
        }))
        .filter((i) => i.name),
    [hub]
  );
  const map = useMemo(() => Object.fromEntries(ings.map((i) => [i.name, i])), [ings]);
  const items = useMemo(() => Object.entries(pct).map(([name, v]) => ({ name, pct: n(v) })).filter((i) => i.pct > 0), [pct]);
  const res = useMemo(() => mix(items, map), [items, map]);

  const canEdit = me?.role === "admin" || me?.role === "vet";
  const target = n(meta.targetCp);
  const warnings: string[] = [];
  items.forEach((it) => {
    const ing = map[it.name];
    if (ing?.max !== null && ing?.max !== undefined && it.pct > ing.max) warnings.push(`${it.name} ใช้ ${it.pct}% เกินแนะนำ ${ing.max}%`);
    const qc = hub?.qcLatest[it.name];
    if (qc && /ไม่ผ่าน/.test(qc.result)) warnings.push(`${it.name}: QC ล่าสุด "${qc.result}" (${qc.date}) — ${qc.reason}`);
  });

  function loadFormula(f: Row) {
    let list: { name: string; pct: number }[] = [];
    try {
      list = JSON.parse(String(f["ส่วนผสม (JSON)"] || "[]"));
    } catch {}
    setPct(Object.fromEntries(list.map((i) => [i.name, String(i.pct)])));
    setMeta({
      formula_id: String(f.formula_id || ""),
      name: String(f["ชื่อสูตร"] || ""),
      targetCp: String(f["โปรตีนเป้าหมาย (%)"] || ""),
      group: String(f["กลุ่มโค/คอก"] || ""),
      status: String(f["สถานะสูตร"] || "ใช้งาน"),
      note: String(f["หมายเหตุ"] || ""),
    });
    setTab("calc");
    setMsg("");
  }

  async function save(asNew: boolean) {
    if (!meta.name.trim()) return setMsg("กรุณาตั้งชื่อสูตร");
    if (Math.abs(res.total - 100) > 0.5) return setMsg(`สัดส่วนรวมต้องเท่ากับ 100% (ตอนนี้ ${res.total}%)`);
    setSaving(true);
    setMsg("");
    try {
      const r = await core<{ id?: string }>("saveTmr", { ...meta, formula_id: asNew ? "" : meta.formula_id, items });
      setMsg(`บันทึกสูตรสำเร็จ — ${r.id || ""}`);
      if (r.id) setMeta((m) => ({ ...m, formula_id: String(r.id) }));
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }

  if (error)
    return (
      <div className="space-y-4">
        <PageHeader title="อาหาร TMR" />
        <Banner kind="error">{error}</Banner>
      </div>
    );
  if (!hub) return <Loading />;

  return (
    <div className="space-y-4">
      <PageHeader title="🌾 อาหาร TMR + QC" subtitle="คำนวณสูตรบนฐานวัตถุแห้ง (DM) — ต้นทุนรายตัวยังให้ฝ่ายบัญชีกรอกเอง">
        <Link href="/m/feed_ing" className={btnGhost}>วัตถุดิบ</Link>
        <Link href="/m/feed_qc" className={btnGhost}>QC วัตถุดิบ</Link>
      </PageHeader>
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "calc", label: "คำนวณสูตร" },
          { key: "formulas", label: `สูตรที่บันทึก (${hub.formulas.length})` },
        ]}
      />
      {msg && <Banner kind={/สำเร็จ/.test(msg) ? "ok" : "warn"}>{msg}</Banner>}

      {tab === "calc" ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <Stat label="สัดส่วนรวม" value={`${res.total}%`} tone={Math.abs(res.total - 100) <= 0.5 ? "emerald" : "red"} />
            <Stat label="โปรตีน CP (%DM)" value={res.cp} sub={`เป้า ${meta.targetCp || "-"}%`} tone={target && res.cp >= target ? "emerald" : "amber"} />
            <Stat label="TDN (%DM)" value={res.tdn} />
            <Stat label="วัตถุแห้ง" value={`${res.dm}%`} />
            <Stat label="ต้นทุน/กก." value={`${res.costPerKg} บ.`} tone="blue" />
          </div>
          {warnings.length > 0 && (
            <Banner kind="warn">
              {warnings.map((w) => (
                <div key={w}>⚠️ {w}</div>
              ))}
            </Banner>
          )}
          <Card title="ส่วนผสม (% น้ำหนักตามที่ให้จริง)">
            {ings.length === 0 ? (
              <Empty>ยังไม่มีวัตถุดิบ — เพิ่มที่เมนู “วัตถุดิบ” ก่อน</Empty>
            ) : (
              <div className="overflow-x-auto -mx-4">
                <table className="w-full text-xs sm:text-sm">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-2">วัตถุดิบ</th>
                      <th className="text-right px-3 py-2">DM%</th>
                      <th className="text-right px-3 py-2">CP</th>
                      <th className="text-right px-3 py-2">TDN</th>
                      <th className="text-right px-3 py-2">บาท/กก.</th>
                      <th className="text-left px-3 py-2">QC ล่าสุด</th>
                      <th className="text-right px-3 py-2 w-24">%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ings.map((i) => {
                      const qc = hub.qcLatest[i.name];
                      return (
                        <tr key={i.name} className="border-t border-slate-100">
                          <td className="px-3 py-1.5">
                            {i.name}
                            <span className="text-[10px] text-slate-400 ml-1">{i.type}</span>
                          </td>
                          <td className="text-right px-3">{i.dm}</td>
                          <td className="text-right px-3">{i.cp}</td>
                          <td className="text-right px-3">{i.tdn}</td>
                          <td className="text-right px-3">{i.price}</td>
                          <td className={`px-3 text-[11px] ${qc && /ไม่ผ่าน/.test(qc.result) ? "text-red-600" : "text-slate-500"}`}>{qc ? `${qc.result} (${qc.date})` : "-"}</td>
                          <td className="px-3 py-1">
                            <input
                              className={`${inputCls} text-right py-1`}
                              inputMode="decimal"
                              value={pct[i.name] ?? ""}
                              onChange={(e) => setPct((p) => ({ ...p, [i.name]: e.target.value }))}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          {canEdit && (
            <Card title={meta.formula_id ? `บันทึกสูตร ${meta.formula_id}` : "บันทึกเป็นสูตร"}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="ชื่อสูตร *">
                  <input className={inputCls} value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} />
                </Field>
                <Field label="โปรตีนเป้าหมาย (%)">
                  <input className={inputCls} inputMode="decimal" value={meta.targetCp} onChange={(e) => setMeta({ ...meta, targetCp: e.target.value })} />
                </Field>
                <Field label="กลุ่มโค/คอก">
                  <select className={inputCls} value={meta.group} onChange={(e) => setMeta({ ...meta, group: e.target.value })}>
                    <option value="">— ไม่ระบุ —</option>
                    {meta.group && !hub.groups.includes(meta.group) && <option value={meta.group}>{meta.group}</option>}
                    {hub.groups.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="สถานะสูตร">
                  <select className={inputCls} value={meta.status} onChange={(e) => setMeta({ ...meta, status: e.target.value })}>
                    <option>ใช้งาน</option>
                    <option>เลิกใช้</option>
                  </select>
                </Field>
                <Field label="หมายเหตุ" wide>
                  <input className={inputCls} value={meta.note} onChange={(e) => setMeta({ ...meta, note: e.target.value })} />
                </Field>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnPrimary} disabled={saving} onClick={() => save(false)}>
                  {saving ? "กำลังบันทึก..." : meta.formula_id ? "บันทึกทับสูตรนี้" : "บันทึกสูตร"}
                </button>
                {meta.formula_id && (
                  <button type="button" className={btnGhost} disabled={saving} onClick={() => save(true)}>
                    บันทึกเป็นสูตรใหม่
                  </button>
                )}
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() => {
                    setPct({});
                    setMeta({ formula_id: "", name: "", targetCp: "12", group: "", status: "ใช้งาน", note: "" });
                  }}
                >
                  ล้าง
                </button>
              </div>
            </Card>
          )}
        </>
      ) : (
        <Card>
          {hub.formulas.length === 0 ? (
            <Empty>ยังไม่มีสูตรที่บันทึก</Empty>
          ) : (
            <ul className="divide-y divide-slate-100">
              {hub.formulas.map((f) => (
                <li key={f.formula_id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">
                      {f["ชื่อสูตร"]} <span className="text-xs text-slate-400">{f.formula_id}</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      CP {f["โปรตีนที่คำนวณได้ (%DM)"]}% · TDN {f["TDN (%DM)"]}% · {f["ต้นทุนต่อกก. (บาท)"]} บ./กก. · {f["กลุ่มโค/คอก"] || "-"} · {f["สถานะสูตร"]}
                    </p>
                  </div>
                  <button type="button" className={btnGhost} onClick={() => loadFormula(f)}>
                    เปิด
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
