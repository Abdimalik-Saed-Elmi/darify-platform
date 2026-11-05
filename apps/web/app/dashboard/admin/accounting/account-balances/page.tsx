"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import { ArrowDownLeft, ArrowUpRight, Check, ExternalLink, ListChecks, RefreshCw, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DetailDialog,
  EmptyState,
  KpiCard,
  KpiGrid,
  num,
  Section,
  SkeletonBar,
  StatusPill,
  td,
  tr,
} from "@/components/business-kit";
import { cn } from "@/lib/utils";
import { AccountHistory } from "../_components/AccountHistory";
import { AccountingShell } from "../_components/AccountingShell";
import {
  accountingGet,
  KIND_LABEL,
  REPORT_KEYS,
  type HealthCheckReport,
  type LedgerAccountKind,
  type TrialBalanceReport,
} from "../_components/accounting-api";
import {
  Amount,
  BalancedPill,
  BooksStatusNotice,
  DayField,
  downloadCsv,
  fmtDayKey,
  GrandTotalRow,
  money,
  ReportActions,
  ReportCard,
  ReportError,
  ReportFilters,
  ReportSkeleton,
  ReportTable,
  SectionBand,
  Th,
  todayInput,
} from "../_components/report-kit";

type Row = TrialBalanceReport["rows"][number];
const KINDS: LedgerAccountKind[] = ["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"];
const cellX = "px-3 sm:px-5";

/**
 * Account balances (Trial Balance) as of a date: every Ledger Account with its
 * balance, debits = credits. Click an account for its history. Below, the
 * health check compares the books with the records they summarise.
 */
export default function AccountBalancesPage() {
  const [asOf, setAsOf] = useState(todayInput());
  const [open, setOpen] = useState<Row | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: REPORT_KEYS.trialBalance(asOf),
    queryFn: () => accountingGet<TrialBalanceReport>(`/reports/trial-balance?asOf=${asOf}`),
  });

  const csv = data
    ? () => {
        const rows: (string | number)[][] = [["Code", "Account", "Type", "Debit", "Credit"]];
        data.rows.forEach((r) => rows.push([r.code ?? "", r.name, KIND_LABEL[r.kind], r.debit.toFixed(2), r.credit.toFixed(2)]));
        rows.push(["", "Total", "", data.totals.debit.toFixed(2), data.totals.credit.toFixed(2)]);
        downloadCsv(`account-balances-${asOf}.csv`, rows);
      }
    : undefined;

  return (
    <AccountingShell
      title="Account balances"
      subtitle="Every Ledger Account with its balance on a date (Trial Balance). Total debits always equal total credits."
      actions={<ReportActions onCsv={csv} />}
    >
      <div className="space-y-5">
        <ReportFilters>
          <DayField id="tb-asof" label="As of" value={asOf} onChange={setAsOf} />
        </ReportFilters>
        <BooksStatusNotice meta={data} />

        {!error ? (
          <KpiGrid cols={3}>
            <KpiCard
              label="Total debits"
              icon={<ArrowDownLeft />}
              tone="brand"
              loading={isLoading}
              value={data ? money(data.totals.debit) : "—"}
              sub={data ? `As of ${fmtDayKey(data.asOfDay)}` : undefined}
            />
            <KpiCard
              label="Total credits"
              icon={<ArrowUpRight />}
              loading={isLoading}
              value={data ? money(data.totals.credit) : "—"}
              sub={data ? (data.balanced ? "Equal to debits" : `Out by ${money(data.difference)}`) : undefined}
              tone={data && !data.balanced ? "rose" : undefined}
            />
            <KpiCard
              label="Accounts with a balance"
              icon={<ListChecks />}
              loading={isLoading}
              value={data ? data.rows.length : "—"}
              sub={data ? `${KINDS.filter((k) => data.rows.some((r) => r.kind === k)).length} of 5 account types` : undefined}
              className="col-span-2 sm:col-span-1"
            />
          </KpiGrid>
        ) : null}

        {isLoading ? (
          <ReportSkeleton rows={14} />
        ) : error ? (
          <ReportError error={error} />
        ) : data ? (
          <ReportCard
            title="Trial Balance"
            subtitle={`As of ${fmtDayKey(data.asOfDay)} · click an account for its history`}
            right={<BalancedPill balanced={data.balanced} difference={data.difference} />}
          >
            {data.rows.length === 0 ? (
              <EmptyState icon={<ListChecks />} title="Nothing posted up to this date" body="Pick a later date, or check the System Start Date." />
            ) : (
              <ReportTable className="min-w-[480px]">
                <thead>
                  <tr>
                    <Th className="w-[96px]">Code</Th>
                    <Th>Account</Th>
                    <Th right className="w-[150px]">
                      Debit
                    </Th>
                    <Th right className="w-[150px]">
                      Credit
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {KINDS.map((kind) => {
                    const rows = data.rows.filter((r) => r.kind === kind);
                    if (!rows.length) return null;
                    return (
                      <KindRows key={kind} kind={kind} rows={rows} onOpen={setOpen} />
                    );
                  })}
                </tbody>
                <tfoot>
                  <GrandTotalRow
                    label="Total"
                    labelSpan={2}
                    values={[{ value: data.totals.debit }, { value: data.totals.credit }]}
                  />
                </tfoot>
              </ReportTable>
            )}
          </ReportCard>
        ) : null}

        <HealthCheckPanel />
      </div>

      <DetailDialog
        open={!!open}
        onOpenChange={(o) => !o && setOpen(null)}
        a11yTitle={open ? `${open.name} history` : "Account history"}
        size="xl"
        eyebrow={
          open ? (
            <StatusPill tone="neutral" dot={false}>
              {KIND_LABEL[open.kind]}
              {open.code ? ` · ${open.code}` : ""}
            </StatusPill>
          ) : undefined
        }
        title={open?.name}
        subtitle="Every line on this account, with the balance after each"
        actions={
          open ? (
            <Button variant="outline" size="sm" className="border-slate-300 bg-white" asChild>
              <Link href={`/dashboard/admin/accounting/ledger-accounts/${open.ledgerAccountId}`}>
                Open full page <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </Button>
          ) : undefined
        }
      >
        {open ? (
          <div className="px-5 py-4 sm:px-6">
            <AccountHistory ledgerAccountId={open.ledgerAccountId} compact />
          </div>
        ) : null}
      </DetailDialog>
    </AccountingShell>
  );
}

