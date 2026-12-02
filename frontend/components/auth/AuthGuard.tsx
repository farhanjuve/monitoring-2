"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { clearToken, getToken, isTokenValid } from "@/lib/auth";

/**
 * Cek token di localStorage sebelum menampilkan halaman. Kalau tidak ada atau
 * sudah kedaluwarsa, alihkan ke /login dan simpan tujuan semula.
 */
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const token = getToken();
    if (!isTokenValid(token)) {
      clearToken();
      const next =
        typeof window !== "undefined"
          ? `${window.location.pathname}${window.location.search}`
          : pathname || "/";
      router.replace(`/login?next=${encodeURIComponent(next)}`);
      return;
    }
    setChecked(true);
  }, [pathname, router]);

  if (!checked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 text-sm text-slate-400">
        Memeriksa sesi…
      </div>
    );
  }

  return <>{children}</>;
}
