"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  QUEUED_MSG,
  core,
  isQueued,
  isoToThai,
  todayIso,
  type CattleOption,
  type CoreConfig,
  type Row,
} from "@/lib/core-client";
import {
  Banner,
  Card,
  CowPicker,
  Empty,
  Field,
  Loading,
  PageHeader,
  Tabs,
  btnGhost,
  btnPrimary,
  inputCls,
} from "../components/ui";

type Tab = "ai" | "sync" | "history";

interface HubLot {
  [k: string]: string | number | null;
  inMain: number;
  inField: number;
  expiryDays: number | null;
}
interface SemenHub {
  lots: HubLot[];
  fieldTanks: { tank: string; total: number; lots: { lot: string; n: number }[] }[];
}
interface PendingStep {
  [k: string]: string | number | null;
  hoursToDue: number | null;
}
interface SyncBoard {
  pending: PendingStep[];
  programs: { program_id: string; protocol: string; cowCount: number; cows: string; total: number; done: number; skipped: number; onTime: number; start: string }[];
  serverTime: string;
}

const EMPTY_AI = {
  heatDate: "",
  aiDate: todayIso(),
  aiTime: "",
  lot: "",
  tank: "",
  straws: "1",
  tech: "",
  heatSigns: "",
  thawTime: "",
  thawTemp: "",
  thawSec: "",
  insertTime: "",
  note: "",
  syncProgram: "",
};

