"use client";

import Link from "next/link";
import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { Edit, Eye, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateUtilityCompanyCaches } from "@/lib/admin-query-invalidation";
import {
  ActionIconBtn,
  ACTIVE_STATUS_TONE,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  INACTIVE_STATUS_TONE,
  NaCell,
  StatusPill,
} from "@/components/ui/data-table-cells";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { UTILITY_TYPE_BADGE, type UtilityCompanyRow } from "./types";

export const booleanFilterFn: FilterFn<UtilityCompanyRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) return true;
  const boolValue = row.getValue(columnId) === true;
  const boolFilter = filterValue[0] === "true";
  return boolValue === boolFilter;
};

export const typeFilterFn: FilterFn<UtilityCompanyRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) return true;
  return filterValue.includes(row.getValue(columnId) as string);
};

export const filterOptions = {
  isActive: [
    { label: "Active", value: "true" },
    { label: "Inactive", value: "false" },
  ],
  type: [
    { label: "Electricity", value: "ELECTRICITY" },
    { label: "Water", value: "WATER" },
    { label: "Waste", value: "WASTE" },
  ],
};

function RowActions({ row }: { row: UtilityCompanyRow }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const del = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/utility-companies/${row.id}`, { method: "DELETE" });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: "Service provider removed" });
      await invalidateUtilityCompanyCaches(queryClient, { companyId: row.id });
      setOpen(false);
    },
    onError: (e: Error) =>
      adminToast({ title: "Remove failed", description: e.message, variant: "destructive" }),
  });

  return (
    <>
      <div className="flex justify-end gap-1.5">
        <Link href={`/dashboard/admin/utilities/${row.id}`}>
          <ActionIconBtn
            label="View company"
            icon={Eye}
            className="bg-sky-500 hover:bg-sky-600"
            onClick={() => undefined}
          />
        </Link>
        <Link href={`/dashboard/admin/utilities/${row.id}/users`}>
          <ActionIconBtn
            label="Manage users"
            icon={Users}
            className="bg-violet-500 hover:bg-violet-600"
            onClick={() => undefined}
          />
        </Link>
        <Link href={`/dashboard/admin/utilities/${row.id}/edit`}>
          <ActionIconBtn
            label="Edit"
            icon={Edit}
            className="bg-indigo-500 hover:bg-indigo-600"
            onClick={() => undefined}
          />
        </Link>
        <ActionIconBtn
          label="Delete"
          icon={Trash2}
          className="bg-red-500 hover:bg-red-600"
          onClick={() => setOpen(true)}
        />
      </div>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {row.name}?</AlertDialogTitle>
          </AlertDialogHeader>
          <p className="text-sm text-slate-600">
            Associated service provider users will also be removed.
          </p>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => del.mutate()}
              className="bg-red-600 hover:bg-red-700"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function getUtilityCompanyColumns(): ColumnDef<UtilityCompanyRow>[] {
  return [
    dataTableSelectColumn<UtilityCompanyRow>(),
    dataTableIndexColumn<UtilityCompanyRow>(),
    { accessorKey: "name", header: "Company", cell: ({ row }) => {
        const c = row.original;
        const badge = UTILITY_TYPE_BADGE[c.type];
        return (
          <div className="min-w-[180px]">
            <Link
              href={`/dashboard/admin/utilities/${c.id}`}
              className="text-sm font-semibold text-slate-900 hover:text-sky-700 hover:underline"
            >
              {c.name}
            </Link>
            <p className="mt-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500">
              {badge.label}
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: "type",
      header: "Type",
      filterFn: typeFilterFn,
      cell: ({ row }) => {
        const badge = UTILITY_TYPE_BADGE[row.original.type];
        return (
          <StatusPill label={badge.label} tone={badge.tone} />
        );
      },
    },
    {
      accessorKey: "contactPerson",
      header: "Contact",
      cell: ({ row }) => row.original.contactPerson || <NaCell />,
    },
    {
      accessorKey: "email",
      header: "Email",
      cell: ({ row }) => row.original.email || <NaCell />,
    },
    {
      accessorKey: "phone",
      header: "Phone",
      cell: ({ row }) => row.original.phone || <NaCell />,
    },
    {
      id: "users",
      header: "Users",
      cell: ({ row }) => row.original._count?.users ?? 0,
    },
    {
      accessorKey: "isActive",
      header: "Status",
      filterFn: booleanFilterFn,
      cell: ({ row }) => (
        <StatusPill
          label={row.original.isActive ? "Active" : "Inactive"}
          tone={row.original.isActive ? ACTIVE_STATUS_TONE : INACTIVE_STATUS_TONE}
        />
      ),
    },
    dataTableActionsColumn<UtilityCompanyRow>((row) => <RowActions row={row} />),
  ];
}
