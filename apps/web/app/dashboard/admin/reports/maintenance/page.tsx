"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ColumnDef } from "@tanstack/react-table";
import { Wrench } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { DataTable } from "@/components/ui/data-table";
import { ReportLayout } from "../_components/ReportLayout";
import { ReportHeader } from "../_components/ReportHeader";
import { ReportFilters } from "../_components/ReportFilters";
import { ReportStatCard } from "../_components/ReportStatCard";
import {
  buildReportParams,
  useDateRangeFilters,
  useReportBuildings,
} from "../_components/useReportQuery";
import { formatMoney } from "../_components/types";

type Row = {
  id: string;
  title: string;
  category: string;
  building: string;
  amount: number;
  date: string;
};

type Response = {
  grandTotal: number;
  byBuilding: Array<{ buildingName: string; total: number }>;
  byCategory: Array<{ categoryName: string; total: number }>;
  byDate: Array<{ month: string; total: number }>;
  rows: Row[];
};

const columns: ColumnDef<Row>[] = [
  { accessorKey: "title", header: "Title" },
  { accessorKey: "category", header: "Category" },
  { accessorKey: "building", header: "Building" },
  {
    accessorKey: "amount",
    header: "Amount",
    cell: ({ row }) => formatMoney(row.original.amount),
  },
  {
    accessorKey: "date",
    header: "Date",
    cell: ({ row }) => new Date(row.original.date).toLocaleDateString(),
  },
];

export default function MaintenanceCostsReportPage() {
  const { data: buildings = [] } = useReportBuildings();
  const dates = useDateRangeFilters();
  const [draftBuildingId, setDraftBuildingId] = useState("_all");
  const [buildingId, setBuildingId] = useState("");

  const queryString = useMemo(
    () =>
      buildReportParams({
        dateFrom: dates.from,
        dateTo: dates.to,
        buildingId: buildingId || undefined,
      }),
    [dates.from, dates.to, buildingId],
  );

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["reports", "maintenance-costs", queryString],
    queryFn: async () => {
      const res = await apiFetch<Response>(
        `/api/v1/admin/reports/maintenance-costs${queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Failed");
      return res.data;
    },
  });

  const apply = () => {
    dates.apply();
    setBuildingId(draftBuildingId === "_all" ? "" : draftBuildingId);
    refetch();
  };

  return (
    <ReportLayout>
      <ReportHeader
        icon={Wrench}
        iconClass="bg-amber-100 text-amber-700"
        title="Maintenance Cost Analysis"
        subtitle="Analyze maintenance expenses by building, category, or date."
      />

      <ReportFilters
        dateFrom={dates.draftFrom}
        dateTo={dates.draftTo}
        onDateFromChange={dates.setDraftFrom}
        onDateToChange={dates.setDraftTo}
        buildingId={draftBuildingId}
        buildings={buildings}
        onBuildingChange={setDraftBuildingId}
        onApply={apply}
        isLoading={isFetching}
      />

      {isLoading ? (
        <p className="text-sm text-slate-500">Loading report…</p>
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <ReportStatCard
            label="Total Maintenance Costs"
            value={formatMoney(data.grandTotal)}
            icon={Wrench}
            iconClass="bg-amber-50 text-amber-600"
          />

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">By Building</h3>
              <ul className="space-y-2 text-sm">
                {data.byBuilding.map((b) => (
                  <li key={b.buildingName} className="flex justify-between">
                    <span className="text-slate-600">{b.buildingName}</span>
                    <span className="font-medium">{formatMoney(b.total)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">By Category</h3>
              <ul className="space-y-2 text-sm">
                {data.byCategory.map((c) => (
                  <li key={c.categoryName} className="flex justify-between">
                    <span className="text-slate-600">{c.categoryName}</span>
                    <span className="font-medium">{formatMoney(c.total)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">By Month</h3>
              <ul className="space-y-2 text-sm">
                {data.byDate.map((d) => (
                  <li key={d.month} className="flex justify-between">
                    <span className="text-slate-600">{d.month}</span>
                    <span className="font-medium">{formatMoney(d.total)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <DataTable columns={columns} data={data.rows} searchColumn="title" />
          </div>
        </>
      ) : null}
    </ReportLayout>
  );
}
