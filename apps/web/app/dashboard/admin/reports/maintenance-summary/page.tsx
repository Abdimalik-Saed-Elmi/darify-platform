"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { apiFetch } from "@/lib/api-client";
import { ReportShell } from "../_components/ReportShell";
import { DateRangePicker } from "../_components/DateRangePicker";
import { BuildingFilter } from "../_components/BuildingFilter";
import { BarChartCard } from "../_components/BarChartCard";
import { KpiCard } from "../_components/KpiCard";
import { useAdminReportFilters } from "../_components/useAdminReportFilters";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type MaintenanceSummaryData = {
  total: number;
  range: { from: string; to: string };
  byStatus: Record<string, number>;
  topBuildings: Array<{ buildingId: string; name: string; count: number }>;
};

const STATUS_LABEL: Record<string, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export default function MaintenanceSummaryReportPage() {
  const f = useAdminReportFilters();

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "reports", "maintenance-summary", f.from, f.to, f.buildingId],
    queryFn: async () => {
      const res = await apiFetch<MaintenanceSummaryData>(
        `/api/v1/admin/reports/maintenance-summary${f.queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Report failed");
      return res.data;
    },
  });

  const statusChart = useMemo(() => {
    if (!data?.byStatus) return [];
    return Object.entries(data.byStatus).map(([k, v]) => ({
      label: STATUS_LABEL[k] ?? k,
      count: v,
    }));
  }, [data?.byStatus]);

  const buildingChart = useMemo(
    () =>
      (data?.topBuildings ?? []).map((b) => ({
        name: b.name.length > 28 ? `${b.name.slice(0, 26)}…` : b.name,
        count: b.count,
      })),
    [data?.topBuildings],
  );

  return (
    <ReportShell
      title="Maintenance summary"
      description="Requests created in the selected period, by status and building workload."
      crumbs={[
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Reports", href: "/dashboard/admin/reports" },
        { label: "Maintenance summary" },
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
      <DateRangePicker
        from={f.from}
        to={f.to}
        onChange={(r) => {
          f.setFrom(r.from);
          f.setTo(r.to);
        }}
      />

      {isLoading ? (
        <p className="text-sm text-zinc-500">Loading…</p>
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2">
            <KpiCard label="Requests (period)" value={data.total} />
            <KpiCard
              label="Open + in progress"
              value={(data.byStatus.OPEN ?? 0) + (data.byStatus.IN_PROGRESS ?? 0)}
              tone="warning"
            />
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <BarChartCard
              title="By status"
              data={statusChart}
              xKey="label"
              barKey="count"
              layout="vertical"
            />
            <BarChartCard
              title="Top buildings by volume"
              subtitle="Count of requests created in range"
              data={buildingChart}
              xKey="name"
              barKey="count"
              layout="vertical"
              color="#78716c"
            />
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <h3 className="mb-3 text-base font-semibold text-zinc-900">Building breakdown</h3>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Building</TableHead>
                  <TableHead className="text-right">Requests</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data.topBuildings ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={2} className="text-center text-zinc-500">
                      No maintenance activity in this period.
                    </TableCell>
                  </TableRow>
                ) : (
                  data.topBuildings.map((row) => (
                    <TableRow key={row.buildingId}>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.count}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}
    </ReportShell>
  );
}
