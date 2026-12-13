import type { Metadata, Viewport } from "next";
import { Sarabun } from "next/font/google";
import "./globals.css";

const sarabun = Sarabun({
  subsets: ["thai", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-sarabun",
});

export const viewport: Viewport = {
  themeColor: "#047857",
};

export const metadata: Metadata = {
  title: "ระบบบริหารจัดการ | Web App",
  description: "เว็บแอปพลิเคชันพัฒนาด้วย Next.js บน Vercel",
  icons: {
    icon: "/icon-512.png",
    apple: "/icon-512.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "My Web App",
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
        <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
          <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between">
            <span className="font-bold text-lg text-emerald-700">
              My Web App
            </span>
            <span className="text-xs bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full font-medium">
              Online
            </span>
          </div>
        </header>

        {/* เนื้อหาหลัก */}
        <main className="max-w-4xl mx-auto px-4 py-6">{children}</main>
      </body>
    </html>
  );
}