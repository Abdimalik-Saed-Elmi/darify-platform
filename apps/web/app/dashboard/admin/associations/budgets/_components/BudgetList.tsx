// Follows: app/dashboard/admin/financial/expense-categories/_components/List.tsx (catalogue row 5):
// a register with a create Dialog (Save and Cancel), loading, empty and error states. Created with POST;
// there is no edit and no delete (a budget is cancelled with a reason, never deleted).
"use client";

import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarRange, PlayCircle, PlusIcon } from "lucide-react";

import Link from "@/lib/portal-link";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { useAssociationUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { formatMoney } from "@/lib/money";
import { monthKey } from "@/lib/owner-invoices";
import { minorToMajor } from "@/lib/association-statements";
import { MonthPicker } from "@/app/dashboard/admin/financial/owner-invoices/_components/owner-invoice-form-ui";
import { AssociationPicker, ChooseAssociationEmpty, useAssociationParam } from "../../_levy/AssociationPicker";
import { LEVY_API, cents, levyKeys, useAssociation, useBudgets, useUserNames } from "../../_levy/levy-api";
import { getBudgetColumns } from "./BudgetColumns";

export function BudgetList() {
  const associationId = useAssociationParam();
  const id = associationId ?? "";
  const queryClient = useQueryClient();
  const association = useAssociation(id);
  const { data: budgets = [], isLoading, error } = useBudgets(id);
  const nameOf = useUserNames();

  const { readOnly } = useAssociationUse();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(monthKey());
  const [months, setMonths] = useState("1");
  const [total, setTotal] = useState("");
  const [memo, setMemo] = useState("");

  const openCreate = () => {
    setMonth(monthKey());
    setMonths("1");
    setTotal("");
    setMemo("");
    setOpen(true);
  };

  const columns = useMemo(() => getBudgetColumns(id, nameOf), [id, nameOf]);

  const save = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(LEVY_API.budgets(id), {
        method: "POST",
        body: JSON.stringify({
          periodStart: `${month}-01`,
          periodMonths: Number(months) || 1,
          totalMinor: cents(total),
          memo: memo.trim() || undefined,
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: "Budget created" });
      await queryClient.invalidateQueries({ queryKey: levyKeys.all });
      setOpen(false);
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  if (!associationId) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Budgets</h1>
        <AssociationPicker value={null} />
        <ChooseAssociationEmpty what="budgets" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Error loading budgets: {(error as Error).message}
      </div>
    );
  }

  const live = budgets.filter((b) => !b.cancellation);
  const assocName = association.data?.name ?? "";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link
            href={`/dashboard/admin/associations/${id}`}
            className="mb-2 inline-flex items-center gap-1.5 text-sm text-slate-500 transition-colors hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to association
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Budgets{assocName ? ` · ${assocName}` : ""}
          </h1>
          <div className="mt-3">
            <AssociationPicker value={associationId} />
          </div>
          <p className="mt-3 max-w-xl text-sm text-slate-500">
            What the owners are levied for a period. The levy run splits the budget over the units by
            participation quota, to the cent. A wrong budget is cancelled with a reason, never deleted.
          </p>
        </div>

        {!readOnly ? (
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" asChild className="h-auto py-2.5">
            <Link href={`/dashboard/admin/associations/levy-runs?association=${id}`}>
              <PlayCircle className="mr-2 h-4 w-4" />
              Run levies
            </Link>
          </Button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex shrink-0 items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-all hover:bg-slate-800 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
          >
            <PlusIcon className="mr-2 h-4 w-4" />
            Add Budget
          </button>
        </div>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-linear-to-r from-orange-50 to-amber-50 px-4 py-3">
          <p className="text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{live.length}</span> active budget
            {live.length === 1 ? "" : "s"} · <span className="font-semibold text-slate-900">{budgets.length}</span> total
          </p>
        </div>

        {isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : budgets.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-linear-to-br from-orange-100 to-amber-50 shadow-sm ring-1 ring-orange-200">
              <CalendarRange className="h-8 w-8 text-orange-500" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">No budgets yet</h2>
            <p className="mt-1.5 max-w-sm text-sm text-slate-500">
              {readOnly ? "No budget has been created yet." : "Create the budget for a period before running its levies."}
            </p>
            {!readOnly ? (
            <button
              type="button"
              onClick={openCreate}
              className="mt-5 inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              Add first budget
            </button>
            ) : null}
          </div>
        ) : (
          <DataTable columns={columns} data={budgets} variant="clean" />
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Budget</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                First month <span className="text-red-500">*</span>
              </Label>
              <MonthPicker value={month} onChange={setMonth} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-sm font-medium text-slate-700">
                  Months covered <span className="text-red-500">*</span>
                </Label>
                <Input
                  type="number"
                  min={1}
                  step={1}
                  value={months}
                  onChange={(e) => setMonths(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm font-medium text-slate-700">
                  Budget total <span className="text-red-500">*</span>
                </Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  value={total}
                  onChange={(e) => setTotal(e.target.value)}
                  placeholder="0.00"
                />
                {cents(total) > 0 && (
                  <p className="text-[11px] text-slate-400">{formatMoney(minorToMajor(cents(total)))}</p>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">Memo</Label>
              <Textarea
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="Internal notes…"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                className="bg-slate-900 hover:bg-slate-800"
                disabled={cents(total) <= 0 || save.isPending}
                onClick={() => save.mutate()}
              >
                Save
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
