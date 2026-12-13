import { Suspense } from "react";
import { redirect } from "next/navigation";
import InstallButton from "./InstallButton";
import HomeToday from "./HomeToday";
import { getRoleLabel, getSessionUser } from "@/lib/auth";

async function HomeContent() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }

  const today = new Date().toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "short", timeZone: "Asia/Bangkok" });

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">สวัสดีคุณ {user.name}</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {getRoleLabel(user.role)}
            {user.farm ? ` · ${user.farm}` : ""} · {today}
          </p>
        </div>
        <InstallButton />
      </section>
      <HomeToday role={user.role} />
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
