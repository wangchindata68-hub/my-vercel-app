"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

interface CattleRecord {
  cattle_id?: string;
  cow_tag_no?: string;
  "รหัสไมโครชิป"?: string;
  "ประเภทโค"?: string;
  "บอดี้สกอร์"?: string;
  "เพศ"?: string;
  "สายพันธุ์"?: string;
  "สี/ลักษณะเด่น"?: string;
  "อายุ (ปี/เดือน)"?: string;
  "สถานที่เลี้ยง"?: string;
  "สถานะ"?: string;
}

const BCS_OPTIONS = ["1", "1.5", "2", "2.5", "3", "3.5", "4", "4.5", "5"];

export default function CattlePage() {
  const [cattle, setCattle] = useState<CattleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ทั้งหมด");
  const [limit, setLimit] = useState(50);

  // สถานะฟอร์มเพิ่มโคใหม่
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    cow_tag_no: "",
    "รหัสไมโครชิป": "",
    "ประเภทโค": "โคขุน",
    "เพศ": "เพศเมีย",
    "สายพันธุ์": "แองกัส",
    "บอดี้สกอร์": "3",
    "สถานะ": "เข้าขุน",
    "สถานที่เลี้ยง": "ศูนย์ปันเจน",
  });

  const loadData = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/cattle");
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || "โหลดข้อมูลไม่สำเร็จ");
      setCattle(json.data || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "เกิดข้อผิดพลาด");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cattle.filter((item) => {
      const matchType =
        typeFilter === "ทั้งหมด" || item["ประเภทโค"] === typeFilter;
      if (!matchType) return false;
      if (!q) return true;
      return (
        String(item.cow_tag_no || "").toLowerCase().includes(q) ||
        String(item["รหัสไมโครชิป"] || "").toLowerCase().includes(q) ||
        String(item.cattle_id || "").toLowerCase().includes(q) ||
        String(item["สถานะ"] || "").toLowerCase().includes(q)
      );
    });
  }, [cattle, search, typeFilter]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.cow_tag_no.trim()) {
      alert("กรุณากรอกเบอร์หูโค");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/cattle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "addCattle", data: form }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || "บันทึกไม่สำเร็จ");
      alert(`บันทึกโคใหม่สำเร็จ! รหัสโค: ${json.cattle_id}`);
      setForm((prev) => ({ ...prev, cow_tag_no: "", "รหัสไมโครชิป": "" }));
      setShowForm(false);
      await loadData();
    } catch (err) {
      alert(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">ทะเบียนโค (WC Beef)</h1>
          <p className="text-xs text-slate-500">
            พบ {filtered.length} ตัว จากทั้งหมด {cattle.length} ตัว (สเกล BCS 1–5)
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/"
            className="text-sm px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50"
          >
            กลับหน้าหลัก
          </Link>
          <Link
            href="/m/master"
            className="text-sm px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50"
          >
            ตารางแก้ไข
          </Link>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="text-sm px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
          >
            {showForm ? "ปิดฟอร์ม" : "+ เพิ่มโคใหม่"}
          </button>
        </div>
      </div>

      {/* ฟอร์มเพิ่มโคใหม่ */}
      {showForm && (
        <form
          onSubmit={handleSave}
          className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-sm space-y-3"
        >
          <h2 className="font-semibold text-emerald-800">บันทึกทะเบียนโคใหม่</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div>
              <label className="block text-slate-600 mb-1">เบอร์หู (cow_tag_no) *</label>
              <input
                type="text"
                required
                value={form.cow_tag_no}
                onChange={(e) => setForm({ ...form, cow_tag_no: e.target.value })}
                placeholder="เช่น 69044"
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">รหัสไมโครชิป (RFID)</label>
              <input
                type="text"
                value={form["รหัสไมโครชิป"]}
                onChange={(e) => setForm({ ...form, "รหัสไมโครชิป": e.target.value })}
                placeholder="สแกนหรือพิมพ์เลข 15 หลัก"
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">ประเภทโค</label>
              <select
                value={form["ประเภทโค"]}
                onChange={(e) => setForm({ ...form, "ประเภทโค": e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              >
                <option value="โคขุน">โคขุน</option>
                <option value="แม่พันธุ์">แม่พันธุ์</option>
                <option value="ลูกโค">ลูกโค</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-600 mb-1">เพศ</label>
              <select
                value={form["เพศ"]}
                onChange={(e) => setForm({ ...form, "เพศ": e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              >
                <option value="เพศเมีย">เพศเมีย</option>
                <option value="เพศผู้">เพศผู้</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-600 mb-1">สายพันธุ์</label>
              <select
                value={form["สายพันธุ์"]}
                onChange={(e) => setForm({ ...form, "สายพันธุ์": e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              >
                <option value="แองกัส">แองกัส</option>
                <option value="วากิว">วากิว</option>
                <option value="ลูกผสมแองกัส">ลูกผสมแองกัส</option>
                <option value="ลูกผสมวากิว">ลูกผสมวากิว</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-600 mb-1">บอดี้สกอร์ (BCS สเกล 1–5)</label>
              <select
                value={form["บอดี้สกอร์"]}
                onChange={(e) => setForm({ ...form, "บอดี้สกอร์": e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              >
                {BCS_OPTIONS.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-600 mb-1">สถานะ</label>
              <select
                value={form["สถานะ"]}
                onChange={(e) => setForm({ ...form, "สถานะ": e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              >
                <option value="เข้าขุน">เข้าขุน</option>
                <option value="รอตรวจท้อง">รอตรวจท้อง</option>
                <option value="ตั้งท้อง">ตั้งท้อง</option>
                <option value="เลี้ยงลูก">เลี้ยงลูก</option>
                <option value="ท้องว่าง">ท้องว่าง</option>
                <option value="0-4 เดือน">0-4 เดือน</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-600 mb-1">สถานที่เลี้ยง</label>
              <input
                type="text"
                value={form["สถานที่เลี้ยง"]}
                onChange={(e) => setForm({ ...form, "สถานที่เลี้ยง": e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium"
          >
            {saving ? "กำลังบันทึก..." : "บันทึกข้อมูลโค"}
          </button>
        </form>
      )}

      {/* ช่องค้นหา + ตัวกรอง */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex flex-col sm:flex-row gap-2.5">
        <input
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setLimit(50);
          }}
          placeholder="ค้นหาเบอร์หู / เลขไมโครชิป RFID / รหัส WC-COW..."
          className="flex-1 border border-slate-300 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white"
        >
          <option value="ทั้งหมด">ทุกประเภท</option>
          <option value="แม่พันธุ์">แม่พันธุ์</option>
          <option value="โคขุน">โคขุน</option>
          <option value="ลูกโค">ลูกโค</option>
        </select>
      </div>

      {/* รายการโค */}
      {loading ? (
        <div className="bg-white p-8 rounded-2xl text-center text-slate-500 border border-slate-200">
          กำลังโหลดข้อมูลจาก Google Sheets...
        </div>
      ) : error ? (
        <div className="bg-red-50 text-red-700 p-4 rounded-2xl border border-red-200 text-sm">
          เกิดข้อผิดพลาด: {error}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.slice(0, limit).map((cow) => (
            <div
              key={cow.cattle_id}
              className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-emerald-700">
                    เบอร์หู {cow.cow_tag_no || "-"}
                  </span>
                  <span className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md">
                    {cow.cattle_id}
                  </span>
                  <span className="text-xs bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-medium">
                    {cow["สถานะ"] || "-"}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  {cow["ประเภทโค"] || "-"} · {cow["สายพันธุ์"] || "-"} ({cow["เพศ"] || "-"}) · BCS:{" "}
                  <strong>{cow["บอดี้สกอร์"] || "-"}</strong> · {cow["สถานที่เลี้ยง"] || "-"}
                </p>
                {cow["รหัสไมโครชิป"] && (
                  <p className="text-xs text-slate-400">
                    RFID: {cow["รหัสไมโครชิป"]}
                  </p>
                )}
              </div>

              <div className="flex gap-2">
                <Link
                  href={`/cattle/${encodeURIComponent(cow.cattle_id || "")}`}
                  className="text-xs px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
                >
                  ประวัติ / บันทึกงาน
                </Link>
                <Link
                  href={`/trace/${encodeURIComponent(cow.cattle_id || "")}`}
                  className="text-xs px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-medium"
                >
                  หน้าลูกค้า
                </Link>
                <Link
                  href={`/cattle/qr?id=${encodeURIComponent(cow.cattle_id || "")}`}
                  className="text-xs px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-medium"
                >
                  พิมพ์ QR
                </Link>
              </div>
            </div>
          ))}

          {filtered.length > limit && (
            <button
              type="button"
              onClick={() => setLimit((n) => n + 50)}
              className="w-full py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm text-slate-700 font-medium"
            >
              แสดงเพิ่มอีก 50 ตัว (เหลือ {filtered.length - limit} ตัว)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
