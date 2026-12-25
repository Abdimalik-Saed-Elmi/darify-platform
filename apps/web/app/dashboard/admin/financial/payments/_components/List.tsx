"use client";

import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  AlertTriangle,
  FileText,
  Layers,
  PlusIcon,
  Receipt,
  Shield,
  TrendingUp,
  Zap,
} from "lucide-react";

import { CancelWithReasonDialog } from "@/components/cancel-with-reason-dialog";
import { DataTable } from "@/components/ui/data-table";
import { COMPACT_TABLE_CLASS, STICKY_LAST_COLUMN_CLASS } from "@/components/ui/data-table-cells";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { invalidateFinancialPaymentCaches } from "@/lib/admin-query-invalidation";
import type { FinancialPaymentRow } from "../../_components/types";
import { formatMoney } from "../../_components/types";
import { StatCard } from "../../_components/StatCard";
import { summarizePaymentRows } from "../../_components/list-stats";
import { CHARGE_LABELS, UTILITY_CHARGE_TYPES } from "@/lib/charges";
import { getPaymentColumns } from "./Column";
import { PaymentListToolbar } from "./PaymentListToolbar";
import { CurrencyIcon } from "@/components/ui/currency-icon";

/** Backend max per request — used when loading all rows for client-side search. */
const FETCH_PAGE_SIZE = 100;

function filterPaymentsBySearch(
  rows: FinancialPaymentRow[],
  search: string,
): FinancialPaymentRow[] {
  const q = search.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((row) => {
    const receiptNumber = row.receiptNumber?.toLowerCase() ?? "";
    const tenantName = row.tenant?.displayName?.toLowerCase() ?? "";
    const unitNumber = row.unit?.unitNumber?.toLowerCase() ?? "";
    return (
      receiptNumber.includes(q) ||
      tenantName.includes(q) ||
      unitNumber.includes(q)
    );
  });
}

function startOfMonthIso(year: number, month: number) {
  return format(new Date(year, month - 1, 1), "yyyy-MM-dd");
}

function endOfMonthIso(year: number, month: number) {
  return format(new Date(year, month, 0), "yyyy-MM-dd");
}

