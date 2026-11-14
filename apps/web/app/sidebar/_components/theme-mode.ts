// Follows: docs/ui/TOPBAR-AND-DARK.md (section 2, "the switch is the top bar's two segments")
"use client";

import { useEffect, useState } from "react";
import { getTheme, setTheme, type Theme } from "@/lib/theme";

export type ThemeMode = Theme;

/**
 * The two top-bar segments are the ONLY switch (TOPBAR-AND-DARK.md section 2, rule 1): no
 * settings page, no system-preference detection. Light is the default and the stored default.
 *
 * `setTheme` is a plain function and re-renders nothing, so the lit segment is held here in
 * state. It is initialised in an effect rather than during render, because the stored value
 * is read from the browser and would differ from the server's render for a dark user.
 */
export function useThemeMode(): [ThemeMode, (mode: ThemeMode) => void] {
  const [mode, setMode] = useState<ThemeMode>("light");

  useEffect(() => {
    setMode(getTheme());
  }, []);

  return [
    mode,
    (next: ThemeMode) => {
      setTheme(next);
      setMode(next);
    },
  ];
}
