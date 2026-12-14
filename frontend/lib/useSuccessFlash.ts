"use client";

import { useCallback, useEffect, useState } from "react";

/** Tampilkan state sukses sebentar, lalu kembali ke idle. */
export function useSuccessFlash(duration = 2000) {
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(false), duration);
    return () => window.clearTimeout(timer);
  }, [success, duration]);

  const flash = useCallback(() => setSuccess(true), []);
  const reset = useCallback(() => setSuccess(false), []);

  return { success, flash, reset };
}