function KindRows({ kind, rows, onOpen }: { kind: LedgerAccountKind; rows: Row[]; onOpen: (r: Row) => void }) {
  return (
    <>
      <SectionBand title={KIND_LABEL[kind]} colSpan={4} />
      {rows.map((r) => (
        <tr
          key={r.ledgerAccountId}
          className={cn(tr, "cursor-pointer focus-visible:bg-slate-50 focus-visible:outline-none")}
          tabIndex={0}
          onClick={() => onOpen(r)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onOpen(r);
            }
          }}
        >
          <td className={cn(td, cellX, "tabular-nums text-slate-400")}>{r.code ?? (r.cashAndBankAccountId ? "Cash" : "—")}</td>
          <td className={cn(td, cellX, "font-medium text-slate-900 dark:text-foreground")}>{r.name}</td>
          <td className={cn(td, cellX, num)}>
            <Amount value={r.debit} dashZero />
          </td>
          <td className={cn(td, cellX, num)}>
            <Amount value={r.credit} dashZero />
          </td>
        </tr>
      ))}
    </>
  );
}

/** Each subledger against its Ledger Account, today; a difference over one cent is flagged. */
function HealthCheckPanel() {
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: REPORT_KEYS.health,
    queryFn: () => accountingGet<HealthCheckReport>("/reports/health-check"),
  });

  return (
    <Section
      title={
        <span className="flex flex-wrap items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-slate-400" />
          Health check
          {data ? (
            data.mismatches === 0 ? (
              <StatusPill tone="success">All agree</StatusPill>
            ) : (
              <StatusPill tone="danger">
                {data.mismatches} mismatch{data.mismatches === 1 ? "" : "es"}
              </StatusPill>
            )
          ) : null}
        </span>
      }
      description="Today's books against the records they summarise. Differences of up to one cent (rounding) are allowed."
      actions={
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} className="border-slate-300 bg-white print:hidden">
          <RefreshCw className={cn("h-4 w-4", isFetching && "animate-spin")} /> Re-run
        </Button>
      }
      flush
    >
      {isLoading ? (
        <ul className="divide-y divide-slate-100 dark:divide-border" aria-busy>
          {Array.from({ length: 6 }).map((_, i) => (
            <li key={i} className="flex items-center gap-3 px-4 py-3 sm:px-5">
              <SkeletonBar className="h-6 w-6 rounded-full" />
              <SkeletonBar className="h-4 w-48" />
              <SkeletonBar className="ml-auto h-4 w-24" />
            </li>
          ))}
        </ul>
      ) : error ? (
        <div className="p-4">
          <ReportError error={error} />
        </div>
      ) : data ? (
        <ul className="divide-y divide-slate-100 dark:divide-border">
          {data.rows.map((r) => (
            <li
              key={r.key}
              className={cn(
                "flex flex-col gap-2 px-4 py-3 transition-colors animate-in fade-in-0 duration-300 sm:flex-row sm:items-center sm:gap-4 sm:px-5",
                r.ok ? "hover:bg-slate-50/80 dark:hover:bg-muted/40" : "bg-rose-50/50 dark:bg-rose-500/5",
              )}
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                    r.ok ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10" : "bg-rose-100 text-rose-600 dark:bg-rose-500/15",
                  )}
                  aria-label={r.ok ? "Agrees" : "Mismatch"}
                >
                  {r.ok ? <Check className="h-3.5 w-3.5" strokeWidth={2.75} /> : <X className="h-3.5 w-3.5" strokeWidth={2.75} />}
                </span>
                <span className="min-w-0 truncate text-sm font-medium text-slate-800 dark:text-foreground">
                  {r.href ? (
                    <Link href={r.href} className="underline-offset-4 transition-colors hover:text-primary hover:underline">
                      {r.label}
                    </Link>
                  ) : (
                    r.label
                  )}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-9 text-[13px] sm:justify-end sm:pl-0">
                <span className="text-slate-500">
                  Records <Amount value={r.expected} className="text-slate-700 dark:text-foreground" />
                </span>
                <span className="text-slate-500">
                  Books{" "}
                  {r.ledgerAccountId ? (
                    <Link
                      href={`/dashboard/admin/accounting/ledger-accounts/${r.ledgerAccountId}`}
                      className="text-slate-700 underline-offset-4 hover:text-primary hover:underline dark:text-foreground"
                    >
                      <Amount value={r.actual} />
                    </Link>
                  ) : (
                    <Amount value={r.actual} className="text-slate-700 dark:text-foreground" />
                  )}
                </span>
                {r.ok ? (
                  <span className="w-[130px] text-right font-medium text-emerald-700 max-sm:w-auto">Agrees</span>
                ) : (
                  <span className="w-[130px] text-right font-semibold tabular-nums text-rose-700 max-sm:w-auto">
                    Off by {money(r.difference)}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}
