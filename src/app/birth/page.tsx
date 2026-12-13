"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { readQueue } from "@/lib/offline";
import { QUEUED_MSG, core, daysSince, isQueued, isoToThai, parseThaiDate, todayIso, type CattleOption, type CoreConfig, type Row } from "@/lib/core-client";
import { Banner, Card, CowPicker, Empty, Field, Loading, PageHeader, Tabs, btnGhost, btnPrimary, inputCls } from "../components/ui";

type Tab = "due" | "form" | "history";

const BLANK = {
  date: todayIso(),
  aiId: "",
  calfTag: "",
  sex: "เพศเมีย",
  breed: "",
  weight: "",
  condition: "สมบูรณ์",
  ease: "ปกติ",
  placenta: "ปกติ",
  damHealth: "ปกติ",
  calfHealth: "สมบูรณ์",
};

interface DueRow {
  ai: Row;
  days: number; // อายุครรภ์ (วัน)
  dueIn: number | null; // อีกกี่วันถึงกำหนดคลอด (ติดลบ = เลยกำหนด)
}

/** เบอร์หูลูกโคถัดไป: ปี พ.ศ. 2 หลัก + ลำดับ 3 หลัก (เช่น 69001) ตามรูปแบบที่ใช้อยู่ */
function nextCalfTag(births: Row[]): string {
  const yy = String((new Date().getFullYear() + 543) % 100).padStart(2, "0");
  let max = 0;
  // รวมเบอร์หูลูกโคที่บันทึกตอนออฟไลน์และยังรอส่ง กันออกเบอร์ซ้ำ
  const queued = readQueue()
    .filter((i) => i.fn === "save" && i.args.module === "birth")
    .map((i) => (i.args.record || {}) as Row);
  [...births, ...queued].forEach((b) => {
    const t = String(b["เบอร์หูลูกโค"] || "").trim();
    const m = new RegExp(`^${yy}(\\d{3})$`).exec(t);
    if (m) max = Math.max(max, Number(m[1]));
  });
  return `${yy}${String(max + 1).padStart(3, "0")}`;
}

