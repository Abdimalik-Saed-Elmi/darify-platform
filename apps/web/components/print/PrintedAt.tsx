"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * "Printed" and the time, drawn in the browser only: the server's clock reads another second (and may be in another
 * timezone), and a page whose text differs between the two is React error 418.
 */
export function PrintedAt({ dateOnly = false }: { dateOnly?: boolean }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  if (!inBrowser) return null;
  const now = new Date();
  return <>Printed {dateOnly ? now.toLocaleDateString() : now.toLocaleString()}</>;
}
