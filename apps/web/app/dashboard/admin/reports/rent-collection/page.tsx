"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Clock,
  FileSpreadsheet,
  FileText,
  TrendingUp,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { sortByUnit } from "@/lib/unit-order";
import { adminToast } from "@/lib/admin-toast";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { COMPACT_TABLE_CLASS, STICKY_LAST_COLUMN_CLASS } from "@/components/ui/data-table-cells";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { StatCard } from "@/app/dashboard/admin/financial/_components/StatCard";
import { formatMoney } from "../_components/types";
import {
  CHARGE_LABELS,
  UTILITY_CHARGE_TYPES,
  toChargeAmounts,
  type ChargeType,
} from "@/lib/charges";
import { useReportBuildings } from "../_components/useReportQuery";
import {
  RentCollectionFilters,
  RentCollectionHeroStats,
} from "./_components/RentCollectionFilters";
import {
  getRentCollectionColumns,
  rowUtilitiesTotal,
} from "./_components/RentCollectionColumns";
import { RentCollectionToolbar } from "./_components/RentCollectionToolbar";
import {
  buildRentCollectionQuery,
  defaultRentCollectionFilters,
  periodLabelFromFilters,
  type RentCollectionFilterState,
} from "./_components/types";
import { exportRentCollectionToExcel } from "./_components/exportRentCollectionExcel";
import type { RentCollectionRow } from "./_components/RentCollectionColumns";
import { CurrencyIcon } from "@/components/ui/currency-icon";

type Response = {
  kpis: {
    totalRent: number;
    totalSecurityDeposit: number;
    /** Collected per charge type (rent means rent only), when the server sends it. */
    collectedByCharge?: Partial<Record<ChargeType, number>> | null;
    totalPaid: number;
    totalUnpaid: number;
    totalOverdue: number;
    counts: {
      total: number;
      unpaid: number;
      partiallyPaid: number;
      paid: number;
      overdue: number;
    };
  };
  rows: RentCollectionRow[];
};

function filterRowsBySearch<
  T extends {
    tenant: string;
    invoiceNumber: string | null;
    unitNumber: string;
    apartment: string;
  },
>(rows: T[], search: string): T[] {
  const q = search.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((row) => {
    return (
      row.tenant.toLowerCase().includes(q) ||
      (row.invoiceNumber?.toLowerCase().includes(q) ?? false) ||
      row.unitNumber.toLowerCase().includes(q) ||
      row.apartment.toLowerCase().includes(q)
    );
  });
}

