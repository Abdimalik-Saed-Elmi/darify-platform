// Follows: docs/ui/dashboard-mockup.html (".seg2"); no catalogue row
"use client";

import { Moon, Sun } from "lucide-react";
import { useThemeMode, type ThemeMode } from "./theme-mode";
import { cn } from "@/lib/utils";

const SEGMENTS: { mode: ThemeMode; label: string; Icon: typeof Sun }[] = [
  { mode: "light", label: "Light", Icon: Sun },
  { mode: "dark", label: "Dark", Icon: Moon },
];

/** Two segments, one lit. The only control in the bar that changes the page you are on. */
export function NavbarThemeSwitch() {
  const [mode, setMode] = useThemeMode();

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
