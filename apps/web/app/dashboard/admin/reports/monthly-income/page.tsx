"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { ReportShell } from "../_components/ReportShell";
import { DateRangePicker } from "../_components/DateRangePicker";
import { BuildingFilter } from "../_components/BuildingFilter";
import { LineChartCard } from "../_components/LineChartCard";
import { KpiCard } from "../_components/KpiCard";
import { useAdminReportFilters } from "../_components/useAdminReportFilters";
import { formatMoney } from "../_components/types";
import { TrendingUp } from "lucide-react";

type MonthlyIncomeResponse = {
  series: Array<{ month: string; total: number }>;
  total: number;
  previousPeriodTotal?: number;
  popDeltaPercent?: number;
};

export default function MonthlyIncomeReportPage() {
  const f = useAdminReportFilters();

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "reports", "monthly-income", f.from, f.to, f.buildingId],
    queryFn: async () => {
      const res = await apiFetch<MonthlyIncomeResponse>(
        `/api/v1/admin/reports/monthly-income${f.queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Report failed");
      return res.data;
    },
  });

  const line = (data?.series ?? []).map((r) => ({
    month: r.month,
    total: r.total,
  }));

  const delta =
    data?.popDeltaPercent != null ? `${(data.popDeltaPercent * 100).toFixed(1)}%` : "—";

  return (
    <ReportShell
      title="Monthly income"
      description="Payments received on invoices, grouped by billing month."
      crumbs={[
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Reports", href: "/dashboard/admin/reports" },
        { label: "Monthly income" },
      ]}
      toolbar={
        <BuildingFilter
          buildings={f.buildings}
          value={f.buildingId}
          onChange={f.setBuildingId}
          disabled={f.buildingsLoading}
        />
      }
    >
      <DateRangePicker from={f.from} to={f.to} onChange={(r) => { f.setFrom(r.from); f.setTo(r.to); }} />

      {isLoading ? (
        <p className="text-sm text-zinc-500">Loading…</p>
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <section className="grid gap-4 sm:grid-cols-3">
            <KpiCard label="Total in range" value={formatMoney(data.total)} />
            <KpiCard
              label="Prior period"
              value={
                data.previousPeriodTotal != null
                  ? formatMoney(data.previousPeriodTotal)
                  : "—"
              }
            />
            <KpiCard label="Change vs prior" value={delta} icon={TrendingUp} />
          </section>
          <LineChartCard
            money
            title="Income by month"
            data={line}
            xKey="month"
            dataKey="total"
          />
        </>
      ) : null}
    </ReportShell>
  );
}