export default function RentCollectionReportPage() {
  const { data: buildings = [], isLoading: buildingsLoading } =
    useReportBuildings();
  const [draftFilters, setDraftFilters] = useState(defaultRentCollectionFilters);
  const [appliedFilters, setAppliedFilters] = useState(
    defaultRentCollectionFilters,
  );
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const queryString = useMemo(
    () => buildRentCollectionQuery(appliedFilters),
    [appliedFilters],
  );

  const periodLabel = useMemo(
    () => periodLabelFromFilters(appliedFilters),
    [appliedFilters],
  );

  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ["reports", "rent-collection", queryString],
    queryFn: async () => {
      const res = await apiFetch<Response>(
        `/api/v1/admin/reports/rent-collection${queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Failed");
      return res.data;
    },
  });

  const showUtilities = useMemo(
    () => (data?.rows ?? []).some((r) => rowUtilitiesTotal(r) > 0),
    [data?.rows],
  );
  const columns = useMemo(
    () => getRentCollectionColumns({ showUtilities }),
    [showUtilities],
  );
  const utilitiesCollected = useMemo(() => {
    const c = toChargeAmounts(data?.kpis.collectedByCharge);
    if (!c) return null;
    const types = UTILITY_CHARGE_TYPES.filter((t) => c[t] > 0);
    if (types.length === 0) return null;
    const total = types.reduce((s, t) => s + c[t], 0);
    return {
      total: formatMoney(Math.round(total * 100) / 100),
      breakdown: types
        .map((t) => `${CHARGE_LABELS[t]} ${formatMoney(c[t])}`)
        .join(" · "),
    };
  }, [data?.kpis.collectedByCharge]);

  const filteredRows = useMemo(() => {
    if (!data?.rows) return [];
    // Newest billing month first; within a month, in unit order.
    const sorted = sortByUnit(
      data.rows,
      (r) => r.buildingName,
      (r) => r.unitNumber,
    ).sort((a, b) => (b.month ?? "").localeCompare(a.month ?? ""));
    return filterRowsBySearch(sorted, debouncedSearch);
  }, [data?.rows, debouncedSearch]);

  const applyFilters = () => {
    setAppliedFilters((prev) => ({
      ...draftFilters,
      status: prev.status,
    }));
  };

  const resetFilters = () => {
    const defaults = defaultRentCollectionFilters();
    setDraftFilters(defaults);
    setAppliedFilters(defaults);
    setSearchInput("");
  };

  const handleStatusChange = (status: string) => {
    setAppliedFilters((prev) => ({ ...prev, status }));
    setDraftFilters((prev) => ({ ...prev, status }));
  };

  const handleExport = async () => {
    if (!data || filteredRows.length === 0) {
      adminToast({
        title: "Nothing to export",
        description: "Adjust filters or load data first.",
        variant: "destructive",
      });
      return;
    }

    setExporting(true);
    try {
      await exportRentCollectionToExcel({
        rows: filteredRows,
        kpis: data.kpis,
        periodLabel,
      });
      adminToast({
        title: "Export complete",
        description: `${filteredRows.length} row(s) exported to Excel.`,
      });
    } catch (e) {
      adminToast({
        title: "Export failed",
        description: e instanceof Error ? e.message : "Could not export file.",
        variant: "destructive",
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1400px] space-y-4 pb-8 sm:space-y-5">
      <section className="rounded-2xl border border-slate-200/80 bg-white px-4 py-4 shadow-sm sm:rounded-xl sm:px-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-bold text-slate-900 sm:text-xl">
              Rent Collection
            </h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Collected rent & deposit by billing period — paid vs unpaid
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <p className="text-xs font-medium text-slate-400">
              Showing:{" "}
              <span className="text-slate-600">{periodLabel}</span>
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-2"
              disabled={exporting || isLoading || !data || filteredRows.length === 0}
              onClick={() => void handleExport()}
            >
              <FileSpreadsheet className="size-4" />
              {exporting ? "Exporting…" : "Export Excel"}
            </Button>
          </div>
        </div>
      </section>

      <RentCollectionFilters
        draft={draftFilters}
        onDraftChange={(patch) =>
          setDraftFilters((prev) => ({ ...prev, ...patch }))
        }
        buildings={buildings}
        buildingsLoading={buildingsLoading}
        onApply={applyFilters}
        onReset={resetFilters}
        isLoading={isFetching}
      />

      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-xl bg-slate-100"
            />
          ))}
        </div>
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <RentCollectionHeroStats
            totalRent={formatMoney(data.kpis.totalRent)}
            totalDeposit={formatMoney(data.kpis.totalSecurityDeposit)}
            totalPaid={formatMoney(data.kpis.totalPaid)}
            totalUnpaid={formatMoney(data.kpis.totalUnpaid)}
            periodLabel={periodLabel}
            utilities={utilitiesCollected}
          />

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-5">
            <StatCard
              label="Total"
              value={data.kpis.counts.total}
              icon={FileText}
              iconClass="bg-muted [&_svg]:text-muted-foreground"
            />
            <StatCard
              label="Unpaid"
              value={data.kpis.counts.unpaid}
              sub={
                data.kpis.counts.overdue > 0
                  ? `${data.kpis.counts.overdue} overdue`
                  : "Pending + overdue"
              }
              icon={Clock}
              iconClass={
                data.kpis.counts.overdue > 0
                  ? "bg-red-50 [&_svg]:text-red-600"
                  : "bg-amber-50 [&_svg]:text-amber-600"
              }
            />
            <StatCard
              label="Partially paid"
              value={data.kpis.counts.partiallyPaid}
              icon={CurrencyIcon}
              iconClass="bg-blue-50 [&_svg]:text-blue-600"
            />
            <StatCard
              label="Paid"
              value={data.kpis.counts.paid}
              icon={TrendingUp}
              iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
            />
            <StatCard
              label="Outstanding"
              value={formatMoney(data.kpis.totalUnpaid)}
              icon={CurrencyIcon}
              iconClass="bg-red-50 [&_svg]:text-red-600"
            />
          </div>

          <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
            <RentCollectionToolbar
              searchInput={searchInput}
              onSearchInputChange={setSearchInput}
              status={appliedFilters.status}
              onStatusChange={handleStatusChange}
              onClearAll={() => {
                setSearchInput("");
                handleStatusChange("_all");
              }}
            />

            {isFetching && !isLoading ? (
              <div className="border-t">
                <DataTableSkeleton />
              </div>
            ) : filteredRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
                <div className="mb-4 flex size-16 items-center justify-center rounded-xl bg-muted">
                  <FileText className="size-8 text-muted-foreground" />
                </div>
                <h2 className="text-base font-semibold">No records found</h2>
                <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
                  {debouncedSearch || appliedFilters.status !== "_all"
                    ? "Try adjusting your search or status filter."
                    : "No collection data for the selected period."}
                </p>
              </div>
            ) : (
              <DataTable
                columns={columns}
                data={filteredRows}
                variant="clean"
                tableClassName={`${COMPACT_TABLE_CLASS} ${STICKY_LAST_COLUMN_CLASS}`}
                hideToolbar
                paginationResetKey={debouncedSearch}
                emptyMessage="No collection records."
                getRowHref={(row) =>
                  row.source === "invoice"
                    ? `/dashboard/admin/financial/invoices/${row.id}`
                    : null
                }
                getRowClassName={(row) =>
                  row.status === "OVERDUE"
                    ? "bg-red-50/30 hover:!bg-red-50/50"
                    : row.unpaidAmount > 0
                      ? "bg-amber-50/20 hover:!bg-amber-50/40"
                      : undefined
                }
              />
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
