"use client";

// Follows: app/dashboard/admin/accounting/account-balances/page.tsx:235-340 (HealthCheckPanel) and
// app/dashboard/admin/accounting/_components/report-kit.tsx:178-188 (BalancedPill). Catalogue row 17.
// The HealthCheckPanel is declared inside that page and is not exported, so it is copied here as a local file,
// in its business-kit vocabulary: one row per term and per check, a check or cross icon, the value of each side,
// "Agrees" / "Off by {money}", a header pill and a "Re-run" button.
// All four terms of the identity are shown, whether it matched or not, each with the previous run's value beside it, so
// whoever reads a failure sees which term moved. The API's own sentences (identity, check lines) are shown as it wrote
// them (round-9 R9-11); every figure beside them is formatted by the web. Nothing is calculated here.

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, RefreshCw, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { EmptyState, Section, SkeletonBar, StatusPill } from "@/components/business-kit";
import { BalancedPill } from "@/app/dashboard/admin/accounting/_components/report-kit";
import { apiFetch } from "@/lib/api-client";
import { todayLocal, dayToApiInstant } from "@/lib/local-day";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { formatOwnerInvoiceDate, formatOwnerInvoicePeriod } from "@/lib/owner-invoices";
import { minorToMajor } from "@/lib/association-statements";
import { cn } from "@/lib/utils";
import { useAssociationUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { levyPaths } from "./levy-api";
import { levyKeys, moneyMinor, type ReconciliationRow } from "./levy-types";

/** The four terms of the identity, in the order the API prints it: bank = fund - arrears + owner credit. */
const TERMS: { key: "bankMinor" | "fundMinor" | "arrearsMinor" | "ownerCreditMinor"; label: string; what: string }[] = [
  { key: "bankMinor", label: "Bank", what: "The association's bank account, in the books" },
  { key: "fundMinor", label: "Fund", what: "What the levies have charged, in the books" },
  { key: "arrearsMinor", label: "Arrears", what: "Levies charged, less the payments applied to them" },
  { key: "ownerCreditMinor", label: "Owner credit", what: "Payments that no levy owed, held for the owner" },
];

const CHECK_LABEL: Record<string, string> = {
  THREE_WAY: "Bank, fund and owners agree",
  RECEIVABLE: "Books levies receivable match the owners' arrears",
  OWNER_CREDIT: "Books owner credit matches the owners' unapplied payments",
  BOOK_BALANCE: "The association's Book balances",
  FUND_LEVIED: "Fund matches the levies issued",
  BANK_RECEIVED: "Bank matches the payments received",
  CASH: "Books bank matches the Cash & Bank record",
  FOREIGN_CASH: "No foreign movement on the association's accounts",
  OVER_APPLIED: "No levy is paid beyond its amount",
  RUN_TOTAL: "Every levy run adds up to its budget",
  LEVY_NUMBERS: "Levy numbers have no gaps",
  NOT_INTEGER: "Every figure is a whole number of cents",
};

const monthStartIso = () => `${todayLocal().slice(0, 8)}01`;

export function LevyReconciliationPanel({ associationId }: { associationId: string }) {
  const { readOnly } = useAssociationUse();
  const queryClient = useQueryClient();
  const [periodStart, setPeriodStart] = useState(monthStartIso());
  const [periodEnd, setPeriodEnd] = useState(todayLocal());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [identities, setIdentities] = useState<Record<string, string>>({});

  const history = useQuery({
    queryKey: levyKeys.reconciliations(associationId),
    queryFn: async () => {
      const res = await apiFetch<ReconciliationRow[]>(levyPaths.reconciliations(associationId));
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
  });
  const unresolved = useQuery({
    queryKey: levyKeys.unresolved(associationId),
    queryFn: async () => {
      const res = await apiFetch<ReconciliationRow[]>(levyPaths.unresolved(associationId));
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
  });

  const runMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<ReconciliationRow>(levyPaths.reconciliations(associationId), {
        method: "POST",
        body: JSON.stringify({ periodStart, periodEnd }),
      });
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || (res as { message?: string }).message || "Failed");
      return res.data;
    },
    onSuccess: async (row) => {
      if (row.identity) setIdentities((m) => ({ ...m, [row.id]: row.identity as string }));
      setSelectedId(row.id);
      adminToast({ title: row.status === "MATCHED" ? "Reconciliation matched" : "Reconciliation mismatch", description: row.status === "MATCHED" ? undefined : "Open the terms below to see which one moved." });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: levyKeys.reconciliations(associationId) }),
        queryClient.invalidateQueries({ queryKey: levyKeys.unresolved(associationId) }),
      ]);
    },
    onError: (e) =>
      adminToast({ title: "Reconciliation failed", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  const rows = history.data ?? [];
  const index = Math.max(0, rows.findIndex((r) => r.id === selectedId));
  const current: ReconciliationRow | undefined = rows[index];
  const previous: ReconciliationRow | undefined = rows[index + 1];
  const identity = useMemo(
    () => (current ? identities[current.id] ?? current.checks?.find((c) => c.check === "THREE_WAY")?.line.replace(/^THREE_WAY:\s*/, "") ?? null : null),
    [current, identities],
  );
  const unresolvedCount = unresolved.data?.length ?? 0;

  return (
    <div className="space-y-4">
      {unresolvedCount > 0 && (
        <div className="flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50/80 px-3 py-2 text-sm text-rose-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>
            <strong>{unresolvedCount}</strong> mismatch{unresolvedCount === 1 ? "" : "es"} on this association {unresolvedCount === 1 ? "has" : "have"} not been resolved yet.
          </span>
        </div>
      )}

      {/* Controls: the period and the run (a write: not offered at read_only, R9-30) */}
      {!readOnly ? (
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end">
        <div className="space-y-1.5">
          <Label className="text-sm font-medium text-slate-700">From</Label>
          <DateInput value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-sm font-medium text-slate-700">To (month end)</Label>
          <DateInput value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
        </div>
        <Button
          className="bg-slate-900 hover:bg-slate-800 sm:ml-auto"
          disabled={!periodStart || !periodEnd || runMutation.isPending}
          onClick={() => runMutation.mutate()}
        >
          <RefreshCw className={cn("mr-2 h-4 w-4", runMutation.isPending && "animate-spin")} />
          {runMutation.isPending ? "Running…" : "Run reconciliation"}
        </Button>
      </div>
      ) : null}

      {history.isLoading ? (
        <Section title="Reconciliation" flush>
          <ul className="divide-y divide-slate-100" aria-busy>
            {Array.from({ length: 4 }).map((_, i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <SkeletonBar className="h-6 w-6 rounded-full" />
                <SkeletonBar className="h-4 w-48" />
                <SkeletonBar className="ml-auto h-4 w-24" />
              </li>
            ))}
          </ul>
        </Section>
      ) : history.error ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{(history.error as Error).message}</p>
      ) : !current ? (
        <Section title="Reconciliation">
          <EmptyState icon={<ShieldCheck />} title="No reconciliation yet" body="Pick a period and run the first one." />
        </Section>
      ) : (
        <>
          <Section
            title={
              <span className="flex flex-wrap items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-slate-400" />
                Reconciliation
                {current.status === "MATCHED" ? <StatusPill tone="success">Matched</StatusPill> : <StatusPill tone="danger">Mismatch</StatusPill>}
                <BalancedPill balanced={current.differenceMinor === 0} difference={minorToMajor(current.differenceMinor)} label="Agrees" />
              </span>
            }
            description={`${formatOwnerInvoicePeriod(current.periodStart, current.periodEnd)}, run ${formatOwnerInvoiceDate(current.createdAt)}. Bank = fund − arrears + owner credit.`}
            flush
          >
            {/* The four terms */}
            <ul className="divide-y divide-slate-100">
              {TERMS.map((t) => {
                const moved = !!previous && previous[t.key] !== current[t.key];
                return (
                  <li key={t.key} className={cn("flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-5", moved && "bg-amber-50/60")}>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-800">{t.label}</p>
                      <p className="text-xs text-slate-500">{t.what}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] sm:justify-end">
                      {previous && (
                        <span className="text-slate-500">
                          Previous run <span className="tabular-nums text-slate-700">{moneyMinor(previous[t.key])}</span>
                        </span>
                      )}
                      <span className="text-slate-500">
                        This run <span className="font-semibold tabular-nums text-slate-900">{moneyMinor(current[t.key])}</span>
                      </span>
                      {moved && <StatusPill tone="warning">Changed</StatusPill>}
                    </div>
                  </li>
                );
              })}
              <li className={cn("flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-5", current.differenceMinor !== 0 && "bg-rose-50/50")}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-800">Difference</p>
                  {identity && <p className="break-words font-mono text-[11px] text-slate-500">{identity}</p>}
                </div>
                <div className="text-[13px] sm:text-right">
                  {current.differenceMinor === 0 ? (
                    <span className="font-medium text-emerald-700">Agrees</span>
                  ) : (
                    <span className="font-semibold tabular-nums text-rose-700">Off by {moneyMinor(current.differenceMinor)}</span>
                  )}
                </div>
              </li>
            </ul>
          </Section>

          {/* Every check, passed or failed */}
          {current.checks && current.checks.length > 0 && (
            <Section title="Checks" description="Each tie between the books and the records they summarise." flush>
              <ul className="divide-y divide-slate-100">
                {current.checks.filter((c) => c.check !== "IDENTITY").map((c) => (
                  <li
                    key={c.check}
                    className={cn("flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:gap-4 sm:px-5", c.ok ? "hover:bg-slate-50/80" : "bg-rose-50/50")}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span
                        className={cn(
                          "flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                          c.ok ? "bg-emerald-50 text-emerald-600" : "bg-rose-100 text-rose-600",
                        )}
                        aria-label={c.ok ? "Agrees" : "Mismatch"}
                      >
                        {c.ok ? <Check className="h-3.5 w-3.5" strokeWidth={2.75} /> : <X className="h-3.5 w-3.5" strokeWidth={2.75} />}
                      </span>
                      <span className="text-sm font-medium text-slate-800">{CHECK_LABEL[c.check] ?? c.check}</span>
                    </div>
                    <p className="break-words pl-9 text-[12px] text-slate-500 sm:max-w-[55%] sm:pl-0 sm:text-right">{c.line.replace(/^[A-Z_]+:\s*/, "")}</p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {/* Earlier runs */}
          {rows.length > 1 && (
            <Section title="Earlier runs" description="Every run is kept; pick one to see its terms." flush>
              <ul className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(r.id)}
                      className={cn(
                        "flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left text-sm hover:bg-slate-50/80 sm:px-5",
                        r.id === current.id && "bg-slate-50",
                      )}
                    >
                      <span className="min-w-0 flex-1 text-slate-800">
                        {formatOwnerInvoicePeriod(r.periodStart, r.periodEnd)}
                        <span className="ml-2 text-xs text-slate-500">run {formatOwnerInvoiceDate(r.createdAt)}</span>
                      </span>
                      {r.status === "MATCHED" ? <StatusPill tone="success">Matched</StatusPill> : <StatusPill tone="danger">Mismatch</StatusPill>}
                      <span className="text-xs tabular-nums text-slate-500">
                        {r.differenceMinor === 0 ? "Agrees" : `Off by ${moneyMinor(r.differenceMinor)}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
    </div>
  );
}
