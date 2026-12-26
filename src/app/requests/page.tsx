"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { getMe, todayIso, type Me } from "@/lib/core-client";
import { CALF_CONDITION, CALF_SEX, KINDS, STATUS_LABEL, type MemberRequest, type RequestKind, type RequestStatus } from "@/lib/requests";
import { newUid } from "@/lib/offline";
import { Banner, Card, Empty, Field, Loading, PageHeader, Tabs, btnGhost, btnPrimary, inputCls } from "../components/ui";

interface Cow { cattle_id: string; tag: string; sex: string; status: string }
interface Data { requests: MemberRequest[]; cows: Cow[]; canHandle: boolean }

async function api<T>(method: string, body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/requests", {
      method, headers: body && { "Content-Type": "application/json" }, body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("ไม่มีสัญญาณอินเทอร์เน็ต — ยังไม่ได้ส่ง กรุณาลองใหม่เมื่อมีสัญญาณ");
  }
  const j = await res.json().catch(() => ({ ok: false }));
  if (!j.ok) throw new Error(j.error || "ทำรายการไม่สำเร็จ กรุณาลองใหม่");
  return j as T;
}

const STATUS_CLS: Record<RequestStatus, string> = {
  new: "bg-amber-100 text-amber-800", accepted: "bg-blue-100 text-blue-800", done: "bg-emerald-100 text-emerald-800",
};

function RequestCard({ r, staff, children }: { r: MemberRequest; staff: boolean; children?: React.ReactNode }) {
  const k = KINDS[r.kind];
  const lines: [string, string | null][] = [
    [k.dateLabel, r.date + (r.time ? ` เวลา ${r.time} น.` : "")],
    ["ลูกโค", [r.calfSex, r.calfCondition].filter(Boolean).join(" · ") || null],
    ["อาการ", r.symptoms],
    ["หมายเหตุ", r.note],
    ["ผู้แจ้ง", staff ? [r.name, r.farm].filter(Boolean).join(" · ") : null],
  ];
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-slate-900">
            {k.icon} {k.title}
            {r.urgent && <span className="ml-2 text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full">ด่วน</span>}
          </p>
          <p className="text-sm text-slate-700 mt-0.5">
            โคเบอร์{" "}
            {r.cattle_id ? (
              <Link href={`/cattle/${encodeURIComponent(r.cattle_id)}`} className="font-semibold text-emerald-700 underline">{r.cow}</Link>
            ) : (
              <span className="font-semibold">{r.cow}</span>
            )}
            {staff && !r.cattle_id && <span className="text-xs text-amber-700"> (พิมพ์เอง ไม่ได้เลือกจากทะเบียน)</span>}
          </p>
        </div>
        <span className={`text-xs whitespace-nowrap px-2.5 py-1 rounded-full font-medium ${STATUS_CLS[r.status]}`}>{STATUS_LABEL[r.status]}</span>
      </div>
      <dl className="text-sm space-y-1">
        {lines.filter(([, v]) => v).map(([l, v]) => (
          <div key={l} className="flex gap-2">
            <dt className="text-slate-500 shrink-0">{l}:</dt>
            <dd className="text-slate-800 min-w-0 break-words whitespace-pre-line">{v}</dd>
          </div>
        ))}
        {r.phone && (
          <div className="flex gap-2">
            <dt className="text-slate-500">โทร:</dt>
            <dd><a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className="text-emerald-700 underline">{r.phone}</a></dd>
          </div>
        )}
      </dl>
      {r.reply && <Banner kind="info">💬 {r.reply}</Banner>}
      <p className="text-xs text-slate-500">
        แจ้งเมื่อ {r.createdAt} น.{r.handledBy ? ` · ผู้รับเรื่อง ${r.handledBy}` : ""}
      </p>
      {children}
    </Card>
  );
}

const OTHER = "__other";

