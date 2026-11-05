"use client";

import { sortByUnit } from "@/lib/unit-order";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarRange,
  CheckCircle2,
  Droplets,
  Eraser,
  FileStack,
  Home,
  Loader2,
  Search,
  ShieldCheck,
  Trash,
  X,
  XCircle,
  Zap,
} from "lucide-react";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { invalidateFinancialInvoiceCaches } from "@/lib/admin-query-invalidation";
import { formatMoney } from "@/lib/money";
import { CHARGE_TONES, round2 } from "@/lib/charges";
import { cn } from "@/lib/utils";
import {
  formatPeriodShort,
  monthBounds,
  monthOf,
} from "@/lib/billing-period";
import { MonthPicker } from "@/components/ui/month-picker";
import {
  METERED_TYPES,
  SHEET_COLUMNS,
  SHEET_COLUMN_LABELS,
  billableUtility,
  canBillBackRent,
  canBillDeposit,
  canBillRent,
  canBillWaste,
  computeRowBill,
  emptyDraft,
  formatReading,
  isDraftEmpty,
  type RowBill,
} from "./sheet";
import type {
  BulkGenerateResult,
  BulkInvoicePreview,
  BulkInvoicePreviewRow,
  MeteredUtilityType,
  RowDraft,
  SheetColumn,
} from "./types";
import { DateInput } from "@/components/ui/date-input";

function monthPeriod(month: string) {
  const b = monthBounds(month);
  return { periodStart: b.start, periodEnd: b.end };
}

const COLUMN_TONES: Record<
  SheetColumn,
  { text: string; bg: string; ring: string; border: string }
> = {
  RENT: CHARGE_TONES.RENT,
  DEPOSIT: CHARGE_TONES.SECURITY_DEPOSIT,
  BACK_RENT: {
    text: "text-rose-700",
    bg: "bg-rose-50",
    ring: "ring-rose-100",
    border: "border-rose-100",
  },
  ELECTRICITY: CHARGE_TONES.ELECTRICITY,
  WATER: CHARGE_TONES.WATER,
  WASTE: CHARGE_TONES.WASTE,
};

const COLUMN_ICONS: Record<SheetColumn, React.ComponentType<{ className?: string }>> = {
  RENT: Home,
  DEPOSIT: ShieldCheck,
  BACK_RENT: AlertTriangle,
  ELECTRICITY: Zap,
  WATER: Droplets,
  WASTE: Trash,
};

const ALL_ON: Record<SheetColumn, boolean> = {
  RENT: true,
  DEPOSIT: true,
  BACK_RENT: true,
  ELECTRICITY: true,
  WATER: true,
  WASTE: true,
};

function matchesSearch(row: BulkInvoicePreviewRow, q: string) {
  if (!q) return true;
  return [
    row.tenant.displayName,
    row.unit.unitNumber,
    row.unit.building.name,
    row.contractNumber,
  ].some((v) => (v ?? "").toLowerCase().includes(q));
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
}

function NotAvailable({ label = "—" }: { label?: string }) {
  return <span className="text-xs text-slate-300">{label}</span>;
}

function StatusPill({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className="inline-flex max-w-full items-center gap-1 truncate rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500"
    >
      <CheckCircle2 className="size-3 shrink-0" />
      {children}
    </span>
  );
}

function ChargeToggle({
  checked,
  disabled,
  onChange,
  amount,
  sub,
  column,
  ariaLabel,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
  amount: number;
  sub?: string;
  column: SheetColumn;
  ariaLabel: string;
}) {
  const tone = COLUMN_TONES[column];
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center justify-end gap-2 rounded-md px-1.5 py-1 transition-colors",
        checked ? cn(tone.bg, "ring-1 ring-inset", tone.ring) : "hover:bg-slate-50",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <Checkbox
        checked={checked}
        disabled={disabled}
        onCheckedChange={(v) => onChange(!!v)}
        aria-label={ariaLabel}
      />
      <span className="flex flex-col items-end leading-tight">
        <span
          className={cn(
            "text-sm tabular-nums",
            checked ? cn("font-semibold", tone.text) : "text-slate-500",
          )}
        >
          {formatMoney(amount)}
        </span>
        {sub && <span className="text-[10px] text-slate-400">{sub}</span>}
      </span>
    </label>
  );
}

