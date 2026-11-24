// Follows: docs/ui/DESIGN-SPEC.md (tokens only; no hard-coded light colours — rule 2)
"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Check, ShieldCheck } from "lucide-react";

/**
 * The alarm list (the owner's ruling B, 14 November 2026).
 *
 *   "newest first: what happened, when, and who or what raised it; a way to mark one as seen,
 *    and nothing else — no assignment, no comments, no e-mail."
 *
 * One component, two screens: a Company's administrator reads /api/v1/admin/alarms, platform
 * staff read /api/v1/global/alarms. The scoping is not done here and cannot be: the server reads
 * the Company from the session, so this component has no companyId to pass and no way to ask for
 * another one.
 *
 * It is deliberately a list and not a table: an alarm is a sentence, not a row of figures, and
 * five of the six money tables already scroll sideways.
 */

export type AlarmRow = {
  id: string;
  source: string;
  what: string;
  detail: string;
  raisedBy: string;
  about: string;
  at: string;
  seenAt: string | null;
  seenById: string | null;
};

type AlarmPage = { rows: AlarmRow[]; nextBefore: string | null; unseen: number };

/** The one way an alarm's time is written, shared by the page and the bell's panel. */
export const alarmTime = (iso: string) => {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return at.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export function AlarmFeed({ basePath, queryKey }: { basePath: string; queryKey: string }) {
  const [before, setBefore] = useState<string | null>(null);
  const client = useQueryClient();

  const { data, isLoading, error } = useQuery({
    queryKey: [queryKey, "page", before],
    queryFn: async () => {
      const query = before ? `?before=${encodeURIComponent(before)}` : "";
      const result = await apiFetch<AlarmPage>(`${basePath}${query}`);
      if (!result.success) throw new Error(result.error || "Could not read the alarms");
      return result.data as AlarmPage;
    },
  });

  const markSeen = useMutation({
    mutationFn: async (id: string) => {
      const result = await apiFetch(`${basePath}/${id}/seen`, { method: "POST" });
      if (!result.success) throw new Error(result.error || "Could not mark the alarm as seen");
      return result;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: [queryKey] }),
  });

  const rows = data?.rows ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[13px] text-[var(--ink-2)]">
          {data ? (
            data.unseen > 0 ? (
              <>
                <strong className="font-semibold text-[var(--ink-1)]">{data.unseen}</strong> not yet marked as seen
              </>
            ) : (
              "Everything here has been seen"
            )
          ) : (
            " "
          )}
        </span>
      </div>

      {error && (
        <p className="rounded-[10px] border border-[var(--line)] bg-[var(--bad-bg)] px-4 py-3 text-[13px] text-[var(--ink-1)]">
          {(error as Error).message}
        </p>
      )}

      {isLoading && <p className="text-[13px] text-[var(--ink-3)]">Reading the alarms…</p>}

      {!isLoading && rows.length === 0 && (
        <div className="flex items-center gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--card)] px-5 py-6">
          <ShieldCheck size={18} strokeWidth={1.6} className="text-[var(--good)]" />
          <div>
            <p className="text-[14px] font-semibold text-[var(--ink-1)]">Nothing has gone wrong</p>
            <p className="text-[13px] text-[var(--ink-2)]">
              An alarm appears here when something failed quietly — a posting that did not go
              through, a payment the provider approved but the system did not record.
            </p>
          </div>
        </div>
      )}

      <ul className="space-y-2">
        {rows.map((row) => (
          <li
            key={row.id}
            className="rounded-[12px] border border-[var(--line)] bg-[var(--card)] px-5 py-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <AlertTriangle
                  size={16}
                  strokeWidth={1.7}
                  className={row.seenAt ? "mt-[3px] shrink-0 text-[var(--ink-3)]" : "mt-[3px] shrink-0 text-[var(--warn)]"}
                />
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[var(--ink-1)]">{row.what}</p>
                  {row.detail && (
                    <p className="mt-1 break-words text-[13px] text-[var(--ink-2)]">{row.detail}</p>
                  )}
                  <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--ink-3)]">
                    <span>{alarmTime(row.at)}</span>
                    <span>·</span>
                    <span>raised by {row.raisedBy}</span>
                    {row.about && (
                      <>
                        <span>·</span>
                        <span className="tabular-nums">{row.about}</span>
                      </>
                    )}
                  </p>
                </div>
              </div>
              <div className="shrink-0">
                {row.seenAt ? (
                  <span className="inline-flex items-center gap-1.5 rounded-[20px] border border-[var(--line)] px-3 py-1 text-[12px] text-[var(--ink-3)]">
                    <Check size={12} strokeWidth={2} /> Seen {alarmTime(row.seenAt)}
                  </span>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-3 text-[12px]"
                    disabled={markSeen.isPending}
                    onClick={() => markSeen.mutate(row.id)}
                  >
                    Mark as seen
                  </Button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>

      {data?.nextBefore && (
        <Button variant="outline" size="sm" onClick={() => setBefore(data.nextBefore)}>
          Older alarms
        </Button>
      )}
      {before && (
        <Button variant="ghost" size="sm" onClick={() => setBefore(null)}>
          Back to the newest
        </Button>
      )}
    </div>
  );
}
