"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  QUEUED_MSG, core, getMe, isQueued, isoToThai, optLabel, optValue, thaiToIso, todayIso,
  type CattleOption, type FieldDef, type ListResult, type Me, type ModuleInfo, type Row,
} from "@/lib/core-client";
import { tagInUse } from "@/lib/tags";
import { canWriteModule, editableFields } from "@/lib/permissions";
import { WEIGHT_AUTO_FIELDS, WEIGHT_LIST_COLUMNS, weightPreview } from "@/lib/weight";
import { Banner, Card, CowPicker, Empty, Field, Loading, PageHeader, btnGhost, btnPrimary, inputCls } from "../../components/ui";

// ช่องที่ฝั่ง Apps Script จัดการเอง ไม่ต้องให้กรอก
const SYSTEM_FIELDS = ["วันที่บันทึกระบบ", "ผู้บันทึก", "บันทึกโดย", "อัปเดตล่าสุด", "แก้ไขล่าสุด", "อายุ(เดือน)"];
const COW_FIELDS = ["cattle_id", "cow_tag_no"];

const HINTS: Record<string, string> = {
  master: "แก้ไขข้อมูลโค / ประวัติรายตัว — ต้นทุนรวมกรอกโดยฝ่ายบัญชี",
  health: "ป่วย / รักษา / วัคซีน — ระบบคำนวณวันพ้นระยะหยุดยาให้",
  weight: "ชั่งน้ำหนัก + BCS — คำนวณ ADG จากครั้งก่อนให้อัตโนมัติ",
  sale: "ขาย / ตาย / คัดทิ้ง / โอนออก — อัปเดตสถานะในทะเบียนโคให้",
  buyback: "เลือกโคที่ขายให้สมาชิกไปแล้ว — โคกลับเข้าฝูงด้วยรหัสเดิม ประวัติการขายยังอยู่ครบ",
  cost: "ใช้กับต้นทุนเฉพาะตัว เช่น ค่ารักษา — ต้นทุนรวมทั้งกลุ่มให้ใช้เมนู “ต้นทุนรายเดือนตามประเภทโค”",
  feed_ing: "วัตถุดิบ + คุณค่าทางอาหาร + ราคา ใช้ในเครื่องคำนวณสูตร TMR",
  feed_qc: "ตรวจความชื้น / สารพิษเชื้อรา — ระบบประเมินผ่าน/ไม่ผ่านให้",
  farmer: "ทะเบียนเกษตรกรสมาชิก — ต้องได้รับความยินยอม PDPA ก่อนบันทึก",
  mou: "รับซื้อลูกโคตาม MOU — ระบบคำนวณราคารับซื้อให้",
  points: "แต้มหมุนเวียน (สะสม/แลก) — ระบบคำนวณแต้มคงเหลือให้",
  breed: "รายชื่อสายพันธุ์ที่ใช้ในฟอร์มทั้งหมด",
};

// ช่อง "ประเภท" ของการขาย: ชื่อในโค้ด Apps Script มีเว้นวรรคท้าย จึงไม่ได้รายการเลือกมาด้วย — กำหนดที่นี่
// ใส่ชนิดโคได้ (ฝ่ายบัญชีใช้แยกชนิด) ระบบถือเป็น "ขายออก" (saleOutType_ ใน Core.gs)
const SALE_TYPES = [
  { value: "โคขุน", label: "โคขุน (ขายออก)" },
  { value: "โคขุนเมีย", label: "โคขุนเมีย (ขายออก)" },
  "ขายออก",
  "ตาย",
  "คัดทิ้ง",
  "โอนออก",
];

function withSaleType(m: ModuleInfo): ModuleInfo {
  if (m.key !== "sale") return m;
  return {
    ...m,
    listColumns: m.listColumns.map((c) => c.trim()),
    fields: m.fields.map((f) => (f.name.trim() === "ประเภท" ? { ...f, type: "select", required: true, options: SALE_TYPES } : f)),
  };
}

// ซื้อคืน: เลือกได้เฉพาะโคที่ขายแล้ว หรืออยู่กับสมาชิก (กติกาเต็มตรวจที่ Core.gs)
const canBuyBack = (c: CattleOption) => ["ขาย", "ขายออก", "จำหน่าย", "ตัดจำหน่าย", "โอนออก"].includes(c.status) || (!!c.owner && c.owner !== "สหกรณ์" && c.status !== "ตาย");

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

