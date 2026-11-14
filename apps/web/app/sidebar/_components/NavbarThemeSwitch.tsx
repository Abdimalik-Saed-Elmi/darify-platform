// Follows: docs/ui/dashboard-mockup.html (".seg2"); no catalogue row
"use client";

import { Moon, Sun } from "lucide-react";
import { useThemeMode, type ThemeMode } from "./theme-mode";
import { cn } from "@/lib/utils";

const SEGMENTS: { mode: ThemeMode; label: string; Icon: typeof Sun }[] = [
  { mode: "light", label: "Light", Icon: Sun },
  { mode: "dark", label: "Dark", Icon: Moon },
];

/**
 * Hidden on the owner's own bell principle, and for the same reason: "a bell that opens nothing
 * is a dead button, and a dead button in the top right of every page is worse than no bell"
 * (docs/ui/TOPBAR-AND-DARK.md). The dark TOKENS are complete and correct, but 7341 hard-coded
 * light colours across 514 files under app/dashboard do not read them, so today the switch turns
 * half of every page dark and leaves the rest white. That is the light-mode bug his rule 2 says
 * to report rather than patch in dark. Flip this to true when those screens follow the tokens.
 */
export const THEME_SWITCH_ENABLED = false;

/** Two segments, one lit. The only control in the bar that changes the page you are on. */
export function NavbarThemeSwitch() {
  const [mode, setMode] = useThemeMode();

  if (!THEME_SWITCH_ENABLED) return null;

  return (
    <div
      role="group"
      aria-label="Colour theme"
      className="flex gap-0.5 rounded-lg bg-[#F2F5F8] p-[2.5px] dark:bg-[#0E1B26]"
    >
      {SEGMENTS.map(({ mode: m, label, Icon }) => (
        <button
          key={m}
          type="button"
          aria-label={label}
          aria-pressed={mode === m}
          onClick={() => setMode(m)}
          className={cn(
            "flex h-[21px] w-[26px] items-center justify-center rounded-md text-[var(--ink-3)]",
            mode === m &&
              "bg-[var(--card)] text-[var(--navy)] shadow-[0_1px_2px_rgba(11,39,64,0.14)] dark:bg-[#1C2E3E] dark:text-[var(--gold)] dark:shadow-none"
          )}
        >
          <Icon size={13} strokeWidth={1.5} />
        </button>
      ))}
    </div>
  );
}
