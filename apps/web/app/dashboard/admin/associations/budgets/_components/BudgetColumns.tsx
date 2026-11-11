// Follows: app/dashboard/admin/financial/expense-categories/_components/Column.tsx (catalogue row 5).
// The cancel action is the shared CancelWithReasonDialog, used unchanged (catalogue row 5).
"use client";

import { useState } from "react";
import { ColumnDef } from "@tanstack/react-table";
import { Ban, CalendarRange, PlayCircle } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { formatMoney } from "@/lib/money";
import { formatOwnerInvoiceDate, formatOwnerInvoicePeriod } from "@/lib/owner-invoices";
import { minorToMajor } from "@/lib/association-statements";
import {
  ActionIconBtn,
  ACTIVE_STATUS_TONE,
  dataTableActionsColumn,
  dataTableIndexColumn,
  NaCell,
  numericColMeta,
  StatusPill,
} from "@/components/ui/data-table-cells";
import { useAssociationUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { CancelWithReasonDialog } from "@/components/cancel-with-reason-dialog";
import { LEVY_API, dayOf, levyKeys, monthOf, type AssocBudget } from "../../_levy/levy-api";

type NameOf = (id: string | null | undefined) => string;

function BudgetActions({ budget, associationId }: { budget: AssocBudget; associationId: string }) {
  const { readOnly } = useAssociationUse();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const cancel = useMutation({
    mutationFn: async (reason: string) => {
      const res = await apiFetch(LEVY_API.cancelBudget(associationId, budget.id), {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: () => {
      adminToast({ title: "Budget cancelled" });
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: levyKeys.all });
    },
    onError: (e) =>
      adminToast({
        title: "Cancel failed",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });
  if (budget.cancellation || readOnly) return null;
  return (
    <>
      <div className="flex items-center justify-end gap-1.5">
        <ActionIconBtn
          label="Run levies"
          icon={PlayCircle}
          href={`/dashboard/admin/associations/levy-runs?association=${associationId}&month=${monthOf(budget.periodStart)}`}
          className="bg-indigo-500 hover:bg-indigo-600"
        />
        <ActionIconBtn
          label="Cancel budget"
          icon={Ban}
          className="bg-red-500 hover:bg-red-600"
          onClick={() => setOpen(true)}
        />
      </div>
      <CancelWithReasonDialog
        open={open}
        onOpenChange={setOpen}
        title="Cancel this budget?"
        description={`The budget for ${formatOwnerInvoicePeriod(budget.periodStart, budget.periodEnd)} stays on record, marked Cancelled, and its months can be budgeted again. A budget that has been levied cannot be cancelled.`}
        confirmLabel="Cancel budget"
        pending={cancel.isPending}
        onConfirm={(reason) => cancel.mutate(reason)}
      />
    </>
  );
}

export function getBudgetColumns(associationId: string, nameOf: NameOf): ColumnDef<AssocBudget>[] {
  return [
    dataTableIndexColumn<AssocBudget>(),
    {
      accessorKey: "periodStart",
      header: "Period",
      cell: ({ row }) => {
        const b = row.original;
        return (
          <div className="flex min-w-[180px] items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-orange-50">
              <CalendarRange className="h-4 w-4 text-orange-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">
                {formatOwnerInvoicePeriod(b.periodStart, b.periodEnd)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {b.periodMonths} month{b.periodMonths === 1 ? "" : "s"}
              </p>
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "totalMinor",
      header: "Budget",
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-slate-900">
          {formatMoney(minorToMajor(row.original.totalMinor))}
        </span>
      ),
      meta: numericColMeta,
    },
    {
      accessorKey: "memo",
      header: "Memo",
      cell: ({ row }) =>
        row.original.memo ? (
          <span className="max-w-[240px] truncate text-sm text-slate-700">{row.original.memo}</span>
        ) : (
          <NaCell />
        ),
    },
    {
      id: "status",
      header: "Status",
      cell: ({ row }) => {
        const c = row.original.cancellation;
        if (!c) return <StatusPill label="Active" tone={ACTIVE_STATUS_TONE} />;
        return (
          <div className="max-w-[260px]">
            <StatusPill label="Cancelled" tone="bg-slate-100 text-slate-500 ring-1 ring-slate-400/15" />
            <p className="mt-0.5 text-[11px] text-slate-500">{c.reason}</p>
            <p className="text-[11px] text-slate-400">
              {nameOf(c.cancelledById)} · {formatOwnerInvoiceDate(dayOf(c.cancelledAt))}
            </p>
          </div>
        );
      },
    },
    {
      id: "createdBy",
      header: "Created by",
      cell: ({ row }) => (
        <div className="text-sm text-slate-700">
          <p>{nameOf(row.original.createdById)}</p>
          <p className="text-xs text-slate-400">{formatOwnerInvoiceDate(dayOf(row.original.createdAt))}</p>
        </div>
      ),
    },
    dataTableActionsColumn<AssocBudget>((budget) => (
      <BudgetActions budget={budget} associationId={associationId} />
    )),
  ];
}