function ModulePage() {
  const params = useParams<{ key: string }>();
  const search = useSearchParams();
  const key = String(params.key || "");
  const [me, setMe] = useState<Me | null>(null);
  const [info, setInfo] = useState<ModuleInfo | null>(null);
  const [list, setList] = useState<ListResult | null>(null);
  const [cows, setCows] = useState<CattleOption[]>([]);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Row | null>(null); // {} = รายการใหม่
  const [form, setForm] = useState<Row>({});
  const [cow, setCow] = useState<CattleOption | null>(null);
  const [pdpa, setPdpa] = useState(false);
  const [dupOk, setDupOk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [limit, setLimit] = useState(300);

  const load = useCallback(async () => {
    setError("");
    try {
      const [u, m, l] = await Promise.all([
        getMe(),
        core<ModuleInfo>("module", { module: key }),
        // ทะเบียนโค: โหลดครบทุกตัวเพื่อให้ค้นหาเจอและตรวจเบอร์หูซ้ำได้ · น้ำหนัก: ต้องมีประวัติครบทุกตัว เพื่อหาน้ำหนักครั้งก่อน (รวมตอนไม่มีสัญญาณ)
        core<ListResult>("list", { module: key, limit: key === "weight" || key === "master" ? 5000 : limit }),
      ]);
      setMe(u);
      setInfo(withSaleType(m));
      setList(l);
      if (u && u.role !== "member" && m.fields.some((f) => f.name === "cattle_id") && key !== "master") {
        setCows(await core<CattleOption[]>("cattleOptions"));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ");
    }
  }, [key, limit]);

  useEffect(() => {
    load();
  }, [load]);

  const canWrite = !!me && canWriteModule(me.role, key);
  const onlyFields = me ? editableFields(me.role, key) : null;
  const canCreate = canWrite && !info?.noCreate && !(key === "master" && me?.role === "accountant");

  // เปิดฟอร์มจากลิงก์ ?new=1&cattle_id=... ครั้งเดียวต่อลิงก์ (ไม่เปิดซ้ำหลังบันทึกเสร็จ)
  const openedLink = useRef("");
  useEffect(() => {
    if (!info || !canCreate || editing) return;
    if (search.get("new") === "1") {
      const cid = search.get("cattle_id");
      const link = `${key}?${search.toString()}`;
      if (openedLink.current === link) return;
      if (cid && !cows.length) return; // รอรายชื่อโคก่อน จึงจะเลือกโคตามลิงก์ได้
      openedLink.current = link;
      openNew(cid ? cows.find((c) => c.cattle_id === cid) || null : null);
    }
  }, [info, canCreate, cows]);

  const formFields = useMemo(() => {
    if (!info) return [];
    return info.fields.filter(
      (f) => f.name !== info.primaryKey && !SYSTEM_FIELDS.includes(f.name) && f.type !== "file" && !(key === "weight" && WEIGHT_AUTO_FIELDS.includes(f.name)) && !(key !== "master" && COW_FIELDS.includes(f.name))
    );
  }, [info, key]);

  const rows = useMemo(() => {
    const recs = list?.records || [];
    const s = q.trim().toLowerCase();
    if (!s) return recs;
    return recs.filter((r) => Object.values(r).some((v) => cellText(v).toLowerCase().includes(s)));
  }, [list, q]);

  // เตือนเมื่อตั้งเบอร์หูซ้ำกับโคที่ยังอยู่ในฝูง (เบอร์เดิมที่ไม่ได้แก้ ไม่ต้องยืนยันซ้ำ)
  const dupTags = useMemo(() => {
    if (key !== "master" || !editing || !list) return [];
    const tag = String(form.cow_tag_no ?? "").trim();
    if (editing.cattle_id && tag === cellText(editing.cow_tag_no).trim()) return [];
    return tagInUse(list.records, tag, editing.cattle_id || "");
  }, [key, editing, list, form.cow_tag_no]);

  function openNew(preset: CattleOption | null = null) {
    const init: Row = {};
    formFields.forEach((f) => {
      if (f.type === "date" && f.required) init[f.name] = todayIso();
    });
    setForm(init);
    setCow(preset);
    setPdpa(false);
    setDupOk(false);
    setEditing({});
    setMsg("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openEdit(r: Row) {
    const init: Row = {};
    formFields.forEach((f) => {
      init[f.name] = f.type === "date" ? thaiToIso(cellText(r[f.name])) : cellText(r[f.name]);
    });
    setForm(init);
    setCow(
      r.cattle_id
        ? cows.find((c) => c.cattle_id === r.cattle_id) || {
            cattle_id: r.cattle_id, cow_tag_no: r.cow_tag_no || "", microchip: "", type: "", status: "", sex: "", pen: "", breeding: false,
          }
        : null
    );
    setPdpa(true);
    setDupOk(false);
    setEditing(r);
    setMsg("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function locked(f: FieldDef) {
    if (f.readonly) return true;
    if (onlyFields && !onlyFields.includes(f.name)) return true;
    return false;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!info || !editing) return;
    if (dupTags.length && !dupOk) {
      setMsg("เบอร์หูซ้ำกับโคที่ยังอยู่ในฝูง — ตรวจเบอร์ที่ตัวโค หรือติ๊กยืนยันก่อนบันทึก");
      return;
    }
    const isNew = !editing[info.primaryKey];
    const rec: Record<string, string> = {};
    if (!isNew) rec[info.primaryKey] = editing[info.primaryKey];

    for (const f of formFields) {
      if (locked(f)) continue;
      let v = String(form[f.name] ?? "").trim();
      if (f.type === "date") v = v ? isoToThai(v) : "";
      const before = isNew ? "" : f.type === "date" ? isoToThai(thaiToIso(cellText(editing[f.name]))) || cellText(editing[f.name]) : cellText(editing[f.name]);
      if (isNew ? v !== "" : v !== before) rec[f.name] = v;
      if (f.required && !v && (isNew || f.name in rec)) {
        setMsg(`กรุณากรอก "${f.label}"`);
        return;
      }
    }
    const needsCow = key !== "master" && info.fields.some((f) => f.name === "cattle_id");
    if (needsCow) {
      if (cow) {
        if (isNew || cow.cattle_id !== editing.cattle_id) {
          rec.cattle_id = cow.cattle_id;
          rec.cow_tag_no = cow.cow_tag_no;
        }
      } else if (info.required.includes("cattle_id")) {
        setMsg("กรุณาเลือกโค (ยิง RFID หรือพิมพ์เบอร์หู)");
        return;
      }
    }
    if (key === "farmer" && isNew) {
      if (!pdpa) {
        setMsg("ต้องได้รับความยินยอม PDPA จากเกษตรกรก่อนบันทึก");
        return;
      }
      rec.pdpa_agree = "yes";
    }
    if (!isNew && Object.keys(rec).length <= 1) {
      setMsg("ยังไม่มีข้อมูลที่เปลี่ยน");
      return;
    }
    setSaving(true);
    setMsg("");
    try {
      const r = await core<{ id?: string }>("save", { module: key, record: rec });
      setEditing(null);
      if (isQueued(r)) {
        setMsg(QUEUED_MSG);
        return;
      }
      setMsg(`บันทึกสำเร็จ${r && r.id ? " — " + r.id : ""}`);
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return (
      <div className="space-y-4">
        <PageHeader title="ข้อมูล" />
        <Banner kind="error">{error}</Banner>
      </div>
    );
  }
  if (!info || !list) return <Loading />;

  const cols = (key === "weight" ? WEIGHT_LIST_COLUMNS : info.listColumns).filter((c) => list.records.length === 0 || c in list.records[0] || c === info.primaryKey);
  const isNew = editing && !editing[info.primaryKey];

  return (
    <div className="space-y-4">
      <PageHeader title={`${info.icon} ${info.title}`} subtitle={HINTS[key] || `ทั้งหมด ${list.total} รายการ`}>
        {canCreate && !editing && (
          <button type="button" className={btnPrimary} onClick={() => openNew()}>
            + เพิ่มรายการ
          </button>
        )}
      </PageHeader>

      {me && !canWrite && <Banner kind="info">บทบาทของคุณดูข้อมูลได้อย่างเดียว</Banner>}
      {msg && <Banner kind={/สำเร็จ/.test(msg) ? "ok" : "warn"}>{msg}</Banner>}

      {editing && (
        <Card title={isNew ? `เพิ่ม${info.title}` : `แก้ไข ${editing[info.primaryKey]}`}>
          <form onSubmit={save} className="space-y-3">
            {onlyFields && <Banner kind="info">ฝ่ายบัญชีแก้ได้เฉพาะช่อง: {onlyFields.join(", ")}</Banner>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {key !== "master" && info.fields.some((f) => f.name === "cattle_id") && (
                <Field label={`โค${info.required.includes("cattle_id") ? " *" : ""}`} wide>
                  <CowPicker cows={cows} value={cow} onChange={setCow} filter={key === "buyback" && isNew ? canBuyBack : undefined} />
                </Field>
              )}
              {formFields.map((f) => (
                <Field key={f.name} label={f.label + (f.required ? " *" : "")} wide={f.type === "textarea"}>
                  <Input f={f} value={form[f.name] ?? ""} disabled={locked(f)} onChange={(v) => { if (f.name === "cow_tag_no") setDupOk(false); setForm((p) => ({ ...p, [f.name]: v })); }} />
                </Field>
              ))}
            </div>
            {dupTags.length > 0 && (
              <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 text-sm text-amber-900 space-y-2">
                <p className="font-semibold">⚠️ เบอร์หู {form.cow_tag_no} มีโคในฝูงใช้อยู่แล้ว {dupTags.length} ตัว</p>
                <ul className="list-disc pl-5">
                  {dupTags.slice(0, 5).map((r) => (
                    <li key={r.cattle_id}>{[r.cattle_id, r["ประเภทโค"], r["เพศ"], r["สถานะ"], r["ชื่อฟาร์ม/สมาชิก"]].filter(Boolean).join(" · ")}</li>
                  ))}
                </ul>
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-1" checked={dupOk} onChange={(e) => setDupOk(e.target.checked)} />
                  <span>ตรวจที่ตัวโคแล้ว เบอร์ซ้ำกันจริง ให้บันทึกได้</span>
                </label>
              </div>
            )}
            {key === "weight" && (
              <WeightSummary records={list.records} cow={cow} date={form["วันที่ชั่ง"] || ""} kg={form["น้ำหนัก"] || ""} ignoreId={editing.weight_id || ""} />
            )}
            {key === "farmer" && isNew && (
              <label className="flex items-start gap-2 text-sm bg-amber-50 border border-amber-200 rounded-lg p-3">
                <input type="checkbox" className="mt-1" checked={pdpa} onChange={(e) => setPdpa(e.target.checked)} />
                <span>
                  เกษตรกรยินยอมให้สหกรณ์เก็บและใช้ข้อมูลส่วนบุคคลเพื่อการบริหารฟาร์มและสมาชิก (PDPA)
                  — ระบบบันทึกวันเวลาและผู้รับความยินยอมให้
                </span>
              </label>
            )}
            <div className="flex gap-2">
              <button type="submit" className={btnPrimary} disabled={saving}>
                {saving ? "กำลังบันทึก..." : "บันทึก"}
              </button>
              <button type="button" className={btnGhost} onClick={() => setEditing(null)}>
                ยกเลิก
              </button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap gap-2 items-center">
          <input className={`${inputCls} flex-1 min-w-48`} placeholder="ค้นหา เบอร์หู / รหัส / ข้อความ" value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="text-xs text-slate-500">
            แสดง {Math.min(rows.length, limit)} จาก {list.total}
          </span>
        </div>
        {rows.length === 0 ? (
          <Empty>ยังไม่มีข้อมูล</Empty>
        ) : (
          <div className="overflow-x-auto -mx-4">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  {cols.map((c) => (
                    <th key={c} className="text-left font-medium px-3 py-2 whitespace-nowrap">
                      {info.fields.find((f) => f.name === c)?.label || c}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((r) => (
                  <tr key={r[info.primaryKey] || JSON.stringify(r)} className="border-t border-slate-100 hover:bg-emerald-50/40">
                    {cols.map((c) => (
                      <td key={c} className="px-3 py-2 whitespace-nowrap">
                        {(c === "cattle_id" || (c === "cow_tag_no" && key !== "master")) && r.cattle_id ? (
                          <Link href={`/cattle/${encodeURIComponent(r.cattle_id)}`} className="text-emerald-700 hover:underline">
                            {cellText(r[c])}
                          </Link>
                        ) : (
                          cellText(r[c])
                        )}
                      </td>
                    ))}
                    <td className="px-3 py-2 whitespace-nowrap text-right">
                      {key === "master" && r.cattle_id && (
                        <Link href={`/cattle/${encodeURIComponent(r.cattle_id)}`} className="text-blue-600 hover:underline mr-3">
                          ประวัติ
                        </Link>
                      )}
                      {canWrite && r[info.primaryKey] && (
                        <button type="button" className="text-emerald-700 hover:underline" onClick={() => openEdit(r)}>
                          แก้ไข
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(list.total > list.records.length || rows.length > limit) && (
          <button type="button" className={btnGhost} onClick={() => setLimit((n) => n + 500)}>
            โหลดเพิ่ม
          </button>
        )}
      </Card>
    </div>
  );
}

/** น้ำหนักครั้งก่อน · ส่วนต่าง · จำนวนวัน · ADG คำนวณให้ทันทีระหว่างกรอก */
function WeightSummary({ records, cow, date, kg, ignoreId }: { records: Row[]; cow: CattleOption | null; date: string; kg: string; ignoreId: string }) {
  if (!cow) return <p className="text-sm text-slate-500">เลือกโคแล้วระบบจะดึงน้ำหนักครั้งก่อนมาให้</p>;
  const w = weightPreview(records, cow.cattle_id, date, kg, ignoreId);
  const sign = (n: number) => (n > 0 ? "+" : "") + n.toLocaleString("th-TH");
  const tone = w.gain !== null && w.gain < 0 ? "text-red-700" : "text-emerald-800";
  const cells: [string, string, string][] = [
    ["น้ำหนักครั้งก่อน", w.prev ? `${w.prev.kg.toLocaleString("th-TH")} กก.` : "-", "text-slate-800"],
    ["วันที่ชั่งครั้งก่อน", w.prev ? `${w.prev.date} (${w.days} วัน)` : "-", "text-slate-800"],
    ["น้ำหนักเพิ่ม/ลด", w.gain !== null ? `${sign(w.gain)} กก.` : "-", tone],
    ["อัตราการเติบโต (ADG)", w.adg !== null ? `${sign(w.adg)} กก./วัน` : "-", tone],
  ];
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3" aria-live="polite">
      <p className="text-xs font-medium text-emerald-800 mb-2">ระบบคำนวณให้อัตโนมัติ</p>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {cells.map(([label, value, cls]) => (
          <div key={label}>
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className={`font-semibold ${cls}`}>{value}</dd>
          </div>
        ))}
      </dl>
      {!w.prev && <p className="text-xs text-slate-600 mt-2">ยังไม่มีการชั่งก่อนวันที่นี้ — ครั้งนี้จะเป็นค่าตั้งต้นสำหรับครั้งต่อไป</p>}
      {w.sameDay !== null && (
        <p className="text-xs text-amber-800 mt-2">
          วันที่นี้มีบันทึกน้ำหนักตัวนี้แล้ว {w.sameDay.toLocaleString("th-TH")} กก. — ถ้ากรอกผิดให้แก้ไขรายการเดิม ระบบเทียบเฉพาะการชั่งคนละวัน
        </p>
      )}
    </div>
  );
}

function Input({ f, value, onChange, disabled }: { f: FieldDef; value: string; onChange: (v: string) => void; disabled: boolean }) {
  const cls = `${inputCls} ${disabled ? "bg-slate-100 text-slate-500" : ""}`;
  if (f.options && f.options.length) {
    const vals = f.options.map(optValue);
    return (
      <select className={cls} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">— เลือก —</option>
        {value && !vals.includes(value) && <option value={value}>{value}</option>}
        {f.options.map((o) => (
          <option key={optValue(o)} value={optValue(o)}>
            {optLabel(o)}
          </option>
        ))}
      </select>
    );
  }
  if (f.type === "textarea") {
    return <textarea className={cls} rows={2} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
  }
  // ตัวเลขใช้ช่องข้อความ (inputMode ตัวเลข) เพื่อไม่ให้ค่าที่มีจุลภาคในชีตหายไป
  const type = f.type === "date" ? "date" : f.type === "time" ? "time" : "text";
  return (
    <input
      className={cls}
      type={type}
      inputMode={f.type === "number" ? "decimal" : undefined}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <ModulePage />
    </Suspense>
  );
}
