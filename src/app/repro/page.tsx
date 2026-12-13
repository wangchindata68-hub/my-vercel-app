"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { QUEUED_MSG, core, daysSince, isQueued, isoToThai, todayIso, type CattleOption, type CoreConfig, type Row } from "@/lib/core-client";
import { Banner, Card, CowPicker, Empty, Field, Loading, PageHeader, Tabs, btnGhost, btnPrimary, inputCls } from "../components/ui";

type Tab = "due" | "exam" | "history";

const BLANK = {
  date: todayIso(),
  examiner: "",
  result: "ท้อง",
  gestDays: "",
  uterus: "ปกติ",
  ovL: "",
  ovR: "",
  cyst: "ไม่พบ",
  fit: "ใช่",
  advice: "",
  recheck: "",
  note: "",
};

export default function ReproPage() {
  const [tab, setTab] = useState<Tab>("due");
  const [cows, setCows] = useState<CattleOption[]>([]);
  const [cfg, setCfg] = useState<CoreConfig | null>(null);
  const [ai, setAi] = useState<Row[]>([]);
  const [exams, setExams] = useState<Row[]>([]);
  const [me, setMe] = useState<{ name: string; role: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const [cow, setCow] = useState<CattleOption | null>(null);
  const [f, setF] = useState({ ...BLANK });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof BLANK, v: string) => setF((p) => ({ ...p, [k]: v }));
  const canEdit = me?.role === "admin" || me?.role === "vet";

  const load = useCallback(async () => {
    setError("");
    try {
      const [c, conf, a, ex, meRes] = await Promise.all([
        core<CattleOption[]>("cattleOptions"),
        core<CoreConfig>("config"),
        core<{ records: Row[] }>("list", { module: "ai", limit: 800 }),
        core<{ records: Row[] }>("list", { module: "repro_exam", limit: 100 }),
        fetch("/api/auth/me").then((r) => r.json()),
      ]);
      setCows(c);
      setCfg(conf);
      setAi(a.records || []);
      setExams(ex.records || []);
      if (meRes?.user) {
        setMe(meRes.user);
        setF((p) => (p.examiner ? p : { ...p, examiner: meRes.user.name }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  // โคที่รอตรวจท้อง: การผสมครั้งล่าสุดของแต่ละตัวที่ยังไม่ทราบผล (records เรียงใหม่ → เก่า)
  const due = useMemo(() => {
    const seen = new Set<string>();
    const out: (Row & { days: number })[] = [];
    ai.forEach((r) => {
      const id = r.cattle_id;
      if (!id || seen.has(id)) return;
      seen.add(id);
      const res = r["ผลลัพธ์"] || "";
      const pc = r["ผลตรวจท้อง"] || "";
      if (["ติดท้อง", "ผสมไม่ติด", "ผสมซ้ำ"].includes(res) || ["ท้อง", "ไม่ท้อง"].includes(pc)) return;
      const d = daysSince(r["วันที่ผสมเทียม"]);
      if (d === null || d > 300) return;
      const c = cows.find((x) => x.cattle_id === id);
      if (c && ["ขายออก", "ตาย", "คัดทิ้ง", "โอนออก"].includes(c.status)) return;
      out.push({ ...r, days: d } as Row & { days: number });
    });
    return out.sort((a, b) => b.days - a.days);
  }, [ai, cows]);

  const startExam = (cattleId: string, days?: number) => {
    const c = cows.find((x) => x.cattle_id === cattleId) || null;
    setCow(c);
    setF((p) => ({ ...BLANK, examiner: p.examiner, gestDays: days ? String(days) : "" }));
    setTab("exam");
    setMsg(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cow) return setMsg({ kind: "error", text: "กรุณาเลือกโค (ยิง RFID หรือพิมพ์เบอร์หู)" });
    setBusy(true);
    try {
      const record = {
        cattle_id: cow.cattle_id,
        cow_tag_no: cow.cow_tag_no,
        "วันที่ตรวจ": isoToThai(f.date),
        "ผู้ตรวจ": f.examiner,
        "ผลตรวจท้องอัลตราซาวด์": f.result,
        "อายุครรภ์อัลตราซาวด์ (วัน)": f.result === "ท้อง" ? f.gestDays : "",
        "สภาพมดลูก": f.uterus,
        "รังไข่ซ้าย": f.ovL,
        "รังไข่ขวา": f.ovR,
        "ถุงน้ำรังไข่": f.cyst,
        fit_for_breeding: f.result === "ท้อง" ? "" : f.fit, // โคท้องไม่นับเป็น "ไม่พร้อมผสม" (กันถูกคัดกรองเป็นกลุ่ม C)
        "การรักษา / คำแนะนำ": f.advice,
        "วันนัดตรวจซ้ำ": isoToThai(f.recheck),
        "หมายเหตุ": f.note,
      };
      const res = await core<{ id: string }>("save", { module: "repro_exam", record });
      const after =
        f.result === "ท้อง"
          ? " → อัปเดตการผสมครั้งล่าสุดเป็น “ติดท้อง” และสถานะโคเป็น “ตั้งท้อง”"
          : f.result === "ไม่ท้อง"
          ? " → อัปเดตการผสมครั้งล่าสุดเป็น “ผสมไม่ติด” และสถานะโคเป็น “ท้องว่าง”"
          : "";
      setMsg({
        kind: "ok",
        text: isQueued(res) ? `${QUEUED_MSG} · ผลตรวจเบอร์หู ${cow.cow_tag_no}` : `บันทึกผลตรวจ ${res.id} ของเบอร์หู ${cow.cow_tag_no} แล้ว${after}`,
      });
      setCow(null);
      setF((p) => ({ ...BLANK, examiner: p.examiner }));
      await load();
      setTab("due");
    } catch (err) {
      setMsg({ kind: "error", text: err instanceof Error ? err.message : "บันทึกไม่สำเร็จ" });
    } finally {
      setBusy(false);
    }
  };

  const opt = (k: string, fallback: string[] = []) => cfg?.options[k] || fallback;

  return (
    <div className="space-y-4">
      <PageHeader title="ตรวจท้อง / ตรวจระบบสืบพันธุ์" subtitle="อัลตราซาวด์ · ผลตรวจจะอัปเดตบันทึกผสมเทียมและสถานะโคให้อัตโนมัติ" />
      <Tabs<Tab>
        tabs={[
          { key: "due", label: `🗓️ รอตรวจท้อง (${due.length})` },
          { key: "exam", label: "🔬 บันทึกผลตรวจ" },
          { key: "history", label: "📋 ผลตรวจล่าสุด" },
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
          {tab === "due" && (
            <Card title="โคที่ผสมแล้วยังไม่ทราบผล">
              {due.length === 0 ? (
                <Empty>ไม่มีโครอตรวจท้อง</Empty>
              ) : (
                <div className="space-y-2">
                  {due.map((r) => {
                    const ready = r.days >= 30;
                    const late = r.days > 60;
                    return (
                      <div
                        key={r.ai_id}
                        className={`p-3 rounded-xl border text-sm flex flex-wrap items-center justify-between gap-2 ${
                          late ? "border-red-200 bg-red-50" : ready ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-white"
                        }`}
                      >
                        <div>
                          <p className="font-semibold">
                            เบอร์หู {r.cow_tag_no} · ผสม {r["วันที่ผสมเทียม"]} ({r.days} วัน)
                          </p>
                          <p className="text-xs text-slate-600">
                            พ่อพันธุ์ {r["รหัสน้ำเชื้อพ่อพันธุ์"] || "-"} · ผู้ผสม {r["ผู้ผสมเทียม"] || "-"} · กำหนดตรวจ {r["วันที่ควรตรวจท้อง"] || "-"}
                          </p>
                          <p className="text-[11px] mt-0.5">
                            {late ? (
                              <span className="text-red-600 font-medium">เลยกำหนดตรวจ 60 วันแล้ว</span>
                            ) : ready ? (
                              <span className="text-emerald-700">ตรวจอัลตราซาวด์ได้แล้ว (≥30 วัน)</span>
                            ) : (
                              <span className="text-slate-500">ยังเร็วเกินไป — เฝ้าสังเกตการกลับสัดวันที่ {r["วันที่คาดว่าจะกลับสัด"] || "-"}</span>
                            )}
                          </p>
                        </div>
                        {canEdit && (
                          <button type="button" className={btnPrimary} onClick={() => startExam(r.cattle_id, r.days)}>
                            บันทึกผลตรวจ
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          )}

          {tab === "exam" &&
            (!canEdit ? (
              <Banner kind="info">สิทธิ์ของคุณดูข้อมูลได้อย่างเดียว</Banner>
            ) : (
              <form onSubmit={submit} className="space-y-4">
                <Card title="โคที่ตรวจ">
                  <CowPicker cows={cows} value={cow} onChange={setCow} filter={(c) => c.sex.includes("เมีย")} />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label="วันที่ตรวจ *">
                      <input type="date" required className={inputCls} value={f.date} onChange={(e) => set("date", e.target.value)} />
                    </Field>
                    <Field label="ผู้ตรวจ">
                      <input className={inputCls} value={f.examiner} onChange={(e) => set("examiner", e.target.value)} />
                    </Field>
                  </div>
                </Card>
                <Card title="ผลตรวจท้อง (อัลตราซาวด์)">
                  <div className="flex flex-wrap gap-2">
                    {opt("ผลตรวจท้องอัลตราซาวด์", ["ไม่ได้ตรวจ", "ท้อง", "ไม่ท้อง"]).map((o) => (
                      <button
                        type="button"
                        key={o}
                        onClick={() => set("result", o)}
                        className={`px-4 py-2 rounded-lg border text-sm ${
                          f.result === o
                            ? o === "ท้อง"
                              ? "border-emerald-500 bg-emerald-50 text-emerald-800 font-semibold"
                              : o === "ไม่ท้อง"
                              ? "border-red-400 bg-red-50 text-red-700 font-semibold"
                              : "border-slate-500 bg-slate-100 font-semibold"
                            : "border-slate-300 bg-white"
                        }`}
                      >
                        {o === "ไม่ได้ตรวจ" ? "ไม่ได้ตรวจท้อง (ตรวจระบบสืบพันธุ์อย่างเดียว)" : o}
                      </button>
                    ))}
                  </div>
                  {f.result === "ท้อง" && (
                    <Field label="อายุครรภ์จากอัลตราซาวด์ (วัน)">
                      <input type="number" className={inputCls} value={f.gestDays} onChange={(e) => set("gestDays", e.target.value)} />
                    </Field>
                  )}
                </Card>
                <Card title="ระบบสืบพันธุ์">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="สภาพมดลูก">
                      <select className={inputCls} value={f.uterus} onChange={(e) => set("uterus", e.target.value)}>
                        {opt("สภาพมดลูก").map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="ถุงน้ำรังไข่">
                      <select className={inputCls} value={f.cyst} onChange={(e) => set("cyst", e.target.value)}>
                        {opt("ถุงน้ำรังไข่").map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="รังไข่ซ้าย">
                      <select className={inputCls} value={f.ovL} onChange={(e) => set("ovL", e.target.value)}>
                        <option value="">—</option>
                        {opt("รังไข่ซ้าย").map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="รังไข่ขวา">
                      <select className={inputCls} value={f.ovR} onChange={(e) => set("ovR", e.target.value)}>
                        <option value="">—</option>
                        {opt("รังไข่ขวา").map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    </Field>
                    {f.result !== "ท้อง" && (
                      <Field label="พร้อมผสมพันธุ์ *">
                        <select className={inputCls} value={f.fit} onChange={(e) => set("fit", e.target.value)}>
                          <option>ใช่</option>
                          <option>ไม่ใช่</option>
                        </select>
                      </Field>
                    )}
                    <Field label="วันนัดตรวจซ้ำ">
                      <input type="date" className={inputCls} value={f.recheck} onChange={(e) => set("recheck", e.target.value)} />
                    </Field>
                    <Field label="การรักษา / คำแนะนำ" wide>
                      <textarea rows={2} className={inputCls} value={f.advice} onChange={(e) => set("advice", e.target.value)} />
                    </Field>
                    <Field label="หมายเหตุ" wide>
                      <input className={inputCls} value={f.note} onChange={(e) => set("note", e.target.value)} />
                    </Field>
                  </div>
                </Card>
                <div className="flex gap-2">
                  <button type="submit" disabled={busy} className={btnPrimary}>
                    {busy ? "กำลังบันทึก..." : "บันทึกผลตรวจ"}
                  </button>
                  <button type="button" className={btnGhost} onClick={() => setTab("due")}>
                    ยกเลิก
                  </button>
                </div>
              </form>
            ))}

          {tab === "history" && (
            <Card title="ผลตรวจล่าสุด">
              {exams.length === 0 ? (
                <Empty>ยังไม่มีบันทึกผลตรวจ</Empty>
              ) : (
                <div className="space-y-2">
                  {exams.map((x) => (
                    <div key={x.exam_id} className="p-3 rounded-xl border border-slate-200 text-sm">
                      <p className="font-semibold">
                        เบอร์หู {x.cow_tag_no} · {x["วันที่ตรวจ"]} ·{" "}
                        <span
                          className={
                            x["ผลตรวจท้องอัลตราซาวด์"] === "ท้อง" ? "text-emerald-700" : x["ผลตรวจท้องอัลตราซาวด์"] === "ไม่ท้อง" ? "text-red-600" : "text-slate-600"
                          }
                        >
                          {x["ผลตรวจท้องอัลตราซาวด์"] || "-"}
                        </span>
                        {x["อายุครรภ์อัลตราซาวด์ (วัน)"] ? ` (${x["อายุครรภ์อัลตราซาวด์ (วัน)"]} วัน)` : ""}
                      </p>
                      <p className="text-xs text-slate-600">
                        มดลูก {x["สภาพมดลูก"] || "-"} · ถุงน้ำ {x["ถุงน้ำรังไข่"] || "-"} · พร้อมผสม {x.fit_for_breeding || "-"}
                        {x["วันหลังคลอด"] ? ` · หลังคลอด ${x["วันหลังคลอด"]} วัน` : ""} · ผู้ตรวจ {x["ผู้ตรวจ"] || "-"}
                      </p>
                      {x["การรักษา / คำแนะนำ"] && <p className="text-xs text-slate-500">{x["การรักษา / คำแนะนำ"]}</p>}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
