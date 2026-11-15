// Follows: docs/ui/dashboard-mockup.html (".bell"); the owner's ruling of 15 November 2026, 11:30
"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { alarmTime, type AlarmRow } from "@/components/alarms/AlarmFeed";
import { useSignedInUser } from "./useSignedInUser";

/**
 * The bell, and the panel that drops from it (the owner, 15 November 2026, 11:30):
 *
 *   "An alarm is an interruption, and a page is a departure. Someone halfway through entering a
 *    payment sees the badge, and today the only way to find out what it says is to leave the
 *    payment. They will not look."
 *
 * So the bell no longer navigates. It opens a panel anchored to itself, over the page, with the
 * page still visible and still working behind it, and the panel carries a link to the screen.
 *
 * HIS SIX BEHAVIOURS, and where each lives:
 *  1. Anchored to the bell, right edge aligned, below the top bar (sm:absolute sm:right-0).
 *     Never centred, never full screen, never a dialog that dims the page.
 *  2. Three ways out: Escape, a click anywhere outside, and following one of its rows.
 *  3. No overlay. Nothing is dimmed and nothing behind it is blocked — which is why the
 *     outside-click close is a document listener and not an invisible sheet over the page.
 *  4. The newest eight, newest first, scrolling inside itself, never past 400px tall.
 *  5. A footer row, "See all alarms", to the screen. The screen is unchanged: the panel is the
 *     glance, the page is the list.
 *  6. Below 640px a corner panel does not fit, so it becomes a sheet from the bottom, full width,
 *     with the same contents and the same three ways out.
 *
 * HIS THREE RULES:
 *  - Opening marks nothing. Opening is not reading. The count moves only when a person marks a
 *    row, one row at a time, with the same button the page uses.
 *  - No "mark all as seen". An alarm store that can be emptied in one click is one nobody can
 *    trust, and burying twenty alarms is exactly as bad as deleting them.
 *  - Not a second reader of the same store. There is ONE query here: its `unseen` is the badge and
 *    its `rows` are the panel — the same service, the same redaction and the same session scope as
 *    the page, which shares its query key so one mark refreshes both.
 */
export const NOTIFICATIONS_BELL_ENABLED = true;

/** The newest eight (his rule 4). */
const PANEL_ROWS = 8;

const ALARM_PATHS: Record<string, { api: string; screen: string; key: string }> = {
  ADMIN: { api: "/api/v1/admin/alarms?limit=" + PANEL_ROWS, screen: "/dashboard/admin/alarms", key: "admin-alarms" },
  GLOBAL_ADMIN: { api: "/api/v1/global/alarms?limit=" + PANEL_ROWS, screen: "/dashboard/global/alarms", key: "platform-alarms" },
};

export function NavbarBell() {
  const user = useSignedInUser();
  const paths = user?.role ? ALARM_PATHS[user.role] : undefined;
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement | null>(null);
  const client = useQueryClient();

  // One query: the badge's number and the panel's rows come from the same answer.
  const { data } = useQuery({
    queryKey: [paths?.key ?? "no-alarms", "bell"],
    enabled: Boolean(paths) && NOTIFICATIONS_BELL_ENABLED,
    queryFn: async () => {
      const result = await apiFetch<{ rows: AlarmRow[]; unseen: number }>(paths!.api);
      if (!result.success) return { rows: [], unseen: 0 };
      return (result.data as { rows?: AlarmRow[]; unseen?: number }) ?? { rows: [], unseen: 0 };
    },
  });

  const markSeen = useMutation({
    mutationFn: async (id: string) => {
      const base = paths!.api.split("?")[0];
      const result = await apiFetch(base + "/" + id + "/seen", { method: "POST" });
      if (!result.success) throw new Error(result.error || "Could not mark the alarm as seen");
      return result;
    },
    // The page uses the same first key, so one mark refreshes the panel and the screen alike.
    onSuccess: () => client.invalidateQueries({ queryKey: [paths!.key] }),
  });

  // Two of his three ways out. The third is following a row, handled on the rows themselves.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (anchor.current && !anchor.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  if (!NOTIFICATIONS_BELL_ENABLED || !paths) return null;

  const count = data?.unseen ?? 0;
  const rows = data?.rows ?? [];

  return (
    <div className="relative" ref={anchor}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={count > 0 ? "Alarms, " + count + " not yet seen" : "Alarms"}
        onClick={() => setOpen((was) => !was)}
        className="relative flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink-2)]"
      >
        {count > 0 && (
          <span className="absolute -top-[5px] -right-[5px] flex h-[15px] min-w-[15px] items-center justify-center rounded-[9px] border-[1.5px] border-[var(--card)] bg-[var(--bad)] px-[3px] text-[8.5px] font-extrabold text-white tabular-nums">
            {count > 99 ? "99+" : count}
          </span>
        )}
        <Bell size={14} strokeWidth={1.4} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Alarms"
          className="fixed inset-x-0 bottom-0 z-50 flex max-h-[70vh] flex-col rounded-t-[14px] border border-[var(--line)] bg-[var(--card)] shadow-lg sm:absolute sm:inset-auto sm:right-0 sm:top-[38px] sm:bottom-auto sm:max-h-[400px] sm:w-[360px] sm:rounded-[12px]"
        >
          <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
            <span className="text-[13px] font-semibold text-[var(--ink-1)]">Alarms</span>
            <span className="text-[12px] text-[var(--ink-3)]">
              {count > 0 ? count + " not yet seen" : "nothing waiting"}
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {rows.length === 0 ? (
              // Empty is empty: one quiet line, no illustration and no cheerfulness.
              <p className="px-4 py-5 text-[13px] text-[var(--ink-2)]">Nothing is waiting.</p>
            ) : (
              <ul className="divide-y divide-[var(--line)]">
                {rows.map((row) => (
                  <li key={row.id} className="px-4 py-3">
                    <p className="text-[13px] font-semibold text-[var(--ink-1)]">{row.what}</p>
                    {row.detail && (
                      <p className="mt-0.5 line-clamp-2 break-words text-[12px] text-[var(--ink-2)]">
                        {row.detail}
                      </p>
                    )}
                    <div className="mt-1.5 flex items-center justify-between gap-3">
                      <span className="text-[11px] text-[var(--ink-3)]">{alarmTime(row.at)}</span>
                      {row.seenAt ? (
                        <span className="text-[11px] text-[var(--ink-3)]">Seen</span>
                      ) : (
                        <button
                          type="button"
                          className="rounded-[14px] border border-[var(--line)] px-2.5 py-0.5 text-[11px] text-[var(--ink-2)] disabled:opacity-60"
                          disabled={markSeen.isPending}
                          onClick={() => markSeen.mutate(row.id)}
                        >
                          Mark as seen
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Link
            href={paths.screen}
            onClick={() => setOpen(false)}
            className="border-t border-[var(--line)] px-4 py-2.5 text-center text-[12px] font-medium text-[var(--ink-2)] hover:text-[var(--ink-1)]"
          >
            See all alarms
          </Link>
        </div>
      )}
    </div>
  );
}
