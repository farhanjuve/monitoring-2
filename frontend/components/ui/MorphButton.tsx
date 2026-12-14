"use client";

import { type ButtonHTMLAttributes, type ReactNode } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";

export type MorphButtonState = "idle" | "loading" | "success";

interface MorphButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  state?: MorphButtonState;
  idleLabel: string;
  idleIcon?: ReactNode;
  loadingLabel?: string;
  successLabel?: string;
  fullWidth?: boolean;
  /** Lebar pil saat loading/sukses, dalam px. */
  pillWidth?: number;
}

/**
 * Tombol dengan tiga state yang bermorph: bar penuh saat idle, pil spinner
 * saat loading, lalu pil hijau saat sukses.
 */
export function MorphButton({
  state = "idle",
  idleLabel,
  idleIcon,
  loadingLabel = "Memproses…",
  successLabel = "Berhasil",
  fullWidth = false,
  pillWidth = 168,
  className = "",
  disabled,
  type = "button",
  ...props
}: MorphButtonProps) {
  const isLoading = state === "loading";
  const isSuccess = state === "success";
  const isBusy = isLoading || isSuccess;
  const pillInset = `calc(50% - ${pillWidth / 2}px)`;

  const contentClass =
    "col-start-1 row-start-1 flex items-center justify-center gap-2 whitespace-nowrap transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none";

  return (
    <button
      {...props}
      type={type}
      disabled={disabled || isBusy}
      aria-busy={isLoading}
      data-state={state}
      className={`group relative inline-flex h-11 items-center justify-center rounded-lg text-sm font-semibold text-white outline-none transition-[transform,opacity] duration-150 ease-out active:scale-[0.99] disabled:cursor-wait focus-visible:ring-2 focus-visible:ring-pupuk-darkBlue/40 focus-visible:ring-offset-2 motion-reduce:transition-none ${
        fullWidth ? "w-full" : "px-6"
      } ${disabled && !isBusy ? "opacity-50" : ""} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-0 rounded-lg transition-[clip-path,background-color] duration-300 ease-out motion-reduce:transition-none ${
          isSuccess
            ? "bg-emerald-700"
            : "bg-pupuk-darkBlue group-hover:bg-[#00305c]"
        }`}
        style={{
          clipPath: isBusy
            ? `inset(0 ${pillInset} 0 ${pillInset} round 22px)`
            : "inset(0 0 0 0 round 8px)",
        }}
      />

      <span className="relative grid">
        <span
          aria-hidden={isBusy}
          className={`${contentClass} ${
            isBusy ? "-translate-y-2 opacity-0" : "translate-y-0 opacity-100"
          }`}
        >
          {idleIcon}
          {idleLabel}
        </span>

        <span
          aria-hidden={!isLoading}
          className={`${contentClass} ${
            isLoading
              ? "translate-y-0 opacity-100"
              : "translate-y-2 opacity-0"
          }`}
        >
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {loadingLabel}
        </span>

        <span
          aria-hidden={!isSuccess}
          className={`${contentClass} ${
            isSuccess
              ? "translate-y-0 opacity-100"
              : "translate-y-2 opacity-0"
          }`}
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          {successLabel}
        </span>
      </span>
    </button>
  );
}
