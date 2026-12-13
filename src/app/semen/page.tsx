"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { QUEUED_MSG, core, isQueued, isoToThai, todayIso, type CoreConfig } from "@/lib/core-client";
import { Banner, Card, Empty, Field, Loading, PageHeader, Stat, Tabs, btnGhost, btnPrimary, inputCls } from "../components/ui";

type Tab = "stock" | "transfer" | "ln2" | "receive";
type Val = string | number | null;

interface HubLot {
  [k: string]: Val;
  inMain: number;
  inField: number;
  expiryDays: number | null;
}
interface HubTank {
  tank: string;
  last: Record<string, string> | null;
  history: { date: string; level: string; after: string; fill: string }[];
  daysSinceMeasure: number | null;
  lots: number;
}
interface SemenHub {
  lots: HubLot[];
  tanks: HubTank[];
  thaw: { pass: number; fail: number; nodata: number };
  fieldTanks: { tank: string; total: number; lots: { lot: string; sire: string; breed: string; n: number; expiryDays: number | null }[] }[];
  transfers: Record<string, string>[];
}

const s = (v: Val | undefined) => (v === null || v === undefined ? "" : String(v));

export default function SemenPage() {
  const [tab, setTab] = useState<Tab>("stock");
  const [hub, setHub] = useState<SemenHub | null>(null);
  const [cfg, setCfg] = useState<CoreConfig | null>(null);
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);
  const canEdit = role === "admin" || role === "vet";

  const load = useCallback(async () => {
    setError("");
    try {
      const [h, c, me] = await Promise.all([
        core<SemenHub>("semenHub"),
        core<CoreConfig>("config"),
        fetch("/api/auth/me").then((r) => r.json()),
      ]);
      setHub(h);
      setCfg(c);
      setRole(me?.user?.role || "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const save = async (module: string, record: Record<string, Val>, okText: (id: string, r: Record<string, string>) => string) => {
    try {
      const res = await core<{ id: string; record: Record<string, string> }>("save", { module, record });
      if (isQueued(res)) {
        setMsg({ kind: "ok", text: QUEUED_MSG + " (ยอดคงเหลือจะอัปเดตหลังส่งสำเร็จ)" });
        return true;
      }
      setMsg({ kind: "ok", text: okText(res.id, res.record || {}) });
      await load();
      return true;
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof Error ? e.message : "บันทึกไม่สำเร็จ" });
      return false;
    }
  };

  const totals = useMemo(() => {
    if (!hub) return { left: 0, field: 0, expiring: 0, low: 0 };
    const active = hub.lots.filter((l) => Number(l["คงเหลือ (หลอด)"] || 0) > 0);
    return {
      left: active.reduce((a, l) => a + Number(l["คงเหลือ (หลอด)"] || 0), 0),
      field: hub.fieldTanks.reduce((a, t) => a + t.total, 0),
      expiring: active.filter((l) => l.expiryDays !== null && l.expiryDays <= 60).length,
      low: active.filter((l) => Number(l["คงเหลือ (หลอด)"] || 0) <= 2).length,
    };
  }, [hub]);

  return (
    <div className="space-y-4">
      <PageHeader title="คลังน้ำเชื้อ + Cold Chain" subtitle="ถังหลัก ↔ ถังสนาม · ระดับไนโตรเจนเหลว (LN2)" />
      {hub && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Stat label="คงเหลือรวม" value={`${totals.left} หลอด`} tone="emerald" />
          <Stat label="อยู่ในถังสนาม" value={`${totals.field} หลอด`} tone="blue" />
          <Stat label="ใกล้หมดอายุ (≤60 วัน)" value={`${totals.expiring} ล็อต`} tone={totals.expiring ? "amber" : "slate"} />
          <Stat label="ใกล้หมด (≤2 หลอด)" value={`${totals.low} ล็อต`} tone={totals.low ? "red" : "slate"} />
        </div>
      )}
      <Tabs<Tab>
        tabs={[
          { key: "stock", label: "🧊 คงคลัง" },
          { key: "transfer", label: "🧳 เบิก/คืนถังสนาม" },
          { key: "ln2", label: "🌡️ ระดับ LN2" },
          { key: "receive", label: "➕ รับน้ำเชื้อเข้า" },
        ]}
        value={tab}
        onChange={(k) => {
          setTab(k);
          setMsg(null);
        }}
      />
      {msg && <Banner kind={msg.kind}>{msg.text}</Banner>}
      {loading ? (
        <Loading />
      ) : error || !hub || !cfg ? (
        <Banner kind="error">{error || "โหลดข้อมูลไม่สำเร็จ"}</Banner>
      ) : (
        <>
          {tab === "stock" && <StockView hub={hub} />}
          {tab === "transfer" && <TransferView hub={hub} cfg={cfg} canEdit={canEdit} save={save} />}
          {tab === "ln2" && <Ln2View hub={hub} cfg={cfg} canEdit={canEdit} save={save} />}
          {tab === "receive" && <ReceiveView cfg={cfg} canEdit={canEdit} save={save} />}
        </>
      )}
    </div>
  );
}

