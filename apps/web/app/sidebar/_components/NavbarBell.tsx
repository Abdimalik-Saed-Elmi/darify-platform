// Follows: docs/ui/dashboard-mockup.html (".bell"); no catalogue row
"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { useSignedInUser } from "./useSignedInUser";

/**
 * The bell, now that it opens something.
 *
 * It shipped hidden because "a bell that opens nothing is a dead button", and the owner's ruling
 * B said it ships with the alarm screens. Those screens exist as of 15 November 2026, so the flag
 * is true and the bell is a link to them, carrying the number of alarms nobody has marked as seen.
 *
 * It shows for the two roles that have an alarm list and for nobody else: a Company's
 * administrator (their own Company's alarms) and platform staff (the process's faults). For every
 * other role it renders nothing at all rather than a bell that would always read zero.
 */
export const NOTIFICATIONS_BELL_ENABLED = true;

const ALARM_PATHS: Record<string, { api: string; screen: string; key: string }> = {
  ADMIN: { api: "/api/v1/admin/alarms?limit=1", screen: "/dashboard/admin/alarms", key: "admin-alarms-unseen" },
  GLOBAL_ADMIN: { api: "/api/v1/global/alarms?limit=1", screen: "/dashboard/global/alarms", key: "platform-alarms-unseen" },
};

export function NavbarBell() {
  const user = useSignedInUser();
  const paths = user?.role ? ALARM_PATHS[user.role] : undefined;

  const { data } = useQuery({
    queryKey: [paths?.key ?? "no-alarms"],
    enabled: Boolean(paths) && NOTIFICATIONS_BELL_ENABLED,
    queryFn: async () => {
      const result = await apiFetch<{ unseen: number }>(paths!.api);
      if (!result.success) return { unseen: 0 };
      return (result.data as { unseen?: number }) ?? { unseen: 0 };
    },
  });

  if (!NOTIFICATIONS_BELL_ENABLED || !paths) return null;

  const count = data?.unseen ?? 0;

  return (
    <Link
      href={paths.screen}
      aria-label={count > 0 ? `Alarms, ${count} not yet seen` : "Alarms"}
      className="relative flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink-2)]"
    >
      {count > 0 && (
        <span className="absolute -top-[5px] -right-[5px] flex h-[15px] min-w-[15px] items-center justify-center rounded-[9px] border-[1.5px] border-[var(--card)] bg-[var(--bad)] px-[3px] text-[8.5px] font-extrabold text-white tabular-nums">
          {count > 99 ? "99+" : count}
        </span>
      )}
      <Bell size={14} strokeWidth={1.4} />
    </Link>
  );
}
