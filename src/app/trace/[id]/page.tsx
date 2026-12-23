"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { getMe } from "@/lib/core-client";
import { ageText } from "@/lib/trace";

interface TraceData {
  cattle_id: string;
  cow_tag_no: string;
  breed: string;
  gender: string;
  color: string;
  birth_date: string;
  age: string;
  bcs: string;
  bcs_scale: string;
  status: string;
  sire: string;
  latest_weight: string;
}

function TraceContent() {
  const params = useParams();
  const id = String(params?.id || "");
  const [data, setData] = useState<TraceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loggedIn, setLoggedIn] = useState(false);

  useEffect(() => {
    getMe().then((me) => setLoggedIn(!!me)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!id) return;
    fetch(`/api/cattle?action=trace&id=${encodeURIComponent(id)}`)
      .then((res) => res.json())
      .then((json) => {
        if (!json.ok) throw new Error(json.error || "ไม่พบข้อมูลโค");
        setData(json.data);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="bg-emerald-800 text-white p-5 rounded-2xl shadow-sm text-center">
        <p className="text-xs uppercase tracking-wider text-emerald-200">
          Wangchin Beef Traceability
        </p>
        <h1 className="text-xl font-bold mt-1">ระบบตรวจสอบย้อนกลับโคเนื้อ</h1>
        <p className="text-xs text-emerald-100 mt-1">
          สหกรณ์การเกษตรวังชิ้น จำกัด
        </p>
      </div>

      {loading ? (
        <div className="bg-white p-6 rounded-2xl text-center text-slate-500 border border-slate-200">
          กำลังตรวจสอบข้อมูลโค...
        </div>
      ) : error || !data ? (
        <div className="bg-red-50 text-red-700 p-5 rounded-2xl border border-red-200 text-center text-sm">
          {error || "ไม่พบข้อมูลโคในระบบ"}
        </div>
      ) : (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3 text-sm">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <p className="text-xs text-slate-500">รหัสโคในระบบ</p>
              <p className="text-lg font-bold text-emerald-700">{data.cattle_id}</p>
            </div>
            <span className="bg-emerald-100 text-emerald-800 text-xs font-semibold px-3 py-1 rounded-full">
              {data.status || "-"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-slate-500">เบอร์หู</p>
              <p className="font-semibold">{data.cow_tag_no || "-"}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">สายพันธุ์</p>
              <p className="font-semibold">{data.breed || "-"}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">เพศ / สี</p>
              <p className="font-semibold">
                {data.gender || "-"} / {data.color || "-"}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">วันเกิด (อายุ)</p>
              <p className="font-semibold">
                {data.birth_date || "-"} ({ageText(data.birth_date) || data.age || "-"})
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">คะแนนร่างกาย (BCS {data.bcs_scale})</p>
              <p className="font-semibold">{data.bcs || "-"}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">น้ำหนักล่าสุด</p>
              <p className="font-semibold">
                {data.latest_weight ? `${data.latest_weight} กก.` : "-"}
              </p>
            </div>
            <div className="col-span-2">
              <p className="text-xs text-slate-500">พ่อพันธุ์</p>
              <p className="font-semibold">{data.sire || "-"}</p>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-100">
            * ข้อมูลนี้ผ่านการคัดกรองตาม พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล (PDPA)
          </p>
        </div>
      )}

      {/* เฉพาะเจ้าหน้าที่/สมาชิกที่เข้าสู่ระบบ ลูกค้าที่สแกน QR ไม่เห็น */}
      {loggedIn && (
        <div className="text-center">
          <Link href="/cattle" className="text-xs text-emerald-700 hover:underline">
            ← กลับหน้าทะเบียนโค
          </Link>
        </div>
      )}
    </div>
  );
}

export default function TracePage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-lg mx-auto bg-white p-6 rounded-2xl text-center text-slate-500 border border-slate-200">
          กำลังโหลดข้อมูลตรวจสอบย้อนกลับ...
        </div>
      }
    >
      <TraceContent />
    </Suspense>
  );
}
