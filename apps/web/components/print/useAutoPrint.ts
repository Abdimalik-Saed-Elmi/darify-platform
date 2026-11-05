"use client";

import { useEffect } from "react";

/** Triggers window.print() once ready (e.g. after PDF context loads). */
export function useAutoPrint(enabled: boolean, ready = true, delayMs = 600) {
  useEffect(() => {
    if (!enabled || !ready) return;
    const timer = window.setTimeout(() => window.print(), delayMs);
    return () => window.clearTimeout(timer);
  }, [enabled, ready, delayMs]);
}
