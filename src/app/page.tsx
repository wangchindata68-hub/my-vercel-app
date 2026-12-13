import Link from "next/link";
import InstallButton from "./InstallButton";
const menuItems = [
  {
    title: "ภาพรวมระบบ",
    desc: "ดูสถิติและสรุปผล",
    href: "/dashboard",
    color: "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100",
    icon: "📊",
  },
  {
    title: "บันทึกข้อมูล",
    desc: "เพิ่มรายการใหม่",
    href: "/dashboard",
    color: "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100",
    icon: "📝",
  },
  {
    title: "ตั้งค่าระบบ",
    desc: "จัดการผู้ใช้งาน",
    href: "/dashboard",
    color: "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100",
    icon: "⚙️",
  },
];

export default function HomePage() {
  return (
    <div className="space-y-6">
      <section className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200">
        <h1 className="text-xl font-bold text-slate-900">ยินดีต้อนรับ</h1>
        <p className="text-sm text-slate-500 mt-1">
          เลือกเมนูที่ต้องการใช้งานด้านล่าง
        </p>
        <InstallButton />
      </section>

      {/* เมนูแบบ 3 คอลัมน์ */}
      <section className="grid grid-cols-3 gap-3 sm:gap-4">
        {menuItems.map((item, index) => (
          <Link
            key={index}
            href={item.href}
            className={`flex flex-col items-center justify-center text-center p-4 rounded-2xl border transition-all active:scale-95 ${item.color}`}
          >
            <span className="text-3xl mb-2">{item.icon}</span>
            <span className="font-semibold text-sm sm:text-base leading-tight">
              {item.title}
            </span>
            <span className="text-xs opacity-75 mt-1 hidden sm:block">
              {item.desc}
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
}