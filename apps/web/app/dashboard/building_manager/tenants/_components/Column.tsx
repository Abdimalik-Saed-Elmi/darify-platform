"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { Eye } from "lucide-react";
import {
  tenantDisplayEmail,
  tenantDisplayName,
  tenantDisplayPhone,
} from "@/lib/tenant-display";
import {
  ActionIconBtn,
  EntityContextCell,
  StackedCell,
  StatusPill,
  stopRowClick,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  dataTableUpdatedAtColumn,
  fillColMeta,
  shrinkColMeta,
} from "@/components/ui/data-table-cells";
import {
  formatTenantDate,
  LEASE_STATUS_LABELS,
  type TenantLeaseStatus,
  type TenantRow,
} from "./types";
import { TenantListAvatar } from "@/app/dashboard/admin/tenants/_components/TenantListAvatar";
import { TenantPortalUserCell } from "./TenantPortalUserCell";

export const leaseStatusFilterFn: FilterFn<TenantRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) {
    return true;
  }
  return row.getValue(columnId) === filterValue[0];
};

export const filterOptions: Record<string, { label: string; value: string }[]> = {
  leaseStatus: (Object.keys(LEASE_STATUS_LABELS) as TenantLeaseStatus[]).map((s) => ({
    label: LEASE_STATUS_LABELS[s],
    value: s,
  })),
};

function tenantTableName(tenant: TenantRow): string {
  const name = tenantDisplayName(tenant);
  const title = tenant.title?.trim();
  if (title && !name.toLowerCase().startsWith(title.toLowerCase())) {
    return `${title} ${name}`;
  }
  return name;
}

function tenantUnitLabel(tenant: TenantRow): string | null {
  const active = tenant.leaseTenants?.find((lt) => lt.lease?.status === "ACTIVE");
  const lt = active ?? tenant.leaseTenants?.[0];
  if (!lt?.lease?.unit) return null;
  const u = lt.lease.unit;
  return `${u.building.name} · ${u.unitNumber}`;
}

function tenantLeaseStartDate(tenant: TenantRow): string | null {
  const active = tenant.leaseTenants?.find((lt) => lt.lease?.status === "ACTIVE");
  const lt = active ?? tenant.leaseTenants?.[0];
  if (!lt?.lease?.startDate) return null;
  return formatTenantDate(lt.lease.startDate);
}

function naText(value?: string | null) {
  if (!value || value === "—") {
    return <span className="text-sm text-slate-400">N/A</span>;
  }
  return value;
}

function leaseStatusBadge(status: TenantLeaseStatus) {
  const tone =
    status === "active"
      ? "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15"
      : status === "ended"
        ? "bg-rose-100 text-rose-700 ring-1 ring-rose-600/15"
        : "bg-amber-100 text-amber-800 ring-1 ring-amber-600/15";
  return <StatusPill label={LEASE_STATUS_LABELS[status]} tone={tone} />;
}

function TenantActions({ tenant }: { tenant: TenantRow }) {
  return (
    <div className="flex items-center justify-end gap-1.5" data-no-row-click>
      <ActionIconBtn
        href={`/dashboard/building_manager/tenants/${tenant.id}`}
        label="View tenant"
        icon={Eye}
        className="bg-sky-500 hover:bg-sky-600"
      />
    </div>
  );
}

export const columns: ColumnDef<TenantRow>[] = [
  dataTableSelectColumn<TenantRow>(),
  dataTableIndexColumn<TenantRow>(),
  {
    id: "name",
    accessorFn: (row) => tenantTableName(row),
    header: "Tenant",
    meta: fillColMeta,
    cell: ({ row }) => {
      const tenant = row.original;
      const fullName = tenantTableName(tenant);
      const unit = tenantUnitLabel(tenant);
      const leaseDate = tenantLeaseStartDate(tenant);
      const status = tenant.leaseStatus ?? "no_lease";
      const leaseLine =
        leaseDate && status !== "no_lease" ? `Lease · ${leaseDate}` : null;
      return (
        <div className="flex min-w-0 items-start gap-2.5">
          <TenantListAvatar
            tenantId={tenant.id}
            photoUrl={tenant.photoUrl}
            gender={tenant.gender}
            name={fullName}
            updatedAt={tenant.updatedAt}
          />
          <StackedCell
            primary={fullName}
            secondary={unit}
            tertiary={leaseLine}
          />
        </div>
      );
    },
  },
  {
    id: "contact",
    header: "Contact",
    meta: shrinkColMeta,
    cell: ({ row }) => {
      const phone = tenantDisplayPhone(row.original);
      const email = tenantDisplayEmail(row.original);
      const hasEmail = email && email !== "—";

      if (!phone && !hasEmail) {
        return naText(null);
      }

      return (
        <EntityContextCell
          title={phone || "No phone"}
          subtitle={hasEmail ? email : "No email"}
        />
      );
    },
  },
  {
    accessorKey: "leaseStatus",
    header: "Status",
    filterFn: leaseStatusFilterFn,
    cell: ({ row }) => {
      const status = row.original.leaseStatus ?? "no_lease";
      return leaseStatusBadge(status);
    },
    meta: shrinkColMeta,
  },
  {
    id: "portalUser",
    header: "User",
    cell: ({ row }) => (
      <div data-no-row-click onClick={stopRowClick} onKeyDown={stopRowClick}>
        <TenantPortalUserCell tenant={row.original} />
      </div>
    ),
    enableSorting: false,
    meta: {
      ...shrinkColMeta,
      disableRowClick: true,
    },
  },
  dataTableUpdatedAtColumn<TenantRow>(),
  dataTableActionsColumn<TenantRow>((tenant) => (
    <TenantActions tenant={tenant} />
  )),
];
