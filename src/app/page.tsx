import Link from "next/link";
import InstallButton from "./InstallButton";

const menuItems = [
  {
    title: "ทะเบียนโค",
    subtitle: "ค้นหา RFID / เพิ่มโค",
    href: "/cattle",
    icon: "🐂",
    cardClass: "bg-emerald-50 border-emerald-200 hover:bg-emerald-100",
    titleClass: "text-emerald-800",
    subClass: "text-emerald-600",
  },
  {
    title: "ภาพรวมระบบ",
    subtitle: "ดูสถิติและสรุปผล",
    href: "/dashboard",
    icon: "📊",
    cardClass: "bg-blue-50 border-blue-200 hover:bg-blue-100",
    titleClass: "text-blue-800",
    subClass: "text-blue-600",
  },
  {
    title: "QR ย้อนกลับ",
    subtitle: "ตัวอย่างหน้า Trace",
    href: "/trace/WC-COW-0001",
    icon: "🔍",
    cardClass: "bg-amber-50 border-amber-200 hover:bg-amber-100",
    titleClass: "text-amber-800",
    subClass: "text-amber-600",
  },
];

export default function HomePage() {
  return (
    <div className="space-y-6">
      <section className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200">
        <h1 className="text-xl font-bold text-slate-900">ยินดีต้อนรับ</h1>
        <p className="text-sm text-slate-500 mt-1">
          เลือกเมนูระบบบริหารจัดการโคเนื้อด้านล่าง
        </p>
        <InstallButton />
      </section>

      <section className="grid grid-cols-3 gap-3 sm:gap-4">
        {menuItems.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`flex flex-col items-center justify-center text-center p-4 sm:p-6 rounded-2xl border shadow-sm transition-all active:scale-95 ${item.cardClass}`}
          >
            <span className="text-2xl sm:text-3xl mb-2">{item.icon}</span>
            <span className={`font-bold text-sm sm:text-base ${item.titleClass}`}>
              {item.title}
            </span>
            <span className={`text-[11px] sm:text-xs mt-1 ${item.subClass}`}>
              {item.subtitle}
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
}
