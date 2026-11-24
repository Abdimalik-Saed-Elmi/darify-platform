"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { ReportShell } from "../_components/ReportShell";
import { DateRangePicker } from "../_components/DateRangePicker";
import { BuildingFilter } from "../_components/BuildingFilter";
import { BarChartCard } from "../_components/BarChartCard";
import { KpiCard } from "../_components/KpiCard";
import { AgingTable, type AgingRow } from "../_components/AgingTable";
import { useAdminReportFilters } from "../_components/useAdminReportFilters";
import { formatMoney } from "../_components/types";

type OverdueResponse = {
  rows: AgingRow[];
  bucketTotals: Record<string, { count: number; amount: number }>;
  totalOutstanding: number;
};

export default function OverdueReportPage() {
  const f = useAdminReportFilters();

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "reports", "overdue", f.from, f.to, f.buildingId],
    queryFn: async () => {
      const res = await apiFetch<OverdueResponse>(
        `/api/v1/admin/reports/overdue${f.queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Report failed");
      return res.data;
    },
  });

  const bucketChart = data
    ? (["1-30", "31-60", "61-90", "90+"] as const).map((k) => ({
        bucket: k,
        amount: data.bucketTotals[k]?.amount ?? 0,
      }))
    : [];

  return (
    <ReportShell
      title="Overdue rent"
      description="Schedules past due (as of the end date). Use the date range to set the as-of date."
      crumbs={[
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Reports", href: "/dashboard/admin/reports" },
        { label: "Overdue" },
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
          <section className="grid gap-4 sm:grid-cols-2">
            <KpiCard label="Overdue rows" value={data.rows.length} />
            <KpiCard label="Total outstanding" value={formatMoney(data.totalOutstanding)} tone="danger" />
          </section>
          <BarChartCard
            money
            title="Amount by aging bucket"
            data={bucketChart}
            xKey="bucket"
            barKey="amount"
          />
          <AgingTable rows={data.rows} />
        </>
      ) : null}
    </ReportShell>
  );
}
