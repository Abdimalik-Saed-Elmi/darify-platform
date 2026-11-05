"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { Edit, Trash2 } from "lucide-react";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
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
import type { UtilityUserRow } from "../types";

export const loginFilterFn: FilterFn<UtilityUserRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) return true;
  const boolValue = row.getValue(columnId) === true;
  const boolFilter = filterValue[0] === "true";
  return boolValue === boolFilter;
};

export const filterOptions = {
  loginEnabled: [
    { label: "Login on", value: "true" },
    { label: "Login off", value: "false" },
  ],
};

function RowActions({
  row,
  companyId,
  onEdit,
}: {
  row: UtilityUserRow;
  companyId: string;
  onEdit: (user: UtilityUserRow) => void;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const del = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(
        `/api/v1/admin/utility-companies/${companyId}/users/${row.id}`,
        { method: "DELETE" },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: "User removed" });
      await queryClient.invalidateQueries({ queryKey: ["utility-company-users", companyId] });
      await queryClient.invalidateQueries({ queryKey: ["utility-companies"] });
      setOpen(false);
    },
    onError: (e: Error) =>
      adminToast({ title: "Remove failed", description: e.message, variant: "destructive" }),
  });

  return (
    <>
      <div className="flex justify-end gap-1.5">
        <ActionIconBtn
          label="Edit"
          icon={Edit}
          className="bg-indigo-500 hover:bg-indigo-600"
          onClick={() => onEdit(row)}
        />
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
          <p className="text-sm text-slate-600">They will no longer be able to sign in.</p>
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

export function getUtilityUserColumns(
  companyId: string,
  onEdit: (user: UtilityUserRow) => void,
): ColumnDef<UtilityUserRow>[] {
  return [
    dataTableSelectColumn<UtilityUserRow>(),
    dataTableIndexColumn<UtilityUserRow>(),
    { accessorKey: "name", header: "Name" },
    { accessorKey: "email", header: "Email" },
    {
      accessorKey: "phone",
      header: "Phone",
      cell: ({ row }) => row.original.phone || <NaCell />,
    },
    {
      accessorKey: "loginEnabled",
      header: "Login",
      filterFn: loginFilterFn,
      cell: ({ row }) => (
        <StatusPill
          label={row.original.loginEnabled ? "On" : "Off"}
          tone={row.original.loginEnabled ? ACTIVE_STATUS_TONE : INACTIVE_STATUS_TONE}
        />
      ),
    },
    {
      accessorKey: "lastLogin",
      header: "Last login",
      cell: ({ row }) => {
        const v = row.original.lastLogin;
        if (!v) return <NaCell />;
        return new Date(v).toLocaleDateString();
      },
    },
    dataTableActionsColumn<UtilityUserRow>((row) => (
      <RowActions row={row} companyId={companyId} onEdit={onEdit} />
    )),
  ];
}