function RequestForm({ kind, cows, preset, onDone, onCancel }: {
  kind: RequestKind; cows: Cow[]; preset: string; onDone: () => void; onCancel: () => void;
}) {
  const k = KINDS[kind];
  const [uid] = useState(newUid); // คงเดิมจนกว่าจะส่งสำเร็จ กดซ้ำจึงไม่บันทึกซ้ำ
  const pool = kind === "health" ? cows : cows.filter((c) => c.sex !== "เพศผู้");
  const [cowId, setCowId] = useState(pool.some((c) => c.cattle_id === preset) ? preset : pool.length ? "" : OTHER);
  const [f, setF] = useState({ cow: "", date: todayIso(), time: "", calfSex: "", calfCondition: "", symptoms: "", phone: "", note: "" });
  const [urgent, setUrgent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [key]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("POST", { ...f, kind, clientUid: uid, urgent, cattle_id: cowId === OTHER ? "" : cowId, cow: cowId === OTHER ? f.cow : "" });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ส่งไม่สำเร็จ");
      setBusy(false);
    }
  }

  return (
    <Card title={`${k.icon} ${k.title}`}>
      <form onSubmit={submit} className="space-y-3">
        {pool.length > 0 && (
          <Field label={kind === "birth" ? "แม่โค *" : "โค *"}>
            <select aria-label="เลือกโค" required className={inputCls} value={cowId} onChange={(e) => setCowId(e.target.value)}>
              <option value="">— เลือกโค —</option>
              {pool.map((c) => (
                <option key={c.cattle_id} value={c.cattle_id}>เบอร์หู {c.tag || c.cattle_id}{c.status ? ` · ${c.status}` : ""}</option>
              ))}
              <option value={OTHER}>ไม่มีในรายการ (พิมพ์เบอร์หูเอง)</option>
            </select>
          </Field>
        )}
        {cowId === OTHER && (
          <Field label={kind === "birth" ? "เบอร์หูแม่โค *" : "เบอร์หูโค *"} hint="ถ้าไม่มีเบอร์หู พิมพ์ชื่อหรือลักษณะโคได้">
            <input aria-label="เบอร์หู" required maxLength={60} className={inputCls} value={f.cow} onChange={set("cow")} />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={`${k.dateLabel} *`}>
            <input aria-label={k.dateLabel} type="date" required max={todayIso()} className={inputCls} value={f.date} onChange={set("date")} />
          </Field>
          <Field label="เวลา (ถ้าทราบ)">
            <input aria-label="เวลา" type="time" className={inputCls} value={f.time} onChange={set("time")} />
          </Field>
        </div>
        {kind === "birth" ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="เพศลูกโค">
              <select aria-label="เพศลูกโค" className={inputCls} value={f.calfSex} onChange={set("calfSex")}>
                <option value="">ไม่แน่ใจ</option>
                {CALF_SEX.map((o) => <option key={o}>{o}</option>)}
              </select>
            </Field>
            <Field label="สภาพลูกโค *">
              <select aria-label="สภาพลูกโค" required className={inputCls} value={f.calfCondition} onChange={set("calfCondition")}>
                <option value="">— เลือก —</option>
                {CALF_CONDITION.map((o) => <option key={o}>{o}</option>)}
              </select>
            </Field>
          </div>
        ) : (
          <Field label={kind === "health" ? "อาการที่พบ *" : "อาการที่เห็น"} hint={kind === "health" ? "เช่น ไม่กินอาหาร ซึม ท้องเสีย ขาเจ็บ" : "เช่น ร้องบ่อย มีเมือกใส ยืนนิ่งให้ตัวอื่นขึ้นทับ"}>
            <textarea aria-label="อาการ" rows={3} maxLength={1000} required={kind === "health"} className={inputCls} value={f.symptoms} onChange={set("symptoms")} />
          </Field>
        )}
        {kind === "health" && (
          <label className="flex items-center gap-2.5 text-sm bg-red-50 border border-red-200 rounded-xl px-3 py-3 text-red-800">
            <input type="checkbox" className="h-5 w-5" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
            เร่งด่วน — โคลุกไม่ขึ้น หายใจลำบาก หรืออาการหนัก
          </label>
        )}
        <Field label="เบอร์โทรติดต่อกลับ">
          <input aria-label="เบอร์โทร" type="tel" maxLength={30} className={inputCls} value={f.phone} onChange={set("phone")} />
        </Field>
        <Field label="หมายเหตุ">
          <input aria-label="หมายเหตุ" maxLength={1000} className={inputCls} value={f.note} onChange={set("note")} />
        </Field>
        {error && <Banner kind="error">{error}</Banner>}
        <div className="flex gap-2">
          <button type="submit" disabled={busy} className={btnPrimary + " flex-1"}>{busy ? "กำลังส่ง..." : "ส่งเรื่องให้เจ้าหน้าที่"}</button>
          <button type="button" onClick={onCancel} className={btnGhost}>ยกเลิก</button>
        </div>
      </form>
    </Card>
  );
}

