"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { clearMe } from "@/lib/core-client";

export default function LogoutButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleLogout = async () => {
    setLoading(true);
    await fetch("/api/auth/logout", { method: "POST" });
    clearMe();
    router.push("/login");
    router.refresh();
  };

  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={loading}
      className="text-xs px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 font-medium"
    >
      {loading ? "กำลังออก..." : "ออกจากระบบ"}
    </button>
  );
}
