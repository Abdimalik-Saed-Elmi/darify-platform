"use client";

import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Coins, Gauge, Receipt, TrendingDown, TrendingUp, Zap } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { formatMoney } from "../_components/types";
import {
  BusinessPage,
  EmptyState,
  KpiCard,
  KpiGrid,
  ReportHeaderBar,
  SkeletonRows,
  surface,
  tfootRow,
  th,
} from "@/components/business-kit";
import {
  UTILITY_LABEL,
  useBulkBillContext,
  type UtilityType,
} from "@/app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api";
import { UtilityIcon } from "@/app/dashboard/admin/utilities/bulk-bills/_components/BulkBillDetailDialog";

type ProfitRow = {
  buildingId: string;
  buildingName: string;
  month: string;
  utilityType: UtilityType;
  metered: boolean;
  unitLabel: string | null;
  bought: number | null;
  billed: number | null;
  lost: number | null;
  lostPct: number | null;
  cost: number;
  income: number;
  profit: number;
  billCount: number;
  chargeCount: number;
};

type ProfitReport = {
  rows: ProfitRow[];
  totals: { cost: number; income: number; profit: number };
  range: { fromMonth: string; toMonth: string };
};

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const monthLabel = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
};
const qty = (n: number) => (Math.round(n * 1000) / 1000).toLocaleString();

const UTILITY_OPTIONS = [
  { value: "ALL", label: "All utilities" },
  { value: "ELECTRICITY", label: "Electricity" },
  { value: "WATER", label: "Water" },
  { value: "WASTE", label: "Waste" },
];

