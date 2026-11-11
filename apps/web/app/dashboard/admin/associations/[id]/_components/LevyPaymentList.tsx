"use client";

// Follows: app/dashboard/admin/financial/payments/_components/List.tsx (catalogue row 11)
// The register of one association's levy payments: header, count cards, one white card with the table,
// the cancel-with-reason dialog. Cancelled payments are listed (the API's default) and filterable.

import Link from "@/lib/portal-link";
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Ban, PlusIcon, Receipt } from "lucide-react";

import { CancelWithReasonDialog } from "@/components/cancel-with-reason-dialog";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { useAssociationUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { StatCard } from "@/app/dashboard/admin/financial/_components/StatCard";
import { getLevyPaymentColumns, filterOptions } from "./LevyPaymentColumns";
import { levyHref, levyPaths, ownerNameMap, useAssociation, useLevyPayments, usePaymentMethodNames } from "./levy-api";
import { levyKeys, moneyMinor, type LevyPaymentRow } from "./levy-types";

export function LevyPaymentList({ associationId }: { associationId: string }) {
  const { readOnly } = useAssociationUse();
  const queryClient = useQueryClient();
  const [cancelTarget, setCancelTarget] = useState<LevyPaymentRow | null>(null);
  const association = useAssociation(associationId);
  const { data: rows = [], isLoading, error } = useLevyPayments(associationId);
  const { data: methods = [] } = usePaymentMethodNames();

  const owners = useMemo(() => ownerNameMap(association.data), [association.data]);
  const methodNames = useMemo(() => new Map(methods.map((m) => [m.id, m.name])), [methods]);

  const cancelMutation = useMutation({
    mutationFn: async ({ paymentId, reason }: { paymentId: string; reason: string }) => {
      const res = await apiFetch(`${levyPaths.payment(associationId, paymentId)}/correct`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async () => {
      setCancelTarget(null);
      adminToast({ title: "Payment cancelled" });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: levyKeys.payments(associationId) }),
        queryClient.invalidateQueries({ queryKey: levyKeys.levies(associationId) }),
        queryClient.invalidateQueries({ queryKey: ["levy-arrears", associationId] }),
      ]);
    },
    onError: (e) =>
      adminToast({ title: "Cancel failed", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  const columns = useMemo(
    () =>
      getLevyPaymentColumns({
        associationId,
        ownerName: (personId) => owners.get(personId) ?? null,
        methodName: (methodId) => (methodId ? methodNames.get(methodId) ?? null : null),
        onCancel: readOnly ? undefined : setCancelTarget,
      }),
    [associationId, owners, methodNames, readOnly],
  );

  const cancelledCount = rows.filter((r) => r.status === "CANCELLED").length;

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center">
        <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-destructive/10">
          <AlertTriangle className="size-6 text-destructive" />
        </div>
        <h3 className="text-sm font-semibold">Error loading payments</h3>
        <p className="mt-1 text-sm text-muted-foreground">{(error as Error).message}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/dashboard/admin/associations" className="transition-colors hover:text-slate-900">
          Associations
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <Link href={levyHref.association(associationId)} className="transition-colors hover:text-slate-900">
          {association.data?.name ?? "Association"}
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">Levy payments</span>
      </nav>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Payments</h1>
          <p className="max-w-xl text-sm text-muted-foreground">
            Recorded levy payments with receipt tracking{association.data ? ` for ${association.data.name}` : ""}.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={levyHref.arrears(associationId)}>Arrears</Link>
          </Button>
          {!readOnly ? (
            <Button size="sm" asChild>
              <Link href={levyHref.recordPayment(associationId)}>
                <PlusIcon />
                Record Payment
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      {!isLoading && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Payments" value={rows.length - cancelledCount} sub="Not cancelled" icon={Receipt} tone="default" />
          <StatCard
            label="Cancelled"
            value={cancelledCount}
            sub={cancelledCount > 0 ? "Stay on record, with their reason" : "None"}
            icon={Ban}
            tone="default"
          />
        </div>
      )}

      <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
        {isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <div className="mb-4 flex size-16 items-center justify-center rounded-xl bg-muted">
              <Receipt className="size-8 text-muted-foreground" />
            </div>
            <h2 className="text-base font-semibold">No payments found</h2>
            <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
              {readOnly ? "No payments have been recorded yet." : "Record your first payment to see its receipt here."}
            </p>
            {!readOnly ? (
              <Button size="sm" className="mt-5" asChild>
                <Link href={levyHref.recordPayment(associationId)}>
                  <PlusIcon />
                  Record first payment
                </Link>
              </Button>
            ) : null}
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={rows}
            searchColumn="receiptNumber"
            searchPlaceholder="Search receipt..."
            filterColumn="status"
            filterOptions={filterOptions}
            filterTitle="Status"
            variant="clean"
            getRowHref={(row) => levyHref.payment(associationId, row.id)}
          />
        )}
      </div>

      <CancelWithReasonDialog
        open={!!cancelTarget}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
        title={`Cancel payment ${cancelTarget?.receiptNumber ?? ""}?`}
        description={
          cancelTarget ? (
            <>
              <p>
                {moneyMinor(cancelTarget.amountMinor)}{" "}
                comes back out of{" "}
                the association&apos;s Cash & Bank Account and the levies it paid are reopened.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                The payment stays on record as Cancelled (find it under the Cancelled filter).
              </p>
            </>
          ) : null
        }
        confirmLabel="Cancel payment"
        pending={cancelMutation.isPending}
        onConfirm={(reason) => {
          if (cancelTarget) cancelMutation.mutate({ paymentId: cancelTarget.id, reason });
        }}
      />
    </div>
  );
}
