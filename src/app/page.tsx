import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import InstallButton from "./InstallButton";
import LogoutButton from "./LogoutButton";
import { getRoleLabel, getSessionUser, type UserRole } from "@/lib/auth";

async function HomeContent() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }

  type Role = UserRole;
  const STAFF: Role[] = ["admin", "vet", "manager", "accountant"];
  const ALL: Role[] = [...STAFF, "member"];
  const groups: {
    title: string;
    tone: string;
    items: { title: string; subtitle: string; href: string; icon: string; roles: Role[] }[];
  }[] = [
    {
      title: "งานประจำวัน",
      tone: "bg-emerald-50 border-emerald-200 hover:bg-emerald-100 text-emerald-800",
      items: [
        { title: "งานของฉัน", subtitle: "นัด / เลยกำหนด / วันนี้", href: "/tasks", icon: "✅", roles: STAFF },
        { title: "ทะเบียนโค", subtitle: user.role === "member" ? "โคในฟาร์มของฉัน" : "ค้นหา RFID / ประวัติรายตัว", href: "/cattle", icon: "🐂", roles: ALL },
        { title: "สุขภาพ / วัคซีน", subtitle: "รักษา · ระยะหยุดยา", href: "/m/health", icon: "🩺", roles: STAFF },
        { title: "น้ำหนัก / BCS", subtitle: "ชั่ง · ADG อัตโนมัติ", href: "/m/weight", icon: "⚖️", roles: STAFF },
      ],
    },
    {
      title: "งานสืบพันธุ์",
      tone: "bg-pink-50 border-pink-200 hover:bg-pink-100 text-pink-800",
      items: [
        { title: "ผสมเทียม", subtitle: "บันทึกผสม / เหนี่ยวนำ + RFID", href: "/breeding", icon: "🧬", roles: STAFF },
        { title: "ตรวจท้อง", subtitle: "อัลตราซาวด์ / ระบบสืบพันธุ์", href: "/repro", icon: "🔬", roles: STAFF },
        { title: "แจ้งเกิด", subtitle: "บันทึกคลอด / ใกล้คลอด", href: "/birth", icon: "🐮", roles: STAFF },
        { title: "คลังน้ำเชื้อ", subtitle: "ถังสนาม / ระดับ LN2", href: "/semen", icon: "🧊", roles: STAFF },
      ],
    },
    {
      title: "อาหารสัตว์",
      tone: "bg-lime-50 border-lime-200 hover:bg-lime-100 text-lime-800",
      items: [
        { title: "สูตรอาหาร TMR", subtitle: "คำนวณ CP / TDN / ต้นทุน", href: "/feed", icon: "🌾", roles: STAFF },
        { title: "QC วัตถุดิบ", subtitle: "ความชื้น / สารพิษเชื้อรา", href: "/m/feed_qc", icon: "🧪", roles: STAFF },
      ],
    },
    {
      title: "ขายและบัญชี",
      tone: "bg-amber-50 border-amber-200 hover:bg-amber-100 text-amber-800",
      items: [
        { title: "ขาย / ตัดจำหน่าย", subtitle: "ขาย · ตาย · คัดทิ้ง · โอนออก", href: "/m/sale", icon: "🧾", roles: STAFF },
        { title: "ต้นทุนรายตัว", subtitle: "ฝ่ายบัญชีกรอกรายเดือน", href: "/m/cost", icon: "💰", roles: STAFF },
      ],
    },
    {
      title: "สมาชิก",
      tone: "bg-sky-50 border-sky-200 hover:bg-sky-100 text-sky-800",
      items: [
        { title: "ทะเบียนเกษตรกร", subtitle: "ความยินยอม PDPA", href: "/m/farmer", icon: "👨‍🌾", roles: STAFF },
        { title: "MOU รับซื้อลูกโค", subtitle: "เกรด / ราคารับซื้อ", href: "/m/mou", icon: "🤝", roles: STAFF },
        { title: "แต้มหมุนเวียน", subtitle: "สะสม / แลกแต้ม", href: "/m/points", icon: "♻️", roles: STAFF },
      ],
    },
    {
      title: "รายงานและระบบ",
      tone: "bg-blue-50 border-blue-200 hover:bg-blue-100 text-blue-800",
      items: [
        { title: "ภาพรวมระบบ", subtitle: "อัตราผสมติด / คัดกรองฝูง", href: "/dashboard", icon: "📊", roles: STAFF },
        { title: "QR ย้อนกลับ", subtitle: "ตัวอย่างหน้า Trace", href: "/trace/WC-COW-0001", icon: "🔍", roles: ALL },
        { title: "ผู้ดูแลระบบ", subtitle: "ผู้ใช้ / LINE / งานอัตโนมัติ", href: "/admin", icon: "⚙️", roles: ["admin"] },
      ],
    },
  ];
  const visible = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(user.role)) }))
    .filter((g) => g.items.length > 0);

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

      {visible.map((g) => (
        <section key={g.title} className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-500 px-1">{g.title}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {g.items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center text-center p-4 rounded-2xl border shadow-sm transition-all active:scale-95 ${g.tone}`}
              >
                <span className="text-2xl mb-1.5">{item.icon}</span>
                <span className="font-bold text-sm">{item.title}</span>
                <span className="text-[11px] mt-1 opacity-75">{item.subtitle}</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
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