export function AutoGenerateInvoices() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const thisMonth = useMemo(() => monthOf(new Date()), []);
  /** Invoice month ("yyyy-MM"); with a custom range, the month of its start. */
  const [month, setMonth] = useState(thisMonth);
  const [customRange, setCustomRange] = useState(false);
  const [period, setPeriod] = useState(() => monthPeriod(thisMonth));
  /** Empty until the preview returns the company's Invoice Due Day of the month. */
  const [dueDate, setDueDate] = useState("");
  const dueDateTouched = useRef(false);
  /** Utilities month: the month before the invoice month until the user picks one. */
  const [utilitiesMonth, setUtilitiesMonth] = useState(() => monthOf(monthPeriod(thisMonth).periodStart, -1));
  const utilitiesMonthTouched = useRef(false);
  const [buildingId, setBuildingId] = useState("_all");
  const [search, setSearch] = useState("");
  const [active, setActive] = useState<Record<SheetColumn, boolean>>(ALL_ON);
  const [drafts, setDrafts] = useState<Map<string, RowDraft>>(new Map());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState<BulkGenerateResult | null>(null);
  const inputRefs = useRef(new Map<string, HTMLInputElement>());

  const changePeriod = (next: { periodStart: string; periodEnd: string }) => {
    setDrafts(new Map());
    // Due date (see the effect below) and utilities month follow the invoice
    // month until the user edits them.
    if (!utilitiesMonthTouched.current && next.periodStart) {
      setUtilitiesMonth(monthOf(next.periodStart, -1));
    }
    if (next.periodStart) setMonth(monthOf(next.periodStart));
    setPeriod(next);
  };

  const changeMonth = (next: string) => changePeriod(monthPeriod(next));

  /** Latest invoice month offered: five months ahead of this month. */
  const invoiceMonthMax = monthOf(`${thisMonth}-01`, 5);
  /** Utilities month: any month up to two months ahead of the invoice month. */
  const utilitiesMonthMax = monthOf(`${month}-01`, 2);

  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ["bulk-invoice-preview", period.periodStart, period.periodEnd, utilitiesMonth],
    queryFn: async () => {
      const params = new URLSearchParams({
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        utilitiesMonth,
      });
      const res = await apiFetch<BulkInvoicePreview>(
        `/api/v1/admin/financial/invoices/bulk-generate/preview?${params}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      const preview = res.data!;
      return {
        ...preview,
        rows: sortByUnit(
          preview.rows ?? [],
          (r) => r.unit?.building?.name,
          (r) => r.unit?.unitNumber,
        ),
      };
    },
    enabled: !!period.periodStart && !!period.periodEnd,
  });

  const rows = useMemo(() => data?.rows ?? [], [data]);

  // Default due date: the company's Invoice Due Day of the invoice month.
  useEffect(() => {
    if (dueDateTouched.current) return;
    if (data?.defaultDueDate) setDueDate(data.defaultDueDate);
  }, [data?.defaultDueDate]);

  const buildings = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of rows) seen.set(r.unit.building.id, r.unit.building.name);
    return [...seen.entries()].map(([id, name]) => ({ id, name }));
  }, [rows]);

  /** Utility columns shown only when some unit has an in-house provider for them. */
  const availableColumns = useMemo(
    () =>
      SHEET_COLUMNS.filter((c) => {
        if (c === "ELECTRICITY" || c === "WATER" || c === "WASTE") {
          return rows.some((r) => !!r.utilities?.[c]);
        }
        return true;
      }),
    [rows],
  );
  const shownColumns = availableColumns.filter((c) => active[c]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (buildingId === "_all" || r.unit.building.id === buildingId) &&
        matchesSearch(r, q),
    );
  }, [rows, buildingId, search]);

  const bills = useMemo(() => {
    const out = new Map<string, RowBill>();
    for (const r of rows) out.set(r.leaseId, computeRowBill(r, drafts.get(r.leaseId), active));
    return out;
  }, [rows, drafts, active]);

  const summary = useMemo(() => {
    const byColumn: Record<SheetColumn, number> = {
      RENT: 0,
      DEPOSIT: 0,
      BACK_RENT: 0,
      ELECTRICITY: 0,
      WATER: 0,
      WASTE: 0,
    };
    let invoices = 0;
    let leases = 0;
    let total = 0;
    let errors = 0;
    let hidden = 0;
    const visibleIds = new Set(visibleRows.map((r) => r.leaseId));
    for (const [leaseId, bill] of bills) {
      if (bill.hasError) errors++;
      if (!bill.selection) continue;
      leases++;
      invoices += bill.invoiceCount;
      total += bill.total;
      for (const c of SHEET_COLUMNS) byColumn[c] += bill.amounts[c];
      if (!visibleIds.has(leaseId)) hidden++;
    }
    for (const c of SHEET_COLUMNS) byColumn[c] = round2(byColumn[c]);
    return { byColumn, invoices, leases, total: round2(total), errors, hidden };
  }, [bills, visibleRows]);

  const groups = useMemo(() => {
    const out: Array<{ id: string; name: string; rows: BulkInvoicePreviewRow[] }> = [];
    for (const r of visibleRows) {
      const last = out[out.length - 1];
      if (last && last.id === r.unit.building.id) last.rows.push(r);
      else out.push({ id: r.unit.building.id, name: r.unit.building.name, rows: [r] });
    }
    return out;
  }, [visibleRows]);

  const updateDraft = useCallback((leaseId: string, patch: (d: RowDraft) => RowDraft) => {
    setDrafts((prev) => {
      const next = new Map(prev);
      const updated = patch(next.get(leaseId) ?? emptyDraft());
      if (isDraftEmpty(updated)) next.delete(leaseId);
      else next.set(leaseId, updated);
      return next;
    });
  }, []);

  const bulkPatch = (
    eligible: (r: BulkInvoicePreviewRow) => boolean,
    patch: (d: RowDraft) => RowDraft,
  ) => {
    setDrafts((prev) => {
      const next = new Map(prev);
      for (const r of visibleRows) {
        if (!eligible(r)) continue;
        next.set(r.leaseId, patch(next.get(r.leaseId) ?? emptyDraft()));
      }
      return next;
    });
  };

  const clearRow = (leaseId: string) =>
    setDrafts((prev) => {
      const next = new Map(prev);
      next.delete(leaseId);
      return next;
    });

  /** Order of reading inputs per column, for Enter / ↑ / ↓ navigation. */
  const readingOrder = useMemo(() => {
    const out: Record<MeteredUtilityType, string[]> = { ELECTRICITY: [], WATER: [] };
    for (const t of METERED_TYPES) {
      out[t] = visibleRows.filter((r) => !!billableUtility(r, t)).map((r) => r.leaseId);
    }
    return out;
  }, [visibleRows]);

  const onReadingKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    type: MeteredUtilityType,
    leaseId: string,
  ) => {
    const down = e.key === "Enter" || e.key === "ArrowDown";
    const up = e.key === "ArrowUp";
    if (!down && !up) return;
    e.preventDefault();
    const order = readingOrder[type];
    const i = order.indexOf(leaseId);
    const target = order[down ? i + 1 : i - 1];
    if (target) {
      const el = inputRefs.current.get(`${type}:${target}`);
      el?.focus();
      el?.select();
    }
  };

  const generate = useMutation({
    mutationFn: async () => {
      const selections = [...bills.values()]
        .map((b) => b.selection)
        .filter((s): s is NonNullable<typeof s> => s != null);
      const res = await apiFetch<BulkGenerateResult>(
        "/api/v1/admin/financial/invoices/bulk-generate",
        {
          method: "POST",
          body: JSON.stringify({
            periodStart: period.periodStart,
            periodEnd: period.periodEnd,
            utilitiesMonth,
            ...(dueDate ? { dueDate } : {}),
            selections,
          }),
        },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
    onSuccess: async (res) => {
      setConfirmOpen(false);
      setResult(res);
      // Keep drafts only for leases that failed so they can be fixed and retried.
      const failed = new Set(res.errors.map((e) => e.leaseId));
      setDrafts((prev) => new Map([...prev].filter(([id]) => failed.has(id))));
      await invalidateFinancialInvoiceCaches(queryClient);
      await queryClient.invalidateQueries({ queryKey: ["bulk-invoice-preview"] });
    },
    onError: (e) =>
      adminToast({
        title: "Generation failed",
        description: e instanceof Error ? e.message : "Unknown error",
        variant: "destructive",
      }),
  });

  const rowLabel = (leaseId: string) => {
    const r = rows.find((x) => x.leaseId === leaseId);
    if (!r) return leaseId;
    return `Unit ${r.unit.unitNumber} · ${r.tenant.displayName ?? "Tenant"}`;
  };

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50 px-6 py-12 text-center">
        <AlertTriangle className="mb-3 h-10 w-10 text-red-500" />
        <h3 className="text-sm font-semibold text-red-900">Preview failed</h3>
        <p className="mt-1 text-sm text-red-700">{(error as Error).message}</p>
      </div>
    );
  }

  const canGenerate = summary.leases > 0 && summary.errors === 0 && !generate.isPending;

  return (
    <div className="space-y-5 pb-28">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Link
            href="/dashboard/admin/financial/invoices"
            className="mb-2 inline-flex items-center gap-1.5 text-sm text-slate-500 transition-colors hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to invoices
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Auto-Generate Invoices
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Fill in the billing sheet: tick rent, deposits and waste, type this
            period&apos;s meter readings. Each lease gets one invoice with
            everything you filled; leases left empty get no invoice.
          </p>
        </div>
      </div>

      {/* Period / due date / building */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-[auto_auto_1fr_auto]">
        <div className="space-y-1.5">
          <Label className="flex items-center gap-1.5 text-xs text-slate-500">
            <CalendarRange className="size-3.5" />
            Invoice month
          </Label>
          <div className="flex flex-wrap items-center gap-2">
            {customRange ? (
              <>
                <DateInput
                  aria-label="Period start"
                  value={period.periodStart}
                  onChange={(e) => changePeriod({ ...period, periodStart: e.target.value })}
                  className="h-9 w-[150px]"
                />
                <span className="text-slate-400">→</span>
                <DateInput
                  aria-label="Period end"
                  value={period.periodEnd}
                  onChange={(e) => changePeriod({ ...period, periodEnd: e.target.value })}
                  className="h-9 w-[150px]"
                />
              </>
            ) : (
              <MonthPicker
                value={month}
                onChange={changeMonth}
                max={invoiceMonthMax}
                aria-label="Invoice month"
                className="w-[170px]"
              />
            )}
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-500">
              <Checkbox
                checked={customRange}
                onCheckedChange={(v) => {
                  const on = !!v;
                  setCustomRange(on);
                  // Back to a whole month: the month the custom range started in.
                  if (!on) changeMonth(month);
                }}
                aria-label="Custom range"
              />
              Custom range
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-slate-500">Utilities month</span>
            <MonthPicker
              value={utilitiesMonth}
              onChange={(v) => {
                utilitiesMonthTouched.current = true;
                setUtilitiesMonth(v);
              }}
              max={utilitiesMonthMax}
              aria-label="Utilities month"
              className="h-8 w-[160px] text-xs"
            />
            {data?.utilitiesPeriodStart && data?.utilitiesPeriodEnd && (
              <span className="text-[11px] font-medium text-slate-500">
                {formatPeriodShort(data.utilitiesPeriodStart, data.utilitiesPeriodEnd)}
              </span>
            )}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="invoice-due-date" className="text-xs text-slate-500">
            Due date
          </Label>
          <DateInput
            id="invoice-due-date"
            value={dueDate}
            onChange={(e) => {
              dueDateTouched.current = true;
              setDueDate(e.target.value);
            }}
            className="h-9 w-[160px]"
          />
          {data?.invoiceDueDay != null && (
            <p className="text-[11px] text-slate-400">
              Company due day: the {ordinal(data.invoiceDueDay)}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-slate-500">Building & search</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select value={buildingId} onValueChange={setBuildingId}>
              <SelectTrigger className="h-9 sm:w-[200px]">
                <Building2 className="mr-1 size-4 text-slate-400" />
                <SelectValue placeholder="All buildings" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="_all">All buildings</SelectItem>
                {buildings.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Tenant, unit, contract…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 pl-9"
              />
            </div>
          </div>
        </div>
        <div className="flex items-end">
          {isFetching && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <Loader2 className="size-3.5 animate-spin" />
              Loading…
            </span>
          )}
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid gap-3 lg:grid-cols-[repeat(3,minmax(0,160px))_1fr]">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Leases</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {summary.leases}
            <span className="text-sm font-normal text-slate-400"> / {rows.length}</span>
          </p>
          <p className="text-[11px] text-slate-400">billed / eligible</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Invoices</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{summary.invoices}</p>
          <p className="text-[11px] text-slate-400">to create</p>
        </div>
        <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-indigo-500">Total to bill</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-indigo-900">
            {formatMoney(summary.total)}
          </p>
          <p className="text-[11px] text-indigo-400">all selected charges</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          {availableColumns.map((c) => {
            const Icon = COLUMN_ICONS[c];
            const tone = COLUMN_TONES[c];
            return (
              <div
                key={c}
                className={cn(
                  "flex min-w-[110px] flex-1 items-center gap-2 rounded-lg border px-2.5 py-1.5",
                  tone.border,
                  tone.bg,
                  !active[c] && "opacity-40",
                )}
              >
                <Icon className={cn("size-4", tone.text)} />
                <div className="leading-tight">
                  <p className="text-[10px] uppercase tracking-wide text-slate-500">
                    {SHEET_COLUMN_LABELS[c]}
                  </p>
                  <p className={cn("text-sm font-semibold tabular-nums", tone.text)}>
                    {formatMoney(summary.byColumn[c])}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sheet */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-slate-500">Columns</span>
            {availableColumns.map((c) => {
              const Icon = COLUMN_ICONS[c];
              const on = active[c];
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setActive((a) => ({ ...a, [c]: !a[c] }))}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors",
                    on
                      ? cn(COLUMN_TONES[c].bg, COLUMN_TONES[c].border, COLUMN_TONES[c].text)
                      : "border-dashed border-slate-200 text-slate-400 line-through hover:text-slate-600",
                  )}
                >
                  <Icon className="size-3.5" />
                  {SHEET_COLUMN_LABELS[c]}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {active.RENT && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                onClick={() => bulkPatch(canBillRent, (d) => ({ ...d, rent: true }))}
              >
                <Home className="size-3.5" />
                Select all rent
              </Button>
            )}
            {active.DEPOSIT && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                onClick={() => bulkPatch(canBillDeposit, (d) => ({ ...d, deposit: true }))}
              >
                <ShieldCheck className="size-3.5" />
                Add unpaid deposits
              </Button>
            )}
            {availableColumns.includes("WASTE") && active.WASTE && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                onClick={() => bulkPatch(canBillWaste, (d) => ({ ...d, waste: true }))}
              >
                <Trash className="size-3.5" />
                Fill all waste
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 text-xs text-slate-500"
              disabled={drafts.size === 0}
              onClick={() => setDrafts(new Map())}
            >
              <Eraser className="size-3.5" />
              Clear all
            </Button>
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Building2 className="mb-3 h-12 w-12 text-slate-300" />
            <p className="font-medium text-slate-700">No eligible leases</p>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              No active leases overlap the selected billing period.
            </p>
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Search className="mb-3 h-12 w-12 text-slate-300" />
            <p className="font-medium text-slate-700">No matching leases</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-2.5 text-left font-medium">Unit · Tenant</th>
                  {shownColumns.map((c) => (
                    <th
                      key={c}
                      className={cn(
                        "px-2 py-2.5 font-medium",
                        c === "ELECTRICITY" || c === "WATER" ? "text-left" : "text-right",
                        COLUMN_TONES[c].text,
                      )}
                    >
                      {SHEET_COLUMN_LABELS[c]}
                    </th>
                  ))}
                  <th className="px-4 py-2.5 text-right font-medium">Total</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const groupTotal = round2(
                    g.rows.reduce((s, r) => s + (bills.get(r.leaseId)?.total ?? 0), 0),
                  );
                  return (
                    <Fragment key={g.id}>
                      <tr className="border-b border-slate-200 bg-slate-100/70">
                        <td
                          colSpan={shownColumns.length + 1}
                          className="px-4 py-1.5 text-xs font-semibold text-slate-700"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Building2 className="size-3.5 text-slate-400" />
                            {g.name}
                            <span className="font-normal text-slate-400">
                              · {g.rows.length} lease{g.rows.length !== 1 ? "s" : ""}
                            </span>
                          </span>
                        </td>
                        <td className="px-4 py-1.5 text-right text-xs font-semibold tabular-nums text-slate-700">
                          {groupTotal > 0 ? formatMoney(groupTotal) : ""}
                        </td>
                        <td />
                      </tr>
                      {g.rows.map((row) => (
                        <SheetRow
                          key={row.leaseId}
                          row={row}
                          draft={drafts.get(row.leaseId)}
                          bill={bills.get(row.leaseId)!}
                          columns={shownColumns}
                          onPatch={(p) => updateDraft(row.leaseId, p)}
                          onClear={() => clearRow(row.leaseId)}
                          registerInput={(type, el) => {
                            const key = `${type}:${row.leaseId}`;
                            if (el) inputRefs.current.set(key, el);
                            else inputRefs.current.delete(key);
                          }}
                          onReadingKeyDown={(e, type) => onReadingKeyDown(e, type, row.leaseId)}
                        />
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {(active.ELECTRICITY || active.WATER) &&
          (availableColumns.includes("ELECTRICITY") || availableColumns.includes("WATER")) && (
            <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">
              Tip: press Enter or ↓ in a reading box to jump to the next unit&apos;s meter, ↑ to go back.
            </p>
          )}
      </div>

      {/* Sticky footer */}
      <div className="sticky bottom-4 z-20">
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <span className="text-slate-600">
              <span className="font-semibold tabular-nums text-slate-900">{summary.invoices}</span>{" "}
              invoice{summary.invoices !== 1 ? "s" : ""} for{" "}
              <span className="font-semibold tabular-nums text-slate-900">{summary.leases}</span>{" "}
              lease{summary.leases !== 1 ? "s" : ""}
            </span>
            <span className="text-slate-600">
              Grand total{" "}
              <span className="text-lg font-semibold tabular-nums text-slate-900">
                {formatMoney(summary.total)}
              </span>
            </span>
            {summary.hidden > 0 && (
              <span className="text-xs text-slate-400">
                incl. {summary.hidden} lease{summary.hidden !== 1 ? "s" : ""} hidden by filters
              </span>
            )}
            {summary.errors > 0 && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600">
                <AlertTriangle className="size-3.5" />
                Fix {summary.errors} reading{summary.errors !== 1 ? "s" : ""} to continue
              </span>
            )}
          </div>
          <Button
            disabled={!canGenerate}
            onClick={() => setConfirmOpen(true)}
            className="bg-indigo-600 hover:bg-indigo-500"
          >
            {generate.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <FileStack className="mr-2 h-4 w-4" />
            )}
            Generate {summary.invoices > 0 ? `${summary.invoices} invoice${summary.invoices !== 1 ? "s" : ""}` : "invoices"}
          </Button>
        </div>
      </div>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Generate invoices?"
        description={`Create ${summary.invoices} invoice(s) for ${summary.leases} lease(s), totalling ${formatMoney(summary.total)}, due on ${dueDate || "the company due day"}. Back rent goes on the same invoice as the rest. Leases left empty get no invoice.`}
        confirmLabel="Generate invoices"
        tone="default"
        loading={generate.isPending}
        onConfirm={() => generate.mutate()}
      />

      <Dialog open={!!result} onOpenChange={(o) => !o && setResult(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {result && result.errors.length === 0 ? (
                <CheckCircle2 className="size-5 text-emerald-600" />
              ) : (
                <AlertTriangle className="size-5 text-amber-600" />
              )}
              {result?.createdCount ?? 0} invoice{result?.createdCount !== 1 ? "s" : ""} created
            </DialogTitle>
            <DialogDescription>
              {result && result.skippedCount > 0
                ? `${result.skippedCount} skipped (already invoiced or failed).`
                : "All selected leases were billed."}
            </DialogDescription>
          </DialogHeader>
          {result && result.invoiceNumbers.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
                Created
              </p>
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                {result.invoiceNumbers.map((n) => (
                  <span
                    key={n}
                    className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-xs text-emerald-700 ring-1 ring-emerald-100"
                  >
                    {n}
                  </span>
                ))}
              </div>
            </div>
          )}
          {result && result.errors.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
                Not created
              </p>
              <ul className="max-h-48 space-y-1.5 overflow-y-auto">
                {result.errors.map((e, i) => (
                  <li
                    key={`${e.leaseId}-${i}`}
                    className="flex gap-2 rounded-md bg-red-50 px-2.5 py-1.5 text-xs text-red-800"
                  >
                    <XCircle className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      <span className="font-semibold">{rowLabel(e.leaseId)}</span> — {e.message}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[11px] text-slate-400">
                These rows are kept on the sheet so you can fix and retry.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setResult(null)}>
              Keep billing
            </Button>
            <Button onClick={() => router.push("/dashboard/admin/financial/invoices")}>
              View invoices
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SheetRow({
  row,
  draft,
  bill,
  columns,
  onPatch,
  onClear,
  registerInput,
  onReadingKeyDown,
}: {
  row: BulkInvoicePreviewRow;
  draft: RowDraft | undefined;
  bill: RowBill;
  columns: SheetColumn[];
  onPatch: (patch: (d: RowDraft) => RowDraft) => void;
  onClear: () => void;
  registerInput: (type: MeteredUtilityType, el: HTMLInputElement | null) => void;
  onReadingKeyDown: (e: React.KeyboardEvent<HTMLInputElement>, type: MeteredUtilityType) => void;
}) {
  const d = draft ?? emptyDraft();
  const billed = bill.selection != null;
  const tenant = row.tenant.displayName ?? "Unnamed tenant";

  const cell = (c: SheetColumn) => {
    switch (c) {
      case "RENT":
        if (row.currentPeriod.alreadyInvoiced) {
          return (
            <StatusPill title="Rent for this period is already invoiced">
              Invoiced {row.currentPeriod.existingInvoiceNumber ?? ""}
            </StatusPill>
          );
        }
        if (!canBillRent(row)) return <NotAvailable />;
        return (
          <ChargeToggle
            column="RENT"
            checked={d.rent}
            onChange={(v) => onPatch((x) => ({ ...x, rent: v }))}
            amount={row.currentPeriod.amount}
            ariaLabel={`Bill rent for unit ${row.unit.unitNumber}`}
          />
        );
      case "DEPOSIT":
        if (canBillDeposit(row)) {
          return (
            <ChargeToggle
              column="DEPOSIT"
              checked={d.deposit}
              onChange={(v) => onPatch((x) => ({ ...x, deposit: v }))}
              amount={row.securityDeposit}
              ariaLabel={`Bill security deposit for unit ${row.unit.unitNumber}`}
            />
          );
        }
        if (row.securityDeposit > 0) {
          return (
            <StatusPill>
              {row.depositStatus === "PAID" || row.securityDepositCovered ? "Paid" : "Invoiced"}
            </StatusPill>
          );
        }
        return <NotAvailable />;
      case "BACK_RENT":
        if (!canBillBackRent(row)) return <NotAvailable />;
        return (
          <ChargeToggle
            column="BACK_RENT"
            checked={d.backRent}
            onChange={(v) => onPatch((x) => ({ ...x, backRent: v }))}
            amount={row.arrearsTotal}
            sub={`${row.arrearsCount} period${row.arrearsCount !== 1 ? "s" : ""}`}
            ariaLabel={`Bill back rent for unit ${row.unit.unitNumber}`}
          />
        );
      case "ELECTRICITY":
      case "WATER": {
        const u = row.utilities?.[c];
        if (!u) return <NotAvailable />;
        if (u.alreadyCharged) return <StatusPill>Billed</StatusPill>;
        const line = bill.meters[c];
        const tone = COLUMN_TONES[c];
        return (
          <div className="min-w-[170px] space-y-0.5">
            <div className="flex items-center gap-1.5">
              <span
                className="w-14 shrink-0 text-right text-xs tabular-nums text-slate-400"
                title="Previous reading"
              >
                {formatReading(u.previousReading)}
              </span>
              <span className="text-slate-300">→</span>
              <Input
                ref={(el) => registerInput(c, el)}
                inputMode="decimal"
                placeholder="Current"
                aria-label={`${SHEET_COLUMN_LABELS[c]} current reading for unit ${row.unit.unitNumber}`}
                value={d.readings[c] ?? ""}
                onChange={(e) => {
                  const v = e.target.value;
                  onPatch((x) => ({ ...x, readings: { ...x.readings, [c]: v } }));
                }}
                onKeyDown={(e) => onReadingKeyDown(e, c)}
                className={cn(
                  "h-8 w-24 px-2 text-right tabular-nums",
                  line.kind === "error" && "border-red-400 bg-none bg-red-50 text-red-700 focus-visible:ring-red-300",
                  line.kind === "ok" && cn("bg-none", tone.bg, tone.border),
                )}
              />
            </div>
            <p
              className={cn(
                "pl-[4.75rem] text-[11px] tabular-nums",
                line.kind === "error" ? "text-red-600" : "text-slate-400",
              )}
            >
              {line.kind === "ok" ? (
                <>
                  {formatReading(line.units)} {u.unitLabel} × {formatMoney(line.rate)} ={" "}
                  <span className={cn("font-semibold", tone.text)}>{formatMoney(line.amount)}</span>
                </>
              ) : line.kind === "error" ? (
                line.message
              ) : (u.ratePerUnit ?? 0) > 0 ? (
                `${formatMoney(u.ratePerUnit ?? 0)} / ${u.unitLabel}`
              ) : (
                "No tariff set"
              )}
            </p>
          </div>
        );
      }
      case "WASTE": {
        const u = row.utilities?.WASTE;
        if (!u) return <NotAvailable />;
        if (u.alreadyCharged) return <StatusPill>Billed</StatusPill>;
        if (!canBillWaste(row)) return <NotAvailable label="No fee set" />;
        return (
          <ChargeToggle
            column="WASTE"
            checked={d.waste}
            onChange={(v) => onPatch((x) => ({ ...x, waste: v }))}
            amount={u.fixedAmount ?? 0}
            ariaLabel={`Bill waste for unit ${row.unit.unitNumber}`}
          />
        );
      }
    }
  };

  return (
    <tr
      className={cn(
        "border-b border-slate-100 align-top transition-colors",
        billed ? "bg-white hover:bg-slate-50/60" : "bg-slate-50/30",
        bill.hasError && "bg-red-50/40",
      )}
    >
      <td className="px-4 py-2">
        <div className={cn("flex items-start gap-2.5", !billed && "opacity-70")}>
          <span
            className={cn(
              "mt-0.5 inline-flex h-6 min-w-[2.75rem] items-center justify-center rounded-md px-1.5 text-xs font-semibold tabular-nums",
              billed ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600",
            )}
          >
            {row.unit.unitNumber}
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{tenant}</p>
            <p className="truncate text-[11px] text-slate-400">
              {row.contractNumber ?? "No contract no."} · {row.paymentFrequency.toLowerCase()}
            </p>
          </div>
        </div>
      </td>
      {columns.map((c) => (
        <td
          key={c}
          className={cn(
            "px-2 py-1.5",
            c === "ELECTRICITY" || c === "WATER" ? "text-left" : "text-right",
          )}
        >
          {cell(c)}
        </td>
      ))}
      <td className="px-4 py-2 text-right">
        {billed ? (
          <div className="leading-tight">
            <p className="font-semibold tabular-nums text-slate-900">{formatMoney(bill.total)}</p>
            {bill.amounts.BACK_RENT > 0 && (
              <p className="text-[10px] text-slate-400">
                1 invoice · incl. {row.arrearsCount} back-rent period{row.arrearsCount !== 1 ? "s" : ""}
              </p>
            )}
          </div>
        ) : (
          <span className="text-xs italic text-slate-400">No invoice</span>
        )}
      </td>
      <td className="py-2 pr-2">
        {!isDraftEmpty(draft) && (
          <button
            type="button"
            onClick={onClear}
            tabIndex={-1}
            title="Clear row"
            className="rounded p-1 text-slate-300 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="size-3.5" />
          </button>
        )}
      </td>
    </tr>
  );
}