function MemberView({ data, reload }: { data: Data; reload: () => Promise<void> }) {
  const sp = useSearchParams();
  const want = sp.get("new") || "";
  const [kind, setKind] = useState<RequestKind | null>(Object.hasOwn(KINDS, want) ? (want as RequestKind) : null);
  const [sent, setSent] = useState(false);
  return (
    <div className="space-y-4">
      <PageHeader title="📩 แจ้งเจ้าหน้าที่" subtitle="แจ้งแล้วเจ้าหน้าที่จะเห็นทันที และติดตามสถานะได้ด้านล่าง" />
      {sent && <Banner kind="ok">✅ ส่งเรื่องแล้ว รอเจ้าหน้าที่รับเรื่อง</Banner>}
      {kind ? (
        <RequestForm
          key={kind} kind={kind} cows={data.cows} preset={sp.get("cattle_id") || ""} onCancel={() => setKind(null)}
          onDone={() => { setKind(null); setSent(true); window.scrollTo(0, 0); reload(); }}
        />
      ) : (
        <div className="grid gap-2 sm:grid-cols-3">
          {(Object.keys(KINDS) as RequestKind[]).map((key) => (
            <button
              key={key} type="button" onClick={() => { setKind(key); setSent(false); }}
              className="flex items-center gap-3 bg-white border border-slate-200 rounded-2xl px-4 py-4 shadow-sm hover:bg-emerald-50 text-left"
            >
              <span className="text-2xl">{KINDS[key].icon}</span>
              <span className="font-medium text-slate-800">{KINDS[key].title}</span>
            </button>
          ))}
        </div>
      )}
      <h2 className="text-sm font-semibold text-slate-500 px-1">เรื่องที่แจ้งไว้</h2>
      {data.requests.length ? data.requests.map((r) => <RequestCard key={r.id} r={r} staff={false} />) : <Empty>ยังไม่เคยแจ้งเรื่อง</Empty>}
    </div>
  );
}

function StaffActions({ r, reload }: { r: MemberRequest; reload: () => Promise<void> }) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const k = KINDS[r.kind];
  async function go(status: RequestStatus) {
    setBusy(true);
    setError("");
    try {
      await api("PATCH", { id: r.id, status, reply });
      setReply("");
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ทำรายการไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }
  const record = r.kind === "health" && r.cattle_id ? `${k.recordHref}&cattle_id=${encodeURIComponent(r.cattle_id)}` : k.recordHref;
  return (
    <div className="space-y-2 border-t border-slate-100 pt-3">
      <input aria-label="ข้อความถึงสมาชิก" maxLength={1000} className={inputCls} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="ข้อความถึงสมาชิก (ไม่บังคับ) เช่น จะเข้าไปบ่ายนี้" />
      {error && <Banner kind="error">{error}</Banner>}
      <div className="flex flex-wrap gap-2">
        {r.status === "new" && <button type="button" disabled={busy} onClick={() => go("accepted")} className={btnPrimary}>รับเรื่อง</button>}
        {r.status === "accepted" && <Link href={record} className={btnGhost}>{k.icon} ไปหน้าบันทึกงาน</Link>}
        <button type="button" disabled={busy} onClick={() => go("done")} className={r.status === "new" ? btnGhost : btnPrimary}>ปิดเรื่อง (เสร็จแล้ว)</button>
      </div>
    </div>
  );
}

function StaffView({ data, reload }: { data: Data; reload: () => Promise<void> }) {
  const [tab, setTab] = useState<RequestStatus>("new");
  const n = (s: RequestStatus) => data.requests.filter((r) => r.status === s).length;
  const rows = data.requests.filter((r) => r.status === tab);
  return (
    <div className="space-y-4">
      <PageHeader title="📩 เรื่องแจ้งจากสมาชิก" subtitle="เป็นคำแจ้งเท่านั้น ยังไม่เข้าทะเบียน — ตรวจแล้วบันทึกในหน้างานตามปกติ">
        <button type="button" onClick={reload} className={btnGhost}>โหลดใหม่</button>
      </PageHeader>
      <Tabs<RequestStatus>
        value={tab} onChange={setTab}
        tabs={(["new", "accepted", "done"] as const).map((s) => ({ key: s, label: `${STATUS_LABEL[s]} (${n(s)})` }))}
      />
      {rows.length ? rows.map((r) => (
        <RequestCard key={r.id} r={r} staff>
          {data.canHandle && r.status !== "done" && <StaffActions r={r} reload={reload} />}
        </RequestCard>
      )) : <Empty>ไม่มีเรื่องในสถานะนี้</Empty>}
    </div>
  );
}

function Requests() {
  const [me, setMe] = useState<Me | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const [u, d] = await Promise.all([getMe(), api<Data>("GET")]);
      setMe(u);
      setData(d);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (error && !data) return <Banner kind="error">{error}</Banner>;
  if (!data || !me) return <Loading />;
  return (
    <>
      {error && <Banner kind="error">{error}</Banner>}
      {me.role === "member" ? <MemberView data={data} reload={load} /> : <StaffView data={data} reload={load} />}
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Requests />
    </Suspense>
  );
}
