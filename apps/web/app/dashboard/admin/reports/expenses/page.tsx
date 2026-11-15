"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ColumnDef } from "@tanstack/react-table";
import { Receipt } from "lucide-react";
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
  useReportCategories,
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

export default function ExpensesReportPage() {
  const { data: buildings = [] } = useReportBuildings();
  const { data: categories = [] } = useReportCategories();
  // Owner, 15 November 2026: this report is where Total Expenses went, and that figure was All time.
  const dates = useDateRangeFilters(5, true);
  const [draftBuildingId, setDraftBuildingId] = useState("_all");
  const [draftCategoryId, setDraftCategoryId] = useState("_all");
  const [buildingId, setBuildingId] = useState("");
  const [categoryId, setCategoryId] = useState("");

  const queryString = useMemo(
    () =>
      buildReportParams({
        dateFrom: dates.from,
        dateTo: dates.to,
        buildingId: buildingId || undefined,
        categoryId: categoryId || undefined,
      }),
    [dates.from, dates.to, buildingId, categoryId],
  );

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["reports", "expenses", queryString],
    queryFn: async () => {
      const res = await apiFetch<Response>(
        `/api/v1/admin/reports/expenses${queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Failed");
      return res.data;
    },
  });

  const apply = () => {
    dates.apply();
    setBuildingId(draftBuildingId === "_all" ? "" : draftBuildingId);
    setCategoryId(draftCategoryId === "_all" ? "" : draftCategoryId);
    refetch();
  };

  return (
    <ReportLayout>
      <ReportHeader
        icon={Receipt}
        iconClass="bg-blue-100 text-blue-700"
        title="Expenses Report"
        subtitle="Detailed expense breakdown by category and date."
      />

      <ReportFilters
        dateFrom={dates.draftFrom}
        dateTo={dates.draftTo}
        onDateFromChange={dates.setDraftFrom}
        onDateToChange={dates.setDraftTo}
        buildingId={draftBuildingId}
        buildings={buildings}
        onBuildingChange={setDraftBuildingId}
        categoryId={draftCategoryId}
        categories={categories}
        onCategoryChange={setDraftCategoryId}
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
            label="Grand Total"
            value={formatMoney(data.grandTotal)}
            icon={Receipt}
            iconClass="bg-blue-50 text-blue-600"
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">
                By Category
              </h3>
              <ul className="space-y-2 text-sm">
                {data.byCategory.map((c) => (
                  <li key={c.categoryName} className="flex justify-between">
                    <span className="text-slate-600">{c.categoryName}</span>
                    <span className="font-medium tabular-nums">
                      {formatMoney(c.total)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">
                By Month
              </h3>
              <ul className="space-y-2 text-sm">
                {data.byDate.map((d) => (
                  <li key={d.month} className="flex justify-between">
                    <span className="text-slate-600">{d.month}</span>
                    <span className="font-medium tabular-nums">
                      {formatMoney(d.total)}
                    </span>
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