export function PaymentList() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("_all");
  const [buildingId, setBuildingId] = useState("_all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<FinancialPaymentRow | null>(
    null,
  );

  const deleteMutation = useMutation({
    mutationFn: async ({ paymentId, reason }: { paymentId: string; reason: string }) => {
      const res = await apiFetch(
        `/api/v1/admin/financial/payments/${paymentId}/cancel`,
        { method: "POST", body: JSON.stringify({ reason }) },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async () => {
      const invoiceId = deleteTarget?.invoice?.id;
      const tenantId = deleteTarget?.tenant?.id;
      setDeleteTarget(null);
      adminToast({ title: "Payment cancelled" });
      await invalidateFinancialPaymentCaches(queryClient, {
        invoiceId,
        tenantId,
      });
    },
    onError: (e) =>
      adminToast({
        title: "Cancel failed",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  const columns = useMemo(() => getPaymentColumns(setDeleteTarget), []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const serverFilters = useMemo(
    () => ({
      status,
      buildingId,
      dateFrom,
      dateTo,
    }),
    [status, buildingId, dateFrom, dateTo],
  );

  const { data: buildings = [] } = useQuery({
    queryKey: ["branches"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string }>>(
        "/api/v1/admin/buildings",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    staleTime: 60_000,
  });

  const { data: allRows = [], isLoading, error } = useQuery({
    queryKey: ["financial-payments", serverFilters],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", "1");
      params.set("limit", String(FETCH_PAGE_SIZE));
      if (status !== "_all") params.set("status", status);
      if (buildingId !== "_all") params.set("buildingId", buildingId);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);

      const first = await apiFetch<FinancialPaymentRow[]>(
        `/api/v1/admin/financial/payments?${params}`,
      );
      if (!first.success) throw new Error(formatApiError(first.error));

      const rows = [...(first.data || [])];
      const totalPages = first.pagination?.totalPages ?? 1;

      if (totalPages > 1) {
        const extraPages = await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, index) => {
            const pageParams = new URLSearchParams(params);
            pageParams.set("page", String(index + 2));
            return apiFetch<FinancialPaymentRow[]>(
              `/api/v1/admin/financial/payments?${pageParams}`,
            );
          }),
        );
        for (const res of extraPages) {
          if (!res.success) throw new Error(formatApiError(res.error));
          rows.push(...(res.data || []));
        }
      }

      return rows;
    },
  });

  const filteredRows = useMemo(
    () => filterPaymentsBySearch(allRows, debouncedSearch),
    [allRows, debouncedSearch],
  );

  // Cancelled Payments are shown (under the Cancelled filter) but never counted.
  const stats = useMemo(
    () => summarizePaymentRows(filteredRows.filter((r) => !r.isCancelled)),
    [filteredRows],
  );

  const utilityTypes = UTILITY_CHARGE_TYPES.filter(
    (t) => stats.collectedByCharge[t] > 0,
  );
  const utilitiesCollected =
    Math.round(
      utilityTypes.reduce((s, t) => s + stats.collectedByCharge[t], 0) * 100,
    ) / 100;

  const applyPaidThisMonth = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    setDateFrom(startOfMonthIso(y, m));
    setDateTo(endOfMonthIso(y, m));
  };

  const clearAllFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setStatus("_all");
    setBuildingId("_all");
    setDateFrom("");
    setDateTo("");
  };

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center">
        <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-destructive/10">
          <AlertTriangle className="size-6 text-destructive" />
        </div>
        <h3 className="text-sm font-semibold">Error loading payments</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {(error as Error).message}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Payments</h1>
          <p className="max-w-xl text-sm text-muted-foreground">
            Recorded rent and invoice payments with receipt tracking.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/dashboard/admin/financial/payments/bulk-record">
              <Layers />
              Bulk Record Payment
            </Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/dashboard/admin/financial/invoices?status=UNPAID">
              <PlusIcon />
              Record Payment
            </Link>
          </Button>
        </div>
      </div>

      {!isLoading && (
        <div
          className={
            utilityTypes.length > 0
              ? "grid grid-cols-2 gap-3 lg:grid-cols-5"
              : "grid grid-cols-2 gap-3 lg:grid-cols-4"
          }
        >
          <StatCard
            label="Payments"
            value={stats.count}
            sub={
              stats.refundedCount > 0
                ? `${stats.refundedCount} refunded excluded`
                : "Matching filters"
            }
            icon={Receipt}
            tone="default"
          />
          <StatCard
            label="Total Collected"
            value={formatMoney(stats.totalCollected)}
            sub="Non-refunded"
            icon={CurrencyIcon}
            tone="collected"
          />
          <StatCard
            label="Rent Collected"
            value={formatMoney(stats.rentCollected)}
            sub="Allocated to rent"
            icon={TrendingUp}
            tone="rent"
          />
          <StatCard
            label="Security Deposit"
            value={formatMoney(stats.depositCollected)}
            sub="Allocated to deposit"
            icon={Shield}
            tone="deposit"
          />
          {utilityTypes.length > 0 && (
            <StatCard
              label="Services Collected"
              value={formatMoney(utilitiesCollected)}
              sub={utilityTypes
                .map(
                  (t) =>
                    `${CHARGE_LABELS[t]} ${formatMoney(stats.collectedByCharge[t])}`,
                )
                .join(" · ")}
              icon={Zap}
              tone="partial"
            />
          )}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
        <PaymentListToolbar
          searchInput={searchInput}
          onSearchInputChange={setSearchInput}
          status={status}
          onStatusChange={setStatus}
          buildingId={buildingId}
          onBuildingIdChange={setBuildingId}
          buildings={buildings}
          dateFrom={dateFrom}
          dateTo={dateTo}
          onDateFromChange={setDateFrom}
          onDateToChange={setDateTo}
          onApplyPaidThisMonth={applyPaidThisMonth}
          onClearAll={clearAllFilters}
        />

        {isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <div className="mb-4 flex size-16 items-center justify-center rounded-xl bg-muted">
              <Receipt className="size-8 text-muted-foreground" />
            </div>
            <h2 className="text-base font-semibold">
              {debouncedSearch && allRows.length > 0
                ? "No matching payments"
                : "No payments found"}
            </h2>
            <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
              {debouncedSearch && allRows.length > 0
                ? "Try a different search term or clear filters."
                : status !== "_all" ||
                    buildingId !== "_all" ||
                    dateFrom ||
                    dateTo
                  ? "Try adjusting your filters to find payments."
                  : "Record your first payment by selecting an unpaid invoice."}
            </p>
            {!(
              debouncedSearch ||
              status !== "_all" ||
              buildingId !== "_all" ||
              dateFrom ||
              dateTo
            ) && (
              <Button
                size="sm"
                className="mt-5"
                onClick={() =>
                  router.push(
                    "/dashboard/admin/financial/invoices?status=UNPAID",
                  )
                }
              >
                <FileText />
                Select an invoice to pay
              </Button>
            )}
          </div>
        ) : (
          <DataTable
            columns={columns}
            dateFilter
            // Owner, 15 November 2026: Created and Updated are cut on the money tables; the date range filter stays.
            dateColumns={false}
            data={filteredRows}
            hideToolbar
            variant="clean"
            tableClassName={`${COMPACT_TABLE_CLASS} ${STICKY_LAST_COLUMN_CLASS}`}
            paginationResetKey={debouncedSearch}
            getRowHref={(row) =>
              `/dashboard/admin/financial/payments/${row.id}`
            }
          />
        )}
      </div>

      <CancelWithReasonDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={`Cancel payment ${deleteTarget?.receiptNumber ?? ""}?`}
        description={
          deleteTarget ? (
            <>
              <p>
                {formatMoney(deleteTarget.amount)} comes back out of{" "}
                {deleteTarget.account?.name ?? "its Cash & Bank Account"}, the
                Owner Ledger share is taken back, and the invoice is reopened.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                The payment stays on record as Cancelled (find it under the
                Cancelled filter). WaafiPay payments are refunded instead.
              </p>
            </>
          ) : null
        }
        confirmLabel="Cancel payment"
        pending={deleteMutation.isPending}
        onConfirm={(reason) => {
          if (deleteTarget) deleteMutation.mutate({ paymentId: deleteTarget.id, reason });
        }}
      />
    </div>
  );
}
