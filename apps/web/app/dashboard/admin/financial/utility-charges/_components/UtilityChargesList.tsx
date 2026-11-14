"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Droplets,
  FileSpreadsheet,
  FileText,
  Gauge,
  PlusIcon,
  Receipt,
  Trash2,
  X,
  Zap,
} from "lucide-react";

import Link from "@/lib/portal-link";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import {
  ActionIconBtn,
  ActionIconGroup,
  COMPACT_TABLE_CLASS,
  dataTableActionsColumn,
  numericColMeta,
  shrinkColMeta,
  STICKY_LAST_COLUMN_CLASS,
} from "@/components/ui/data-table-cells";
import { Button } from "@/components/ui/button";
import { MonthPicker } from "@/components/ui/month-picker";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { formatMoney } from "@/lib/money";
import { compareUnitNumbers } from "@/lib/unit-order";
import { cn } from "@/lib/utils";
import { StatCard } from "../../_components/StatCard";
import { PlacementHelp } from "./PlacementHelp";
import {
  round2,
  UTILITY_TYPE_LABEL,
  type UtilityChargeRow,
  type UtilityChargeType,
  type UtilityChargeUnitRow,
} from "./types";

const ALL = "__all__";
const FETCH_LIMIT = 200;
const MAX_PAGES = 25;
const TYPE_ORDER: UtilityChargeType[] = ["ELECTRICITY", "WATER", "WASTE"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type BuildingOption = { id: string; name: string };
type StatusFilter = typeof ALL | "invoiced" | "not_billed";

const TYPE_STYLE: Record<UtilityChargeType, { icon: typeof Zap; chip: string }> = {
  ELECTRICITY: { icon: Zap, chip: "bg-amber-50 text-amber-700 ring-amber-600/15" },
  WATER: { icon: Droplets, chip: "bg-sky-50 text-sky-700 ring-sky-600/15" },
  WASTE: { icon: Trash2, chip: "bg-emerald-50 text-emerald-700 ring-emerald-600/15" },
};

/** "2026-09-01T…" → "2026-09" (UTC, the period's calendar month). */
const monthOf = (iso: string) => iso.slice(0, 7);

function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[m - 1]}-${y}`;
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** ISO date → "30 Sep 2026" (date part only, no timezone shift). */
function shortDate(iso: string | null | undefined): string {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "—";
}

const readingFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const fmtReading = (n: number | null | undefined) => (n == null ? "—" : readingFmt.format(n));

function tariffDecimals(n: number | null | undefined): number {
  if (n == null) return 2;
  const frac = String(n).split(".")[1]?.length ?? 0;
  return Math.min(4, Math.max(2, frac));
}

function BillingCell({ row }: { row: UtilityChargeRow }) {
  if (row.invoice) {
    return (
      <Link
        href={`/dashboard/admin/financial/invoices/${row.invoice.id}`}
        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-900 ring-1 ring-slate-200 hover:bg-slate-100"
      >
        <FileText className="h-3.5 w-3.5 text-slate-400" />
        {row.invoice.invoiceNumber}
      </Link>
    );
  }
  if (row.billing === "NOT_BILLED" || !(row.amount > 0)) {
    return (
      <span className="inline-flex whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500 ring-1 ring-slate-200">
        No usage · not billed
      </span>
    );
  }
  return (
    <span className="inline-flex whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200">
      Not invoiced
    </span>
  );
}

export function UtilityChargesList() {
  const queryClient = useQueryClient();
  const [buildingId, setBuildingId] = useState(ALL);
  const [utility, setUtility] = useState<typeof ALL | UtilityChargeType>(ALL);
  const [status, setStatus] = useState<StatusFilter>(ALL);
  /** undefined = follow the latest month with charges; "" = all months. */
  const [monthChoice, setMonthChoice] = useState<string | undefined>(undefined);
  const [removeTarget, setRemoveTarget] = useState<UtilityChargeRow | null>(null);
  const [invoiceTarget, setInvoiceTarget] = useState<UtilityChargeRow | null>(null);

  const { data: buildings = [] } = useQuery({
    queryKey: ["utility-charges", "buildings"],
    queryFn: async () => {
      const res = await apiFetch<BuildingOption[]>("/api/v1/admin/buildings");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  // Every charge for the building scope; month / utility / status filter here.
  const { data: allRows = [], isLoading, error } = useQuery({
    queryKey: ["utility-charges", "list", buildingId],
    queryFn: async () => {
      const out: UtilityChargeRow[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const params = new URLSearchParams({ page: String(page), limit: String(FETCH_LIMIT) });
        if (buildingId !== ALL) params.set("buildingId", buildingId);
        const res = await apiFetch<UtilityChargeRow[]>(
          `/api/v1/admin/financial/utility-charges?${params.toString()}`,
        );
        if (!res.success) throw new Error(formatApiError(res.error));
        out.push(...(res.data || []));
        if (page >= (res.pagination?.totalPages ?? 1)) break;
      }
      return out;
    },
  });

  // Occupied units (active leases) — the denominator for "units read".
  const { data: occupiedUnits = [] } = useQuery({
    queryKey: ["utility-charges", "units", buildingId === ALL ? "" : buildingId],
    queryFn: async () => {
      const q = buildingId === ALL ? "" : `?buildingId=${encodeURIComponent(buildingId)}`;
      const res = await apiFetch<UtilityChargeUnitRow[]>(
        `/api/v1/admin/financial/utility-charges/units${q}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const latestMonth = useMemo(
    () => allRows.reduce<string | null>((m, r) => {
      const x = monthOf(r.periodStart);
      return !m || x > m ? x : m;
    }, null),
    [allRows],
  );
  const month = monthChoice ?? latestMonth ?? new Date().toISOString().slice(0, 7);
  const allMonths = monthChoice === "";

  const monthRows = useMemo(
    () => (allMonths ? allRows : allRows.filter((r) => monthOf(r.periodStart) === month)),
    [allRows, allMonths, month],
  );

  // Newest period first, then building + unit, then Electricity → Water → Waste.
  const rows = useMemo(() => {
    const filtered = monthRows.filter((r) => {
      if (utility !== ALL && r.type !== utility) return false;
      if (status === "invoiced" && !r.invoiceId) return false;
      if (status === "not_billed" && r.invoiceId) return false;
      return true;
    });
    return filtered.sort(
      (a, b) =>
        (a.periodStart < b.periodStart ? 1 : a.periodStart > b.periodStart ? -1 : 0) ||
        (a.unit?.building.name ?? "").localeCompare(b.unit?.building.name ?? "") ||
        compareUnitNumbers(a.unit?.unitNumber, b.unit?.unitNumber) ||
        TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type),
    );
  }, [monthRows, utility, status]);

  const kpis = useMemo(() => {
    const byType = (t: UtilityChargeType) => {
      const list = monthRows.filter((r) => r.type === t);
      return {
        count: list.length,
        amount: round2(list.reduce((s, r) => s + (r.invoiceId ? r.amount : 0), 0)),
        usage: round2(list.reduce((s, r) => s + (r.unitsUsed ?? 0), 0)),
      };
    };
    const billed = monthRows.filter((r) => r.invoiceId);
    const readUnits = new Set(
      monthRows.filter((r) => r.type !== "WASTE").map((r) => r.unitId),
    ).size;
    return {
      count: monthRows.length,
      billedCount: billed.length,
      billedAmount: round2(billed.reduce((s, r) => s + r.amount, 0)),
      invoices: new Set(billed.map((r) => r.invoiceId)).size,
      electricity: byType("ELECTRICITY"),
      water: byType("WATER"),
      waste: byType("WASTE"),
      readUnits,
    };
  }, [monthRows]);
  const occupied = occupiedUnits.length;
  const readPct = occupied ? Math.min(100, Math.round((kpis.readUnits / occupied) * 100)) : 0;
  const scopeLabel = allMonths ? "All months" : monthLabel(month);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["utility-charges"] });
    queryClient.invalidateQueries({ queryKey: ["financial-invoices"] });
  };

  const removeMutation = useMutation({
    mutationFn: async (chargeId: string) => {
      const res = await apiFetch(`/api/v1/admin/financial/utility-charges/${chargeId}`, {
        method: "DELETE",
      });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: () => {
      setRemoveTarget(null);
      adminToast({ title: "Service bill removed" });
      refresh();
    },
    onError: (e) =>
      adminToast({
        title: "Could not remove charge",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  // Legacy only: charges recorded before every charge was invoiced at once.
  const invoiceMutation = useMutation({
    mutationFn: async (leaseId: string) => {
      const res = await apiFetch<{ invoiceId: string; invoiceNumber: string }>(
        "/api/v1/admin/financial/utility-charges/invoice-pending",
        { method: "POST", body: JSON.stringify({ leaseId }) },
      );
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
    onSuccess: (result) => {
      setInvoiceTarget(null);
      adminToast({
        title: "Invoiced",
        description: `Charges billed on invoice ${result.invoiceNumber}.`,
      });
      refresh();
    },
    onError: (e) =>
      adminToast({
        title: "Could not invoice charges",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  const columns = useMemo<ColumnDef<UtilityChargeRow>[]>(
    () => [
      {
        id: "period",
        accessorFn: (r) => r.periodStart,
        header: "Period",
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-medium text-slate-900">
            {monthLabel(monthOf(row.original.periodStart))}
          </span>
        ),
        meta: shrinkColMeta,
      },
      {
        id: "unit",
        accessorFn: (r) => `${r.unit?.building.name ?? ""} ${r.unit?.unitNumber ?? ""}`,
        header: "Unit",
        sortingFn: (a, b) =>
          (a.original.unit?.building.name ?? "").localeCompare(
            b.original.unit?.building.name ?? "",
          ) || compareUnitNumbers(a.original.unit?.unitNumber, b.original.unit?.unitNumber),
        cell: ({ row }) =>
          row.original.unit ? (
            <span className="whitespace-nowrap">
              <span className="text-slate-500">{row.original.unit.building.name} · </span>
              <span className="font-semibold text-slate-900">
                {row.original.unit.unitNumber}
              </span>
            </span>
          ) : (
            "—"
          ),
        meta: shrinkColMeta,
      },
      {
        id: "tenant",
        accessorFn: (r) => r.tenant?.displayName ?? "",
        header: "Tenant",
        cell: ({ row }) => (
          <span className="block max-w-[14rem] truncate text-slate-700">
            {row.original.tenant?.displayName || "—"}
          </span>
        ),
      },
      {
        id: "utility",
        accessorFn: (r) => TYPE_ORDER.indexOf(r.type),
        header: "Service",
        cell: ({ row }) => {
          const s = TYPE_STYLE[row.original.type];
          const Icon = s.icon;
          return (
            <span
              className={cn(
                "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1",
                s.chip,
              )}
            >
              <Icon className="h-3 w-3" />
              {UTILITY_TYPE_LABEL[row.original.type]}
            </span>
          );
        },
        meta: shrinkColMeta,
      },
      {
        id: "readings",
        header: () => <span>Previous → Current</span>,
        enableSorting: false,
        cell: ({ row }) =>
          row.original.type === "WASTE" ? (
            <span className="text-xs text-slate-400">Flat fee</span>
          ) : (
            <span className="whitespace-nowrap tabular-nums text-slate-700">
              {fmtReading(row.original.previousReading ?? 0)}
              <span className="mx-1 text-slate-300">→</span>
              <span className="font-medium text-slate-900">
                {fmtReading(row.original.currentReading)}
              </span>
            </span>
          ),
        meta: numericColMeta,
      },
      {
        id: "consumption",
        accessorFn: (r) => r.unitsUsed ?? 0,
        header: "Consumption",
        cell: ({ row }) =>
          row.original.type === "WASTE" ? (
            <span className="text-slate-300">—</span>
          ) : (
            <span className="tabular-nums text-slate-900">
              {fmtReading(row.original.unitsUsed ?? 0)}
            </span>
          ),
        meta: numericColMeta,
      },
      {
        id: "tariff",
        accessorFn: (r) => r.ratePerUnit ?? 0,
        header: "Tariff",
        cell: ({ row }) =>
          row.original.type === "WASTE" || row.original.ratePerUnit == null ? (
            <span className="text-slate-300">—</span>
          ) : (
            <span className="tabular-nums text-slate-600">
              {formatMoney(row.original.ratePerUnit, null, {
                decimals: tariffDecimals(row.original.ratePerUnit),
              })}
            </span>
          ),
        meta: numericColMeta,
      },
      {
        id: "amount",
        accessorFn: (r) => r.amount,
        header: "Amount",
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-slate-900">
            {formatMoney(row.original.amount)}
          </span>
        ),
        meta: numericColMeta,
      },
      {
        id: "invoice",
        accessorFn: (r) => r.invoice?.invoiceNumber ?? "",
        header: "Invoice",
        cell: ({ row }) => <BillingCell row={row.original} />,
        meta: { ...shrinkColMeta, disableRowClick: true },
      },
      {
        id: "readingDate",
        accessorFn: (r) => r.readingDate ?? "",
        header: "Reading date",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-slate-600">
            {row.original.type === "WASTE" ? "—" : shortDate(row.original.readingDate)}
          </span>
        ),
        meta: shrinkColMeta,
      },
      dataTableActionsColumn<UtilityChargeRow>((r) =>
        r.invoiceId ? null : (
          <div className="inline-flex items-center gap-1.5">
            {r.amount > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 border-slate-200 px-2 text-xs"
                onClick={() => setInvoiceTarget(r)}
              >
                Invoice now
              </Button>
            )}
            <ActionIconGroup>
              <ActionIconBtn
                label="Remove charge"
                icon={Trash2}
                variant="ghost"
                className="hover:!bg-rose-50 hover:!text-rose-600"
                onClick={() => setRemoveTarget(r)}
              />
            </ActionIconGroup>
          </div>
        ),
      ),
    ],
    [],
  );

  const filtersActive = utility !== ALL || status !== ALL || buildingId !== ALL;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 shadow-sm">
            <Gauge className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Service Bills</h1>
            <p className="mt-1 max-w-xl text-sm text-slate-500">
              In-house electricity, water and waste — recorded from meter readings and
              invoiced to tenants straight away.
            </p>
          </div>
        </div>
        <div className="flex w-full shrink-0 flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:items-center">
          <Button asChild variant="outline" className="h-10 border-slate-200 bg-white">
            <Link href="/dashboard/admin/reports/meter-readings">
              <FileSpreadsheet className="mr-2 h-4 w-4" />
              Meter readings report
            </Link>
          </Button>
          <Button
            asChild
            className="h-10 bg-indigo-600 px-5 text-sm font-semibold shadow-sm shadow-indigo-600/20 hover:bg-indigo-500"
          >
            <Link href="/dashboard/admin/financial/utility-charges/record">
              <PlusIcon className="mr-2 h-4 w-4" />
              Record readings
            </Link>
          </Button>
        </div>
      </div>

      {/* KPIs for the selected month */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={`Charges · ${scopeLabel}`}
          value={kpis.count}
          sub={`${formatMoney(kpis.billedAmount)} billed on ${kpis.invoices} invoice${kpis.invoices === 1 ? "" : "s"}`}
          icon={Receipt}
          tone="default"
        />
        <StatCard
          label="Electricity billed"
          value={formatMoney(kpis.electricity.amount)}
          sub={`${fmtReading(kpis.electricity.usage)} used · ${kpis.electricity.count} reading${kpis.electricity.count === 1 ? "" : "s"}`}
          icon={Zap}
          tone="pending"
        />
        <StatCard
          label="Water billed"
          value={formatMoney(kpis.water.amount)}
          sub={`${fmtReading(kpis.water.usage)} used · ${kpis.water.count} reading${kpis.water.count === 1 ? "" : "s"}${kpis.waste.count ? ` · waste ${formatMoney(kpis.waste.amount)}` : ""}`}
          icon={Droplets}
          tone="partial"
        />
        <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white px-4 py-4 shadow-sm">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-emerald-400 via-teal-500 to-cyan-400 opacity-80" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                Units read
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
                {kpis.readUnits}
                <span className="text-base font-medium text-slate-400"> / {occupied}</span>
              </p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${readPct}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {readPct}% of occupied units{allMonths ? " (all months)" : ""}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 shadow-sm">
              <ClipboardList className="h-5 w-5 text-emerald-600" />
            </div>
          </div>
        </div>
      </div>

      <PlacementHelp />

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm md:flex-row md:flex-wrap md:items-center">
        <div className="w-full md:w-60">
          <SearchableSelect
            value={buildingId}
            onValueChange={(v) => setBuildingId(v || ALL)}
            placeholder="All buildings"
            searchPlaceholder="Search buildings…"
            emptyText="No buildings found."
            options={[
              { value: ALL, label: "All buildings" },
              ...buildings.map((b) => ({ value: b.id, label: b.name })),
            ]}
          />
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-10 w-10 border-slate-200"
            aria-label="Previous month"
            onClick={() => setMonthChoice(shiftMonth(month, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <MonthPicker
            aria-label="Month"
            value={allMonths ? "" : month}
            onChange={setMonthChoice}
            placeholder="All months"
            className="h-10 w-[170px]"
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-10 w-10 border-slate-200"
            aria-label="Next month"
            onClick={() => setMonthChoice(shiftMonth(month, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant={allMonths ? "secondary" : "ghost"}
            className="h-10 px-3 text-sm text-slate-600"
            onClick={() => setMonthChoice(allMonths ? undefined : "")}
          >
            All months
          </Button>
        </div>
        <div className="w-full md:w-44">
          <Select value={utility} onValueChange={(v) => setUtility(v as typeof utility)}>
            <SelectTrigger className="h-10 bg-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All services</SelectItem>
              {TYPE_ORDER.map((t) => (
                <SelectItem key={t} value={t}>
                  {UTILITY_TYPE_LABEL[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-full md:w-44">
          <Select value={status} onValueChange={(v) => setStatus(v as StatusFilter)}>
            <SelectTrigger className="h-10 bg-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All statuses</SelectItem>
              <SelectItem value="invoiced">Invoiced</SelectItem>
              <SelectItem value="not_billed">Not billed</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {filtersActive && (
          <Button
            type="button"
            variant="ghost"
            className="h-10 px-2.5 text-xs text-slate-600"
            onClick={() => {
              setBuildingId(ALL);
              setUtility(ALL);
              setStatus(ALL);
            }}
          >
            Reset
            <X className="ml-1.5 h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {error ? (
          <div className="m-4 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            Error loading service bills: {(error as Error).message}
          </div>
        ) : isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : allRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Zap className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">No service bills yet</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Record this period&apos;s meter readings — each charge is invoiced to the
              tenant as soon as it is recorded.
            </p>
            <Button asChild className="mt-4 bg-indigo-600 hover:bg-indigo-500">
              <Link href="/dashboard/admin/financial/utility-charges/record">
                <ClipboardList className="mr-2 h-4 w-4" />
                Record readings
              </Link>
            </Button>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={rows}
            variant="clean"
            tableClassName={`${COMPACT_TABLE_CLASS} ${STICKY_LAST_COLUMN_CLASS}`}
            hideToolbar
            dateFilter
            paginationResetKey={`${buildingId}|${month}|${allMonths}|${utility}|${status}`}
            emptyMessage={`No service bills for ${scopeLabel} with these filters.`}
          />
        )}
      </div>

      <ConfirmActionDialog
        open={!!removeTarget}
        onOpenChange={(o) => !o && setRemoveTarget(null)}
        title="Remove service bill?"
        description={
          removeTarget && (
            <p>
              Remove the {UTILITY_TYPE_LABEL[removeTarget.type].toLowerCase()} reading of{" "}
              <span className="font-semibold text-slate-900">
                {formatMoney(removeTarget.amount)}
              </span>{" "}
              for {removeTarget.unit?.unitNumber ?? "this unit"}? It is not on any invoice.
            </p>
          )
        }
        confirmLabel="Remove charge"
        tone="destructive"
        loading={removeMutation.isPending}
        loadingLabel="Removing…"
        preventAutoClose
        onConfirm={() => removeTarget && removeMutation.mutate(removeTarget.id)}
      />

      <ConfirmActionDialog
        open={!!invoiceTarget}
        onOpenChange={(o) => !o && setInvoiceTarget(null)}
        title="Invoice this charge now?"
        description={
          invoiceTarget && (
            <p>
              This charge was recorded before charges were invoiced automatically. Bill it
              (with any other un-invoiced charges for{" "}
              <span className="font-semibold text-slate-900">
                {invoiceTarget.tenant?.displayName || "this tenant"}
              </span>
              , {invoiceTarget.unit?.unitNumber ?? "unit"}) on a service invoice now.
            </p>
          )
        }
        confirmLabel="Invoice now"
        loading={invoiceMutation.isPending}
        loadingLabel="Invoicing…"
        preventAutoClose
        onConfirm={() => invoiceTarget && invoiceMutation.mutate(invoiceTarget.leaseId)}
      />
    </div>
  );
}
