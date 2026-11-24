"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { ReportShell } from "../_components/ReportShell";
import { DateRangePicker } from "../_components/DateRangePicker";
import { BuildingFilter } from "../_components/BuildingFilter";
import { BarChartCard } from "../_components/BarChartCard";
import { useAdminReportFilters } from "../_components/useAdminReportFilters";
import { formatMoney, formatPercent } from "../_components/types";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card } from "@/components/ui/card";

type Row = {
  buildingId: string;
  buildingName: string;
  income: number;
  expenses: number;
  noi: number;
  occupancyRate: number;
};

export default function BuildingPerformanceReportPage() {
  const f = useAdminReportFilters();

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "reports", "building-performance", f.from, f.to, f.buildingId],
    queryFn: async () => {
      const res = await apiFetch<Row[]>(
        `/api/v1/admin/reports/building-performance${f.queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Report failed");
      return res.data;
    },
  });

  const ranked = [...(data ?? [])].sort((a, b) => b.noi - a.noi);
  const bar = ranked.map((b) => ({
    name: b.buildingName.length > 22 ? `${b.buildingName.slice(0, 20)}…` : b.buildingName,
    noi: b.noi,
  }));

  return (
    <ReportShell
      title="Building performance"
      description="Ranked NOI (rent collected − expenses) with occupancy context for the selected range."
      crumbs={[
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Reports", href: "/dashboard/admin/reports" },
        { label: "Building performance" },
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
          <BarChartCard
            money
            title="NOI by building"
            data={bar}
            xKey="name"
            barKey="noi"
            layout="vertical"
            color="#059669"
          />
          <Card className="rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm md:p-4">
            <h2 className="mb-3 px-2 text-lg font-semibold">Detail</h2>
            <div className="max-h-[520px] overflow-auto rounded-xl border border-zinc-100">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Building</TableHead>
                    <TableHead className="text-right">Income</TableHead>
                    <TableHead className="text-right">Expenses</TableHead>
                    <TableHead className="text-right">NOI</TableHead>
                    <TableHead className="text-right">Occ.</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ranked.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-sm text-zinc-500">
                        No buildings in scope.
                      </TableCell>
                    </TableRow>
                  ) : (
                    ranked.map((r) => (
                      <TableRow key={r.buildingId}>
                        <TableCell className="text-sm font-medium">{r.buildingName}</TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {formatMoney(r.income)}
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {formatMoney(r.expenses)}
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {formatMoney(r.noi)}
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {formatPercent(r.occupancyRate)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </Card>
        </>
      ) : null}
    </ReportShell>
  );
}
