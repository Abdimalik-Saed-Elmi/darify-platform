"use client";

// Follows: app/dashboard/admin/accounting/_components/TenantReceivablePanel.tsx (catalogue row 13)
// Same buckets and colours ("Not due yet", "1–30 days", "31–60 days", "Over 60 days"), the same stacked bar and legend,
// stat tiles above, the toolbar (search, Overdue only), the owner table with an Overdue pill, and a totals row.
// The totals row, the tiles and the bar all show what the API returns (`totals`); nothing is summed in the browser.

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import { ArrowUpRight, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { DateInput } from "@/components/ui/date-input";
import { EmptyState, num, SearchField, SkeletonBar, StatusPill, StatTile, surface, td, th, tr } from "@/components/business-kit";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import { levyHref, levyPaths } from "./levy-api";
import { levyKeys, moneyMinor, type ArrearsRead, type ArrearsBuckets } from "./levy-types";

const AGING = [
  { key: "current", label: "Not due yet", cls: "bg-emerald-500" },
  { key: "d1_30", label: "1–30 days", cls: "bg-amber-400" },
  { key: "d31_60", label: "31–60 days", cls: "bg-orange-500" },
  { key: "d60plus", label: "Over 60 days", cls: "bg-rose-600" },
] as const;

/** One quiet colour per bucket, so the eye finds a bucket across rows (the panel's CHIP map, by bucket). */
const CHIP: Record<(typeof AGING)[number]["key"], string> = {
  current: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  d1_30: "bg-amber-50 text-amber-800 ring-amber-200",
  d31_60: "bg-orange-50 text-orange-700 ring-orange-200",
  d60plus: "bg-rose-50 text-rose-700 ring-rose-200",
};

export function LevyArrearsPanel({ associationId }: { associationId: string }) {
  const [asOf, setAsOf] = useState("");
  const [search, setSearch] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: levyKeys.arrears(associationId, asOf),
    queryFn: async () => {
      const res = await apiFetch<ArrearsRead>(levyPaths.arrears(associationId, asOf || undefined));
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Could not load");
      return res.data;
    },
  });

  const all = useMemo(() => data?.rows ?? [], [data]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((r) => (!q || r.name.toLowerCase().includes(q) || r.phone?.includes(q)) && (!overdueOnly || r.daysPastDue > 0));
  }, [all, search, overdueOnly]);
  const filtered = rows.length !== all.length;
  const totals: ArrearsBuckets | undefined = data?.totals;

  if (error) {
    return <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error instanceof Error ? error.message : "Could not load"}</p>;
  }

  return (
    <div className="space-y-4">
      {/* Totals */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile label="Total owed" value={moneyMinor(totals?.total)} sub={`${all.length} owner${all.length === 1 ? "" : "s"}`} loading={isLoading} />
        <StatTile label="Overdue" value={moneyMinor(totals?.overdue)} sub="Past its due date" tone={totals && totals.overdue > 0 ? "rose" : undefined} loading={isLoading} />
        <StatTile label="Not due yet" value={moneyMinor(totals?.current)} loading={isLoading} />
        <StatTile label="Owner credit" value={moneyMinor(data?.ownerCreditMinor)} sub="Paid beyond what was owed" loading={isLoading} />
      </div>

      {/* Aging */}
      <div className={cn(surface, "space-y-2.5 p-4")}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-semibold text-slate-900">How old is it?</p>
          <p className="text-xs text-slate-500">{data ? `As of ${formatOwnerInvoiceDate(data.asOf)}` : ""}</p>
        </div>
        {isLoading || !totals ? (
          <SkeletonBar className="h-2.5 w-full" />
        ) : (
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
            {AGING.map((a) =>
              totals[a.key] > 0 ? (
                <div key={a.key} className={a.cls} style={{ width: `${(totals[a.key] / (totals.total || 1)) * 100}%` }} title={`${a.label}: ${moneyMinor(totals[a.key])}`} />
              ) : null,
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
          {AGING.map((a) => (
            <div key={a.key} className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-slate-500">
                <span className={cn("h-2 w-2 rounded-full", a.cls)} /> {a.label}
              </span>
              <span className="font-medium tabular-nums text-slate-900">{moneyMinor(totals?.[a.key])}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:flex-wrap lg:items-center">
        <SearchField value={search} onChange={setSearch} placeholder="Search owner or phone…" className="lg:w-64" />
        <div className="w-full lg:w-48">
          <DateInput value={asOf} onChange={(e) => setAsOf(e.target.value)} placeholder="As of today" aria-label="As of" />
        </div>
        <label className="flex cursor-pointer select-none items-center gap-2 text-xs font-medium text-slate-600">
          <Switch checked={overdueOnly} onCheckedChange={setOverdueOnly} aria-label="Overdue only" />
          Overdue only
        </label>
      </div>

      {/* Table: owner, what is owed by age, total, overdue */}
      <div className={cn(surface, "overflow-hidden")}>
        <div className="scroll-nice max-h-[560px] overflow-auto">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className={th}>Owner</th>
                <th className={th}>Owed for</th>
                <th className={cn(th, "text-right")}>Total owed</th>
                <th className={cn(th, "text-right")}>Overdue</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                Array.from({ length: 4 }, (_, i) => (
                  <tr key={i}>
                    {Array.from({ length: 4 }, (__, j) => (
                      <td key={j} className={td}>
                        <SkeletonBar className={cn("h-4", j < 2 ? "w-40" : "ml-auto w-16")} />
                      </td>
                    ))}
                  </tr>
                ))
              ) : !rows.length ? (
                <tr>
                  <td colSpan={4}>
                    <EmptyState
                      icon={<Users />}
                      title={all.length ? "No owner matches" : "No owner owes anything"}
                      body={all.length ? "Try another search or filter." : "Every levy is paid."}
                    />
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.personId} className={tr}>
                    <td className={cn(td, "min-w-[220px]")}>
                      <Link
                        href={`${levyHref.ownerStatementReport}?association=${encodeURIComponent(associationId)}&owner=${encodeURIComponent(r.personId)}`}
                        title="Open the association owner statement"
                        className="group inline-flex items-center gap-1 font-medium text-slate-900 hover:text-primary"
                      >
                        <span className="truncate">{r.name}</span>
                        <ArrowUpRight className="h-3 w-3 shrink-0 text-slate-300 group-hover:text-primary" />
                      </Link>
                      <span className="block text-[11px] text-slate-400">
                        {r.phone ?? "No phone"} · {r.openLevies} {r.openLevies === 1 ? "open levy" : "open levies"}
                        {r.oldestDue ? ` · oldest due ${formatOwnerInvoiceDate(r.oldestDue)}` : ""}
                      </span>
                      {r.ownerCreditMinor > 0 && (
                        <span className="block text-[11px] text-emerald-700">Holds {moneyMinor(r.ownerCreditMinor)} as credit</span>
                      )}
                    </td>
                    <td className={td}>
                      <div className="flex flex-wrap gap-1.5">
                        {AGING.filter((a) => r.buckets[a.key] > 0).map((a) => (
                          <span key={a.key} className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs ring-1 ring-inset", CHIP[a.key])}>
                            <span className="opacity-75">{a.label}</span>
                            <b className="font-semibold tabular-nums">{moneyMinor(r.buckets[a.key])}</b>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className={cn(td, num, "whitespace-nowrap text-[15px] font-semibold text-slate-900")}>{moneyMinor(r.buckets.total)}</td>
                    <td className={cn(td, "text-right")}>
                      {r.daysPastDue > 0 ? (
                        <StatusPill tone={r.daysPastDue > 60 ? "danger" : r.daysPastDue > 30 ? "warning" : "neutral"}>{r.daysPastDue} days</StatusPill>
                      ) : (
                        <StatusPill tone="success">Not due</StatusPill>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {rows.length && totals ? (
              <tfoot>
                <tr className="sticky bottom-0 bg-slate-50/95 backdrop-blur">
                  <td className={cn(td, "border-t border-slate-200 font-semibold text-slate-900")}>
                    Total · {all.length} owner{all.length === 1 ? "" : "s"}
                    {filtered ? " (all owners, not just those shown)" : ""}
                  </td>
                  <td className={cn(td, "border-t border-slate-200")}>
                    <div className="flex flex-wrap gap-1.5">
                      {AGING.filter((a) => totals[a.key] > 0).map((a) => (
                        <span key={a.key} className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs ring-1 ring-inset", CHIP[a.key])}>
                          <span className="opacity-75">{a.label}</span>
                          <b className="font-semibold tabular-nums">{moneyMinor(totals[a.key])}</b>
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className={cn(td, num, "whitespace-nowrap border-t border-slate-200 text-[15px] font-semibold text-slate-900")}>{moneyMinor(totals.total)}</td>
                  <td className={cn(td, "border-t border-slate-200")} />
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </div>
    </div>
  );
}
