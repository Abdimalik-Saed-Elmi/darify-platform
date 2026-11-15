"use client";

import { sortByUnit } from "@/lib/unit-order";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Clock,
  FileText,
  Layers,
  PlusIcon,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { format } from "date-fns";

import { DataTable } from "@/components/ui/data-table";
import { COMPACT_TABLE_CLASS, STICKY_LAST_COLUMN_CLASS } from "@/components/ui/data-table-cells";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { StatCard } from "../../_components/StatCard";
import { ReminderDialog } from "../../_components/ReminderDialog";
import { HardDeleteConfirmDialog } from "@/components/hard-delete-confirm-dialog";
import { adminToast } from "@/lib/admin-toast";
import { invalidateFinancialInvoiceCaches } from "@/lib/admin-query-invalidation";
import type { InvoiceRow } from "../../_components/types";
import { summarizeInvoiceRows } from "../../_components/list-stats";
import { getInvoiceColumns } from "./Column";
import { InvoiceListToolbar } from "./InvoiceListToolbar";
import { InvoiceStatCards } from "./InvoiceStatCards";
import { PartialPaymentGuide } from "./PartialPaymentGuide";
import { CurrencyIcon } from "@/components/ui/currency-icon";

/** Backend max per request — used when loading all rows for client-side search. */
const FETCH_PAGE_SIZE = 100;

function filterInvoicesBySearch(rows: InvoiceRow[], search: string): InvoiceRow[] {
  const q = search.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((row) => {
    const invoiceNumber = row.invoiceNumber?.toLowerCase() ?? "";
    const tenantName = row.tenant?.displayName?.toLowerCase() ?? "";
    const unitNumber = row.unit?.unitNumber?.toLowerCase() ?? "";
    return (
      invoiceNumber.includes(q) ||
      tenantName.includes(q) ||
      unitNumber.includes(q)
    );
  });
}

function currentYearOptions() {
  const y = new Date().getFullYear();
  return [y - 1, y, y + 1].map((year) => ({
    value: String(year),
    label: String(year),
  }));
}

function startOfMonthIso(year: number, month: number) {
  return format(new Date(year, month - 1, 1), "yyyy-MM-dd");
}

function endOfMonthIso(year: number, month: number) {
  return format(new Date(year, month, 0), "yyyy-MM-dd");
}

