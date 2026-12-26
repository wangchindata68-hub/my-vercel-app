import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { SHEETS, type Col, type SheetDef } from "./sheet-map";

// รันตรรกะเดิม (gas/Core.gs + gas/Bridge.gs) บน Vercel โดยไม่ต้องมี Google:
// ให้ SpreadsheetApp ตัวแทนที่เก็บ "ชีต" ไว้ในหน่วยความจำ ซึ่งโหลดจาก/บันทึกลง Supabase (ดู supabase-backend.ts)

// ตรรกะเดิมคิดวันเวลาเป็นเวลาไทย แต่ Vercel เป็น UTC
process.env.TZ = "Asia/Bangkok";

export type DbRow = Record<string, unknown>;
type Cell = string | number | Date | null;
export interface VRow { cells: Cell[]; db: DbRow | null; norm: Record<string, string | null>; touched: boolean }

const p2 = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const thaiDate = (d: Date) => `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear() + 543}`;

/** "31/12/2569", "31/12/2026", "2026-12-31" → Date (เวลาไทย) */
export function parseDate(s: string): Date | null {
  let y: number, m: number, d: number;
  let r = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(s);
  if (r) [d, m, y] = [+r[1], +r[2], +r[3]];
  else {
    r = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(s);
    if (!r) return null;
    [y, m, d] = [+r[1], +r[2], +r[3]];
  }
  if (y > 2400) y -= 543;
  const x = new Date(y, m - 1, d);
  return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d ? x : null;
}

function ageMonths(birth: unknown): number | null {
  const b = birth ? parseDate(String(birth)) : null;
  if (!b) return null;
  const t = new Date();
  let n = (t.getFullYear() - b.getFullYear()) * 12 + t.getMonth() - b.getMonth();
  if (t.getDate() < b.getDate()) n--;
  return Math.max(0, n);
}

