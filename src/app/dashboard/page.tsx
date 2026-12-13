import Link from "next/link";

export default function DashboardPage() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-900">ภาพรวมการดำเนินงาน</h1>
        <Link
          href="/"
          className="text-sm text-emerald-700 hover:underline font-medium"
        >
          ← กลับหน้าหลัก
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <p className="text-sm text-slate-500">รายการทั้งหมดวันนี้</p>
          <p className="text-3xl font-bold text-slate-900 mt-1">128</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <p className="text-sm text-slate-500">สถานะการเชื่อมต่อ</p>
          <p className="text-lg font-semibold text-emerald-600 mt-2">
            พร้อมใช้งานปกติ
          </p>
        </div>
      </div>
    </div>
  );
}