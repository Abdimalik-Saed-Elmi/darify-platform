"use client";

import Link from "@/lib/portal-link";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Calendar,
  PlusIcon,
  Receipt,
  Tags,
} from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { COMPACT_TABLE_CLASS, STICKY_LAST_COLUMN_CLASS } from "@/components/ui/data-table-cells";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { StatCard } from "../../_components/StatCard";
import type { ExpenseRow } from "../../_components/types";
import { formatMoney } from "../../_components/types";
import { columns } from "./Column";
import { CurrencyIcon } from "@/components/ui/currency-icon";

const PAGE_SIZE = 100;

export function ExpenseList() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [buildingId, setBuildingId] = useState("_all");
  const [categoryId, setCategoryId] = useState("_all");
  /** "active" (default) or "CANCELLED" — cancelled Expenses stay on record, listed apart. */
  const [show, setShow] = useState<"active" | "CANCELLED">("active");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const filters = useMemo(
    () => ({ debouncedSearch, buildingId, categoryId, page, show }),
    [debouncedSearch, buildingId, categoryId, page, show],
  );

  const { data: buildings = [] } = useQuery({
    queryKey: ["branches", "expense-filter"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string }>>(
        "/api/v1/admin/buildings",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    staleTime: 60_000,
  });

  const { data: categories = [] } = useQuery({
    queryKey: ["expense-categories", "active"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string }>>(
        "/api/v1/admin/expenses/categories",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    staleTime: 60_000,
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ["financial-expenses", filters],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("skip", String((page - 1) * PAGE_SIZE));
      params.set("take", String(PAGE_SIZE));
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (buildingId !== "_all") params.set("branchId", buildingId);
      if (categoryId !== "_all") params.set("categoryId", categoryId);
      if (show === "CANCELLED") params.set("status", "CANCELLED");
      const res = await apiFetch<{
        expenses: ExpenseRow[];
        total: number;
        pages: number;
      }>(`/api/v1/admin/expenses?${params}`);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
  });

  const rows = data?.expenses ?? [];
  const totalPages = data?.pages ?? 1;
  const totalCount = data?.total ?? 0;

  const stats = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const counted = rows.filter((e) => !e.cancelledAt);
    const filteredAmount = counted.reduce((sum, e) => sum + e.amount, 0);
    const thisMonthRows = counted.filter(
      (e) => new Date(e.createdAt) >= monthStart,
    );
    const thisMonthAmount = thisMonthRows.reduce((sum, e) => sum + e.amount, 0);
    return {
      filteredAmount,
      thisMonthCount: thisMonthRows.length,
      thisMonthAmount,
    };
  }, [rows]);

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50 px-6 py-12 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
          <AlertTriangle className="h-6 w-6 text-red-500" />
        </div>
        <h3 className="text-sm font-semibold text-red-900">
          Error loading expenses
        </h3>
        <p className="mt-1 text-sm text-red-700">
          {(error as Error).message}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Expenses
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Record operating costs with category, account, and building
            allocation.
          </p>
        </div>

        <Link
          href="/dashboard/admin/financial/expenses/new"
          className="inline-flex shrink-0 items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-all hover:bg-slate-800 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <PlusIcon className="mr-2 h-4 w-4" />
          Add Expense
        </Link>
      </div>

      {!isLoading && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Total Expenses"
            value={totalCount}
            icon={Receipt}
            iconClass="bg-slate-100 [&_svg]:text-slate-600"
          />
          <StatCard
            label="Filtered Amount"
            value={formatMoney(stats.filteredAmount)}
            icon={CurrencyIcon}
            iconClass="bg-orange-50 [&_svg]:text-orange-600"
          />
          <StatCard
            label="This Month"
            value={formatMoney(stats.thisMonthAmount)}
            sub={`${stats.thisMonthCount} in current result set`}
            icon={Calendar}
            iconClass="bg-amber-50 [&_svg]:text-amber-600"
          />
          <StatCard
            label="Categories"
            value={categories.length}
            icon={Tags}
            iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
          />
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-linear-to-r from-slate-50 to-white p-4">
          <div className="grid gap-4 md:grid-cols-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Search
              </Label>
              <Input
                placeholder="Title or description…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="bg-white"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Building
              </Label>
              <SearchableSelect
                value={buildingId}
                onValueChange={(v) => {
                  setBuildingId(v);
                  setPage(1);
                }}
                placeholder="All buildings"
                searchPlaceholder="Search buildings…"
                emptyText="No buildings found."
                className="bg-white"
                options={[
                  { value: "_all", label: "All buildings" },
                  ...buildings.map((b) => ({
                    value: b.id,
                    label: b.name,
                  })),
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Category
              </Label>
              <SearchableSelect
                value={categoryId}
                onValueChange={(v) => {
                  setCategoryId(v);
                  setPage(1);
                }}
                placeholder="All categories"
                searchPlaceholder="Search categories…"
                emptyText="No categories found."
                className="bg-white"
                options={[
                  { value: "_all", label: "All categories" },
                  ...categories.map((c) => ({
                    value: c.id,
                    label: c.name,
                  })),
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Show
              </Label>
              <Select
                value={show}
                onValueChange={(v) => {
                  setShow(v as "active" | "CANCELLED");
                  setPage(1);
                }}
              >
                <SelectTrigger className="bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Expenses</SelectItem>
                  <SelectItem value="CANCELLED">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-linear-to-br from-slate-100 to-slate-50 shadow-sm ring-1 ring-slate-200">
              <Receipt className="h-8 w-8 text-slate-400" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              No expenses found
            </h2>
            <p className="mt-1.5 max-w-sm text-sm text-slate-500">
              {debouncedSearch || buildingId !== "_all" || categoryId !== "_all"
                ? "Try adjusting your filters to find expenses."
                : "Create categories first, then log your first operating expense."}
            </p>
            <Link
              href="/dashboard/admin/financial/expenses/new"
              className="mt-5 inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              Add first expense
            </Link>
          </div>
        ) : (
          <>
            <DataTable
              columns={columns}
              dateFilter
              // Owner, 15 November 2026: Created and Updated are cut on the money tables; the date range filter stays.
              dateColumns={false}
              data={rows}
              variant="clean"
              tableClassName={`${COMPACT_TABLE_CLASS} ${STICKY_LAST_COLUMN_CLASS}`}
              hideToolbar
              hidePagination
              externalPagination={{ pageIndex: page - 1, pageSize: PAGE_SIZE }}
            />
            {totalPages > 1 && (
              <div className="border-t border-slate-100 px-3 py-2">
                <DataTablePaginationControls
                  pageIndex={page - 1}
                  pageSize={PAGE_SIZE}
                  pageCount={totalPages}
                  totalRows={totalCount}
                  onPageChange={(next) => setPage(next + 1)}
                  showPageSize={false}
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
