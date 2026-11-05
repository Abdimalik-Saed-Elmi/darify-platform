"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  Edit,
  Eye,
  Home,
  Power,
  User,
} from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";

import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  dataTableUpdatedAtColumn,
  DateRangeCell,
  fillColMeta,
  numericColMeta,
  shrinkColMeta,
} from "@/components/ui/data-table-cells";
import { adminToast } from "@/lib/admin-toast";
import { invalidateLeaseRelatedCaches } from "@/lib/admin-query-invalidation";
import { formatLeaseLabel } from "@/lib/lease-display";
import { tenantDisplayName } from "@/lib/tenant-display";
import { cn } from "@/lib/utils";

import { ArchiveLeaseDialog } from "./ArchiveLeaseDialog";
import type { LeaseListRow, LeaseStatus } from "./types";
import {
  calcLeaseDurationMonths,
  formatCurrency,
  LEASE_STATUS_LABELS,
  leaseStatusTone,
} from "./types";

function primaryTenantName(row: LeaseListRow): string {
  const primary = row.tenants.find((t) => t.role === "PRIMARY");
  const t = primary || row.tenants[0];
  return t ? tenantDisplayName(t.tenant) : "";
}

function leaseStatusBadge(status: LeaseStatus, archived?: boolean) {
  const tone = archived
    ? "bg-slate-200/90 text-slate-700 ring-1 ring-inset ring-slate-400/35"
    : leaseStatusTone(status);
  return (
    <span
      className={cn(
        "inline-flex min-w-[4.75rem] items-center justify-center rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-wide",
        tone,
      )}
    >
      {archived ? "Archived" : LEASE_STATUS_LABELS[status]}
    </span>
  );
}

function LeaseIdentityCell({ row }: { row: LeaseListRow }) {
  const name = primaryTenantName(row);
  const unitLabel = name
    ? `${row.unit.building.name} · ${row.unit.unitNumber}`
    : row.unit.building.name;

  return (
    <div className="min-w-0 w-full">
      <div className="flex min-w-0 items-center gap-1.5">
        <User
          className="h-3.5 w-3.5 shrink-0 text-teal-700/75"
          strokeWidth={2}
        />
        <div className="truncate text-sm font-medium leading-tight text-slate-900">
          {name || row.unit.unitNumber}
        </div>
      </div>
      <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
        <Home
          className="h-3.5 w-3.5 shrink-0 text-teal-600/60"
          strokeWidth={2}
        />
        <div className="truncate text-xs leading-tight text-slate-500">
          {unitLabel}
        </div>
      </div>
    </div>
  );
}

function LeaseRowActions({
  row,
  archived,
}: {
  row: LeaseListRow;
  archived?: boolean;
}) {
  const queryClient = useQueryClient();
  const [archiveOpen, setArchiveOpen] = useState(false);

  const unarchiveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/leases/${row.id}/unarchive`, {
        method: "PATCH",
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to unarchive");
      }
      return res;
    },
    onSuccess: async () => {
      adminToast({ title: "Lease restored", description: "Moved back to main list." });
      await invalidateLeaseRelatedCaches(queryClient);
    },
    onError: (e: Error) => {
      adminToast({ title: "Error", description: e.message, variant: "destructive" });
    },
  });

  const label = formatLeaseLabel({
    tenantName: primaryTenantName(row),
    unitNumber: row.unit.unitNumber,
  });

  if (archived) {
    return (
      <div className="flex items-center justify-end gap-1.5">
        <ActionIconBtn
          href={`/dashboard/admin/leases/${row.id}`}
          label="View lease"
          icon={Eye}
          className="bg-sky-500 hover:bg-sky-600"
        />
        <ActionIconBtn
          label="Unarchive lease"
          icon={ArchiveRestore}
          className="bg-teal-600 hover:bg-teal-700"
          onClick={() => unarchiveMutation.mutate()}
        />
      </div>
    );
  }

  const canArchive =
    row.status === "EXPIRED" || row.status === "TERMINATED";
  const canTerminate = row.status === "ACTIVE";

  return (
    <>
      <div className="flex items-center justify-end gap-1.5">
        <ActionIconBtn
          href={`/dashboard/admin/leases/${row.id}`}
          label="View lease"
          icon={Eye}
          className="bg-sky-500 hover:bg-sky-600"
        />
        <ActionIconBtn
          href={`/dashboard/admin/leases/${row.id}/edit`}
          label="Edit lease"
          icon={Edit}
          className="bg-orange-500 hover:bg-orange-600"
        />
        {canTerminate && (
          <ActionIconBtn
            href={`/dashboard/admin/leases/${row.id}/terminate`}
            label="Terminate lease"
            icon={Power}
            className="bg-rose-500 hover:bg-rose-600"
          />
        )}
        {canArchive && !row.isArchived && (
          <ActionIconBtn
            label="Archive lease"
            icon={Archive}
            className="bg-slate-600 hover:bg-slate-700"
            onClick={() => setArchiveOpen(true)}
          />
        )}
      </div>
      <ArchiveLeaseDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        leaseId={row.id}
        leaseLabel={label}
      />
    </>
  );
}

export function buildLeaseColumns(archived = false): ColumnDef<LeaseListRow>[] {
  return [
    dataTableSelectColumn<LeaseListRow>(),
    dataTableIndexColumn<LeaseListRow>(),
    {
      id: "tenant",
      accessorFn: (row) =>
        [primaryTenantName(row), row.unit.building.name, row.unit.unitNumber]
          .filter(Boolean)
          .join(" "),
      header: "Tenant & unit",
      meta: fillColMeta,
      cell: ({ row }) => <LeaseIdentityCell row={row.original} />,
    },
    {
      id: "term",
      accessorFn: (row) => row.startDate,
      header: "Term",
      meta: shrinkColMeta,
      cell: ({ row }) => (
        <DateRangeCell
          start={row.original.startDate}
          end={row.original.endDate}
          duration={calcLeaseDurationMonths(
            row.original.startDate,
            row.original.endDate,
          )}
        />
      ),
    },
    {
      id: "rent",
      header: "Rent",
      meta: numericColMeta,
      cell: ({ row }) => (
        <span className="block text-right text-sm font-medium tabular-nums tracking-tight text-slate-900">
          {formatCurrency(row.original.rentAmount)}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      meta: shrinkColMeta,
      cell: ({ row }) =>
        leaseStatusBadge(row.original.status, archived || row.original.isArchived),
    },
    dataTableUpdatedAtColumn<LeaseListRow>(),
    dataTableActionsColumn<LeaseListRow>((row) => (
      <LeaseRowActions row={row} archived={archived} />
    )),
  ];
}

export const columns = buildLeaseColumns(false);