/** ค่าในฐานข้อมูล → ค่าในช่องชีต */
function fromDb(col: Col, row: DbRow, tags: Map<string, string>): Cell {
  if (col.t === "tag") return tags.get(String(row.cattle_id ?? row.dam_id ?? "")) || "";
  if (col.t === "age" || col.t === "age_months") {
    const n = ageMonths(row.birth_date);
    if (n === null) return "";
    return col.t === "age" ? `${Math.floor(n / 12)} ปี ${n % 12} เดือน` : n;
  }
  const v = col.c ? row[col.c] : null;
  if (v === null || v === undefined || v === "") return "";
  switch (col.t) {
    case "num": case "money": case "int": return Number(v);
    case "yes_no": return v ? "ใช่" : "ไม่ใช่";
    case "use": return v ? "ใช่" : "ไม่ใช้";
    case "line": return v ? "รับ" : "ไม่รับ";
    case "json": return JSON.stringify(v);
    case "time": return String(v).slice(0, 5);
    case "birth": {
      const d = parseDate(String(v))!;
      return row.birth_date_precision === "year" ? String(d.getFullYear() + 543) : thaiDate(d);
    }
    case "date": return thaiDate(/T/.test(String(v)) ? new Date(String(v)) : parseDate(String(v))!);
    case "datetime": { const d = new Date(String(v)); return `${thaiDate(d)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; }
    default: return String(v);
  }
}

/** ค่าในช่องชีต → ค่าที่จะบันทึก (ข้อความมาตรฐาน หรือ null = ว่าง) */
function toDb(col: Col, cell: Cell): string | null {
  if (cell === null || cell === undefined || cell === "") return null;
  if (cell instanceof Date) return col.t === "date" ? iso(cell) : cell.toISOString();
  const s = String(cell).trim();
  if (!s) return null;
  const bad = () => new Error(`ช่อง "${col.h}" มีค่า "${s}" ซึ่งไม่ถูกรูปแบบ`);
  switch (col.t) {
    case "num": case "money": case "int": {
      const n = Number(s.replace(/,/g, ""));
      if (!isFinite(n)) throw bad();
      return String(n);
    }
    case "yes_no": case "use": return String(s === "ใช่");
    case "line": return String(s === "รับ");
    case "json": try { return JSON.stringify(JSON.parse(s)); } catch { throw bad(); }
    case "time": {
      const m = /^(\d{1,2})(?:[:.](\d{2}))?/.exec(s);
      if (!m || +m[1] > 23) throw bad();
      return `${p2(+m[1])}:${m[2] || "00"}`;
    }
    case "birth": {
      if (/^\d{4}$/.test(s)) return `${+s > 2400 ? +s - 543 : +s}-01-01|year`;
      const d = parseDate(s); if (!d) throw bad();
      return `${iso(d)}|day`;
    }
    case "date": { const d = parseDate(s); if (!d) throw bad(); return iso(d); }
    case "datetime": {
      const d = parseDate(s); if (!d) throw bad();
      const t = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/.exec(s);
      if (t) d.setHours(+t[1], +t[2], +(t[3] || 0));
      return d.toISOString();
    }
    default: return s;
  }
}

function display(col: Col | undefined, v: Cell): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return thaiDate(v);
  if (typeof v === "number" && col?.t === "money") return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return String(v);
}

/** ชีตตัวแทน: แถว 1 = หัวตาราง */
export class VSheet {
  rows: VRow[] = [];
  constructor(public name: string, public heads: string[], public def: SheetDef | null) {}

  load(dbRows: DbRow[], tags: Map<string, string>) {
    const cols = this.def!.cols;
    this.rows = dbRows.map((db) => {
      const cells = cols.map((c) => fromDb(c, db, tags));
      const norm: VRow["norm"] = {};
      cols.forEach((c, i) => { if (c.c) norm[c.c] = toDb(c, cells[i]); });
      return { cells, db, norm, touched: false };
    });
  }
  private row(r: number): VRow {
    while (this.rows.length < r - 1) this.rows.push({ cells: this.heads.map(() => ""), db: null, norm: {}, touched: false });
    return this.rows[r - 2];
  }
  read(r: number, c: number): Cell { return r === 1 ? this.heads[c - 1] ?? "" : this.rows[r - 2]?.cells[c - 1] ?? ""; }
  text(r: number, c: number): string { return r === 1 ? this.heads[c - 1] ?? "" : display(this.def?.cols[c - 1], this.read(r, c)); }
  write(r: number, c: number, v: Cell) {
    if (r === 1) { this.heads[c - 1] = String(v ?? ""); return; }
    const row = this.row(r);
    row.cells[c - 1] = v ?? "";
    row.touched = true;
  }

  getName() { return this.name; }
  setName(n: string) { this.name = n; return this; }
  getLastRow() { return this.heads.length ? this.rows.length + 1 : 0; }
  getLastColumn() { return this.heads.length; }
  getMaxRows() { return this.getLastRow() + 100; }
  getMaxColumns() { return this.heads.length + 26; }
  insertColumnsAfter() { return this; }
  setFrozenRows() { return this; }
  clear() { this.rows = []; this.heads = []; return this; }
  appendRow(vals: Cell[]) { const r = this.rows.length + 2; vals.forEach((v, i) => this.write(r, i + 1, v)); return this; }
  getDataRange() { return new VRange(this, 1, 1, this.getLastRow(), this.getLastColumn()); }
  getRange(r: number, c: number, nr = 1, nc = 1) { return new VRange(this, r, c, nr, nc); }

  /** แถวที่เปลี่ยนจริง: เฉพาะช่องที่ค่าต่างจากฐานข้อมูล */
  changes(): { row: VRow; values: Record<string, string | null>; isNew: boolean }[] {
    if (!this.def) return [];
    const cols = this.def.cols;
    return this.rows.filter((r) => r.touched).flatMap((row) => {
      const values: Record<string, string | null> = {};
      cols.forEach((c, i) => {
        if (!c.c) return;
        const now = toDb(c, row.cells[i]);
        const old = row.norm[c.c] ?? null;
        if (now === old) return;
        if (c.t === "birth") {
          // ฟอร์มแปลง "2567" เป็น "01/01/2567" เอง — ถ้าเดิมรู้แค่ปีและยังเป็นปีเดิม ให้ถือว่าไม่ได้แก้
          if (now && old && old.endsWith("|year") && now.split("|")[0] === old.split("|")[0]) return;
          values.birth_date = now ? now.split("|")[0] : null;
          values.birth_date_precision = now ? now.split("|")[1] : "day";
        } else values[c.c] = now;
      });
      return Object.keys(values).length ? [{ row, values, isNew: !row.db }] : [];
    });
  }
}

class VRange {
  constructor(private s: VSheet, private r: number, private c: number, private nr: number, private nc: number) {}
  private map<T>(f: (r: number, c: number) => T): T[][] {
    return Array.from({ length: this.nr }, (_, i) => Array.from({ length: this.nc }, (_, j) => f(this.r + i, this.c + j)));
  }
  getValues() { return this.map((r, c) => this.s.read(r, c)); }
  getValue() { return this.s.read(this.r, this.c); }
  getDisplayValues() { return this.map((r, c) => this.s.text(r, c)); }
  getDisplayValue() { return this.s.text(this.r, this.c); }
  getFormulas() { return this.map(() => ""); }
  setValues(v: Cell[][]) { v.forEach((row, i) => row.forEach((x, j) => this.s.write(this.r + i, this.c + j, x))); return this; }
  setValue(v: Cell) { this.s.write(this.r, this.c, v); return this; }
  setNumberFormat() { return this; }
  setFontWeight() { return this; }
  setBackground() { return this; }
}

export interface LineMessage { to: string; url: string; headers: Record<string, string>; payload: string }

export interface GasState {
  tables: Record<string, DbRow[]>;
  settings: Record<string, string>;
  cache: Record<string, string>;
}

export interface GasApi {
  APP: { schemaVersion: string };
  handleCore_(body: Record<string, unknown>): Record<string, unknown>;
  getRecords_(key: string): Record<string, string>[];
  resolveTraceId_(q: string): string;
  traceBirth_(v: string): string;
  vercelDailyReproRun(e: unknown): unknown;
  vercelDailyLineAlerts(e: unknown): unknown;
}

export const CRON_JOBS = ["vercelDailyReproRun", "vercelDailyLineAlerts"] as const;

const GLOBALS = ["SpreadsheetApp", "PropertiesService", "CacheService", "LockService", "Utilities", "UrlFetchApp", "Session", "ScriptApp", "Logger"];
const EXPORTS = ["APP", "handleCore_", "getRecords_", "resolveTraceId_", "traceBirth_", "vercelDailyReproRun", "vercelDailyLineAlerts"];

let compiled: ((...g: unknown[]) => GasApi) | null = null;
function compile() {
  if (!compiled) {
    const dir = join(process.cwd(), "gas");
    const src = ["Core.gs", "Bridge.gs"].map((f) => readFileSync(join(/* turbopackIgnore: true */ dir, f), "utf8").replace(/^\uFEFF/, "")).join("\n");
    compiled = vm.runInThisContext(`(function(${GLOBALS.join(",")}){ const SS_ID = '';\n${src}\nreturn {${EXPORTS.join(",")}}; })`, { filename: "gas-core.js" });
  }
  return compiled!;
}

const bytes = (b: Buffer) => Array.from(b, (x) => (x > 127 ? x - 256 : x)); // Apps Script ใช้ byte แบบมีเครื่องหมาย
const buf = (v: string | number[]) => (typeof v === "string" ? Buffer.from(v, "utf8") : Buffer.from(v.map((x) => x & 255)));
const webSafe = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

export const loginFailKey = (email: string) =>
  "LF_" + webSafe(crypto.createHash("md5").update("login:" + email.trim().toLowerCase()).digest());

/** สร้างระบบ 1 ชุดต่อ 1 คำขอ (ไม่มีข้อมูลค้างข้ามผู้ใช้) */
export function createGas(state: GasState) {
  const tags = new Map((state.tables.cattle || []).map((r) => [String(r.cattle_id), String(r.cow_tag_no ?? "")]));
  const sheets = SHEETS.map((def) => {
    const s = new VSheet(def.sheet, def.cols.map((c) => c.h), def);
    s.load(state.tables[def.table] || [], tags);
    return s;
  });
  const setChanged = new Map<string, string | null>();
  const cacheChanged = new Map<string, { value: string; seconds: number } | null>();
  const outbox: LineMessage[] = [];

  const book = {
    getSheetByName: (n: string) => sheets.find((s) => s.name === n) || null,
    insertSheet: (n: string) => { const s = new VSheet(n, [], null); sheets.push(s); return s; }, // ชีตรายงานชั่วคราว ไม่ถูกบันทึก
    getName: () => "Supabase cattle",
  };
  const settings = { ...state.settings };
  if (!settings.LINE_CHANNEL_ACCESS_TOKEN && process.env.LINE_CHANNEL_ACCESS_TOKEN) settings.LINE_CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  const volatile: Record<string, string> = { SESSION_SECRET: crypto.randomBytes(32).toString("hex") }; // token ภายในใช้แค่ในคำขอนี้
  const props = {
    getProperty: (k: string) => volatile[k] ?? settings[k] ?? null,
    setProperty(k: string, v: string) { if (k in volatile) volatile[k] = v; else { settings[k] = v; setChanged.set(k, v); } return props; },
    deleteProperty(k: string) { delete settings[k]; setChanged.set(k, null); return props; },
    getKeys: () => Object.keys(settings),
  };
  const cache = {
    get: (k: string) => state.cache[k] ?? null,
    put(k: string, v: string, seconds = 600) { state.cache[k] = v; cacheChanged.set(k, { value: v, seconds }); },
    remove(k: string) { delete state.cache[k]; cacheChanged.set(k, null); },
  };
  const triggers = process.env.CRON_SECRET ? CRON_JOBS.map((fn) => ({ getHandlerFunction: () => fn, getUniqueId: () => fn })) : [];
  const trigger: Record<string, () => unknown> = {};
  ["timeBased", "everyDays", "atHour", "inTimezone", "create"].forEach((k) => (trigger[k] = () => trigger));

  const api = compile()(
    { getActiveSpreadsheet: () => book, openById: () => book },
    { getScriptProperties: () => props },
    { getScriptCache: () => cache },
    { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, // ล็อกจริงใช้ advisory lock ของฐานข้อมูล
    {
      DigestAlgorithm: { SHA_256: "sha256", MD5: "md5" }, Charset: { UTF_8: "utf8" },
      computeDigest: (a: string, v: string) => bytes(crypto.createHash(a).update(v, "utf8").digest()),
      computeHmacSha256Signature: (v: string, k: string) => bytes(crypto.createHmac("sha256", k).update(v, "utf8").digest()),
      base64EncodeWebSafe: (v: string | number[]) => webSafe(buf(v)),
      base64DecodeWebSafe: (v: string) => bytes(Buffer.from(v, "base64url")),
      newBlob: (v: number[]) => ({ getDataAsString: () => buf(v).toString("utf8") }),
      getUuid: () => crypto.randomUUID(),
      formatString: (f: string, n: number) => f.replace(/%0(\d+)d/, (_, w) => String(n).padStart(+w, "0")),
      formatDate: (d: Date, _tz: string, f: string) =>
        f.replace(/yyyy|yy|MM|dd|HH|mm|ss|SSS/g, (k) => ({
          yyyy: String(d.getFullYear()), yy: String(d.getFullYear()).slice(2), MM: p2(d.getMonth() + 1), dd: p2(d.getDate()),
          HH: p2(d.getHours()), mm: p2(d.getMinutes()), ss: p2(d.getSeconds()), SSS: String(d.getMilliseconds()).padStart(3, "0"),
        })[k]!),
    },
    {
      // ส่งจริงหลังบันทึกฐานข้อมูลสำเร็จ (deliver ใน supabase-backend.ts)
      fetch(url: string, o: { headers: Record<string, string>; payload: string }) {
        outbox.push({ url, headers: o.headers, payload: o.payload, to: String(JSON.parse(o.payload).to) });
        return { getResponseCode: () => 200, getContentText: () => "{}" };
      },
    },
    { getScriptTimeZone: () => "Asia/Bangkok", getActiveUser: () => ({ getEmail: () => "" }), getEffectiveUser: () => ({ getEmail: () => "" }) },
    { getProjectTriggers: () => triggers, deleteTrigger() {}, newTrigger: () => trigger },
    { log: (m: unknown) => console.log(m) },
  );
  volatile.SCHEMA_VERSION = api.APP.schemaVersion; // โครงสร้างตารางดูแลด้วย migration แล้ว
  return { api, sheets, setChanged, cacheChanged, outbox };
}