export function InvoiceList() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [tab, setTab] = useState<"active" | "cancelled">("active");
  const [status, setStatus] = useState("_all");
  const [buildingId, setBuildingId] = useState("_all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [billingMonth, setBillingMonth] = useState("_all");
  const [billingYear, setBillingYear] = useState(String(new Date().getFullYear()));
  const [dueDateFrom, setDueDateFrom] = useState("");
  const [dueDateTo, setDueDateTo] = useState("");
  const [reminderInvoiceId, setReminderInvoiceId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<InvoiceRow | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const urlStatus = searchParams.get("status");
    const filterStatuses = [
      "UNPAID",
      "PENDING",
      "OVERDUE",
      "PARTIALLY_PAID",
      "PAID",
      "PAID_OR_PARTIAL",
    ] as const;
    if (
      urlStatus &&
      filterStatuses.includes(urlStatus as (typeof filterStatuses)[number])
    ) {
      // PENDING / OVERDUE deep-links fold into Unpaid filter
      setStatus(
        urlStatus === "PENDING" || urlStatus === "OVERDUE"
          ? "UNPAID"
          : urlStatus,
      );
    }
    const urlTab = searchParams.get("tab");
    if (urlTab === "cancelled") {
      setTab("cancelled");
      setStatus("_all");
    }
  }, [searchParams]);

  const serverFilters = useMemo(
    () => ({
      tab,
      status,
      buildingId,
      billingMonth,
      billingYear,
      dueDateFrom,
      dueDateTo,
    }),
    [tab, status, buildingId, billingMonth, billingYear, dueDateFrom, dueDateTo],
  );

  const deleteMutation = useMutation({
    mutationFn: async (invoiceId: string) => {
      const res = await apiFetch(`/api/v1/admin/financial/invoices/${invoiceId}`, {
        method: "DELETE",
      });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      setDeleteTarget(null);
      adminToast({ title: "Invoice permanently deleted" });
      await invalidateFinancialInvoiceCaches(queryClient);
    },
    onError: (e) =>
      adminToast({
        title: "Delete failed",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  const columns = useMemo(
    () => getInvoiceColumns(setReminderInvoiceId, setDeleteTarget),
    [],
  );

  const { data: buildings = [] } = useQuery({
    queryKey: ["branches"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string }>>(
        "/api/v1/admin/branches",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    staleTime: 60_000,
  });

  const { data: allRows = [], isLoading, error } = useQuery({
    queryKey: ["financial-invoices", serverFilters],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", "1");
      params.set("limit", String(FETCH_PAGE_SIZE));
      params.set("tab", tab);
      if (status !== "_all") params.set("status", status);
      if (buildingId !== "_all") params.set("buildingId", buildingId);
      if (billingMonth !== "_all") {
        params.set("month", billingMonth);
        params.set("year", billingYear);
      }
      if (dueDateFrom) params.set("dueDateFrom", dueDateFrom);
      if (dueDateTo) params.set("dueDateTo", dueDateTo);

      const first = await apiFetch<InvoiceRow[]>(
        `/api/v1/admin/financial/invoices?${params}`,
      );
      if (!first.success) throw new Error(formatApiError(first.error));

      const rows = [...(first.data || [])];
      const totalPages = first.pagination?.totalPages ?? 1;
      if (totalPages > 1) {
        const extraPages = await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, index) => {
            const pageParams = new URLSearchParams(params);
            pageParams.set("page", String(index + 2));
            return apiFetch<InvoiceRow[]>(
              `/api/v1/admin/financial/invoices?${pageParams}`,
            );
          }),
        );
        for (const res of extraPages) {
          if (!res.success) throw new Error(formatApiError(res.error));
          rows.push(...(res.data || []));
        }
      }
      // Newest billing month first; within a month, in unit order.
      const month = (r: InvoiceRow) => (r.periodStartDate ?? "").slice(0, 7);
      return sortByUnit(
        rows,
        (r) => r.unit?.building?.name,
        (r) => r.unit?.unitNumber,
      ).sort((a, b) => month(b).localeCompare(month(a)));
    },
  });

  const filteredRows = useMemo(
    () => filterInvoicesBySearch(allRows, debouncedSearch),
    [allRows, debouncedSearch],
  );

  const stats = useMemo(
    () => summarizeInvoiceRows(filteredRows),
    [filteredRows],
  );

  const handleTabChange = (nextTab: string) => {
    const value = nextTab === "cancelled" ? "cancelled" : "active";
    setTab(value);
    setStatus("_all");
    router.replace(
      value === "cancelled"
        ? "/dashboard/admin/financial/invoices?tab=cancelled"
        : "/dashboard/admin/financial/invoices",
    );
  };

  const applyDueThisMonth = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    setDueDateFrom(startOfMonthIso(y, m));
    setDueDateTo(endOfMonthIso(y, m));
  };

  const clearAllFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setBillingMonth("_all");
    setBillingYear(String(new Date().getFullYear()));
    setStatus("_all");
    setBuildingId("_all");
    setDueDateFrom("");
    setDueDateTo("");
  };

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center">
        <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-destructive/10">
          <AlertTriangle className="size-6 text-destructive" />
        </div>
        <h3 className="text-sm font-semibold">Error loading invoices</h3>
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
          <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
          <p className="max-w-xl text-sm text-muted-foreground">
            Manage unpaid, partially paid, and paid tenant invoices.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/dashboard/admin/financial/payments/bulk-record">
              <Layers />
              Bulk Record Payment
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/dashboard/admin/financial/invoices/auto-generate">
              <Sparkles />
              Auto-Generate Invoices
            </Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/dashboard/admin/financial/invoices/new">
              <PlusIcon />
              Create Invoice
            </Link>
          </Button>
        </div>
      </div>

      {!isLoading && (
        <div className="space-y-4">
          {/* Count stat row */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Total"
              value={stats.total}
              sub="Matching filters"
              icon={FileText}
              tone="default"
            />
            <StatCard
              label="Unpaid"
              value={stats.unpaid}
              sub={
                stats.overdue > 0
                  ? `${stats.overdue} overdue`
                  : "Pending + overdue"
              }
              icon={Clock}
              tone={stats.overdue > 0 ? "overdue" : "pending"}
            />
            <StatCard
              label="Partially paid"
              value={stats.partiallyPaid}
              icon={CurrencyIcon}
              tone="partial"
            />
            <StatCard
              label="Paid"
              value={stats.paid}
              icon={TrendingUp}
              tone="paid"
            />
          </div>

          {/* Rent / Deposit / Total breakdown cards */}
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700">
              Financial Breakdown
            </h2>
            <PartialPaymentGuide />
          </div>
          <InvoiceStatCards stats={stats} />
        </div>
      )}

      <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
        <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <Tabs value={tab} onValueChange={handleTabChange}>
            <TabsList>
              <TabsTrigger value="active" className="gap-1.5">
                <FileText className="size-3.5" />
                Active
              </TabsTrigger>
              <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <InvoiceListToolbar
          tab={tab}
          searchInput={searchInput}
          onSearchInputChange={(value) => {
            setSearchInput(value);
          }}
          billingMonth={billingMonth}
          billingYear={billingYear}
          onBillingMonthChange={(value) => {
            setBillingMonth(value);
          }}
          onBillingYearChange={(value) => {
            setBillingYear(value);
          }}
          status={status}
          onStatusChange={(value) => {
            setStatus(value);
          }}
          buildingId={buildingId}
          onBuildingIdChange={(value) => {
            setBuildingId(value);
          }}
          buildings={buildings}
          dueDateFrom={dueDateFrom}
          dueDateTo={dueDateTo}
          onDueDateFromChange={(value) => {
            setDueDateFrom(value);
          }}
          onDueDateToChange={(value) => {
            setDueDateTo(value);
          }}
          onApplyDueThisMonth={applyDueThisMonth}
          onClearAll={clearAllFilters}
          yearOptions={currentYearOptions()}
        />

        {isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <div className="mb-4 flex size-16 items-center justify-center rounded-xl bg-muted">
              <FileText className="size-8 text-muted-foreground" />
            </div>
            <h2 className="text-base font-semibold">
              {tab === "cancelled"
                ? "No cancelled invoices"
                : debouncedSearch && allRows.length > 0
                  ? "No matching invoices"
                  : "No invoices found"}
            </h2>
            <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
              {tab === "cancelled"
                ? "Cancelled invoices will appear here."
                : debouncedSearch && allRows.length > 0
                  ? "Try a different search term or clear filters."
                  : status !== "_all" ||
                      billingMonth !== "_all" ||
                      dueDateFrom ||
                      dueDateTo
                    ? "Try adjusting your filters to find invoices."
                    : "Create or auto-generate invoices for your tenants."}
            </p>
            {tab === "active" && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <Button size="sm" asChild>
                  <Link href="/dashboard/admin/financial/invoices/auto-generate">
                    <Sparkles />
                    Auto-Generate Invoices
                  </Link>
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <Link href="/dashboard/admin/financial/invoices/new">
                    <PlusIcon />
                    Create first invoice
                  </Link>
                </Button>
              </div>
            )}
          </div>
        ) : (
          <DataTable
            columns={columns}
            dateFilter
            // Owner, 15 November 2026: Created and Updated are cut on the money tables; the date range filter stays.
            dateColumns={false}
            data={filteredRows}
            variant="clean"
            tableClassName={`${COMPACT_TABLE_CLASS} ${STICKY_LAST_COLUMN_CLASS}`}
            hideToolbar
            paginationResetKey={debouncedSearch}
            getRowHref={(row) => `/dashboard/admin/financial/invoices/${row.id}`}
          />
        )}
      </div>

      <ReminderDialog
        invoiceId={reminderInvoiceId}
        open={!!reminderInvoiceId}
        onOpenChange={(open) => {
          if (!open) setReminderInvoiceId(null);
        }}
      />
      <HardDeleteConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Permanently delete invoice?"
        description={
          deleteTarget ? (
            <>
              <p>
                Invoice{" "}
                <span className="font-semibold text-slate-900">
                  {deleteTarget.invoiceNumber}
                </span>{" "}
                will be removed from the database. This cannot be undone.
              </p>
              <p className="text-xs text-slate-500">
                Linked payments are reversed (account &amp; owner balances).
                WaafiPay gateway payments must be refunded before delete.
              </p>
            </>
          ) : null
        }
        confirmText={deleteTarget?.invoiceNumber ?? "DELETE"}
        confirmLabel="Delete permanently"
        loading={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
