"use client";

import Link from "@/lib/portal-link";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { sortByUnit } from "@/lib/unit-order";
import { ReportShell } from "../_components/ReportShell";
import { BuildingFilter } from "../_components/BuildingFilter";
import { BarChartCard } from "../_components/BarChartCard";
import { KpiCard } from "../_components/KpiCard";
import { useAdminReportFilters } from "../_components/useAdminReportFilters";
import { formatMoney } from "../_components/types";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card } from "@/components/ui/card";

type OutstandingResponse = {
  byLease: Array<{
    leaseId: string;
    contractNumber: string | null;
    outstanding: number;
    unitNumber: string;
    buildingName: string;
    status: string;
  }>;
  byBuilding: Array<{
    buildingId: string;
    buildingName: string;
    outstanding: number;
    leaseCount: number;
  }>;
  totalOutstanding: number;
};

export default function OutstandingReportPage() {
  const f = useAdminReportFilters();

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "reports", "outstanding", f.buildingId],
    queryFn: async () => {
      const res = await apiFetch<OutstandingResponse>(
        `/api/v1/admin/reports/outstanding${f.queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Report failed");
      return {
        ...res.data,
        byLease: sortByUnit(
          res.data.byLease ?? [],
          (r) => r.buildingName,
          (r) => r.unitNumber,
        ),
      };
    },
  });

  const bar = (data?.byBuilding ?? []).map((b) => ({
    name: b.buildingName.length > 22 ? `${b.buildingName.slice(0, 20)}…` : b.buildingName,
    outstanding: b.outstanding,
  }));

  return (
    <ReportShell
      title="Outstanding balances"
      description="Open schedule balances by lease and building (current snapshot)."
      crumbs={[
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Reports", href: "/dashboard/admin/reports" },
        { label: "Outstanding" },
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
      {isLoading ? (
        <p className="text-sm text-zinc-500">Loading…</p>
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <KpiCard label="Total outstanding" value={formatMoney(data.totalOutstanding)} />
          <BarChartCard
            money
            title="By building"
            data={bar}
            xKey="name"
            barKey="outstanding"
            layout="vertical"
          />
          <Card className="rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm md:p-4">
            <h2 className="mb-3 px-2 text-lg font-semibold">Per lease</h2>
            <div className="max-h-[480px] overflow-auto rounded-xl border border-zinc-100">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Unit</TableHead>
                    <TableHead>Building</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Outstanding</TableHead>
                    <TableHead className="w-[90px]">Lease</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.byLease.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-sm text-zinc-500">
                        No outstanding balances in scope.
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.byLease.map((r) => (
                      <TableRow key={r.leaseId}>
                        <TableCell className="text-sm">{r.unitNumber}</TableCell>
                        <TableCell className="text-sm">{r.buildingName}</TableCell>
                        <TableCell className="text-sm">{r.status}</TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {formatMoney(r.outstanding)}
                        </TableCell>
                        <TableCell>
                          <Link
                            href={`/dashboard/admin/leases/${r.leaseId}`}
                            className="text-primary text-sm font-medium hover:underline"
                          >
                            Open
                          </Link>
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
