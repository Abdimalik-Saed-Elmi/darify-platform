"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { ReportShell } from "../_components/ReportShell";
import { DateRangePicker } from "../_components/DateRangePicker";
import { BuildingFilter } from "../_components/BuildingFilter";
import { DonutCard } from "../_components/DonutCard";
import { KpiCard } from "../_components/KpiCard";
import { useAdminReportFilters } from "../_components/useAdminReportFilters";
import { formatMoney } from "../_components/types";

type LeaseAnalyticsResponse = {
  byStatus: Record<string, number>;
  expiringInDays: { d30: number; d60: number; d90: number };
  terminationsInRange: number;
  renewalsInRange: number;
  averageRent: number;
  averageLeaseLengthDays: number | null;
};

export default function LeaseAnalyticsReportPage() {
  const f = useAdminReportFilters();

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "reports", "lease-analytics", f.from, f.to, f.buildingId],
    queryFn: async () => {
      const res = await apiFetch<LeaseAnalyticsResponse>(
        `/api/v1/admin/reports/lease-analytics${f.queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Report failed");
      return res.data;
    },
  });

  const donut = useMemo(() => {
    if (!data?.byStatus) return [];
    return Object.entries(data.byStatus)
      .filter(([, v]) => v > 0)
      .map(([name, value]) => ({ name, value }));
  }, [data?.byStatus]);

  return (
    <ReportShell
      title="Lease analytics"
      description="Lease population mix, expiries, and activity in the selected window."
      crumbs={[
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Reports", href: "/dashboard/admin/reports" },
        { label: "Lease analytics" },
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
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="Expiring ≤30d" value={data.expiringInDays.d30} tone="warning" />
            <KpiCard label="Expiring ≤60d" value={data.expiringInDays.d60} />
            <KpiCard label="Expiring ≤90d" value={data.expiringInDays.d90} />
            <KpiCard label="Avg rent" value={formatMoney(data.averageRent)} />
          </section>
          <section className="grid gap-4 sm:grid-cols-3">
            <KpiCard label="Renewals in range" value={data.renewalsInRange} tone="success" />
            <KpiCard label="Terminations in range" value={data.terminationsInRange} />
            <KpiCard
              label="Avg lease length"
              value={
                data.averageLeaseLengthDays != null
                  ? `${Math.round(data.averageLeaseLengthDays)} d`
                  : "—"
              }
            />
          </section>
          <DonutCard title="Leases by status" data={donut} nameKey="name" valueKey="value" />
        </>
      ) : null}
    </ReportShell>
  );
}