export default function BreedingPage() {
  const [tab, setTab] = useState<Tab>("ai");
  const [cows, setCows] = useState<CattleOption[]>([]);
  const [cfg, setCfg] = useState<CoreConfig | null>(null);
  const [hub, setHub] = useState<SemenHub | null>(null);
  const [board, setBoard] = useState<SyncBoard | null>(null);
  const [history, setHistory] = useState<Row[]>([]);
  const [me, setMe] = useState<{ name: string; role: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);

  const canEdit = me?.role === "admin" || me?.role === "vet";

  const loadAll = useCallback(async () => {
    setError("");
    try {
      const [c, conf, h, b, hist, meRes] = await Promise.all([
        core<CattleOption[]>("cattleOptions"),
        core<CoreConfig>("config"),
        core<SemenHub>("semenHub"),
        core<SyncBoard>("syncBoard"),
        core<{ records: Row[] }>("list", { module: "ai", limit: 150 }),
        fetch("/api/auth/me").then((r) => r.json()),
      ]);
      setCows(c);
      setCfg(conf);
      setHub(h);
      setBoard(b);
      setHistory(hist.records || []);
      if (meRes?.user) setMe(meRes.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  return (
    <div className="space-y-4">
      <PageHeader title="ผสมเทียม" subtitle="บันทึกผสมเทียม · โปรแกรมเหนี่ยวนำการเป็นสัด + ยืนยัน RFID ทุกขั้น" />
      <Tabs<Tab>
        tabs={[
          { key: "ai", label: "🧬 บันทึกผสมเทียม" },
          { key: "sync", label: `⏱️ เหนี่ยวนำการเป็นสัด${board ? ` (${board.pending.length})` : ""}` },
          { key: "history", label: "📋 ประวัติล่าสุด" },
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
      ) : error ? (
        <Banner kind="error">{error}</Banner>
      ) : (
        <>
          {tab === "ai" && cfg && hub && (
            <AiForm
              cows={cows}
              cfg={cfg}
              hub={hub}
              me={me}
              canEdit={canEdit}
              onSaved={async (text) => {
                setMsg({ kind: "ok", text });
                await loadAll();
              }}
              onError={(text) => setMsg({ kind: "error", text })}
            />
          )}
          {tab === "sync" && cfg && board && (
            <SyncPanel
              cows={cows}
              cfg={cfg}
              board={board}
              canEdit={canEdit}
              onDone={async (text, kind = "ok") => {
                setMsg({ kind, text });
                await loadAll();
              }}
              onError={(text) => setMsg({ kind: "error", text })}
              onGoAi={() => setTab("ai")}
            />
          )}
          {tab === "history" && <AiHistory rows={history} />}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ฟอร์มบันทึกผสมเทียม
// ---------------------------------------------------------------------------
function AiForm({
  cows,
  cfg,
  hub,
  me,
  canEdit,
  onSaved,
  onError,
}: {
  cows: CattleOption[];
  cfg: CoreConfig;
  hub: SemenHub;
  me: { name: string } | null;
  canEdit: boolean;
  onSaved: (t: string) => void;
  onError: (t: string) => void;
}) {
  const [cow, setCow] = useState<CattleOption | null>(null);
  const [f, setF] = useState({ ...EMPTY_AI });
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof EMPTY_AI, v: string) => setF((p) => ({ ...p, [k]: v }));

  // ล็อตที่ยังใช้ได้ (มีคงเหลือและไม่หมดอายุ) เรียงตามวันหมดอายุ (FEFO)
  const lots = useMemo(
    () =>
      hub.lots
        .filter((l) => Number(l["คงเหลือ (หลอด)"] || 0) > 0 && !(l.expiryDays !== null && l.expiryDays < 0))
        .sort((a, b) => (a.expiryDays ?? 99999) - (b.expiryDays ?? 99999)),
    [hub]
  );
  const lot = lots.find((l) => l["รหัสล็อตน้ำเชื้อ"] === f.lot);

  // ยอดของล็อตที่เลือก แยกตามถัง
  const tankBalances = useMemo(() => {
    if (!lot) return [] as { tank: string; n: number }[];
    const out = [{ tank: String(lot["ถังไนโตรเจน"] || "ถังหลัก"), n: Number(lot.inMain) || 0 }];
    hub.fieldTanks.forEach((t) => {
      const x = t.lots.find((y) => y.lot === f.lot);
      if (x && x.n > 0) out.push({ tank: t.tank, n: x.n });
    });
    return out;
  }, [lot, hub, f.lot]);

  useEffect(() => {
    if (!f.tech && me?.name) setF((p) => ({ ...p, tech: me.name }));
  }, [me, f.tech]);

  useEffect(() => {
    // เลือกถังให้อัตโนมัติ: ถ้ามีในถังสนามให้ใช้ถังสนามก่อน ไม่งั้นใช้ถังหลัก
    if (!lot) return;
    const field = tankBalances.find((t, i) => i > 0 && t.n > 0);
    setF((p) => ({ ...p, tank: field ? field.tank : tankBalances[0]?.tank || "" }));
  }, [f.lot]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedTankLeft = tankBalances.find((t) => t.tank === f.tank)?.n ?? 0;
  const thaw = cfg.thaw;
  const thawWarn: string[] = [];
  if (f.thawTemp && (Number(f.thawTemp) < thaw.waterMin || Number(f.thawTemp) > thaw.waterMax))
    thawWarn.push(`อุณหภูมิน้ำควร ${thaw.waterMin}–${thaw.waterMax}°C`);
  if (f.thawSec && (Number(f.thawSec) < thaw.secMin || Number(f.thawSec) > thaw.secMax))
    thawWarn.push(`เวลาละลายควร ${thaw.secMin}–${thaw.secMax} วินาที`);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cow) return onError("กรุณาเลือกโค (ยิง RFID หรือพิมพ์เบอร์หู)");
    if (!f.lot) return onError("กรุณาเลือกล็อตน้ำเชื้อ");
    const n = Number(f.straws);
    if (!(n >= 1) || Math.floor(n) !== n) return onError("จำนวนหลอดต้องเป็นจำนวนเต็มตั้งแต่ 1");
    if (n > selectedTankLeft) return onError(`${f.tank} มีล็อตนี้เหลือ ${selectedTankLeft} หลอด ไม่พอ`);
    setSaving(true);
    try {
      const record: Record<string, string | number> = {
        cattle_id: cow.cattle_id,
        cow_tag_no: cow.cow_tag_no,
        "วันที่พบอาการเป็นสัด": isoToThai(f.heatDate),
        "วันที่ผสมเทียม": isoToThai(f.aiDate),
        "เวลาผสม": f.aiTime,
        "รหัสล็อตน้ำเชื้อ": f.lot,
        "ถังที่ใช้": f.tank,
        "จำนวนหลอดที่ใช้": n,
        "ผู้ผสมเทียม": f.tech,
        "อาการเป็นสัดที่พบ": f.heatSigns,
        "เวลาละลายน้ำเชื้อ": f.thawTime,
        "อุณหภูมิน้ำละลาย (°C)": f.thawTemp,
        "ระยะเวลาละลาย (วินาที)": f.thawSec,
        "เวลาสอดน้ำเชื้อ": f.insertTime,
        "หมายเหตุ": f.note,
        sync_program_id: f.syncProgram,
      };
      const res = await core<{ id: string; record: Row }>("save", { module: "ai", record });
      const r = res.record || {};
      if (isQueued(res)) {
        onSaved(`${QUEUED_MSG} · ผสมเทียมเบอร์หู ${cow.cow_tag_no} (${n} หลอด จาก ${f.tank})`);
        setCow(null);
        setF({ ...EMPTY_AI, tech: f.tech });
        return;
      }
      onSaved(
        `บันทึกผสมเทียม ${res.id} ของเบอร์หู ${cow.cow_tag_no} แล้ว · หักน้ำเชื้อ ${n} หลอดจาก ${f.tank}` +
          (r["วันที่ควรตรวจท้อง"] ? ` · ตรวจท้องวันที่ ${r["วันที่ควรตรวจท้อง"]}` : "") +
          (r["ประเมินเทคนิคการละลาย"] ? ` · การละลาย: ${r["ประเมินเทคนิคการละลาย"]}` : "")
      );
      setCow(null);
      setF({ ...EMPTY_AI, tech: f.tech });
    } catch (err) {
      onError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  if (!canEdit) return <Banner kind="info">สิทธิ์ของคุณดูข้อมูลได้อย่างเดียว (บันทึกได้เฉพาะสัตวบาล/ผู้ดูแลระบบ)</Banner>;

  return (
    <form onSubmit={submit} className="space-y-4">
      <Card title="1) โคที่ผสม">
        <CowPicker cows={cows} value={cow} onChange={setCow} filter={(c) => c.sex.includes("เมีย")} />
        {cow && cow.status === "ตั้งท้อง" && <Banner kind="warn">โคตัวนี้มีสถานะ “ตั้งท้อง” — ตรวจสอบก่อนผสม</Banner>}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="วันที่พบอาการเป็นสัด">
            <input type="date" className={inputCls} value={f.heatDate} onChange={(e) => set("heatDate", e.target.value)} />
          </Field>
          <Field label="วันที่ผสมเทียม *">
            <input type="date" required className={inputCls} value={f.aiDate} onChange={(e) => set("aiDate", e.target.value)} />
          </Field>
          <Field label="เวลาผสม">
            <input type="time" className={inputCls} value={f.aiTime} onChange={(e) => set("aiTime", e.target.value)} />
          </Field>
          <Field label="อาการเป็นสัดที่พบ" wide>
            <input className={inputCls} value={f.heatSigns} placeholder="เช่น ยืนนิ่งให้ขึ้นทับ, เมือกใส" onChange={(e) => set("heatSigns", e.target.value)} />
          </Field>
          <Field label="ผู้ผสมเทียม">
            <input className={inputCls} value={f.tech} onChange={(e) => set("tech", e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card title="2) น้ำเชื้อที่ใช้">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="ล็อตน้ำเชื้อ *" wide hint="เรียงตามวันหมดอายุใกล้สุดก่อน (FEFO)">
            <select className={inputCls} value={f.lot} onChange={(e) => set("lot", e.target.value)}>
              <option value="">— เลือกล็อต —</option>
              {lots.map((l) => (
                <option key={String(l["รหัสล็อตน้ำเชื้อ"])} value={String(l["รหัสล็อตน้ำเชื้อ"])}>
                  {l["รหัสล็อตน้ำเชื้อ"]} · {l["ชื่อพ่อพันธุ์"]} ({l["สายพันธุ์พ่อพันธุ์"] || "-"}) · เหลือ {l["คงเหลือ (หลอด)"]} หลอด
                  {l.expiryDays !== null && l.expiryDays <= 60 ? ` · หมดอายุใน ${l.expiryDays} วัน` : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="จำนวนหลอดที่ใช้ *">
            <input type="number" min={1} step={1} className={inputCls} value={f.straws} onChange={(e) => set("straws", e.target.value)} />
          </Field>
          {lot && (
            <Field label="ถังที่ใช้ *" wide>
              <div className="flex flex-wrap gap-2">
                {tankBalances.map((t) => (
                  <button
                    type="button"
                    key={t.tank}
                    disabled={t.n <= 0}
                    onClick={() => set("tank", t.tank)}
                    className={`px-3 py-2 rounded-lg border text-sm ${
                      f.tank === t.tank ? "border-emerald-500 bg-emerald-50 text-emerald-800 font-semibold" : "border-slate-300 bg-white"
                    } disabled:opacity-40`}
                  >
                    {t.tank} · {t.n} หลอด
                  </button>
                ))}
              </div>
            </Field>
          )}
        </div>
        {hub.lots.length === 0 && <Banner kind="warn">ยังไม่มีล็อตน้ำเชื้อในคลัง — เพิ่มที่เมนู “คลังน้ำเชื้อ” ก่อน</Banner>}
      </Card>

      <Card title={<>3) การละลายน้ำเชื้อ <span className="text-xs font-normal text-slate-500">มาตรฐาน {thaw.waterMin}–{thaw.waterMax}°C · {thaw.secMin}–{thaw.secMax} วินาที · ละลายถึงสอดไม่เกิน {thaw.maxMinutesToAI} นาที</span></>}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="เวลาละลาย">
            <input type="time" className={inputCls} value={f.thawTime} onChange={(e) => set("thawTime", e.target.value)} />
          </Field>
          <Field label="อุณหภูมิน้ำ (°C)">
            <input type="number" step="0.1" className={inputCls} value={f.thawTemp} onChange={(e) => set("thawTemp", e.target.value)} />
          </Field>
          <Field label="ละลายนาน (วินาที)">
            <input type="number" className={inputCls} value={f.thawSec} onChange={(e) => set("thawSec", e.target.value)} />
          </Field>
          <Field label="เวลาสอดน้ำเชื้อ">
            <input type="time" className={inputCls} value={f.insertTime} onChange={(e) => set("insertTime", e.target.value)} />
          </Field>
        </div>
        {thawWarn.length > 0 && <Banner kind="warn">{thawWarn.join(" · ")}</Banner>}
        <Field label="หมายเหตุ">
          <input className={inputCls} value={f.note} onChange={(e) => set("note", e.target.value)} />
        </Field>
        {f.syncProgram && <p className="text-xs text-blue-700">เชื่อมกับโปรแกรมเหนี่ยวนำ {f.syncProgram}</p>}
      </Card>

      <button type="submit" disabled={saving} className={`${btnPrimary} w-full sm:w-auto`}>
        {saving ? "กำลังบันทึก..." : "บันทึกผสมเทียม"}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// โปรแกรมเหนี่ยวนำการเป็นสัด + ยืนยัน RFID
// ---------------------------------------------------------------------------
function SyncPanel({
  cows,
  cfg,
  board,
  canEdit,
  onDone,
  onError,
  onGoAi,
}: {
  cows: CattleOption[];
  cfg: CoreConfig;
  board: SyncBoard;
  canEdit: boolean;
  onDone: (t: string, kind?: "ok" | "warn") => void;
  onError: (t: string) => void;
  onGoAi: () => void;
}) {
  const [scan, setScan] = useState("");
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [proto, setProto] = useState(cfg.protocols[0]?.key || "");
  const [start, setStart] = useState(`${todayIso()}T08:00`);
  const [picked, setPicked] = useState<CattleOption[]>([]);
  const addPicked = (c: CattleOption | null) => {
    if (c) setPicked((p) => (p.some((x) => x.cattle_id === c.cattle_id) ? p : [...p, c]));
  };

  const confirm = async (stepId: string, rfid: string) => {
    if (!rfid.trim()) return onError("กรุณายิง RFID / ไมโครชิปของโคเพื่อยืนยัน");
    setBusy(true);
    try {
      const r = await core<{ cow_tag_no: string; stepNo: string; stepName: string; deviation: number; tolerance: number; within: boolean; needAi: boolean }>(
        "confirmSync",
        { stepId, rfid: rfid.trim() }
      );
      setScan("");
      if (isQueued(r)) {
        onDone(`${QUEUED_MSG} · ยืนยันขั้นเหนี่ยวนำ (RFID ${rfid.trim()}) — ระบบจะตรวจเวลาที่คลาดเคลื่อนตอนส่ง`, "warn");
        return;
      }
      onDone(
        `✔ เบอร์หู ${r.cow_tag_no} ขั้นที่ ${r.stepNo} “${r.stepName}” — คลาดเคลื่อน ${r.deviation} ชม. ${
          r.within ? "(อยู่ในกรอบเวลา)" : `(เกินกรอบ ±${r.tolerance} ชม.)`
        }${r.needAi ? " · ขั้นนี้เป็นการผสมเทียม ให้บันทึกที่แท็บ “บันทึกผสมเทียม” ด้วย" : ""}`,
        r.within ? "ok" : "warn"
      );
      if (r.needAi) onGoAi();
    } catch (e) {
      onError(e instanceof Error ? e.message : "ยืนยันไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  const skip = async (stepId: string, tag: string) => {
    const reason = window.prompt(`เหตุผลที่ข้ามขั้นตอนของเบอร์หู ${tag}`);
    if (!reason) return;
    setBusy(true);
    try {
      const r = await core("skipSync", { stepId, reason });
      onDone(isQueued(r) ? `${QUEUED_MSG} · ข้ามขั้นตอนของเบอร์หู ${tag}` : `ข้ามขั้นตอนของเบอร์หู ${tag} แล้ว`);
    } catch (e) {
      onError(e instanceof Error ? e.message : "ทำรายการไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (!picked.length) return onError("กรุณาเลือกโคอย่างน้อย 1 ตัว");
    setBusy(true);
    try {
      const r = await core<{ program_id: string; count: number; steps: number; skipped: string[] }>("createSync", {
        protocol: proto,
        start,
        cattleIds: picked.map((c) => c.cattle_id),
      });
      setPicked([]);
      setShowCreate(false);
      onDone(
        `สร้างโปรแกรม ${r.program_id} แล้ว: ${r.count} ตัว ${r.steps} ขั้นตอน` +
          (r.skipped?.length ? ` · ไม่ได้เข้าโปรแกรม: ${r.skipped.join(", ")}` : ""),
        r.skipped?.length ? "warn" : "ok"
      );
    } catch (e) {
      onError(e instanceof Error ? e.message : "สร้างโปรแกรมไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  const selProto = cfg.protocols.find((p) => p.key === proto);
  const now = Date.now();

  return (
    <div className="space-y-4">
      {canEdit && (
        <Card title="ยิง RFID เพื่อยืนยันขั้นตอนที่ถึงกำหนด">
          <div className="flex gap-2">
            <input
              className={inputCls}
              value={scan}
              autoFocus
              placeholder="ยิง RFID / พิมพ์เบอร์หู แล้วกด Enter"
              onChange={(e) => setScan(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  confirm("", scan);
                }
              }}
            />
            <button type="button" disabled={busy} className={btnPrimary} onClick={() => confirm("", scan)}>
              ยืนยัน
            </button>
          </div>
          <p className="text-[11px] text-slate-500">ระบบจะหาขั้นตอนที่ใกล้กำหนดที่สุดของโคตัวที่สแกน และไม่ยอมให้ข้ามลำดับขั้น</p>
        </Card>
      )}

      <Card title={`ขั้นตอนที่รอดำเนินการ (${board.pending.length})`}>
        {board.pending.length === 0 ? (
          <Empty>ไม่มีขั้นตอนค้าง</Empty>
        ) : (
          <div className="space-y-2">
            {board.pending.slice(0, 60).map((s) => {
              const h = s.hoursToDue;
              const tol = Number(s["ยอมคลาดเคลื่อน (ชม.)"] || 0);
              const tone =
                h === null ? "bg-slate-50" : h < -tol ? "bg-red-50 border-red-200" : Math.abs(h) <= tol ? "bg-emerald-50 border-emerald-200" : "bg-white";
              return (
                <div key={String(s.step_id)} className={`p-3 rounded-xl border border-slate-200 text-sm flex flex-wrap items-center justify-between gap-2 ${tone}`}>
                  <div>
                    <p className="font-semibold">
                      เบอร์หู {s.cow_tag_no} · ขั้นที่ {s["ขั้นที่"]} {s["ขั้นตอน"]}
                    </p>
                    <p className="text-xs text-slate-600">
                      {s["ยา"]} {s["ขนาดยา"]} · {s["วิธีให้"]}
                    </p>
                    <p className="text-xs text-slate-500">
                      กำหนด {s["กำหนดเวลา"]} (±{tol} ชม.){" "}
                      {h !== null && (h >= 0 ? `· อีก ${h} ชม.` : <span className="text-red-600 font-medium">· เลยมา {Math.abs(h)} ชม.</span>)}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex gap-2">
                      <button type="button" disabled={busy} className={btnGhost} onClick={() => skip(String(s.step_id), String(s.cow_tag_no))}>
                        ข้าม
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        className={btnPrimary}
                        onClick={() => {
                          const rfid = window.prompt(`ยิง RFID ของเบอร์หู ${s.cow_tag_no} เพื่อยืนยัน`, "");
                          if (rfid) confirm(String(s.step_id), rfid);
                        }}
                      >
                        ยืนยัน RFID
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <p className="text-[11px] text-slate-400">เวลาเซิร์ฟเวอร์ {board.serverTime} · โหลดเมื่อ {new Date(now).toLocaleTimeString("th-TH")}</p>
      </Card>

      {canEdit && (
        <Card title="เริ่มโปรแกรมเหนี่ยวนำใหม่">
          {!showCreate ? (
            <button type="button" className={btnGhost} onClick={() => setShowCreate(true)}>
              + สร้างโปรแกรม
            </button>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="โปรแกรม">
                  <select className={inputCls} value={proto} onChange={(e) => setProto(e.target.value)}>
                    {cfg.protocols.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="วัน-เวลาเริ่ม (ขั้นที่ 1)">
                  <input type="datetime-local" className={inputCls} value={start} onChange={(e) => setStart(e.target.value)} />
                </Field>
              </div>
              {selProto && (
                <ol className="text-xs text-slate-600 list-decimal pl-5 space-y-0.5">
                  {selProto.steps.map((s, i) => (
                    <li key={i}>
                      ชม.ที่ {s.h}: {s.step} — {s.drug} {s.dose} (±{s.tol} ชม.)
                    </li>
                  ))}
                </ol>
              )}
              <Field label={`เลือกโค (${picked.length} ตัว)`} hint="ยิง RFID ทีละตัว — โคที่ตั้งท้องหรืออยู่ในโปรแกรมอื่นจะถูกข้ามอัตโนมัติ">
                <CowPicker cows={cows} value={null} onChange={addPicked} filter={(c) => c.sex.includes("เมีย") && c.status !== "ตั้งท้อง"} />
              </Field>
              {picked.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {picked.map((c) => (
                    <span key={c.cattle_id} className="text-xs bg-emerald-100 text-emerald-800 px-2 py-1 rounded-full">
                      {c.cow_tag_no}{" "}
                      <button type="button" className="text-red-600 ml-1" onClick={() => setPicked((p) => p.filter((x) => x.cattle_id !== c.cattle_id))}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <button type="button" disabled={busy} className={btnPrimary} onClick={create}>
                  {busy ? "กำลังสร้าง..." : "สร้างตารางโปรแกรม"}
                </button>
                <button type="button" className={btnGhost} onClick={() => setShowCreate(false)}>
                  ยกเลิก
                </button>
              </div>
            </div>
          )}
        </Card>
      )}

      <Card title="โปรแกรมล่าสุด">
        {board.programs.length === 0 ? (
          <Empty>ยังไม่มีโปรแกรม</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-slate-500 text-left">
                <tr>
                  <th className="py-1 pr-2">โปรแกรม</th>
                  <th className="pr-2">เริ่ม</th>
                  <th className="pr-2">โค</th>
                  <th className="pr-2">ทำแล้ว</th>
                  <th>ตรงเวลา</th>
                </tr>
              </thead>
              <tbody>
                {board.programs.map((p) => (
                  <tr key={p.program_id} className="border-t border-slate-100">
                    <td className="py-1.5 pr-2">
                      <p className="font-medium">{p.program_id}</p>
                      <p className="text-slate-500">{p.protocol}</p>
                    </td>
                    <td className="pr-2">{p.start}</td>
                    <td className="pr-2">{p.cowCount} ตัว</td>
                    <td className="pr-2">
                      {p.done}/{p.total - p.skipped}
                    </td>
                    <td>{p.done ? Math.round((p.onTime / p.done) * 100) + "%" : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function AiHistory({ rows }: { rows: Row[] }) {
  if (!rows.length) return <Empty>ยังไม่มีบันทึกผสมเทียม</Empty>;
  return (
    <div className="space-y-2">
      {rows.slice(0, 80).map((r) => (
        <div key={r.ai_id} className="bg-white p-3 rounded-xl border border-slate-200 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-emerald-700">เบอร์หู {r.cow_tag_no}</span>
            <span className="text-xs text-slate-500">{r["วันที่ผสมเทียม"]}</span>
            <span
              className={`text-xs px-2 py-0.5 rounded-full ${
                r["ผลลัพธ์"] === "ติดท้อง" ? "bg-emerald-100 text-emerald-800" : r["ผลลัพธ์"] === "ผสมไม่ติด" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"
              }`}
            >
              {r["ผลลัพธ์"] || "รอตรวจ"}
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-1">
            พ่อพันธุ์ {r["รหัสน้ำเชื้อพ่อพันธุ์"] || "-"} {r["รหัสล็อตน้ำเชื้อ"] ? `(ล็อต ${r["รหัสล็อตน้ำเชื้อ"]})` : ""} · {r["จำนวนหลอดที่ใช้"] || 1} หลอด ·{" "}
            {r["ถังที่ใช้"] || "-"} · ผู้ผสม {r["ผู้ผสมเทียม"] || "-"}
          </p>
          <p className="text-[11px] text-slate-500">
            ตรวจท้อง {r["วันที่ควรตรวจท้อง"] || "-"}
            {r["ประเมินเทคนิคการละลาย"] ? ` · การละลาย: ${r["ประเมินเทคนิคการละลาย"]}` : ""}
          </p>
        </div>
      ))}
    </div>
  );
}
