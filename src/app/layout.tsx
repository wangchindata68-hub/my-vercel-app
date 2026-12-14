import type { Metadata, Viewport } from "next";
import { Sarabun } from "next/font/google";
import "./globals.css";
import { Suspense } from "react";
import AppNav from "./AppNav";
import OfflineSync from "./OfflineSync";

const sarabun = Sarabun({
  subsets: ["thai", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-sarabun",
});

export const viewport: Viewport = {
  themeColor: "#047857",
  colorScheme: "light",
};

export const metadata: Metadata = {
  title: "ระบบบริหารจัดการโคเนื้อ | WC Beef Cattle",
  description: "ระบบบริหารจัดการโคเนื้อ (Beef Cattle Management System)",
  icons: {
    icon: "/icon-512.png",
    apple: "/icon-512.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "WC Beef Cattle",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="th" className={sarabun.variable}>
      <body className="font-sans bg-slate-50 text-slate-800 min-h-screen">
        {/* แถบด้านบน */}
        <header className="print:hidden bg-white border-b border-slate-200 sticky top-0 z-10">
          <div className="max-w-[1600px] mx-auto px-4 lg:px-8 h-14 flex items-center justify-between">
            <span className="font-bold text-lg text-emerald-700">
              WC Beef Cattle
            </span>
            <OfflineSync />
          </div>
        </header>

        {/* เนื้อหาหลัก */}
        <div className="max-w-[1600px] mx-auto px-4 lg:px-8 py-6 print:p-0 print:max-w-none md:flex md:gap-6 lg:gap-8">
          <Suspense fallback={null}>
            <AppNav />
          </Suspense>
          <main className="flex-1 min-w-0 pb-24 md:pb-0 print:pb-0">{children}</main>
        </div>
      </body>
    </html>
  );
}