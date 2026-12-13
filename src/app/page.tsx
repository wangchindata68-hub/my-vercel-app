import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import InstallButton from "./InstallButton";
import LogoutButton from "./LogoutButton";
import { getRoleLabel, getSessionUser } from "@/lib/auth";

async function HomeContent() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }

  const allMenuItems = [
    {
      title: "ทะเบียนโค",
      subtitle: user.role === "member" ? "ดูโคในฟาร์มของฉัน" : "ค้นหา RFID / เพิ่มโค",
      href: "/cattle",
      icon: "🐂",
      cardClass: "bg-emerald-50 border-emerald-200 hover:bg-emerald-100",
      titleClass: "text-emerald-800",
      subClass: "text-emerald-600",
      allowMember: true,
    },
    {
      title: "ภาพรวมระบบ",
      subtitle: "อัตราผสมติด / คัดกรองฝูง",
      href: "/dashboard",
      icon: "📊",
      cardClass: "bg-blue-50 border-blue-200 hover:bg-blue-100",
      titleClass: "text-blue-800",
      subClass: "text-blue-600",
      allowMember: false,
    },
    {
      title: "ผสมเทียม",
      subtitle: "บันทึกผสม / เหนี่ยวนำ + RFID",
      href: "/breeding",
      icon: "🧬",
      cardClass: "bg-pink-50 border-pink-200 hover:bg-pink-100",
      titleClass: "text-pink-800",
      subClass: "text-pink-600",
      allowMember: false,
    },
    {
      title: "ตรวจท้อง",
      subtitle: "อัลตราซาวด์ / ระบบสืบพันธุ์",
      href: "/repro",
      icon: "🔬",
      cardClass: "bg-violet-50 border-violet-200 hover:bg-violet-100",
      titleClass: "text-violet-800",
      subClass: "text-violet-600",
      allowMember: false,
    },
    {
      title: "แจ้งเกิด",
      subtitle: "บันทึกคลอด / ใกล้คลอด",
      href: "/birth",
      icon: "🐮",
      cardClass: "bg-orange-50 border-orange-200 hover:bg-orange-100",
      titleClass: "text-orange-800",
      subClass: "text-orange-600",
      allowMember: false,
    },
    {
      title: "คลังน้ำเชื้อ",
      subtitle: "ถังสนาม / ระดับ LN2",
      href: "/semen",
      icon: "🧊",
      cardClass: "bg-cyan-50 border-cyan-200 hover:bg-cyan-100",
      titleClass: "text-cyan-800",
      subClass: "text-cyan-600",
      allowMember: false,
    },
    {
      title: "QR ย้อนกลับ",
      subtitle: "ตัวอย่างหน้า Trace",
      href: "/trace/WC-COW-0001",
      icon: "🔍",
      cardClass: "bg-amber-50 border-amber-200 hover:bg-amber-100",
      titleClass: "text-amber-800",
      subClass: "text-amber-600",
      allowMember: true,
    },
  ];

  const menuItems = allMenuItems.filter(
    (item) => user.role !== "member" || item.allowMember
  );

  return (
    <div className="space-y-6">
      <section className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-slate-900">สวัสดีคุณ {user.name}</h1>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <span className="text-xs bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full font-medium">
                {getRoleLabel(user.role)}
              </span>
              {user.farm && (
                <span className="text-xs text-slate-500">ฟาร์ม: {user.farm}</span>
              )}
            </div>
          </div>
          <LogoutButton />
        </div>
        <InstallButton />
      </section>

      <section className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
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

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="bg-white p-6 rounded-2xl text-center text-slate-500 border border-slate-200">
          กำลังตรวจสอบสิทธิ์ผู้ใช้งาน...
        </div>
      }
    >
      <HomeContent />
    </Suspense>
  );
}
