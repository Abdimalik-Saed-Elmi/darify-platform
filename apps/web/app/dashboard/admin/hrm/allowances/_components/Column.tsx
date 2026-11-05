"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { Edit, Trash2 } from "lucide-react";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { ActionIconBtn, ACTIVE_STATUS_TONE, dataTableActionsColumn, dataTableIndexColumn, dataTableSelectColumn, INACTIVE_STATUS_TONE, StatusPill } from "@/components/ui/data-table-cells";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import type { AllowanceRow } from "../../_components/types";
import { formatMoney } from "@/lib/money";

const booleanFilterFn: FilterFn<AllowanceRow> = (row, columnId, filterValue) => {
  if (!filterValue?.length) return true;
  return (row.getValue(columnId) === true) === (filterValue[0] === "true");
};

export const filterOptions = { isActive: [{ label: "Active", value: "true" }, { label: "Inactive", value: "false" }] };

function RowActions({ row, onEdit }: { row: AllowanceRow; onEdit: (r: AllowanceRow) => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const del = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/hrm/allowances/${row.id}`, { method: "DELETE" });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => { adminToast({ title: "Deleted" }); await qc.invalidateQueries({ queryKey: ["hrm-allowances"] }); setOpen(false); },
  });
  return (
    <>
      <div className="flex justify-end gap-1.5">
        <ActionIconBtn label="Edit" icon={Edit} className="bg-emerald-500 hover:bg-emerald-600" onClick={() => onEdit(row)} />
        <ActionIconBtn label="Delete" icon={Trash2} className="bg-red-500 hover:bg-red-600" onClick={() => setOpen(true)} />
      </div>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete allowance?</AlertDialogTitle></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => del.mutate()} className="bg-red-600">Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function getAllowanceColumns(onEdit: (r: AllowanceRow) => void): ColumnDef<AllowanceRow>[] {
  return [
    dataTableSelectColumn<AllowanceRow>(),
    dataTableIndexColumn<AllowanceRow>(),
    { accessorKey: "name", header: "Name" },
    { accessorKey: "code", header: "Code" },
    { accessorKey: "amount", header: "Amount", cell: ({ row }) => formatMoney(row.original.amount) },
    { accessorKey: "isTaxable", header: "Taxable", cell: ({ row }) => (row.original.isTaxable ? "Yes" : "No") },
    { accessorKey: "isActive", header: "Status", filterFn: booleanFilterFn, cell: ({ row }) => <StatusPill label={row.original.isActive ? "Active" : "Inactive"} tone={row.original.isActive ? ACTIVE_STATUS_TONE : INACTIVE_STATUS_TONE} /> },
    dataTableActionsColumn<AllowanceRow>((row) => <RowActions row={row} onEdit={onEdit} />),
  ];
}