function downloadCsv(data: ProfitReport) {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    ["Month", "Building", "Utility", "Unit", "Bought", "Billed to Tenants", "Lost", "Lost %", "Cost", "Income", "Profit"].join(","),
    ...data.rows.map((r) =>
      [r.month, r.buildingName, UTILITY_LABEL[r.utilityType], r.unitLabel, r.bought, r.billed, r.lost, r.lostPct, r.cost, r.income, r.profit]
        .map(esc)
        .join(","),
    ),
    ["", "Total", "", "", "", "", "", "", data.totals.cost, data.totals.income, data.totals.profit].map(esc).join(","),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `utility-profit-${data.range.fromMonth}-to-${data.range.toMonth}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function UtilityProfitReportPage() {
  const now = new Date();
  const defaultTo = monthKey(now);
  const defaultFrom = monthKey(new Date(now.getFullYear(), now.getMonth() - 5, 1));
  const [draft, setDraft] = useState({ from: defaultFrom, to: defaultTo, buildingId: "all", utility: "ALL" });
  const [applied, setApplied] = useState(draft);
  const context = useBulkBillContext();

  const queryString = useMemo(() => {
    const p = new URLSearchParams({ fromMonth: applied.from, toMonth: applied.to });
    if (applied.buildingId !== "all") p.set("buildingId", applied.buildingId);
    if (applied.utility !== "ALL") p.set("utilityType", applied.utility);
    return p.toString();
  }, [applied]);

  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ["reports", "utility-profit", queryString],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const res = await apiFetch<ProfitReport>(`/api/v1/admin/reports/utility-profit?${queryString}`);
      if (!res.success || !res.data) throw new Error(res.error || "Failed to load report");
      return res.data;
    },
  });

  const metered = (data?.rows ?? []).filter((r) => r.metered && r.bought !== null && r.bought > 0);
  const boughtSum = metered.reduce((s, r) => s + (r.bought ?? 0), 0);
  const lostSum = metered.reduce((s, r) => s + (r.lost ?? 0), 0);
  const avgLoss = boughtSum > 0 ? Math.round((lostSum / boughtSum) * 1000) / 10 : null;
  const months = useMemo(() => {
    const groups = new Map<string, ProfitRow[]>();
    for (const r of data?.rows ?? []) groups.set(r.month, [...(groups.get(r.month) ?? []), r]);
    return [...groups.entries()];
  }, [data]);
  const missingBills = (data?.rows ?? []).some((r) => r.billCount === 0 && r.chargeCount > 0);

  return (
    <BusinessPage>
      <ReportHeaderBar
        icon={<Zap />}
        breadcrumbs={[
          { label: "Reports", href: "/dashboard/admin/reports" },
          { label: "Bulk Utility Bills", href: "/dashboard/admin/utilities/bulk-bills" },
          { label: "Utility Profit" },
        ]}
        title="Utility Profit"
        description="In-house electricity, water and waste: what the Company bought on Bulk Utility Bills against what it billed Tenants, per Building and month."
        onExport={data ? () => downloadCsv(data) : undefined}
        exportLabel="Export CSV"
      />

      <section className={cn(surface, "p-4 print:hidden")}>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(draft);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="up-from" className="text-xs font-medium text-slate-600">
              From
            </Label>
            <Input
              id="up-from"
              type="month"
              value={draft.from}
              max={draft.to}
              onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
              className="w-40"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="up-to" className="text-xs font-medium text-slate-600">
              To
            </Label>
            <Input
              id="up-to"
              type="month"
              value={draft.to}
              min={draft.from}
              onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
              className="w-40"
            />
          </div>
          <div className="w-full space-y-1.5 sm:w-52">
            <Label className="text-xs font-medium text-slate-600">Building</Label>
            <SearchableSelect
              value={draft.buildingId}
              onValueChange={(v) => setDraft((d) => ({ ...d, buildingId: v }))}
              placeholder="Building"
              options={[
                { value: "all", label: "All Buildings" },
                ...(context.data?.buildings ?? []).map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
          </div>
          <div className="w-full space-y-1.5 sm:w-44">
            <Label className="text-xs font-medium text-slate-600">Utility</Label>
            <SearchableSelect
              value={draft.utility}
              onValueChange={(v) => setDraft((d) => ({ ...d, utility: v }))}
              options={UTILITY_OPTIONS}
              placeholder="Utility"
            />
          </div>
          <Button type="submit" disabled={isFetching}>
            {isFetching ? "Loading…" : "Apply"}
          </Button>
        </form>
      </section>

      {error ? (
        <p className="text-sm text-rose-600">{(error as Error).message}</p>
      ) : (
        <>
          <KpiGrid cols={4}>
            <KpiCard label="Cost" icon={<Receipt />} loading={isLoading} value={formatMoney(data?.totals.cost)} sub="Bulk Utility Bills" />
            <KpiCard label="Income" icon={<Coins />} tone="brand" loading={isLoading} value={formatMoney(data?.totals.income)} sub="Utility Charges on Invoices" />
            <KpiCard
              label="Profit"
              icon={<TrendingUp />}
              trend={data ? (data.totals.profit < 0 ? "down" : data.totals.profit > 0 ? "up" : undefined) : undefined}
              loading={isLoading}
              value={formatMoney(data?.totals.profit)}
              tone={data ? (data.totals.profit < 0 ? "rose" : data.totals.profit > 0 ? "emerald" : undefined) : undefined}
              sub={
                data && data.totals.income > 0
                  ? `${Math.round((data.totals.profit / data.totals.income) * 1000) / 10}% of income`
                  : "Income − cost"
              }
            />
            <KpiCard
              label="Lost on the meters"
              icon={<Gauge />}
              loading={isLoading}
              value={avgLoss === null ? "—" : `${avgLoss}%`}
              tone={avgLoss !== null && avgLoss > 10 ? "amber" : undefined}
              sub="Bought but not billed (electricity, water)"
            />
          </KpiGrid>

          {missingBills ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 print:hidden">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              Some months have Utility Charges but no Bulk Utility Bill yet, so their cost shows as zero and profit is overstated.
            </div>
          ) : null}

          <section className={cn(surface, "overflow-hidden")}>
            {isLoading ? (
              <table className="w-full text-sm">
                <tbody aria-busy>
                  <SkeletonRows rows={6} cols={7} />
                </tbody>
              </table>
            ) : !data || data.rows.length === 0 ? (
              <EmptyState
                className="py-16"
                icon={<Gauge />}
                title="Nothing for these months"
                body="Enter Bulk Utility Bills and invoice Utility Charges to see bought, billed and profit here."
              />
            ) : (
              <div className={cn("overflow-x-auto transition-opacity", isFetching && "opacity-60")}>
                <table className="w-full min-w-[920px] text-left text-sm">
                  <thead>
                    <tr>
                      <th className={cn(th, "px-4")}>Building / utility</th>
                      <th className={cn(th, "px-4 text-right")}>Bought</th>
                      <th className={cn(th, "px-4 text-right")}>Billed to Tenants</th>
                      <th className={cn(th, "px-4 text-right")}>Lost</th>
                      <th className={cn(th, "px-4 text-right")}>Cost</th>
                      <th className={cn(th, "px-4 text-right")}>Income</th>
                      <th className={cn(th, "px-4 text-right")}>Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {months.map(([month, rows]) => {
                      const sub = rows.reduce(
                        (t, r) => ({ cost: t.cost + r.cost, income: t.income + r.income, profit: t.profit + r.profit }),
                        { cost: 0, income: 0, profit: 0 },
                      );
                      return (
                        <Fragment key={month}>
                          <tr className="border-t border-slate-200 bg-slate-50/60">
                            <td className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-600" colSpan={4}>
                              {monthLabel(month)}
                            </td>
                            <td className="px-4 py-2 text-right text-xs font-semibold tabular-nums text-slate-600">
                              {formatMoney(sub.cost)}
                            </td>
                            <td className="px-4 py-2 text-right text-xs font-semibold tabular-nums text-slate-600">
                              {formatMoney(sub.income)}
                            </td>
                            <td
                              className={cn(
                                "px-4 py-2 text-right text-xs font-semibold tabular-nums",
                                sub.profit < 0 ? "text-rose-700" : "text-slate-700",
                              )}
                            >
                              {formatMoney(sub.profit)}
                            </td>
                          </tr>
                          {rows.map((r) => (
                            <tr key={`${r.month}:${r.buildingId}:${r.utilityType}`} className="border-t border-slate-100 text-slate-700 transition-colors hover:bg-slate-50/70">
                              <td className="px-4 py-2.5">
                                <div className="flex items-center gap-2.5">
                                  <UtilityIcon type={r.utilityType} className="h-7 w-7 [&_svg]:h-3.5 [&_svg]:w-3.5" />
                                  <div className="min-w-0">
                                    <p className="truncate font-medium text-slate-900">{r.buildingName}</p>
                                    <p className="text-[11px] text-slate-500">
                                      {UTILITY_LABEL[r.utilityType]}
                                      {r.billCount === 0 ? " · no Bulk Utility Bill" : ""}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <QtyCell value={r.bought} unit={r.unitLabel} metered={r.metered} />
                              <QtyCell value={r.billed} unit={r.unitLabel} metered={r.metered} />
                              <td className="px-4 py-2.5 text-right tabular-nums">
                                {!r.metered || r.lost === null ? (
                                  <span className="text-slate-300">—</span>
                                ) : (
                                  <span className={cn(r.lost > 0 ? "text-amber-700" : r.lost < 0 ? "text-sky-700" : "")}>
                                    {qty(r.lost)}
                                    {r.lostPct !== null ? (
                                      <span
                                        className={cn(
                                          "ml-1.5 rounded-full px-1.5 py-0.5 text-[11px] font-medium",
                                          r.lostPct > 10 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600",
                                        )}
                                      >
                                        {r.lostPct}%
                                      </span>
                                    ) : null}
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(r.cost)}</td>
                              <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(r.income)}</td>
                              <td
                                className={cn(
                                  "px-4 py-2.5 text-right font-semibold tabular-nums",
                                  r.profit < 0 ? "text-rose-700" : "text-emerald-700",
                                )}
                              >
                                <span className="inline-flex items-center gap-1">
                                  {r.profit < 0 ? <TrendingDown className="h-3.5 w-3.5" /> : <TrendingUp className="h-3.5 w-3.5" />}
                                  {formatMoney(r.profit)}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className={cn(tfootRow, "border-t-2 border-slate-300")}>
                      <td className="px-4 py-3" colSpan={4}>
                        Total
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatMoney(data.totals.cost)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatMoney(data.totals.income)}</td>
                      <td
                        className={cn(
                          "px-4 py-3 text-right tabular-nums",
                          data.totals.profit < 0 ? "text-rose-700" : "text-emerald-700",
                        )}
                      >
                        {formatMoney(data.totals.profit)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>
          <p className="text-xs text-slate-500">
            Billed to Tenants is the usage on Utility Charges of Invoices that are not cancelled. Waste has no meter, so its
            rows show cost, income and profit only. Utility profit is always Company income, even on an Owner&apos;s Unit.
          </p>
        </>
      )}
    </BusinessPage>
  );
}

function QtyCell({ value, unit, metered }: { value: number | null; unit: string | null; metered: boolean }) {
  return (
    <td className="px-4 py-2.5 text-right tabular-nums">
      {!metered || value === null ? (
        <span className="text-slate-300">—</span>
      ) : (
        <>
          {qty(value)} {unit ? <span className="text-[11px] text-slate-400">{unit}</span> : null}
        </>
      )}
    </td>
  );
}
