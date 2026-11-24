"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Landmark, Scale, Wallet } from "lucide-react";
import { KpiCard, KpiGrid } from "@/components/business-kit";
import { AccountingShell } from "../_components/AccountingShell";
import { accountingGet, REPORT_KEYS, type BalanceSheetReport, type StatementRow } from "../_components/accounting-api";
import {
  AccountLink,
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
  StatementEmpty,
  StatementLine,
  SubtotalRow,
  Th,
  todayInput,
} from "../_components/report-kit";

/** Balance Sheet as of a date, from the books: assets = liabilities + equity. */
export default function BalanceSheetPage() {
  const [asOf, setAsOf] = useState(todayInput());
  const { data, isLoading, error } = useQuery({
    queryKey: REPORT_KEYS.balanceSheet(asOf),
    queryFn: () => accountingGet<BalanceSheetReport>(`/reports/balance-sheet?asOf=${asOf}`),
  });

  const csv = data
    ? () => {
        const rows: (string | number)[][] = [["Section", "Code", "Account", "Amount"]];
        const add = (section: string, list: StatementRow[]) =>
          list.forEach((r) => rows.push([section, r.code ?? "", r.name, r.amount.toFixed(2)]));
        add("Assets", data.assets.rows);
        rows.push(["Assets", "", "Total assets", data.assets.total.toFixed(2)]);
        add("Liabilities", data.liabilities.rows);
        rows.push(["Liabilities", "", "Total liabilities", data.liabilities.total.toFixed(2)]);
        add("Equity", data.equity.rows);
        rows.push(["Equity", "", "Profit of earlier years", data.equity.profitOfEarlierYears.toFixed(2)]);
        rows.push(["Equity", "", "Profit this year", data.equity.profitThisYear.toFixed(2)]);
        rows.push(["Equity", "", "Total equity", data.equity.total.toFixed(2)]);
        rows.push(["", "", "Total liabilities and equity", data.totals.liabilitiesAndEquity.toFixed(2)]);
        downloadCsv(`balance-sheet-${asOf}.csv`, rows);
      }
    : undefined;

  const share = (n: number) =>
    data && Math.round(data.assets.total * 100) !== 0 ? `${Math.round((n / data.assets.total) * 100)}% of assets` : "—";

  return (
    <AccountingShell
      title="Balance Sheet"
      subtitle="What the Company owns, owes and is worth on a date, read from the books."
      actions={<ReportActions onCsv={csv} />}
    >
      <div className="space-y-5">
        <ReportFilters>
          <DayField id="bs-asof" label="As of" value={asOf} onChange={setAsOf} />
        </ReportFilters>
        <BooksStatusNotice meta={data} />

        {!error ? (
          <KpiGrid cols={3}>
            <KpiCard
              label="Assets"
              icon={<Wallet />}
              tone="brand"
              loading={isLoading}
              value={data ? money(data.assets.total) : "—"}
              sub={data ? `As of ${fmtDayKey(data.asOfDay)}` : undefined}
            />
            <KpiCard
              label="Liabilities"
              icon={<Scale />}
              loading={isLoading}
              value={data ? money(data.liabilities.total) : "—"}
              sub={data ? share(data.liabilities.total) : undefined}
            />
            <KpiCard
              label="Equity"
              icon={<Landmark />}
              tone={data && data.equity.total < 0 ? "rose" : undefined}
              loading={isLoading}
              value={data ? money(data.equity.total) : "—"}
              sub={data ? `Profit this year ${money(data.equity.profitThisYear)}` : undefined}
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
            title="Balance Sheet"
            subtitle={`As of ${fmtDayKey(data.asOfDay)}`}
            right={<BalancedPill balanced={data.balanced} difference={data.difference} />}
          >
            <ReportTable className="min-w-[420px]">
              <thead>
                <tr>
                  <Th>Account</Th>
                  <Th right className="w-[160px]">
                    Amount
                  </Th>
                </tr>
              </thead>
              <tbody>
                <Section title="Assets" rows={data.assets.rows} />
                <SubtotalRow label="Total assets" values={[{ value: data.assets.total }]} />
                <Section title="Liabilities" rows={data.liabilities.rows} />
                <SubtotalRow label="Total liabilities" values={[{ value: data.liabilities.total }]} />
                <Section title="Equity" rows={data.equity.rows} />
                <StatementLine label="Profit of earlier years (Retained Earnings)" values={[{ value: data.equity.profitOfEarlierYears }]} />
                <StatementLine label="Profit this year (to date)" values={[{ value: data.equity.profitThisYear }]} />
                <SubtotalRow label="Total equity" values={[{ value: data.equity.total }]} />
              </tbody>
              <tfoot>
                <GrandTotalRow label="Total liabilities and equity" values={[{ value: data.totals.liabilitiesAndEquity }]} />
                {!data.balanced ? (
                  <tr className="bg-rose-50/70 dark:bg-rose-500/10">
                    <td className="px-3 py-2.5 text-sm font-medium text-rose-700 sm:px-5">Difference</td>
                    <td className="px-3 py-2.5 text-right text-sm font-semibold tabular-nums text-rose-700 sm:px-5">
                      {money(data.difference)}
                    </td>
                  </tr>
                ) : null}
              </tfoot>
            </ReportTable>
          </ReportCard>
        ) : null}
      </div>
    </AccountingShell>
  );
}

function Section({ title, rows }: { title: string; rows: StatementRow[] }) {
  return (
    <>
      <SectionBand title={title} colSpan={2} />
      {rows.length === 0 ? (
        <StatementEmpty colSpan={2}>Nothing</StatementEmpty>
      ) : (
        rows.map((r) => (
          <StatementLine
            key={r.ledgerAccountId}
            label={<AccountLink id={r.ledgerAccountId} code={r.code} name={r.name} />}
            values={[{ value: r.amount }]}
          />
        ))
      )}
    </>
  );
}