type SaveFn = (module: string, record: Record<string, Val>, okText: (id: string, r: Record<string, string>) => string) => Promise<boolean>;

function StockView({ hub }: { hub: SemenHub }) {
  const [showAll, setShowAll] = useState(false);
  const lots = hub.lots.filter((l) => showAll || Number(l["คงเหลือ (หลอด)"] || 0) > 0);
  return (
    <div className="space-y-4">
      <Card title="ถังสนาม">
        {hub.fieldTanks.every((t) => t.total === 0) ? (
          <Empty>ไม่มีน้ำเชื้ออยู่ในถังสนาม</Empty>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {hub.fieldTanks.map((t) => (
              <div key={t.tank} className="border border-blue-200 bg-blue-50 rounded-xl p-3">
                <p className="font-semibold text-blue-800">
                  {t.tank} · {t.total} หลอด
                </p>
                {t.lots.map((l) => (
                  <p key={l.lot} className="text-xs text-slate-700">
                    {l.lot} · {l.sire} ({l.breed || "-"}) · {l.n} หลอด
                  </p>
                ))}
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card
        title={
          <div className="flex items-center justify-between">
            <span>ล็อตน้ำเชื้อ ({lots.length})</span>
            <label className="text-xs font-normal flex items-center gap-1">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> แสดงล็อตที่หมดแล้ว
            </label>
          </div>
        }
      >
        {lots.length === 0 ? (
          <Empty>ยังไม่มีล็อตน้ำเชื้อ</Empty>
        ) : (
          <div className="space-y-2">
            {lots.map((l) => {
              const exp = l.expiryDays;
              return (
                <div key={s(l.semen_id)} className="p-3 rounded-xl border border-slate-200 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{s(l["รหัสล็อตน้ำเชื้อ"])}</span>
                    <span className="text-slate-600">
                      {s(l["ชื่อพ่อพันธุ์"])} · {s(l["สายพันธุ์พ่อพันธุ์"]) || "-"}
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100">{s(l["สถานะล็อต"]) || "-"}</span>
                    {exp !== null && exp <= 60 && (
                      <span className={`text-xs px-2 py-0.5 rounded-full ${exp < 0 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>
                        {exp < 0 ? "หมดอายุแล้ว" : `หมดอายุใน ${exp} วัน`}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    คงเหลือ <b>{s(l["คงเหลือ (หลอด)"])}</b> หลอด (ถังหลัก {l.inMain} · ถังสนาม {l.inField}) · ใช้ไป {s(l["ใช้ไปแล้ว (หลอด)"]) || 0} · เสีย{" "}
                    {s(l["เสีย/ทิ้ง (หลอด)"]) || 0} จากรับเข้า {s(l["จำนวนรับเข้า (หลอด)"])}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {s(l["ถังไนโตรเจน"])} · กระป๋อง {s(l["กระป๋อง (Canister)"]) || "-"} · ชั้น {s(l["ก็อบเบล็ต/ชั้น"]) || "-"} · หมดอายุ {s(l["วันหมดอายุ"]) || "-"}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </Card>
      <Card title="ผลการละลายน้ำเชื้อ 180 วันล่าสุด">
        <p className="text-sm text-slate-700">
          ผ่าน {hub.thaw.pass} · ไม่ผ่าน <span className="text-red-600">{hub.thaw.fail}</span> · ไม่มีข้อมูล {hub.thaw.nodata}
        </p>
      </Card>
    </div>
  );
}

function TransferView({ hub, cfg, canEdit, save }: { hub: SemenHub; cfg: CoreConfig; canEdit: boolean; save: SaveFn }) {
  const [type, setType] = useState("เบิกไปถังสนาม");
  const [lot, setLot] = useState("");
  const [fromTank, setFromTank] = useState("");
  const [toTank, setToTank] = useState(cfg.fieldTanks[0] || "");
  const [n, setN] = useState("1");
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const lots = hub.lots.filter((l) => Number(l["คงเหลือ (หลอด)"] || 0) > 0);
  const L = lots.find((l) => s(l["รหัสล็อตน้ำเชื้อ"]) === lot);
  const mainTank = L ? s(L["ถังไนโตรเจน"]) : "";
  const fieldHas = (tank: string) => hub.fieldTanks.find((t) => t.tank === tank)?.lots.find((x) => x.lot === lot)?.n || 0;

  // ถังต้นทาง/ปลายทางตามประเภท
  const from = type === "คืนเข้าถังหลัก" ? fromTank : type === "หลอดเสีย/ทิ้ง" ? fromTank || mainTank : mainTank;
  const to = type === "เบิกไปถังสนาม" ? toTank : type === "คืนเข้าถังหลัก" ? mainTank : "";
  const available = !L ? 0 : from === mainTank ? L.inMain : fieldHas(from);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lot) return;
    setBusy(true);
    const ok = await save(
      "semen_tx",
      {
        "วันที่เบิก": isoToThai(date),
        "ประเภทการเบิก": type,
        "รหัสล็อตน้ำเชื้อ": lot,
        "จากถัง": from,
        "ไปถัง": to,
        "จำนวน (หลอด)": Number(n),
        "หมายเหตุ": note,
      },
      (id) => `บันทึก ${id}: ${type} ล็อต ${lot} ${n} หลอด (${from}${to ? " → " + to : ""})`
    );
    if (ok) {
      setN("1");
      setNote("");
    }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      {canEdit ? (
        <Card title="บันทึกการเบิก / คืน / หลอดเสีย">
          <form onSubmit={submit} className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {(cfg.options["ประเภทการเบิก"] || ["เบิกไปถังสนาม", "คืนเข้าถังหลัก", "หลอดเสีย/ทิ้ง"]).map((t) => (
                <button
                  type="button"
                  key={t}
                  onClick={() => setType(t)}
                  className={`px-3 py-2 rounded-lg border text-sm ${type === t ? "border-emerald-500 bg-emerald-50 text-emerald-800 font-semibold" : "border-slate-300 bg-white"}`}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="ล็อตน้ำเชื้อ *" wide>
                <select required className={inputCls} value={lot} onChange={(e) => setLot(e.target.value)}>
                  <option value="">— เลือกล็อต —</option>
                  {lots.map((l) => (
                    <option key={s(l["รหัสล็อตน้ำเชื้อ"])} value={s(l["รหัสล็อตน้ำเชื้อ"])}>
                      {s(l["รหัสล็อตน้ำเชื้อ"])} · {s(l["ชื่อพ่อพันธุ์"])} · ถังหลัก {l.inMain} / ถังสนาม {l.inField}
                    </option>
                  ))}
                </select>
              </Field>
              {type === "เบิกไปถังสนาม" && (
                <Field label="ไปถังสนาม *">
                  <select className={inputCls} value={toTank} onChange={(e) => setToTank(e.target.value)}>
                    {cfg.fieldTanks.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </Field>
              )}
              {(type === "คืนเข้าถังหลัก" || type === "หลอดเสีย/ทิ้ง") && (
                <Field label="จากถัง *">
                  <select className={inputCls} value={fromTank} onChange={(e) => setFromTank(e.target.value)}>
                    {type === "หลอดเสีย/ทิ้ง" && <option value="">{mainTank || "ถังหลักของล็อต"}</option>}
                    {type === "คืนเข้าถังหลัก" && <option value="">— เลือกถังสนาม —</option>}
                    {cfg.fieldTanks.map((t) => (
                      <option key={t} value={t}>
                        {t} {lot ? `(${fieldHas(t)} หลอด)` : ""}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="จำนวน (หลอด) *" hint={lot ? `${from || "-"} มีล็อตนี้ ${available} หลอด` : undefined}>
                <input type="number" min={1} step={1} required className={inputCls} value={n} onChange={(e) => setN(e.target.value)} />
              </Field>
              <Field label="วันที่">
                <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="หมายเหตุ" wide>
                <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น นำไปผสมพื้นที่บ้าน..." />
              </Field>
            </div>
            <button type="submit" disabled={busy || !lot} className={btnPrimary}>
              {busy ? "กำลังบันทึก..." : "บันทึกรายการ"}
            </button>
          </form>
        </Card>
      ) : (
        <Banner kind="info">สิทธิ์ของคุณดูข้อมูลได้อย่างเดียว</Banner>
      )}
      <Card title="รายการล่าสุด">
        {hub.transfers.length === 0 ? (
          <Empty>ยังไม่มีรายการ</Empty>
        ) : (
          <div className="space-y-1.5">
            {hub.transfers.map((t) => (
              <p key={t.tx_id} className="text-xs text-slate-700 border-b border-slate-100 pb-1.5">
                <b>{t["วันที่เบิก"]}</b> · {t["ประเภทการเบิก"]} · {t["รหัสล็อตน้ำเชื้อ"]} ({t["ชื่อพ่อพันธุ์"]}) · {t["จำนวน (หลอด)"]} หลอด · {t["จากถัง"]}
                {t["ไปถัง"] ? ` → ${t["ไปถัง"]}` : ""} · {t["ผู้เบิก"]}
              </p>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function Ln2View({ hub, cfg, canEdit, save }: { hub: SemenHub; cfg: CoreConfig; canEdit: boolean; save: SaveFn }) {
  const [tank, setTank] = useState(cfg.tanks[0] || "");
  const [date, setDate] = useState(todayIso());
  const [level, setLevel] = useState("");
  const [fill, setFill] = useState("");
  const [after, setAfter] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await save(
      "ln2",
      {
        "วันที่วัด": isoToThai(date),
        "ถังไนโตรเจน": tank,
        "ระดับ LN2 (ซม.)": level,
        "เติม LN2 (ลิตร)": fill,
        "ระดับหลังเติม (ซม.)": after,
      },
      (id, r) => `บันทึก ${id}: ${tank} ${level} ซม. → ${r["สถานะถัง"] || ""} · ${r["คาดว่าถึงขั้นต่ำ"] || ""}`
    );
    if (ok) {
      setLevel("");
      setFill("");
      setAfter("");
    }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {hub.tanks.map((t) => {
          const st = t.last?.["สถานะถัง"] || "ยังไม่มีข้อมูล";
          const tone = st.startsWith("วิกฤต") ? "border-red-300 bg-red-50" : st.startsWith("เฝ้าระวัง") ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white";
          const stale = t.daysSinceMeasure !== null && t.daysSinceMeasure > cfg.ln2.staleDays;
          return (
            <div key={t.tank} className={`p-4 rounded-2xl border ${tone}`}>
              <p className="font-semibold">{t.tank}</p>
              <p className="text-2xl font-bold mt-1">
                {t.last ? t.last["ระดับหลังเติม (ซม.)"] || t.last["ระดับ LN2 (ซม.)"] : "-"} <span className="text-sm font-normal">ซม.</span>
              </p>
              <p className="text-xs mt-1">{st}</p>
              {t.last && <p className="text-[11px] text-slate-500">{t.last["คาดว่าถึงขั้นต่ำ"]}</p>}
              <p className={`text-[11px] mt-1 ${stale ? "text-red-600 font-medium" : "text-slate-500"}`}>
                วัดล่าสุด {t.last?.["วันที่วัด"] || "-"}
                {t.daysSinceMeasure !== null ? ` (${t.daysSinceMeasure} วันก่อน)` : ""}
                {stale ? " — ควรวัดใหม่" : ""}
              </p>
              <p className="text-[11px] text-slate-500">มีน้ำเชื้อ {t.lots} ล็อต</p>
            </div>
          );
        })}
      </div>
      {canEdit && (
        <Card title="บันทึกการวัด / เติม LN2">
          <form onSubmit={submit} className="grid grid-cols-2 sm:grid-cols-5 gap-3 items-end">
            <Field label="ถัง">
              <select className={inputCls} value={tank} onChange={(e) => setTank(e.target.value)}>
                {cfg.tanks.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </Field>
            <Field label="วันที่วัด">
              <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="ระดับ LN2 (ซม.) *">
              <input type="number" step="0.1" required className={inputCls} value={level} onChange={(e) => setLevel(e.target.value)} />
            </Field>
            <Field label="เติม (ลิตร)">
              <input type="number" step="0.1" className={inputCls} value={fill} onChange={(e) => setFill(e.target.value)} />
            </Field>
            <Field label="ระดับหลังเติม (ซม.)">
              <input type="number" step="0.1" className={inputCls} value={after} onChange={(e) => setAfter(e.target.value)} />
            </Field>
            <button type="submit" disabled={busy} className={`${btnPrimary} col-span-2 sm:col-span-5 sm:w-auto`}>
              {busy ? "กำลังบันทึก..." : "บันทึกระดับ LN2"}
            </button>
          </form>
          <p className="text-[11px] text-slate-500">ระดับขั้นต่ำตั้งต้น {cfg.ln2.defaultMinCm} ซม. · ระบบคำนวณอัตราระเหยและวันที่คาดว่าจะถึงขั้นต่ำให้อัตโนมัติ</p>
        </Card>
      )}
    </div>
  );
}

function ReceiveView({ cfg, canEdit, save }: { cfg: CoreConfig; canEdit: boolean; save: SaveFn }) {
  const blank = {
    "รหัสล็อตน้ำเชื้อ": "",
    "ชื่อพ่อพันธุ์": "",
    "รหัสพ่อพันธุ์": "",
    "สายพันธุ์พ่อพันธุ์": "",
    "แหล่งที่มา/ผู้ผลิต": "",
    "วันที่รับเข้า": todayIso(),
    "วันหมดอายุ": "",
    "ถังไนโตรเจน": cfg.tanks[0] || "",
    "กระป๋อง (Canister)": "",
    "ก็อบเบล็ต/ชั้น": "",
    "จำนวนรับเข้า (หลอด)": "",
    "ราคาต่อหลอด": "",
    "หมายเหตุ": "",
  };
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof blank, v: string) => setF((p) => ({ ...p, [k]: v }));

  if (!canEdit) return <Banner kind="info">สิทธิ์ของคุณดูข้อมูลได้อย่างเดียว</Banner>;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await save(
      "semen",
      { ...f, "วันที่รับเข้า": isoToThai(f["วันที่รับเข้า"]), "วันหมดอายุ": isoToThai(f["วันหมดอายุ"]) },
      (id) => `รับน้ำเชื้อล็อต ${f["รหัสล็อตน้ำเชื้อ"]} (${id}) จำนวน ${f["จำนวนรับเข้า (หลอด)"]} หลอด เข้า ${f["ถังไนโตรเจน"]} แล้ว`
    );
    if (ok) setF(blank);
    setBusy(false);
  };

  const text = (k: keyof typeof blank, label: string, req = false, type = "text") => (
    <Field label={label + (req ? " *" : "")}>
      <input type={type} required={req} className={inputCls} value={f[k]} onChange={(e) => set(k, e.target.value)} />
    </Field>
  );

  return (
    <Card title="รับน้ำเชื้อเข้าคลัง (ล็อตใหม่)">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {text("รหัสล็อตน้ำเชื้อ", "รหัสล็อต", true)}
          {text("ชื่อพ่อพันธุ์", "ชื่อพ่อพันธุ์", true)}
          {text("รหัสพ่อพันธุ์", "รหัสพ่อพันธุ์")}
          <Field label="สายพันธุ์พ่อพันธุ์">
            <select className={inputCls} value={f["สายพันธุ์พ่อพันธุ์"]} onChange={(e) => set("สายพันธุ์พ่อพันธุ์", e.target.value)}>
              <option value="">— เลือก —</option>
              {(cfg.options["สายพันธุ์พ่อพันธุ์"] || []).map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </Field>
          {text("แหล่งที่มา/ผู้ผลิต", "แหล่งที่มา/ผู้ผลิต")}
          {text("จำนวนรับเข้า (หลอด)", "จำนวนรับเข้า (หลอด)", true, "number")}
          {text("วันที่รับเข้า", "วันที่รับเข้า", false, "date")}
          {text("วันหมดอายุ", "วันหมดอายุ", true, "date")}
          <Field label="ถังไนโตรเจน *">
            <select className={inputCls} value={f["ถังไนโตรเจน"]} onChange={(e) => set("ถังไนโตรเจน", e.target.value)}>
              {cfg.tanks.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          {text("กระป๋อง (Canister)", "กระป๋อง (Canister)")}
          {text("ก็อบเบล็ต/ชั้น", "ก็อบเบล็ต/ชั้น")}
          {text("ราคาต่อหลอด", "ราคาต่อหลอด (บาท)", false, "number")}
        </div>
        {text("หมายเหตุ", "หมายเหตุ")}
        <div className="flex gap-2">
          <button type="submit" disabled={busy} className={btnPrimary}>
            {busy ? "กำลังบันทึก..." : "บันทึกรับเข้า"}
          </button>
          <button type="button" className={btnGhost} onClick={() => setF(blank)}>
            ล้างฟอร์ม
          </button>
        </div>
      </form>
    </Card>
  );
}
