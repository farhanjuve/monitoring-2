"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";

const labelClass =
  "mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500";
const inputClass =
  "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 outline-none transition-colors focus:border-pupuk-darkBlue focus:ring-2 focus:ring-pupuk-darkBlue/15";

export default function AkunPage() {
  const [email, setEmail] = useState("");
  const [nama, setNama] = useState("");
  const [current, setCurrent] = useState("");
  const [baru, setBaru] = useState("");
  const [konfirmasi, setKonfirmasi] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sukses, setSukses] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const user = getSessionUser();
    setEmail(user?.email ?? "");
    setNama(user?.nama ?? "");
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSukses(null);

    if (baru.length < 8) {
      setError("Password baru minimal 8 karakter.");
      return;
    }
    if (new TextEncoder().encode(baru).length > 72) {
      setError("Password baru maksimal 72 byte.");
      return;
    }
    if (baru !== konfirmasi) {
      setError("Konfirmasi password tidak cocok.");
      return;
    }

    setLoading(true);
    try {
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: current,
          new_password: baru,
        }),
      });
      setSukses("Password berhasil diubah.");
      setCurrent("");
      setBaru("");
      setKonfirmasi("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengubah password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl">
      <Link
        href="/"
        className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-pupuk-darkBlue"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Kembali ke dashboard
      </Link>

      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h1 className="text-xl font-bold text-pupuk-darkBlue">Ubah Password</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {nama || email
              ? `Masuk sebagai ${nama || email}.`
              : "Perbarui password akunmu."}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4 p-5">
          <div>
            <label htmlFor="password-lama" className={labelClass}>
              Password sekarang
            </label>
            <input
              id="password-lama"
              type="password"
              required
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="password-baru" className={labelClass}>
              Password baru
            </label>
            <input
              id="password-baru"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={baru}
              onChange={(e) => setBaru(e.target.value)}
              className={inputClass}
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Minimal 8 karakter, maksimal 72 byte.
            </p>
          </div>

          <div>
            <label htmlFor="password-konfirmasi" className={labelClass}>
              Konfirmasi password baru
            </label>
            <input
              id="password-konfirmasi"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={konfirmasi}
              onChange={(e) => setKonfirmasi(e.target.value)}
              className={inputClass}
            />
          </div>

          {error && (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          {sukses && (
            <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>{sukses}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-pupuk-darkBlue px-4 text-sm font-medium text-white transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pupuk-darkBlue/40 disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            )}
            {loading ? "Menyimpan…" : "Simpan password baru"}
          </button>

          <p className="text-[11px] leading-relaxed text-slate-400">
            Setelah password diubah, sesi ini tetap aktif. Sesi di perangkat lain
            juga tetap berlaku sampai tokennya kedaluwarsa.
          </p>
        </form>
      </div>
    </div>
  );
}
