"use client";

// Follows: app/dashboard/admin/reports/association-owner-statement/page.tsx (catalogue row 15), on ReportLayout,
// ReportHeader and ReportFilters as the Tenant Statement does. The dark summary card, the date-range Filter button,
// the order of states (prompt, loading, error, content) and the hand-written table are that page's.
// The association's own statement: budgeted, levied, the shortfall of every excluded unit with its reason and who
// recorded it, what is not yet issued, and what was received. Every figure is the API's; nothing is added up here.

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { formatOwnerInvoiceDate, formatOwnerInvoicePeriod } from "@/lib/owner-invoices";
import { ReportLayout } from "@/app/dashboard/admin/reports/_components/ReportLayout";
import { ReportHeader } from "@/app/dashboard/admin/reports/_components/ReportHeader";
import { ReportFilters } from "@/app/dashboard/admin/reports/_components/ReportFilters";
import { useDateRangeFilters } from "@/app/dashboard/admin/reports/_components/useReportQuery";
import { levyHref, levyPaths, useCompanyUserNames } from "./levy-api";
import { levyKeys, moneyMinor, type AssociationStatementRead } from "./levy-types";

/** Run states in the plain words of the levy run (ISSUING is a run still being posted). */
const RUN_STATUS_LABEL: Record<string, string> = { ISSUED: "Issued", ISSUING: "Issuing" };

export function AssociationStatementView({ associationId }: { associationId: string }) {
  const dates = useDateRangeFilters();
  const users = useCompanyUserNames();
  const userName = useMemo(() => new Map((users.data ?? []).map((u) => [u.id, u.name ?? u.email ?? ""])), [users.data]);

  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: levyKeys.statement(associationId, dates.from, dates.to),
    queryFn: async () => {
      const res = await apiFetch<AssociationStatementRead>(levyPaths.statement(associationId, dates.from, dates.to));
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || (res as { message?: string }).message || "Failed");
      return res.data;
    },
  });

  return (
    <ReportLayout>
      <ReportHeader
        icon={FileText}
        iconClass="bg-indigo-100 text-indigo-700"
        title="Association Statement"
        subtitle="What the association budgeted, levied and received, and what it did not levy and why."
        backHref={levyHref.association(associationId)}
      />

      <ReportFilters
        dateFrom={dates.draftFrom}
        dateTo={dates.draftTo}
        onDateFromChange={dates.setDraftFrom}
        onDateToChange={dates.setDraftTo}
        onApply={dates.apply}
        isLoading={isFetching}
      />

      {isLoading ? (
        <p className="text-sm text-slate-500">Loading statement…</p>
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <div className="rounded-xl border border-slate-200 bg-slate-900 px-5 py-4 text-white shadow-sm">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-slate-300">
                  {formatOwnerInvoiceDate(data.period.from)} – {formatOwnerInvoiceDate(data.period.to)}
                </p>
                <p className="text-lg font-semibold">{data.association.name}</p>
              </div>
              <Button asChild variant="secondary" size="sm">
                <Link href={levyHref.ownerStatementReport}>Owner statement</Link>
              </Button>
            </div>
            <div className="mt-3 grid gap-4 text-sm sm:grid-cols-5">
              <div>
                <p className="text-slate-400">Budgeted</p>
                <p className="font-semibold tabular-nums">{moneyMinor(data.totals.budgetedMinor)}</p>
              </div>
              <div>
                <p className="text-slate-400">Levied</p>
                <p className="font-semibold tabular-nums">{moneyMinor(data.totals.leviedMinor)}</p>
              </div>
              <div>
                <p className="text-slate-400">Shortfall</p>
                <p className="font-semibold tabular-nums">{moneyMinor(data.totals.shortfallMinor)}</p>
              </div>
              <div>
                <p className="text-slate-400">Not yet issued</p>
                <p className="font-semibold tabular-nums">{moneyMinor(data.totals.notYetIssuedMinor)}</p>
              </div>
              <div>
                <p className="text-slate-400">Received</p>
                <p className="font-semibold tabular-nums">{moneyMinor(data.totals.receivedMinor)}</p>
              </div>
            </div>
          </div>

          {data.shortfall.note && (
            <p className="rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2 text-sm text-amber-900">{data.shortfall.note}</p>
          )}
          {data.notYetIssued.note && (
            <p className="rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2 text-sm text-amber-900">{data.notYetIssued.note}</p>
          )}

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="p-2">Period</th>
                  <th className="p-2">Run</th>
                  <th className="p-2 text-right">Budget</th>
                  <th className="p-2 text-right">Levied</th>
                  <th className="p-2 text-right">Shortfall</th>
                  <th className="p-2 text-right">Not yet issued</th>
                </tr>
              </thead>
              <tbody>
                {data.runs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="h-24 p-2 text-center text-sm text-slate-500">
                      No levy run starts in this period.
                    </td>
                  </tr>
                )}
                {data.runs.map((run) => (
                  <tr key={run.runId} className="border-t border-slate-100 align-top">
                    <td className="p-2">
                      <p>{formatOwnerInvoicePeriod(run.periodStart, run.periodEnd)}</p>
                      {run.shortfalls.map((s) => (
                        <div key={`${s.runId}-${s.unitId}`} className="mt-1 text-xs text-amber-800">
                          <p>
                            Unit {s.unitNumber ?? "—"} excluded: {s.reason}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Recorded by {userName.get(s.excludedById) || "a user (name not available)"} on {formatOwnerInvoiceDate(s.excludedAt)}
                            {s.days.length
                              ? ` · ${s.days.map((d) => (d.fromDay === d.toDay ? formatOwnerInvoiceDate(d.fromDay) : `${formatOwnerInvoiceDate(d.fromDay)} – ${formatOwnerInvoiceDate(d.toDay)}`)).join(", ")}`
                              : ""}
                          </p>
                        </div>
                      ))}
                    </td>
                    <td className="p-2">
                      {RUN_STATUS_LABEL[run.status] ?? run.status}
                      <span className="block text-xs text-slate-500">{run.levyCount} levies</span>
                      {run.incomplete && <span className="block text-xs text-amber-700">Incomplete: figures are not final</span>}
                    </td>
                    <td className="p-2 text-right tabular-nums">{moneyMinor(run.budgetMinor)}</td>
                    <td className="p-2 text-right tabular-nums">{moneyMinor(run.leviedMinor)}</td>
                    <td className="p-2 text-right tabular-nums">
                      <p>{run.excludedMinor ? moneyMinor(run.excludedMinor) : "—"}</p>
                      {run.shortfalls.map((s) => (
                        <p key={`${s.runId}-${s.unitId}`} className="text-xs text-amber-800">
                          {moneyMinor(s.amountMinor)}
                        </p>
                      ))}
                    </td>
                    <td className="p-2 text-right tabular-nums">{run.unissuedMinor ? moneyMinor(run.unissuedMinor) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </ReportLayout>
  );
}
