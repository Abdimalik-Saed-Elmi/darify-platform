"use client";

// Follows: app/dashboard/admin/tenants/_components/List.tsx:107-206 (catalogue row 3)
// Rows are built by grouping units[].owners[] of GET /associations/:id (catalogue row 3).
// Contact columns have no data (R9-8): the read returns names only, so the register has no Contact column.

import { useMemo } from "react";
import Link from "@/lib/portal-link";
import { ColumnDef } from "@tanstack/react-table";
import { ChevronLeft, Users } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import {
  dataTableIndexColumn,
  dataTableSelectColumn,
  fillColMeta,
  StackedCell,
  shrinkColMeta,
} from "@/components/ui/data-table-cells";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import { useAssociation } from "./association-api";
import { quotaPercent, type AssociationDetail, type OwnerRegisterRow } from "./types";

export function buildOwnerRows(association: AssociationDetail): OwnerRegisterRow[] {
  const byOwner = new Map<string, OwnerRegisterRow>();
  for (const u of association.units) {
    for (const o of u.owners) {
      const key = o.personId ?? o.ownershipId;
      const row = byOwner.get(key) ?? { id: key, name: o.name ?? "Unnamed owner", since: o.since, units: [] };
      if (new Date(o.since).getTime() < new Date(row.since).getTime()) row.since = o.since;
      row.units.push({
        unitId: u.unitId,
        unitNumber: u.unitNumber,
        quotaBasisPoints: u.quotaBasisPoints,
        ownerShare: o.ownerShare,
      });
      byOwner.set(key, row);
    }
  }
  return [...byOwner.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const columns: ColumnDef<OwnerRegisterRow>[] = [
  dataTableSelectColumn<OwnerRegisterRow>(),
  dataTableIndexColumn<OwnerRegisterRow>(),
  {
    id: "name",
    accessorFn: (row) => row.name,
    header: "Owner",
    meta: fillColMeta,
    cell: ({ row }) => {
      const o = row.original;
      return (
        <StackedCell
          primary={o.name}
          secondary={o.units.map((u) => `Unit ${u.unitNumber ?? "—"}`).join(", ")}
          tertiary={`Owner since ${formatOwnerInvoiceDate(o.since)}`}
        />
      );
    },
  },
  {
    id: "units",
    accessorFn: (row) => row.units.length,
    header: "Units",
    meta: shrinkColMeta,
    cell: ({ row }) => <span className="text-sm text-slate-700">{row.original.units.length}</span>,
  },
  {
    id: "quotas",
    header: "Participation quota",
    enableSorting: false,
    meta: shrinkColMeta,
    cell: ({ row }) => (
      <div className="space-y-0.5">
        {row.original.units.map((u) => (
          <div key={u.unitId} className="whitespace-nowrap text-sm tabular-nums text-slate-700">
            <span className="text-slate-500">Unit {u.unitNumber ?? "—"}</span>{" "}
            <span className="font-semibold text-slate-900">{quotaPercent(u.quotaBasisPoints)}</span>
            {u.ownerShare !== 10_000 ? (
              <span className="text-xs text-slate-500"> · owns {quotaPercent(u.ownerShare)} of the unit</span>
            ) : null}
          </div>
        ))}
      </div>
    ),
  },
];

export function OwnersList({ associationId }: { associationId: string }) {
  const { data: association, isLoading, error } = useAssociation(associationId);
  const owners = useMemo(() => (association ? buildOwnerRows(association) : []), [association]);

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Error loading owners: {(error as Error).message}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <nav className="mb-2 text-sm text-slate-500">
            <Link href="/dashboard/admin/associations" className="transition-colors hover:text-slate-900">
              Associations
            </Link>
            <span className="mx-2 text-slate-300">/</span>
            <Link
              href={`/dashboard/admin/associations/${associationId}`}
              className="transition-colors hover:text-slate-900"
            >
              {association?.name ?? "Association"}
            </Link>
            <span className="mx-2 text-slate-300">/</span>
            <span className="font-medium text-slate-900">Owners</span>
          </nav>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Owners</h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            The owners of {association?.name ?? "this association"} and the participation quota of each unit they own.
          </p>
        </div>

        <Link
          href={`/dashboard/admin/associations/${associationId}`}
          className="inline-flex shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
        >
          <ChevronLeft className="mr-2 h-4 w-4" />
          Back to association
        </Link>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : owners.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Users className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">No owners yet</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              None of this association&apos;s units has an owner on record.
            </p>
          </div>
        ) : (
          <DataTable columns={columns} data={owners} searchColumn="name" variant="clean" />
        )}
      </div>
    </div>
  );
}
