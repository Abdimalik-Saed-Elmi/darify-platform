"use client";

import { sortByUnit } from "@/lib/unit-order";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  FileText,
  Layers,
  PlusIcon,
} from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { StatCard } from "@/app/dashboard/admin/financial/_components/StatCard";
import { getBillColumns } from "./Column";
import { BillListToolbar } from "./BillListToolbar";
import {
  formatMoney,
  isUtilityBillUnpaid,
  type AssignedUtilityCompany,
  type UtilityBill,
  type UtilityBillStatusFilter,
  type UtilityType,
} from "../types";

type StatusFilter = UtilityBillStatusFilter;

const STATUS_TABS: { key: StatusFilter; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "UNPAID", label: "Unpaid" },
  { key: "PAID", label: "Paid" },
];

function parseStatusFilter(raw: string | null | undefined): StatusFilter {
  const value = raw?.toUpperCase();
  if (value === "PAID") return "PAID";
  if (value === "UNPAID" || value === "SENT" || value === "DRAFT") return "UNPAID";
  return "ALL";
}

function filterBillsBySearch(rows: UtilityBill[], search: string): UtilityBill[] {
  const q = search.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((row) => {
    const billNumber = row.billNumber?.toLowerCase() ?? "";
    const customerName = row.utilityCustomer?.customerName?.toLowerCase() ?? "";
    const unitNumber = row.unit?.unitNumber?.toLowerCase() ?? "";
    const buildingName = row.unit?.building?.name?.toLowerCase() ?? "";
    return (
      billNumber.includes(q) ||
      customerName.includes(q) ||
      unitNumber.includes(q) ||
      buildingName.includes(q)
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

export function BillList() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [statusTab, setStatusTab] = useState<StatusFilter>(() =>
    parseStatusFilter(searchParams.get("status")),
  );
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [billingMonth, setBillingMonth] = useState("_all");
  const [billingYear, setBillingYear] = useState(String(new Date().getFullYear()));
  const [utilityType, setUtilityType] = useState("_all");
  const [dueDateFrom, setDueDateFrom] = useState("");
  const [dueDateTo, setDueDateTo] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setStatusTab(parseStatusFilter(searchParams.get("status")));
  }, [searchParams]);

  const columns = useMemo(() => getBillColumns(), []);

  const { data: companies = [] } = useQuery({
    queryKey: ["utility-my-companies"],
    queryFn: async () => {
      const res = await apiFetch<AssignedUtilityCompany[]>(
        "/api/v1/utility/my-companies",
      );
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
    staleTime: 30_000,
  });

  const availableTypes = useMemo(() => {
    const set = new Set<UtilityType>();
    for (const c of companies) set.add(c.type);
    return [...set];
  }, [companies]);

  const { data: bills = [], isLoading, error } = useQuery({
    queryKey: ["utility-bills"],
    queryFn: async () => {
      const res = await apiFetch<UtilityBill[]>("/api/v1/utility/bills");
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to fetch bills");
      }
      // Newest billing month first; within a month, in unit order.
      const month = (b: UtilityBill) =>
        (b.billingPeriodStart ?? b.issueDate ?? "").slice(0, 7);
      return sortByUnit(
        res.data,
        (b) => b.unit?.building?.name,
        (b) => b.unit?.unitNumber ?? b.utilityCustomer?.houseNo,
      ).sort((a, b) => month(b).localeCompare(month(a)));
    },
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });

  const filteredRows = useMemo(() => {
    // User-facing bills are Paid / Unpaid only (include drafts as unpaid; exclude cancelled).
    let rows = bills.filter(
      (b) =>
        b.status === "DRAFT" || b.status === "SENT" || b.status === "PAID",
    );

    if (statusTab === "UNPAID") {
      rows = rows.filter((b) => isUtilityBillUnpaid(b.status));
    } else if (statusTab === "PAID") {
      rows = rows.filter((b) => b.status === "PAID");
    }

    if (utilityType !== "_all") {
      rows = rows.filter((b) => b.utilityCompany.type === utilityType);
    }

    if (billingMonth !== "_all") {
      const month = Number(billingMonth);
      const year = Number(billingYear);
      rows = rows.filter((b) => {
        const d = new Date(b.issueDate);
        return d.getFullYear() === year && d.getMonth() + 1 === month;
      });
    }

    if (dueDateFrom) {
      const from = new Date(dueDateFrom).getTime();
      rows = rows.filter((b) => b.dueDate && new Date(b.dueDate).getTime() >= from);
    }

    if (dueDateTo) {
      const to = new Date(dueDateTo).getTime();
      rows = rows.filter((b) => b.dueDate && new Date(b.dueDate).getTime() <= to);
    }

    return filterBillsBySearch(rows, debouncedSearch);
  }, [
    bills,
    statusTab,
    utilityType,
    billingMonth,
    billingYear,
    dueDateFrom,
    dueDateTo,
    debouncedSearch,
  ]);

  const stats = useMemo(() => {
    const active = bills.filter(
      (b) =>
        b.status === "DRAFT" || b.status === "SENT" || b.status === "PAID",
    );
    const total = active.length;
    const unpaid = active.filter((b) => isUtilityBillUnpaid(b.status)).length;
    const paid = active.filter((b) => b.status === "PAID").length;
    const outstanding = active
      .filter((b) => isUtilityBillUnpaid(b.status))
      .reduce((sum, b) => sum + Number(b.totalAmount || 0), 0);
    return { total, unpaid, paid, outstanding };
  }, [bills]);

  const handleTabChange = (next: string) => {
    const value = parseStatusFilter(next === "ALL" ? null : next);
    setStatusTab(value);
    router.replace(
      value === "ALL"
        ? "/dashboard/utility/bills"
        : `/dashboard/utility/bills?status=${value}`,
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
    setUtilityType("_all");
    setDueDateFrom("");
    setDueDateTo("");
  };

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center">
        <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-destructive/10">
          <AlertTriangle className="size-6 text-destructive" />
        </div>
        <h3 className="text-sm font-semibold">Error loading bills</h3>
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
          <h1 className="text-2xl font-semibold tracking-tight">Bills</h1>
          <p className="max-w-xl text-sm text-muted-foreground">
            Manage utility bills across water, electricity, and waste services.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/dashboard/utility/bills/new?mode=bulk">
              <Layers className="size-4" />
              Bulk bill
            </Link>
          </Button>
          <Button size="sm" asChild className="bg-teal-800 hover:bg-teal-900">
            <Link href="/dashboard/utility/bills/new">
              <PlusIcon className="size-4" />
              New bill
            </Link>
          </Button>
        </div>
      </div>

      {!isLoading && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Total bills"
            value={stats.total}
            icon={FileText}
            iconClass="bg-teal-50 [&_svg]:text-teal-700"
          />
          <StatCard
            label="Outstanding"
            value={formatMoney(stats.outstanding)}
            sub="Unpaid bills"
            icon={Clock3}
            iconClass="bg-amber-50 [&_svg]:text-amber-600"
          />
          <StatCard
            label="Unpaid"
            value={stats.unpaid}
            sub="Awaiting payment"
            icon={Clock3}
            iconClass="bg-sky-50 [&_svg]:text-sky-600"
          />
          <StatCard
            label="Paid"
            value={stats.paid}
            sub={
              stats.total > 0
                ? `${Math.round((stats.paid / stats.total) * 100)}% collected`
                : undefined
            }
            icon={CheckCircle2}
            iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
          />
        </div>
      )}

      <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
        <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <Tabs value={statusTab} onValueChange={handleTabChange}>
            <TabsList>
              {STATUS_TABS.map((tab) => (
                <TabsTrigger key={tab.key} value={tab.key} className="gap-1.5">
                  {tab.key === "ALL" && <FileText className="size-3.5" />}
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        <BillListToolbar
          searchInput={searchInput}
          onSearchInputChange={setSearchInput}
          billingMonth={billingMonth}
          billingYear={billingYear}
          onBillingMonthChange={setBillingMonth}
          onBillingYearChange={setBillingYear}
          utilityType={utilityType}
          onUtilityTypeChange={setUtilityType}
          availableTypes={availableTypes}
          dueDateFrom={dueDateFrom}
          dueDateTo={dueDateTo}
          onDueDateFromChange={setDueDateFrom}
          onDueDateToChange={setDueDateTo}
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
              {debouncedSearch && bills.length > 0
                ? "No matching bills"
                : statusTab === "ALL"
                  ? "No bills yet"
                  : statusTab === "UNPAID"
                    ? "No unpaid bills"
                    : "No paid bills"}
            </h2>
            <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
              {debouncedSearch && bills.length > 0
                ? "Try a different search term or clear filters."
                : billingMonth !== "_all" ||
                    utilityType !== "_all" ||
                    dueDateFrom ||
                    dueDateTo
                  ? "Try adjusting your filters to find bills."
                  : "Create a single bill or bulk bill multiple units at once."}
            </p>
            {statusTab === "ALL" && !debouncedSearch && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <Button size="sm" asChild className="bg-teal-800 hover:bg-teal-900">
                  <Link href="/dashboard/utility/bills/new">
                    <PlusIcon className="size-4" />
                    Create first bill
                  </Link>
                </Button>
              </div>
            )}
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={filteredRows}
            variant="clean"
            hideToolbar
            paginationResetKey={debouncedSearch}
            getRowHref={(row) => `/dashboard/utility/bills/${row.id}`}
          />
        )}
      </div>
    </div>
  );
}
