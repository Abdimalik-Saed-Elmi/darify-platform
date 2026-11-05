"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ColumnDef } from "@tanstack/react-table";
import { Building2, Home, UserX } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { sortByUnit } from "@/lib/unit-order";
import { DataTable } from "@/components/ui/data-table";
import { ReportLayout } from "../_components/ReportLayout";
import { ReportHeader } from "../_components/ReportHeader";
import { ReportFilters } from "../_components/ReportFilters";
import { ReportStatCard } from "../_components/ReportStatCard";
import { buildReportParams, useReportBuildings } from "../_components/useReportQuery";
import { formatMoney } from "../_components/types";

type Row = {
  id: string;
  unitNumber: string;
  building: string;
  tenantName: string;
  status: string;
  rentAmount: number | null;
};

type Response = {
  kpis: {
    totalApartments: number;
    /** Rented + owner-occupied (derived from active Leases). */
    occupied: { count: number; percentage: number };
    rented?: { count: number; percentage: number };
    ownerOccupied?: { count: number; percentage: number };
    vacant: { count: number; percentage: number };
  };
  rows: Row[];
};

const columns: ColumnDef<Row>[] = [
  { accessorKey: "building", header: "Building" },
  { accessorKey: "unitNumber", header: "Unit" },
  { accessorKey: "tenantName", header: "Tenant" },
  { accessorKey: "status", header: "Occupancy" },
  {
    accessorKey: "rentAmount",
    header: "Rent",
    cell: ({ row }) =>
      row.original.rentAmount != null
        ? formatMoney(row.original.rentAmount)
        : "—",
  },
];

export default function OccupancyVacancyReportPage() {
  const { data: buildings = [] } = useReportBuildings();
  const [draftBuildingId, setDraftBuildingId] = useState("_all");
  const [buildingId, setBuildingId] = useState("");

  const queryString = useMemo(
    () => buildReportParams({ buildingId: buildingId || undefined }),
    [buildingId],
  );

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["reports", "occupancy-vacancy", queryString],
    queryFn: async () => {
      const res = await apiFetch<Response>(
        `/api/v1/admin/reports/occupancy-vacancy${queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Failed");
      return {
        ...res.data,
        rows: sortByUnit(res.data.rows ?? [], (r) => r.building, (r) => r.unitNumber),
      };
    },
  });

  return (
    <ReportLayout>
      <ReportHeader
        icon={Home}
        iconClass="bg-violet-100 text-violet-700"
        title="Occupancy & Vacancy"
        subtitle="View occupancy rates and vacant apartments."
      />

      <ReportFilters
        buildingId={draftBuildingId}
        buildings={buildings}
        onBuildingChange={setDraftBuildingId}
        onApply={() => {
          setBuildingId(draftBuildingId === "_all" ? "" : draftBuildingId);
          refetch();
        }}
        isLoading={isFetching}
      />

      {isLoading ? (
        <p className="text-sm text-slate-500">Loading report…</p>
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <section className="grid gap-4 sm:grid-cols-3">
            <ReportStatCard
              label="Total Apartments"
              value={data.kpis.totalApartments}
              icon={Building2}
              iconClass="bg-slate-100 text-slate-700"
            />
            <ReportStatCard
              label="Occupied"
              value={data.kpis.occupied.count}
              sub={
                data.kpis.rented && data.kpis.ownerOccupied
                  ? `${data.kpis.occupied.percentage}% · ${data.kpis.rented.count} rented · ${data.kpis.ownerOccupied.count} owner-occupied`
                  : `${data.kpis.occupied.percentage}%`
              }
              icon={Home}
              iconClass="bg-emerald-50 text-emerald-600"
            />
            <ReportStatCard
              label="Vacant"
              value={data.kpis.vacant.count}
              sub={`${data.kpis.vacant.percentage}%`}
              icon={UserX}
              iconClass="bg-amber-50 text-amber-600"
            />
          </section>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <DataTable columns={columns} data={data.rows} searchColumn="tenantName" />
          </div>
        </>
      ) : null}
    </ReportLayout>
  );
}
