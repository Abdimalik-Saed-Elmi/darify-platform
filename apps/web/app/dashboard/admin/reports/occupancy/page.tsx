"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { ReportShell } from "../_components/ReportShell";
import { DateRangePicker } from "../_components/DateRangePicker";
import { BuildingFilter } from "../_components/BuildingFilter";
import { DonutCard } from "../_components/DonutCard";
import { LineChartCard } from "../_components/LineChartCard";
import { BarChartCard } from "../_components/BarChartCard";
import { KpiCard } from "../_components/KpiCard";
import { useAdminReportFilters } from "../_components/useAdminReportFilters";
import { formatPercent } from "../_components/types";

type OccupancyResponse = {
  snapshot: {
    buildings: Array<{
      buildingId: string;
      buildingName: string;
      total: number;
      occupied: number;
      vacant: number;
      occupancyRate: number;
    }>;
    totals: {
      total: number;
      occupied: number;
      vacant: number;
      occupancyRate: number;
    };
  };
  trend: { series: Array<{ month: string; occupiedUnits: number; totalUnits: number }> };
};

export default function OccupancyReportPage() {
  const f = useAdminReportFilters();

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "reports", "occupancy", f.from, f.to, f.buildingId],
    queryFn: async () => {
      const res = await apiFetch<OccupancyResponse>(
        `/api/v1/admin/reports/occupancy${f.queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Report failed");
      return res.data;
    },
  });

  const donutData = useMemo(() => {
    const t = data?.snapshot.totals;
    if (!t) return [];
    return [
      { name: "Occupied", value: t.occupied },
      { name: "Vacant", value: t.vacant },
    ].filter((x) => x.value > 0);
  }, [data?.snapshot.totals]);

  const trendLine = (data?.trend.series ?? []).map((s) => ({
    month: s.month,
    rate: s.totalUnits > 0 ? s.occupiedUnits / s.totalUnits : 0,
  }));

  const byB = (data?.snapshot.buildings ?? []).map((b) => ({
    name: b.buildingName.length > 20 ? `${b.buildingName.slice(0, 18)}…` : b.buildingName,
    rate: b.occupancyRate,
  }));

  return (
    <ReportShell
      title="Occupancy"
      description="Unit status snapshot, active-lease trend by month, and occupancy rate by building."
      crumbs={[
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Reports", href: "/dashboard/admin/reports" },
        { label: "Occupancy" },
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
            <KpiCard
              label="Occupancy rate"
              value={formatPercent(data.snapshot.totals.occupancyRate)}
            />
            <KpiCard label="Units" value={data.snapshot.totals.total} />
            <KpiCard label="Occupied" value={data.snapshot.totals.occupied} tone="success" />
          </section>
          <div className="grid gap-6 lg:grid-cols-2">
            <DonutCard
              title="Status mix"
              data={donutData}
              nameKey="name"
              valueKey="value"
            />
            <LineChartCard
              title="Occupancy trend (active leases)"
              subtitle="Approximate occupied share by month"
              data={trendLine}
              xKey="month"
              dataKey="rate"
              color="#10b981"
            />
          </div>
          <BarChartCard
            title="Occupancy rate by building"
            data={byB}
            xKey="name"
            barKey="rate"
            layout="vertical"
            color="#6366f1"
          />
        </>
      ) : null}
    </ReportShell>
  );
}
