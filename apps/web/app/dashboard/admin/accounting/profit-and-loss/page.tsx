"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Receipt, TrendingUp, Wallet } from "lucide-react";
import { KpiCard, KpiGrid, mutedLabel, StatTile, surface } from "@/components/business-kit";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { AccountingShell } from "../_components/AccountingShell";
import { accountingGet, REPORT_KEYS, type PnlSection, type ProfitAndLossReport } from "../_components/accounting-api";
import {
  AccountLink,
  BooksStatusNotice,
  DayField,
  downloadCsv,
  fmtDayKey,
  fmtPct,
  GrandTotalRow,
  money,
  monthStartInput,
  pctChange,
  PresetButtons,
  ReportActions,
  ReportCard,
  ReportError,
  ReportFilters,
  ReportSkeleton,
  ReportTable,
  SectionBand,
  StatementEmpty,
  StatementLine,
  SubtotalRow,
  Th,
  todayInput,
} from "../_components/report-kit";

/**
 * Profit & Loss for a period, read from the books: revenue, cost of Shop
 * sales → gross profit, expenses → net profit. Security Deposits and Owner
 * rent never count as income (they post to liabilities). Replaces the old
 * Invoice-based report.
 */
export default function ProfitAndLossPage() {
  const [from, setFrom] = useState(monthStartInput());
  const [to, setTo] = useState(todayInput());
  const [compare, setCompare] = useState(false);
  const valid = from <= to;

  const { data, isLoading, error } = useQuery({
    queryKey: REPORT_KEYS.pnl(from, to, compare),
    queryFn: () =>
      accountingGet<ProfitAndLossReport>(`/reports/profit-and-loss?from=${from}&to=${to}${compare ? "&compare=1" : ""}`),
    enabled: valid,
  });
  const cmp = !!data?.previousDays;

  const csv = data
    ? () => {
        const head = ["Section", "Code", "Account", "Amount", ...(cmp ? ["Previous period"] : [])];
        const rows: (string | number)[][] = [head];
        const add = (name: string, s: PnlSection) => {
          s.rows.forEach((r) =>
            rows.push([name, r.code ?? "", r.name, r.amount.toFixed(2), ...(cmp ? [(r.previous ?? 0).toFixed(2)] : [])]),
          );
          rows.push([name, "", `Total ${name.toLowerCase()}`, s.total.toFixed(2), ...(cmp ? [(s.previous ?? 0).toFixed(2)] : [])]);
        };
        add("Revenue", data.revenue);
        add("Cost of Shop sales", data.costOfSales);
        rows.push(["", "", "Gross profit", data.grossProfit.amount.toFixed(2), ...(cmp ? [(data.grossProfit.previous ?? 0).toFixed(2)] : [])]);
        add("Expenses", data.expenses);
        rows.push(["", "", "Net profit", data.netProfit.amount.toFixed(2), ...(cmp ? [(data.netProfit.previous ?? 0).toFixed(2)] : [])]);
        downloadCsv(`profit-and-loss-${data.fromDay}-to-${data.toDay}.csv`, rows);
      }
    : undefined;

  // Headline figures. "Expenses" = cost of Shop sales + expenses.
  const costs = data ? data.costOfSales.total + data.expenses.total : 0;
  const prevCosts =
    data && cmp ? (data.costOfSales.previous ?? 0) + (data.expenses.previous ?? 0) : null;
  const delta = (cur: number, prev: number | null | undefined) => {
    const p = cmp ? pctChange(cur, prev) : null;
    return p === null ? null : { p, text: `${fmtPct(p)} vs previous period` };
  };
  const revDelta = data ? delta(data.revenue.total, data.revenue.previous) : null;
  const costDelta = data ? delta(costs, prevCosts) : null;
  const netDelta = data ? delta(data.netProfit.amount, data.netProfit.previous) : null;
  const margin =
    data && Math.round(data.revenue.total * 100) !== 0
      ? `${Math.round((data.netProfit.amount / data.revenue.total) * 1000) / 10}% net margin`
      : "No revenue in this period";
  const trendOf = (d: { p: number } | null) => (d ? (d.p > 0.05 ? "up" : d.p < -0.05 ? "down" : "flat") : undefined);
  const showData = valid && !error;
  const loading = isLoading && valid;

  return (
    <AccountingShell
      title="Profit & Loss"
      subtitle="Income earned and costs incurred in a period, from the books. Deposits and Owner rent are not income."
      actions={<ReportActions onCsv={csv} />}
    >
      <div className="space-y-5">
        <ReportFilters>
          <DayField id="pnl-from" label="From" value={from} onChange={setFrom} />
          <DayField id="pnl-to" label="To" value={to} onChange={setTo} />
          <PresetButtons
            from={from}
            to={to}
            onPick={(f, t) => {
              setFrom(f);
              setTo(t);
            }}
          />
          <label htmlFor="pnl-compare" className="flex h-9 cursor-pointer items-center gap-2.5 text-sm text-slate-700 dark:text-foreground">
            <Switch id="pnl-compare" checked={compare} onCheckedChange={setCompare} />
            Compare with previous period
          </label>
          {!valid ? <p className="w-full text-sm font-medium text-rose-600">The period starts after it ends.</p> : null}
        </ReportFilters>
        <BooksStatusNotice meta={data} />

        {showData ? (
          <KpiGrid cols={3}>
            <KpiCard
              label="Revenue"
              icon={<Wallet />}
              tone="brand"
              loading={loading}
              value={data ? money(data.revenue.total) : "—"}
              trend={trendOf(revDelta)}
              sub={revDelta?.text ?? (data ? `${fmtDayKey(data.fromDay)} – ${fmtDayKey(data.toDay)}` : undefined)}
            />
            <KpiCard
              label="Expenses"
              icon={<Receipt />}
              loading={loading}
              value={data ? money(costs) : "—"}
              sub={costDelta?.text ?? (data ? `Incl. ${money(data.costOfSales.total)} cost of Shop sales` : undefined)}
            />
            <KpiCard
              label="Net profit"
              icon={<TrendingUp />}
              tone={data ? (data.netProfit.amount < 0 ? "rose" : "emerald") : undefined}
              loading={loading}
              value={data ? money(data.netProfit.amount) : "—"}
              trend={trendOf(netDelta)}
              sub={netDelta?.text ?? (data ? margin : undefined)}
              className="col-span-2 sm:col-span-1"
            />
          </KpiGrid>
        ) : null}

        {loading ? (
          <ReportSkeleton rows={14} />
        ) : error ? (
          <ReportError error={error} />
        ) : data ? (
          <>
            <section className={cn(surface, "p-4 sm:p-5")}>
              <p className={cn(mutedLabel, "mb-3")}>Where the profit came from</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <Highlight label="Service Fees" value={data.highlights.serviceFees} />
                <Highlight label="Owner Service Charges" value={data.highlights.ownerServiceCharges} />
                <Highlight label="Service profit" value={data.highlights.utilityProfit} />
                <Highlight label="Shop gross profit" value={data.highlights.shopGrossProfit} />
                <Highlight label="Stock losses" value={data.highlights.stockLosses} />
              </div>
            </section>

            <ReportCard
              title="Profit & Loss"
              subtitle={`${fmtDayKey(data.fromDay)} – ${fmtDayKey(data.toDay)}${
                data.previousDays ? ` · compared with ${fmtDayKey(data.previousDays.from)} – ${fmtDayKey(data.previousDays.to)}` : ""
              }`}
            >
              <ReportTable className={cmp ? "min-w-[560px]" : "min-w-[420px]"}>
                <thead>
                  <tr>
                    <Th>Account</Th>
                    <Th right className="w-[160px]">
                      This period
                    </Th>
                    {cmp ? (
                      <Th right className="w-[160px]">
                        Previous period
                      </Th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  <SectionRows title="Revenue" section={data.revenue} cmp={cmp} />
                  <SectionRows title="Cost of Shop sales" section={data.costOfSales} cmp={cmp} />
                  <ResultRow label="Gross profit" value={data.grossProfit.amount} previous={data.grossProfit.previous} cmp={cmp} />
                  <SectionRows title="Expenses" section={data.expenses} cmp={cmp} />
                </tbody>
                <tfoot>
                  <GrandTotalRow
                    label="Net profit"
                    tone="auto"
                    values={[
                      { value: data.netProfit.amount },
                      ...(cmp ? [{ value: data.netProfit.previous ?? 0, muted: true }] : []),
                    ]}
                  />
                </tfoot>
              </ReportTable>
            </ReportCard>
          </>
        ) : null}
      </div>
    </AccountingShell>
  );
}

function Highlight({ label, value }: { label: string; value: number }) {
  return <StatTile label={label} value={money(value)} tone={value < 0 ? "rose" : undefined} />;
}

function SectionRows({ title, section, cmp }: { title: string; section: PnlSection; cmp: boolean }) {
  const span = cmp ? 3 : 2;
  return (
    <>
      <SectionBand title={title} colSpan={span} />
      {section.rows.length === 0 ? (
        <StatementEmpty colSpan={span}>Nothing in this period</StatementEmpty>
      ) : (
        section.rows.map((r) => (
          <StatementLine
            key={r.ledgerAccountId}
            label={<AccountLink id={r.ledgerAccountId} code={r.code} name={r.name} />}
            values={[
              { value: r.amount, dashZero: true },
              ...(cmp ? [{ value: r.previous ?? 0, dashZero: true, muted: true }] : []),
            ]}
          />
        ))
      )}
      <SubtotalRow
        label={`Total ${title.toLowerCase()}`}
        values={[{ value: section.total }, ...(cmp ? [{ value: section.previous ?? 0, muted: true }] : [])]}
      />
    </>
  );
}

function ResultRow({ label, value, previous, cmp }: { label: string; value: number; previous: number | null; cmp: boolean }) {
  return (
    <tr className="bg-slate-50/80 dark:bg-muted/40">
      <td className="border-y-2 border-slate-200 px-3 py-3 text-sm font-semibold text-slate-900 sm:px-5 dark:border-border dark:text-foreground">
        {label}
      </td>
      <td
        className={cn(
          "border-y-2 border-slate-200 px-3 py-3 text-right text-sm font-semibold tabular-nums text-slate-900 sm:px-5 dark:border-border dark:text-foreground",
          value < 0 && "text-rose-600",
        )}
      >
        {money(value)}
      </td>
      {cmp ? (
        <td className="border-y-2 border-slate-200 px-3 py-3 text-right text-sm font-semibold tabular-nums text-slate-500 sm:px-5 dark:border-border">
          {money(previous ?? 0)}
        </td>
      ) : null}
    </tr>
  );
}
