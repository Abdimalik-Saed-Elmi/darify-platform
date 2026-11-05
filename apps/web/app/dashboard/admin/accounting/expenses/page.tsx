"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, Crown, PieChart, Receipt } from "lucide-react";
import { EmptyState, fieldCls, KpiCard, KpiGrid, mutedLabel, num, td, tfootRow, tr } from "@/components/business-kit";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { AccountingShell } from "../_components/AccountingShell";
import { accountingGet, REPORT_KEYS, type ExpensesReport } from "../_components/accounting-api";
import {
  AccountLink,
  Amount,
  BooksStatusNotice,
  DayField,
  downloadCsv,
  fmtDayKey,
  money,
  monthStartInput,
  PresetButtons,
  ReportActions,
  ReportCard,
  ReportError,
  ReportFilters,
  ReportSkeleton,
  ReportTable,
  Th,
  todayInput,
} from "../_components/report-kit";

const ALL = "all";
const cellX = "px-3 sm:px-5";

/**
 * Expenses for a period, from the books' expense accounts: by Expense Category
 * (each category posts to one expense Ledger Account) and by Building.
 * Cancelled and reversed items are left out. Includes every cost the books
 * record (Expenses, payroll, supplies used, utility purchases, stock losses…).
 */
export default function ExpensesByCategoryPage() {
  const [from, setFrom] = useState(monthStartInput());
  const [to, setTo] = useState(todayInput());
  const [buildingId, setBuildingId] = useState(ALL);
  const valid = from <= to;
  const b = buildingId === ALL ? "" : buildingId;

  const { data, isLoading, error } = useQuery({
    queryKey: REPORT_KEYS.expenses(from, to, b),
    queryFn: () => accountingGet<ExpensesReport>(`/reports/expenses?from=${from}&to=${to}${b ? `&buildingId=${b}` : ""}`),
    enabled: valid,
  });

  const csv = data
    ? () => {
        const rows: (string | number)[][] = [["By category"], ["Code", "Account", "Expense Categories", "Amount", "Share %"]];
        data.byCategory.forEach((c) => rows.push([c.code ?? "", c.name, c.categoryNames.join("; "), c.amount.toFixed(2), c.share]));
        rows.push(["", "Total", "", data.total.toFixed(2), 100]);
        rows.push([], ["By Building"], ["Building", "Account", "Amount"]);
        data.byBuilding.forEach((bl) => {
          bl.categories.forEach((c) => rows.push([bl.name, c.name, c.amount.toFixed(2)]));
          rows.push([bl.name, "Total", bl.amount.toFixed(2)]);
        });
        downloadCsv(`expenses-${data.fromDay}-to-${data.toDay}.csv`, rows);
      }
    : undefined;

  const top = data?.byCategory.reduce<ExpensesReport["byCategory"][number] | null>(
    (best, c) => (!best || c.amount > best.amount ? c : best),
    null,
  );
  const topBuilding = data?.byBuilding.reduce<ExpensesReport["byBuilding"][number] | null>(
    (best, c) => (!best || c.amount > best.amount ? c : best),
    null,
  );
  const loading = isLoading && valid;
  const period = data ? `${fmtDayKey(data.fromDay)} – ${fmtDayKey(data.toDay)}` : "";

  return (
    <AccountingShell
      title="Expenses by Category"
      subtitle="What the Company spent in a period, by Expense Category and by Building, from the books."
      actions={<ReportActions onCsv={csv} />}
    >
      <div className="space-y-5">
        <ReportFilters>
          <DayField id="ex-from" label="From" value={from} onChange={setFrom} />
          <DayField id="ex-to" label="To" value={to} onChange={setTo} />
          <div className="grid gap-1.5">
            <span className={mutedLabel}>Building</span>
            <Select value={buildingId} onValueChange={setBuildingId}>
              <SelectTrigger className={cn(fieldCls, "w-full sm:w-[200px]")}>
                <SelectValue placeholder="All Buildings" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All Buildings</SelectItem>
                {(data?.buildings ?? []).map((bl) => (
                  <SelectItem key={bl.id} value={bl.id}>
                    {bl.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <PresetButtons
            from={from}
            to={to}
            onPick={(f, t) => {
              setFrom(f);
              setTo(t);
            }}
          />
          {!valid ? <p className="w-full text-sm font-medium text-rose-600">The period starts after it ends.</p> : null}
        </ReportFilters>
        <BooksStatusNotice meta={data} />

        {valid && !error ? (
          <KpiGrid cols={3}>
            <KpiCard
              label="Total spent"
              icon={<Receipt />}
              tone="brand"
              loading={loading}
              value={data ? money(data.total) : "—"}
              sub={data ? `${data.byCategory.length} expense account${data.byCategory.length === 1 ? "" : "s"} · ${period}` : undefined}
            />
            <KpiCard
              label="Largest category"
              icon={<Crown />}
              loading={loading}
              value={top ? money(top.amount) : "—"}
              sub={top ? `${top.name} · ${top.share}%` : "Nothing spent yet"}
            />
            <KpiCard
              label="Top Building"
              icon={<Building2 />}
              loading={loading}
              value={topBuilding ? money(topBuilding.amount) : "—"}
              sub={topBuilding ? `${topBuilding.name} · ${topBuilding.share}%` : "Nothing spent yet"}
              className="col-span-2 sm:col-span-1"
            />
          </KpiGrid>
        ) : null}

        {loading ? (
          <ReportSkeleton rows={10} />
        ) : error ? (
          <ReportError error={error} />
        ) : data ? (
          <>
            <ReportCard
              title="By Expense Category"
              subtitle={`${period}${data.buildingId ? ` · ${data.buildings.find((x) => x.id === data.buildingId)?.name ?? "Building"}` : ""}`}
            >
              {data.byCategory.length === 0 ? (
                <EmptyState
                  icon={<PieChart />}
                  title="No expenses in this period"
                  body="Costs appear here once Expenses, payroll, supplies or utility purchases post to the books."
                />
              ) : (
                <ReportTable className="min-w-[560px]">
                  <thead>
                    <tr>
                      <Th>Expense account</Th>
                      <Th className="hidden md:table-cell">Expense Categories</Th>
                      <Th right className="w-[150px]">
                        Amount
                      </Th>
                      <Th right className="w-[150px]">
                        Share
                      </Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byCategory.map((c) => (
                      <tr key={c.ledgerAccountId} className={tr}>
                        <td className={cn(td, cellX)}>
                          <AccountLink id={c.ledgerAccountId} code={c.code} name={c.name} className="font-medium text-slate-900" />
                          <div className="mt-0.5 truncate text-xs text-slate-500 md:hidden">{c.categoryNames.join(", ")}</div>
                        </td>
                        <td className={cn(td, cellX, "hidden text-[13px] text-slate-500 md:table-cell")}>
                          {c.categoryNames.join(", ") || "—"}
                        </td>
                        <td className={cn(td, cellX, num)}>
                          <Amount value={c.amount} />
                        </td>
                        <td className={cn(td, cellX)}>
                          <ShareBar share={c.share} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className={tfootRow}>
                      <td className={cn(cellX, "border-t-2 border-slate-300 py-3 dark:border-border")}>Total</td>
                      <td className="hidden border-t-2 border-slate-300 md:table-cell dark:border-border" />
                      <td className={cn(cellX, num, "border-t-2 border-slate-300 py-3 dark:border-border")}>{money(data.total)}</td>
                      <td className={cn(cellX, num, "border-t-2 border-slate-300 py-3 text-slate-500 dark:border-border")}>100%</td>
                    </tr>
                  </tfoot>
                </ReportTable>
              )}
            </ReportCard>

            <ReportCard title="By Building" subtitle="Costs not tied to a Building show as Company-wide.">
              {data.byBuilding.length === 0 ? (
                <EmptyState compact icon={<Building2 />} title="No expenses in this period" />
              ) : (
                <ReportTable className="min-w-[420px]">
                  <thead>
                    <tr>
                      <Th>Building / account</Th>
                      <Th right className="w-[150px]">
                        Amount
                      </Th>
                      <Th right className="w-[150px]">
                        Share
                      </Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byBuilding.map((bl) => (
                      <BuildingRows key={bl.buildingId ?? "none"} building={bl} />
                    ))}
                  </tbody>
                </ReportTable>
              )}
            </ReportCard>
          </>
        ) : null}
      </div>
    </AccountingShell>
  );
}

/** Share of the total as a slim brand bar plus the percent. */
function ShareBar({ share }: { share: number }) {
  return (
    <div className="flex items-center justify-end gap-2.5">
      <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 sm:block dark:bg-muted print:hidden">
        <div className="h-full rounded-full bg-primary/80 transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(0, share))}%` }} />
      </div>
      <span className="w-12 text-right text-[13px] tabular-nums text-slate-500">{share}%</span>
    </div>
  );
}

function BuildingRows({ building }: { building: ExpensesReport["byBuilding"][number] }) {
  return (
    <>
      <tr className="bg-slate-50/60 dark:bg-muted/30">
        <td className={cn(td, cellX, "border-b border-slate-100 font-semibold text-slate-900 dark:border-border dark:text-foreground")}>
          <span className="inline-flex items-center gap-2">
            <Building2 className="h-4 w-4 text-slate-400" />
            {building.name}
          </span>
        </td>
        <td className={cn(td, cellX, num, "border-b border-slate-100 font-semibold text-slate-900 dark:border-border dark:text-foreground")}>
          <Amount value={building.amount} />
        </td>
        <td className={cn(td, cellX, "border-b border-slate-100 dark:border-border")}>
          <ShareBar share={building.share} />
        </td>
      </tr>
      {building.categories.map((c) => (
        <tr key={c.ledgerAccountId} className={tr}>
          <td className={cn(td, cellX, "pl-9 text-slate-600 sm:pl-11")}>{c.name}</td>
          <td className={cn(td, cellX, num)}>
            <Amount value={c.amount} />
          </td>
          <td className={td} />
        </tr>
      ))}
    </>
  );
}
