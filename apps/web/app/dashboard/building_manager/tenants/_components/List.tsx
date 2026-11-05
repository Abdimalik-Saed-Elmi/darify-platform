"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Users } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { tenantDisplayEmail, tenantDisplayName, tenantDisplayPhone } from "@/lib/tenant-display";

import { sortTenantsByUnit } from "@/app/dashboard/admin/tenants/_components/types";
import { columns, filterOptions } from "./Column";
import {
  deriveLeaseStatus,
  type TenantRow,
} from "./types";

async function exportTenantsToExcel(tenants: TenantRow[]) {
  const XLSX = await import("xlsx");
  const rows = tenants.map((t) => ({
    Title: t.title ?? "",
    "Full Name": tenantDisplayName(t),
    "Phone Number": tenantDisplayPhone(t) ?? t.contactPhone ?? "",
    Email: tenantDisplayEmail(t) === "—" ? "" : tenantDisplayEmail(t),
    Gender: t.gender ?? "",
    "ID Type": t.idType ?? "",
    "ID Number": t.passportNumber ?? t.nationalId ?? "",
    Nationality: t.nationality ?? "",
    "Date of Birth": t.dateOfBirth ? t.dateOfBirth.slice(0, 10) : "",
    Details: t.notes ?? "",
    "Reference 1 Name": t.emergencyContactName ?? "",
    "Reference 1 Phone": t.emergencyContactPhone ?? "",
    "Reference 2 Name": t.reference2Name ?? "",
    "Reference 2 Phone": t.reference2Phone ?? "",
    "Lease Status": deriveLeaseStatus(t),
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Tenants");
  XLSX.writeFile(wb, `tenants-export-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function TenantList() {
  const [exporting, setExporting] = useState(false);

  const { data: tenants = [], isLoading, error } = useQuery({
    queryKey: ["manager", "tenants"],
    queryFn: async () => {
      const params = new URLSearchParams({ page: "1", limit: "100" });
      const response = await apiFetch<TenantRow[]>(
        `/api/v1/manager/tenants?${params}`,
      );
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to fetch tenants");
      }
      const list = (response.data || []).map((t) => ({
        ...t,
        leaseStatus: deriveLeaseStatus(t),
      }));
      return sortTenantsByUnit(list);
    },
    staleTime: 30 * 1000,
    gcTime: 5 * 60 * 1000,
  });

  const handleExport = async () => {
    if (tenants.length === 0) {
      adminToast({
        title: "Nothing to export",
        description: "Add tenants before exporting.",
        variant: "destructive",
      });
      return;
    }
    setExporting(true);
    try {
      await exportTenantsToExcel(tenants);
      adminToast({
        title: "Export complete",
        description: `${tenants.length} tenant(s) exported to Excel.`,
      });
    } catch {
      adminToast({
        title: "Export failed",
        description: "Could not generate the Excel file.",
        variant: "destructive",
      });
    } finally {
      setExporting(false);
    }
  };

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Error loading tenants: {(error as Error).message}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Tenants
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Tenants with leases in your assigned buildings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="border-slate-200"
            disabled={exporting || isLoading}
            onClick={() => void handleExport()}
          >
            <Download className="mr-2 h-4 w-4" />
            {exporting ? "Exporting…" : "Export to Excel"}
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : tenants.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Users className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">No tenants yet</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Tenants with leases in your buildings will appear here.
            </p>
          </div>
        ) : (
          <DataTable
            columns={columns}
            dateFilter
            data={tenants}
            searchColumn="name"
            filterColumn="leaseStatus"
            filterOptions={filterOptions}
            filterTitle="Status"
            variant="clean"
            getRowHref={(row) => `/dashboard/building_manager/tenants/${row.id}`}
          />
        )}
      </div>
    </div>
  );
}
