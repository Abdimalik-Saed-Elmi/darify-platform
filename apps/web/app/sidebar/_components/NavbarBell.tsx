// Follows: docs/ui/dashboard-mockup.html (".bell"); no catalogue row
"use client";

import { Bell } from "lucide-react";

/**
 * Built, hidden. A bell that opens nothing is a dead button, so it ships with the alarm
 * screens (ruling B, day 3). To show it: set this to true. That is the whole change.
 */
export const NOTIFICATIONS_BELL_ENABLED = false;

/** `count` has no source yet; ruling B supplies it. Zero shows no badge. */
export function NavbarBell({ count = 0 }: { count?: number }) {
  if (!NOTIFICATIONS_BELL_ENABLED) return null;

  return (
    <button
      type="button"
      aria-label={count > 0 ? `Notifications, ${count} new` : "Notifications"}
      className="relative flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink-2)]"
    >
      {count > 0 && (
        <span className="absolute -top-[5px] -right-[5px] flex h-[15px] min-w-[15px] items-center justify-center rounded-[9px] border-[1.5px] border-[var(--card)] bg-[var(--bad)] px-[3px] text-[8.5px] font-extrabold text-white tabular-nums">
          {count}
        </span>
      )}
      <Bell size={14} strokeWidth={1.4} />
    </button>
  );
}
