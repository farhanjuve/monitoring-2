"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { LogIn } from "lucide-react";
import { MorphButton, type MorphButtonState } from "@/components/ui/MorphButton";
import { API_BASE_URL } from "@/lib/api";
import { getToken, isTokenValid, setToken } from "@/lib/auth";

const labelClass =
  "mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500";
const inputClass =
  "h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none transition-colors focus:border-pupuk-darkBlue focus:ring-2 focus:ring-pupuk-darkBlue/15";

/** Ambil tujuan setelah login dari ?next=, dengan validasi supaya tidak open redirect. */
function nextPath(): string {
  if (typeof window === "undefined") return "/";
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/";
  if (next.startsWith("/login")) return "/";
  return next;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<MorphButtonState>("idle");
  const [lambat, setLambat] = useState(false);
  const loading = status === "loading";
  const redirectTimer = useRef<number | null>(null);

  // Kalau sudah punya token valid, langsung lanjut.
  useEffect(() => {
    if (isTokenValid(getToken())) {
      router.replace(nextPath());
    }
  }, [router]);

  useEffect(() => {
    return () => {
      if (redirectTimer.current) window.clearTimeout(redirectTimer.current);
    };
  }, []);

  // Login pertama bisa membangunkan backend yang tidur.
  useEffect(() => {
    if (!loading) {
      setLambat(false);
      return;
    }
    const timer = setTimeout(() => setLambat(true), 5000);
    return () => clearTimeout(timer);
  }, [loading]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setStatus("loading");
    try {
      const body = new URLSearchParams({
        username: email.trim(),
        password,
      });
      const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(
          data?.detail === "Incorrect email or password"
            ? "Email atau password salah."
            : data?.detail || "Gagal masuk. Coba lagi."
        );
      }
      const data = (await res.json()) as { access_token?: string };
      if (!data.access_token) throw new Error("Respons login tidak valid.");
      setToken(data.access_token);
      setStatus("success");
      redirectTimer.current = window.setTimeout(() => {
        router.replace(nextPath());
      }, 800);
    } catch (e) {
      if (e instanceof TypeError) {
        setError("Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.");
      } else {
        setError(e instanceof Error ? e.message : "Gagal masuk. Coba lagi.");
      }
      setStatus("idle");
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-7 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">
            Monitoring Stok
          </p>
          <h1 className="mt-1 text-2xl font-bold text-pupuk-darkBlue">
            Pupuk Monitor
          </h1>
          <p className="mt-1 text-sm text-slate-500">Masuk untuk melanjutkan</p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label htmlFor="email" className={labelClass}>
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoFocus
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@perusahaan.com"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="password" className={labelClass}>
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className={inputClass}
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {error}
            </p>
          )}

          {!error && lambat && (
            <p
              role="status"
              className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700"
            >
              Server mungkin baru dibangunkan, mohon tunggu…
            </p>
          )}

          <MorphButton
            type="submit"
            state={status}
            fullWidth
            idleLabel="Masuk"
            idleIcon={<LogIn className="h-4 w-4" aria-hidden="true" />}
            loadingLabel="Memproses…"
            successLabel="Berhasil"
          />
        </form>

        <p className="mt-6 text-center text-[11px] text-slate-400">
          © 2026 Pupuk Monitor
        </p>
      </div>
    </div>
  );
}
