"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ColumnDef } from "@tanstack/react-table";
import { FileText } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { DataTable } from "@/components/ui/data-table";
import { ReportLayout } from "../_components/ReportLayout";
import { ReportHeader } from "../_components/ReportHeader";
import { ReportFilters } from "../_components/ReportFilters";
import {
  buildReportParams,
  useDateRangeFilters,
  useReportTenants,
} from "../_components/useReportQuery";
import { formatMoney } from "../_components/types";

type Row = {
  date: string;
  description: string;
  reference: string;
  debit: number;
  credit: number;
  balance: number;
};

type Response = {
  tenant: { id: string; displayName: string };
  openingBalance: number;
  closingBalance: number;
  totalDebit: number;
  totalCredit: number;
  rows: Row[];
};

const columns: ColumnDef<Row>[] = [
  {
    accessorKey: "date",
    header: "Date",
    cell: ({ row }) => new Date(row.original.date).toLocaleDateString(),
  },
  { accessorKey: "description", header: "Description" },
  { accessorKey: "reference", header: "Reference" },
  {
    accessorKey: "debit",
    header: "Debit",
    cell: ({ row }) =>
      row.original.debit > 0 ? formatMoney(row.original.debit) : "—",
  },
  {
    accessorKey: "credit",
    header: "Credit",
    cell: ({ row }) =>
      row.original.credit > 0 ? formatMoney(row.original.credit) : "—",
  },
  {
    accessorKey: "balance",
    header: "Balance",
    cell: ({ row }) => formatMoney(row.original.balance),
  },
];

export default function TenantStatementReportPage() {
  const { data: tenants = [] } = useReportTenants();
  const dates = useDateRangeFilters();
  const [draftTenantId, setDraftTenantId] = useState("");
  const [tenantId, setTenantId] = useState("");

  const queryString = useMemo(
    () =>
      buildReportParams({
        tenantId: tenantId || undefined,
        dateFrom: dates.from,
        dateTo: dates.to,
      }),
    [tenantId, dates.from, dates.to],
  );

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["reports", "tenant-statement", queryString],
    enabled: !!tenantId,
    queryFn: async () => {
      const res = await apiFetch<Response>(
        `/api/v1/admin/reports/tenant-statement${queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Failed");
      return res.data;
    },
  });

  const apply = () => {
    dates.apply();
    setTenantId(draftTenantId);
    refetch();
  };

  return (
    <ReportLayout>
      <ReportHeader
        icon={FileText}
        iconClass="bg-indigo-100 text-indigo-700"
        title="Tenant Statement"
        subtitle="Generate detailed statements for individual tenants."
      />

      <ReportFilters
        dateFrom={dates.draftFrom}
        dateTo={dates.draftTo}
        onDateFromChange={dates.setDraftFrom}
        onDateToChange={dates.setDraftTo}
        tenantId={draftTenantId}
        tenants={tenants}
        onTenantChange={setDraftTenantId}
        onApply={apply}
        isLoading={isFetching}
      />

      {!tenantId ? (
        <p className="text-sm text-slate-500">Select a tenant and click Filter.</p>
      ) : isLoading ? (
        <p className="text-sm text-slate-500">Loading statement…</p>
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <div className="rounded-xl border border-slate-200 bg-slate-900 px-5 py-4 text-white shadow-sm">
            <p className="text-sm text-slate-300">Statement for</p>
            <p className="text-lg font-semibold">{data.tenant.displayName}</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-3 text-sm">
              <div>
                <p className="text-slate-400">Opening balance</p>
                <p className="font-semibold tabular-nums">
                  {formatMoney(data.openingBalance)}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Closing balance</p>
                <p className="font-semibold tabular-nums">
                  {formatMoney(data.closingBalance)}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Period totals</p>
                <p className="font-semibold tabular-nums">
                  Dr {formatMoney(data.totalDebit)} · Cr{" "}
                  {formatMoney(data.totalCredit)}
                </p>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <DataTable columns={columns} data={data.rows} searchColumn="description" />
          </div>
        </>
      ) : null}
    </ReportLayout>
  );
}
