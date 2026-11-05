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
import type { DesignationRow } from "../../_components/types";

export const booleanFilterFn: FilterFn<DesignationRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) return true;
  const boolValue = row.getValue(columnId) === true;
  const boolFilter = filterValue[0] === "true";
  return boolValue === boolFilter;
};

export const filterOptions = {
  isActive: [
    { label: "Active", value: "true" },
    { label: "Inactive", value: "false" },
  ],
};

function RowActions({ row, onEdit }: { row: DesignationRow; onEdit: (r: DesignationRow) => void }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const del = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/hrm/designations/${row.id}`, { method: "DELETE" });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: "Designation deleted" });
      await queryClient.invalidateQueries({ queryKey: ["hrm-designations"] });
      setOpen(false);
    },
    onError: (e: Error) => adminToast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <>
      <div className="flex justify-end gap-1.5">
        <ActionIconBtn label="Edit" icon={Edit} className="bg-violet-500 hover:bg-violet-600" onClick={() => onEdit(row)} />
        <ActionIconBtn label="Delete" icon={Trash2} className="bg-red-500 hover:bg-red-600" onClick={() => setOpen(true)} />
      </div>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete designation?</AlertDialogTitle></AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => del.mutate()} className="bg-red-600 hover:bg-red-700">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function getDesignationColumns(onEdit: (r: DesignationRow) => void): ColumnDef<DesignationRow>[] {
  return [
    dataTableSelectColumn<DesignationRow>(),
    dataTableIndexColumn<DesignationRow>(),
    { accessorKey: "name", header: "Name" },
    {
      accessorKey: "code",
      header: "Code",
      cell: ({ row }) => row.original.code || <NaCell />,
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
    dataTableActionsColumn<DesignationRow>((row) => <RowActions row={row} onEdit={onEdit} />),
  ];
}
