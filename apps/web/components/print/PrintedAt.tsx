"use client";

import { useInBrowser } from "@/hooks/use-in-browser";

/** "Printed" and the time, drawn in the browser only (useInBrowser says why). */
export function PrintedAt({ dateOnly = false }: { dateOnly?: boolean }) {
  const inBrowser = useInBrowser();
  if (!inBrowser) return null;
  const now = new Date();
  return <>Printed {dateOnly ? now.toLocaleDateString() : now.toLocaleString()}</>;
}
