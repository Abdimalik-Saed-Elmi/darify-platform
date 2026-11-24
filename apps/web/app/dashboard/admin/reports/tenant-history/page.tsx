"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ColumnDef } from "@tanstack/react-table";
import { UserRound, Wallet } from "lucide-react";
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
  useReportTenants,
} from "../_components/useReportQuery";
import { formatMoney } from "../_components/types";

type Response = {
  tenant: {
    id: string;
    displayName: string;
    contactEmail: string | null;
    contactPhone: string | null;
  };
  balance: number;
  totalInvoiced: number;
  totalPaid: number;
  leases: Array<{
    id: string;
    contractNumber: string | null;
    unit: string;
    building: string;
    startDate: string;
    endDate: string | null;
    rentAmount: number;
    status: string;
  }>;
  recentPayments: Array<{
    id: string;
    amount: number;
    paidAt: string;
    receiptNumber: string;
    paymentMethod: string;
    status: string;
  }>;
};

const leaseColumns: ColumnDef<Response["leases"][0]>[] = [
  { accessorKey: "building", header: "Building" },
  { accessorKey: "unit", header: "Unit" },
  {
    accessorKey: "rentAmount",
    header: "Rent",
    cell: ({ row }) => formatMoney(row.original.rentAmount),
  },
  { accessorKey: "status", header: "Status" },
  {
    accessorKey: "startDate",
    header: "Start",
    cell: ({ row }) => new Date(row.original.startDate).toLocaleDateString(),
  },
  {
    accessorKey: "endDate",
    header: "End",
    cell: ({ row }) =>
      row.original.endDate
        ? new Date(row.original.endDate).toLocaleDateString()
        : "—",
  },
];

const paymentColumns: ColumnDef<Response["recentPayments"][0]>[] = [
  {
    accessorKey: "paidAt",
    header: "Date",
    cell: ({ row }) => new Date(row.original.paidAt).toLocaleDateString(),
  },
  { accessorKey: "receiptNumber", header: "Receipt" },
  {
    accessorKey: "amount",
    header: "Amount",
    cell: ({ row }) => formatMoney(row.original.amount),
  },
  { accessorKey: "paymentMethod", header: "Method" },
  { accessorKey: "status", header: "Status" },
];

export default function TenantHistoryReportPage() {
  const { data: buildings = [] } = useReportBuildings();
  const { data: tenants = [] } = useReportTenants();
  const dates = useDateRangeFilters();
  const [draftTenantId, setDraftTenantId] = useState("");
  const [draftBuildingId, setDraftBuildingId] = useState("_all");
  const [tenantId, setTenantId] = useState("");
  const [buildingId, setBuildingId] = useState("");

  const queryString = useMemo(
    () =>
      buildReportParams({
        tenantId: tenantId || undefined,
        dateFrom: dates.from,
        dateTo: dates.to,
        buildingId: buildingId || undefined,
      }),
    [tenantId, dates.from, dates.to, buildingId],
  );

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["reports", "tenant-history", queryString],
    enabled: !!tenantId,
    queryFn: async () => {
      const res = await apiFetch<Response>(
        `/api/v1/admin/reports/tenant-history${queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Failed");
      return res.data;
    },
  });

  const apply = () => {
    dates.apply();
    setTenantId(draftTenantId);
    setBuildingId(draftBuildingId === "_all" ? "" : draftBuildingId);
    refetch();
  };

  return (
    <ReportLayout>
      <ReportHeader
        icon={UserRound}
        iconClass="bg-cyan-100 text-cyan-700"
        title="Tenant History"
        subtitle="View complete tenant payment and lease history."
      />

      <ReportFilters
        dateFrom={dates.draftFrom}
        dateTo={dates.draftTo}
        onDateFromChange={dates.setDraftFrom}
        onDateToChange={dates.setDraftTo}
        tenantId={draftTenantId}
        tenants={tenants}
        onTenantChange={setDraftTenantId}
        buildingId={draftBuildingId}
        buildings={buildings}
        onBuildingChange={setDraftBuildingId}
        onApply={apply}
        isLoading={isFetching}
      />

      {!tenantId ? (
        <p className="text-sm text-slate-500">Select a tenant and click Filter.</p>
      ) : isLoading ? (
        <p className="text-sm text-slate-500">Loading report…</p>
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold text-slate-900">
              {data.tenant.displayName}
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {[data.tenant.contactEmail, data.tenant.contactPhone]
                .filter(Boolean)
                .join(" · ") || "No contact on file"}
            </p>
          </div>

          <section className="grid gap-4 sm:grid-cols-3">
            <ReportStatCard
              label="Outstanding Balance"
              value={formatMoney(data.balance)}
              icon={Wallet}
              iconClass="bg-amber-50 text-amber-600"
            />
            <ReportStatCard
              label="Total Invoiced"
              value={formatMoney(data.totalInvoiced)}
              icon={UserRound}
              iconClass="bg-blue-50 text-blue-600"
            />
            <ReportStatCard
              label="Total Paid"
              value={formatMoney(data.totalPaid)}
              icon={UserRound}
              iconClass="bg-emerald-50 text-emerald-600"
            />
          </section>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Lease History</h3>
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <DataTable columns={leaseColumns} data={data.leases} />
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Recent Payments</h3>
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <DataTable columns={paymentColumns} data={data.recentPayments} />
            </div>
          </div>
        </>
      ) : null}
    </ReportLayout>
  );
}
