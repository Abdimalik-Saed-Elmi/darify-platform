// Follows: docs/ui/TOPBAR-AND-DARK.md (section 2, "the switch is the top bar's two segments")
"use client";

import { useState } from "react";

export type ThemeMode = "light" | "dark";

/**
 * PLACEHOLDER SEAM. The real theme module is written by another agent; the two top-bar
 * segments import only this hook. It holds the lit segment in local state and touches
 * nothing else (no class on the document, no storage). When the real module lands, replace
 * the body of this hook with a call to it: it must return the current mode and a setter.
 */
export function useThemeMode(): [ThemeMode, (mode: ThemeMode) => void] {
  const [mode, setMode] = useState<ThemeMode>("light");
  return [mode, setMode];
}