export default function BirthPage() {
  const [tab, setTab] = useState<Tab>("due");
  const [cows, setCows] = useState<CattleOption[]>([]);
  const [cfg, setCfg] = useState<CoreConfig | null>(null);
  const [ai, setAi] = useState<Row[]>([]);
  const [births, setBirths] = useState<Row[]>([]);
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);
  const [dam, setDam] = useState<CattleOption | null>(null);
  const [f, setF] = useState({ ...BLANK });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof BLANK, v: string) => setF((p) => ({ ...p, [k]: v }));
  const canEdit = role === "admin" || role === "vet";

  const load = useCallback(async () => {
    setError("");
    try {
      const [c, conf, a, b, me] = await Promise.all([
        core<CattleOption[]>("cattleOptions"),
        core<CoreConfig>("config"),
        core<{ records: Row[] }>("list", { module: "ai", limit: 1500 }),
        core<{ records: Row[] }>("list", { module: "birth", limit: 1500 }),
        fetch("/api/auth/me").then((r) => r.json()),
      ]);
      setCows(c);
      setCfg(conf);
      setAi(a.records || []);
      setBirths(b.records || []);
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

  // แม่โคที่ผสมติดแล้วและยังไม่มีบันทึกคลอดหลังวันผสม → รายการใกล้คลอด
  const due = useMemo(() => {
    const lastBirth: Record<string, Date> = {};
    births.forEach((b) => {
      const d = parseThaiDate(b["วันที่คลอด"]);
      if (b.cattle_id && d && (!lastBirth[b.cattle_id] || d > lastBirth[b.cattle_id])) lastBirth[b.cattle_id] = d;
    });
    const seen = new Set<string>();
    const out: DueRow[] = [];
    ai.forEach((r) => {
      // records เรียงใหม่ → เก่า: ใช้การผสมครั้งล่าสุดของแต่ละตัว
      if (!r.cattle_id || seen.has(r.cattle_id)) return;
      seen.add(r.cattle_id);
      const preg = r["ผลลัพธ์"] === "ติดท้อง" || ["ท้อง", "ตั้งท้อง"].includes(r["ผลตรวจท้อง"]);
      if (!preg) return;
      const ad = parseThaiDate(r["วันที่ผสมเทียม"]);
      if (!ad) return;
      if (lastBirth[r.cattle_id] && lastBirth[r.cattle_id] > ad) return;
      const c = cows.find((x) => x.cattle_id === r.cattle_id);
      if (c && ["ขายออก", "ตาย", "คัดทิ้ง", "โอนออก"].includes(c.status)) return;
      const days = daysSince(r["วันที่ผสมเทียม"]) ?? 0;
      out.push({ ai: r, days, dueIn: 283 - days });
    });
    return out.sort((x, y) => (x.dueIn ?? 999) - (y.dueIn ?? 999));
  }, [ai, births, cows]);

  const startBirth = (d: DueRow | null) => {
    const c = d ? cows.find((x) => x.cattle_id === d.ai.cattle_id) || null : null;
    setDam(c);
    const sireBreed = d?.ai["สายพันธุ์พ่อพันธุ์"] || "";
    const breeds = cfg?.options["สายพันธุ์"] || [];
    const guess = breeds.find((b) => sireBreed && (b === sireBreed || b.startsWith(sireBreed.split(" ")[0]) || sireBreed.startsWith(b.split(" ")[0]))) || "";
    setF({ ...BLANK, aiId: d?.ai.ai_id || "", breed: guess, calfTag: nextCalfTag(births) });
    setTab("form");
    setMsg(null);
  };

  // เมื่อเลือกแม่เอง ให้ผูกกับการผสมครั้งล่าสุดที่ติดท้องของแม่ตัวนั้น (ใช้ทำสายเลือด/Pedigree)
  useEffect(() => {
    if (!dam) return;
    const d = due.find((x) => x.ai.cattle_id === dam.cattle_id);
    setF((p) => (p.aiId ? p : { ...p, aiId: d?.ai.ai_id || "", calfTag: p.calfTag || nextCalfTag(births) }));
  }, [dam, due, births]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dam) return setMsg({ kind: "error", text: "กรุณาเลือกแม่โค (ยิง RFID หรือพิมพ์เบอร์หู)" });
    if (!f.calfTag.trim()) return setMsg({ kind: "error", text: "กรุณากรอกเบอร์หูลูกโค" });
    const dupTag = births.find((b) => String(b["เบอร์หูลูกโค"]).trim() === f.calfTag.trim()) || cows.find((c) => c.cow_tag_no === f.calfTag.trim());
    if (dupTag && !window.confirm(`เบอร์หู ${f.calfTag} มีอยู่ในระบบแล้ว ต้องการบันทึกต่อหรือไม่?`)) return;
    setBusy(true);
    try {
      const record = {
        cattle_id: dam.cattle_id,
        cow_tag_no: dam.cow_tag_no,
        ai_id: f.aiId,
        "วันที่คลอด": isoToThai(f.date),
        "เบอร์หูลูกโค": f.calfTag.trim(),
        "เพศลูกโค": f.sex,
        "สายพันธุ์ลูกโค": f.breed,
        "น้ำหนักแรกเกิด": f.weight,
        "สภาพแรกเกิด": f.condition,
        "ลักษณะการเกิด": f.ease,
        "รกออกปกติหรือไม่": f.placenta,
        "สุขภาพแม่หลังคลอด": f.damHealth,
        "สุขภาพลูกโค": f.calfHealth,
      };
      const res = await core<{ id: string; record: Row }>("save", { module: "birth", record });
      const calfId = res.record?.["รหัสลูกโค"] || "";
      if (isQueued(res)) {
        setMsg({ kind: "ok", text: `${QUEUED_MSG} · แจ้งเกิดแม่เบอร์ ${dam.cow_tag_no} ลูกเบอร์หู ${f.calfTag}` });
        setDam(null);
        setF({ ...BLANK });
        return;
      }
      setMsg({
        kind: "ok",
        text:
          `แจ้งเกิด ${res.id} แล้ว: แม่เบอร์ ${dam.cow_tag_no} คลอด${f.sex === "เพศผู้" ? "ลูกตัวผู้" : "ลูกตัวเมีย"} เบอร์หู ${f.calfTag}` +
          (calfId ? ` · เพิ่มลูกโค ${calfId} เข้าทะเบียนโคแล้ว (สถานะ ${f.condition === "ตายแรกคลอด" ? "ตาย" : "0-4 เดือน"})` : "") +
          ` · จัดประเภทแม่ตามกฎแล้ว (คลอดไม่เกิน 4 เดือน = แม่พันธุ์ “เลี้ยงลูก”)`,
      });
      setDam(null);
      setF({ ...BLANK });
      await load();
      setTab("history");
    } catch (err) {
      setMsg({ kind: "error", text: err instanceof Error ? err.message : "บันทึกไม่สำเร็จ" });
    } finally {
      setBusy(false);
    }
  };

  const opt = (k: string, fallback: string[]) => cfg?.options[k] || fallback;
  const sel = (k: keyof typeof BLANK, label: string, optKey: string, fallback: string[]) => (
    <Field label={label}>
      <select className={inputCls} value={f[k]} onChange={(e) => set(k, e.target.value)}>
        {opt(optKey, fallback).map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </Field>
  );

  const overdue = due.filter((d) => (d.dueIn ?? 0) < -14).length;

  return (
    <div className="space-y-4">
      <PageHeader title="แจ้งเกิด" subtitle="บันทึกการคลอด · เพิ่มลูกโคเข้าทะเบียนอัตโนมัติ · ผูกกับการผสมเทียมเพื่อทำสายเลือด">
        {canEdit && (
          <button type="button" className={btnPrimary} onClick={() => startBirth(null)}>
            + แจ้งเกิด
          </button>
        )}
      </PageHeader>
      <Tabs<Tab>
        tabs={[
          { key: "due", label: `🤰 ตั้งท้อง/ใกล้คลอด (${due.length})` },
          { key: "form", label: "🐮 แจ้งเกิด" },
          { key: "history", label: "📋 ประวัติการเกิด" },
        ]}
        value={tab}
        onChange={(k) => {
          if (k === "form" && !f.calfTag) setF((p) => ({ ...p, calfTag: nextCalfTag(births) }));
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
            <Card title="แม่โคที่ผสมติดและยังไม่ได้แจ้งเกิด (เรียงตามกำหนดคลอด)">
              {overdue > 0 && (
                <Banner kind="warn">
                  มี {overdue} ตัวที่เลยกำหนดคลอดเกิน 14 วัน — ถ้าคลอดแล้วให้แจ้งเกิด หรือถ้าแท้ง/ไม่ท้องให้บันทึกผลตรวจท้องใหม่
                </Banner>
              )}
              {due.length === 0 ? (
                <Empty>ไม่มีแม่โคที่รอคลอด</Empty>
              ) : (
                <div className="space-y-2">
                  {due.map((d) => {
                    const left = d.dueIn ?? 0;
                    const tone = left < -14 ? "border-red-200 bg-red-50" : left <= 14 ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-white";
                    return (
                      <div key={d.ai.ai_id} className={`p-3 rounded-xl border text-sm flex flex-wrap items-center justify-between gap-2 ${tone}`}>
                        <div>
                          <p className="font-semibold">
                            เบอร์หู {d.ai.cow_tag_no} · กำหนดคลอด {d.ai["กำหนดคลอดโดยประมาณ"] || "-"}
                          </p>
                          <p className="text-xs text-slate-600">
                            ผสม {d.ai["วันที่ผสมเทียม"]} · พ่อพันธุ์ {d.ai["รหัสน้ำเชื้อพ่อพันธุ์"] || "-"} · ท้อง {Math.floor(d.days / 30)} เดือน {d.days % 30} วัน
                          </p>
                          <p className="text-[11px] mt-0.5">
                            {left < 0 ? (
                              <span className={left < -14 ? "text-red-600 font-medium" : "text-amber-700"}>เลยกำหนด {Math.abs(left)} วัน</span>
                            ) : (
                              <span className={left <= 14 ? "text-amber-700 font-medium" : "text-slate-500"}>อีก {left} วัน</span>
                            )}
                          </p>
                        </div>
                        {canEdit && (
                          <button type="button" className={btnPrimary} onClick={() => startBirth(d)}>
                            แจ้งเกิด
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          )}

          {tab === "form" &&
            (!canEdit ? (
              <Banner kind="info">สิทธิ์ของคุณดูข้อมูลได้อย่างเดียว</Banner>
            ) : (
              <form onSubmit={submit} className="space-y-4">
                <Card title="แม่โค">
                  <CowPicker
                    cows={cows}
                    value={dam}
                    onChange={(c) => {
                      setDam(c);
                      if (!c) set("aiId", "");
                    }}
                    filter={(c) => c.sex.includes("เมีย") && c.type !== "ลูกโค"}
                    placeholder="ยิง RFID หรือพิมพ์เบอร์หูแม่โค"
                  />
                  {dam && dam.status !== "ตั้งท้อง" && (
                    <Banner kind="warn">แม่โคตัวนี้สถานะ “{dam.status || "-"}” ไม่ใช่ “ตั้งท้อง” — ตรวจสอบว่าเลือกถูกตัว</Banner>
                  )}
                  {f.aiId ? (
                    <p className="text-xs text-blue-700">ผูกกับการผสมเทียม {f.aiId} (ใช้ระบุพ่อพันธุ์ในสายเลือดลูกโค)</p>
                  ) : (
                    dam && <p className="text-xs text-slate-500">ไม่พบการผสมเทียมที่ติดท้องของแม่ตัวนี้ — ระบบจะอนุมานพ่อพันธุ์จากบันทึกผสมช่วง 255–300 วันก่อนคลอด</p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label="วันที่คลอด *">
                      <input type="date" required className={inputCls} value={f.date} onChange={(e) => set("date", e.target.value)} />
                    </Field>
                    {sel("ease", "ลักษณะการคลอด", "ความยากง่ายในการคลอด", ["ปกติ", "ไม่ปกติ", "ยาก", "ง่าย"])}
                    {sel("placenta", "รกออกปกติหรือไม่", "รกออกปกติหรือไม่", ["ปกติ", "ไม่ปกติ"])}
                    {sel("damHealth", "สุขภาพแม่หลังคลอด", "สุขภาพแม่หลังคลอด", ["สมบูรณ์", "ไม่สมบูรณ์", "ปกติ", "ไม่ปกติ"])}
                  </div>
                </Card>
                <Card title="ลูกโค">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label="เบอร์หูลูกโค *" hint="ระบบเสนอเลขถัดไปให้ แก้ได้">
                      <input required className={inputCls} value={f.calfTag} onChange={(e) => set("calfTag", e.target.value)} />
                    </Field>
                    <Field label="เพศลูกโค *">
                      <div className="flex gap-2">
                        {opt("เพศลูกโค", ["เพศผู้", "เพศเมีย"]).map((s) => (
                          <button
                            type="button"
                            key={s}
                            onClick={() => set("sex", s)}
                            className={`flex-1 px-3 py-2 rounded-lg border text-sm ${f.sex === s ? "border-emerald-500 bg-emerald-50 text-emerald-800 font-semibold" : "border-slate-300 bg-white"}`}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </Field>
                    <Field label="สายพันธุ์ลูกโค">
                      <select className={inputCls} value={f.breed} onChange={(e) => set("breed", e.target.value)}>
                        <option value="">— เลือก —</option>
                        {opt("สายพันธุ์", []).map((b) => (
                          <option key={b}>{b}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="น้ำหนักแรกเกิด (กก.)">
                      <input type="number" step="0.1" className={inputCls} value={f.weight} onChange={(e) => set("weight", e.target.value)} />
                    </Field>
                    {sel("condition", "สภาพแรกเกิด", "สภาพแรกเกิด", ["สมบูรณ์", "ไม่สมบูรณ์", "ปกติ", "ตายแรกคลอด"])}
                    {sel("calfHealth", "สุขภาพลูกโค", "สุขภาพลูกโค", ["สมบูรณ์", "ไม่สมบูรณ์", "ปกติ", "ไม่ปกติ"])}
                  </div>
                  {f.condition === "ตายแรกคลอด" && <Banner kind="warn">ลูกโคจะถูกเพิ่มในทะเบียนด้วยสถานะ “ตาย”</Banner>}
                </Card>
                <div className="flex gap-2">
                  <button type="submit" disabled={busy} className={btnPrimary}>
                    {busy ? "กำลังบันทึก..." : "บันทึกแจ้งเกิด"}
                  </button>
                  <button type="button" className={btnGhost} onClick={() => setTab("due")}>
                    ยกเลิก
                  </button>
                </div>
              </form>
            ))}

          {tab === "history" && (
            <Card title={`ประวัติการเกิด (${births.length})`}>
              {births.length === 0 ? (
                <Empty>ยังไม่มีบันทึกการเกิด</Empty>
              ) : (
                <div className="space-y-2">
                  {births.slice(0, 100).map((b) => (
                    <div key={b.birth_id} className="p-3 rounded-xl border border-slate-200 text-sm">
                      <p className="font-semibold">
                        {b["วันที่คลอด"]} · แม่เบอร์ {b.cow_tag_no || "-"} → ลูกเบอร์ {b["เบอร์หูลูกโค"] || "-"}{" "}
                        <span className="text-xs font-normal text-slate-500">({b["รหัสลูกโค"] || "-"})</span>
                      </p>
                      <p className="text-xs text-slate-600">
                        {b["เพศลูกโค"] || "-"} · {b["สายพันธุ์ลูกโค"] || "-"} · {b["น้ำหนักแรกเกิด"] ? `${b["น้ำหนักแรกเกิด"]} กก.` : "-"} · {b["สภาพแรกเกิด"] || "-"} · อายุ{" "}
                        {b["อายุ(เดือน)"] ?? "-"} เดือน
                      </p>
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
