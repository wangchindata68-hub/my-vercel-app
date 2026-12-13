"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function InstallButton() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        setDeferredPrompt(null);
      }
    } else {
      setShowGuide((prev) => !prev);
    }
  };

  return (
    <div className="space-y-2 mt-4">
      <button
        type="button"
        onClick={handleInstallClick}
        className="w-full sm:w-auto flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-4 py-2.5 rounded-xl shadow-sm transition-all active:scale-95"
      >
        <span>📲</span>
        <span>เพิ่มแอปลงหน้าจอมือถือ</span>
      </button>

      {showGuide && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm p-3.5 rounded-xl space-y-1">
          <p className="font-semibold">วิธีเพิ่มลงหน้าจอโฮม:</p>
          <p>
            • <strong>iPhone (Safari):</strong> กดปุ่มแชร์ (สี่เหลี่ยมมีลูกศรชี้ขึ้น) ด้านล่าง แล้วเลือก{" "}
            <strong>&quot;เพิ่มไปยังหน้าจอโฮม&quot;</strong>
          </p>
          <p>
            • <strong>Android (Chrome):</strong> กดจุด 3 จุดมุมขวาบน แล้วเลือก{" "}
            <strong>&quot;เพิ่มลงในหน้าจอหลัก&quot;</strong>
          </p>
        </div>
      )}
    </div>
  );
}