"use client";

import * as CheckboxPrimitive from "@radix-ui/react-checkbox";

import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  ClipboardList,
  Droplets,
  FileSpreadsheet,
  FileText,
  Gauge,
  Loader2,
  Minus,
  MinusCircle,
  Receipt,
  Search,
  Settings2,
  Trash2,
  X,
  XCircle,
  Zap,
} from "lucide-react";

import Link from "@/lib/portal-link";
import { usePortal } from "@/lib/portal";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import { sortByUnit } from "@/lib/unit-order";
import { formatMoney } from "@/lib/money";
import { CHARGE_TONES } from "@/lib/charges";
import { formatPeriodShort } from "@/lib/billing-period";
import { ChargePeriodPicker } from "../../invoices/_components/ChargePeriodPicker";
import { PlacementHelp } from "./PlacementHelp";
import {
  METERED_TYPES,
  previousMonthPeriod,
  round2,
  UTILITY_TYPE_LABEL,
  type BulkChargeResult,
  type UtilityChargeRow,
  type UtilityChargeType,
  type UtilityChargeUnitRow,
} from "./types";
import { DateInput } from "@/components/ui/date-input";

type BuildingOption = { id: string; name: string };
type ChargeKey = `${string}:${UtilityChargeType}`;
type MeteredType = (typeof METERED_TYPES)[number];
type PricedLine = { usage?: number; amount?: number; error?: string };

/** Outcome of one recorded charge, shown in place of its input. */
type RecordedCharge = {
  chargeId: string;
  amount: number;
  /** Filled once the list is re-read after submit. */
  invoice?: { id: string; invoiceNumber: string } | null;
  resolved?: boolean;
};

/** Summary of the last submit, shown in the result dialog. */
type SubmitSummary = {
  createdCount: number;
  failedCount: number;
  billed: number;
  notBilled: number;
  billedTotal: number;
  chargeIds: string[];
  failures: Array<{ label: string; type: UtilityChargeType; error: string }>;
};

/** Building filter value that loads every building's occupied units. */
const ALL_BUILDINGS = "__all__";

const key = (unitId: string, type: UtilityChargeType): ChargeKey => `${unitId}:${type}`;

const TYPE_ICON: Record<UtilityChargeType, typeof Zap> = {
  ELECTRICITY: Zap,
  WATER: Droplets,
  WASTE: Trash2,
};

/** Local yyyy-mm-dd for today. */
function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Live price of one metered reading, mirroring the server's pricing rule. */
function priceMetered(
  previous: number,
  raw: string,
  rate: number,
): { usage: number; amount: number } | { error: string } | null {
  if (raw.trim() === "") return null;
  const current = Number(raw);
  if (!Number.isFinite(current) || current < 0) return { error: "Enter a valid reading" };
  if (current < previous) return { error: `Lower than previous (${previous})` };
  const usage = round2(current - previous);
  return { usage, amount: round2(usage * rate) };
}

/** Tariff with as many decimals as it was set with (2–4). */
function formatRate(rate: number): string {
  return formatMoney(rate, null, {
    decimals: Math.min(4, Math.max(2, String(rate).split(".")[1]?.length ?? 0)),
  });
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** App-styled checkbox with an indeterminate state (for "select all"). */
function TriCheckbox({
  checked,
  indeterminate = false,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  const state = checked ? true : indeterminate ? "indeterminate" : false;
  return (
    <CheckboxPrimitive.Root
      checked={state}
      disabled={disabled}
      aria-label={label}
      onCheckedChange={(v) => onChange(v === true)}
      onClick={(e) => e.stopPropagation()}
      className="peer inline-flex h-[18px] w-[18px] shrink-0 cursor-pointer items-center justify-center rounded-[5px] border border-slate-300 bg-white shadow-sm transition-colors hover:border-indigo-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-40 data-[state=checked]:border-indigo-600 data-[state=checked]:bg-indigo-600 data-[state=indeterminate]:border-indigo-600 data-[state=indeterminate]:bg-indigo-600 text-white"
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center">
        {state === "indeterminate" ? (
          <Minus className="size-3" strokeWidth={3} />
        ) : (
          <Check className="size-3" strokeWidth={3} />
        )}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

function Badge({
  tone,
  children,
  title,
}: {
  tone: "slate" | "indigo" | "emerald" | "amber" | "rose";
  children: React.ReactNode;
  title?: string;
}) {
  const tones = {
    slate: "bg-slate-100 text-slate-600 ring-slate-200",
    indigo: "bg-indigo-50 text-indigo-700 ring-indigo-100",
    emerald: "bg-emerald-50 text-emerald-700 ring-emerald-100",
    amber: "bg-amber-50 text-amber-700 ring-amber-100",
    rose: "bg-rose-50 text-rose-700 ring-rose-100",
  } as const;
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1",
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}

function StatTile({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  sub: string;
  tone?: "default" | "primary" | "danger" | "success";
}) {
  return (
    <div
      className={cn(
        "rounded-xl border px-4 py-3 shadow-sm",
        tone === "primary" && "border-indigo-100 bg-indigo-50/60",
        tone === "danger" && "border-rose-100 bg-rose-50/60",
        tone === "success" && "border-emerald-100 bg-emerald-50/50",
        tone === "default" && "border-slate-200 bg-white",
      )}
    >
      <p
        className={cn(
          "text-[11px] font-medium uppercase tracking-wide",
          tone === "primary"
            ? "text-indigo-500"
            : tone === "danger"
              ? "text-rose-500"
              : tone === "success"
                ? "text-emerald-600"
                : "text-slate-400",
        )}
      >
        {label}
      </p>
      <p
        className={cn(
          "mt-1 text-xl font-semibold tabular-nums",
          tone === "primary"
            ? "text-indigo-900"
            : tone === "danger"
              ? "text-rose-700"
              : tone === "success"
                ? "text-emerald-800"
                : "text-slate-900",
        )}
      >
        {value}
      </p>
      <p className="text-[11px] text-slate-400">{sub}</p>
    </div>
  );
}

export function RecordReadingsSheet() {
  const queryClient = useQueryClient();
  const portal = usePortal();
  const [buildingId, setBuildingId] = useState("");
  const [period, setPeriod] = useState(previousMonthPeriod);
  const [defaultReadingDate, setDefaultReadingDate] = useState(todayIso);
  const [readings, setReadings] = useState<Record<ChargeKey, string>>({});
  const [serials, setSerials] = useState<Record<ChargeKey, string>>({});
  const [readingDates, setReadingDates] = useState<Record<string, string>>({});
  const [wasteOn, setWasteOn] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [failures, setFailures] = useState<Record<ChargeKey, string>>({});
  const [recorded, setRecorded] = useState<Record<ChargeKey, RecordedCharge>>({});
  const [search, setSearch] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [summary, setSummary] = useState<SubmitSummary | null>(null);

  const tableRef = useRef<HTMLDivElement>(null);
  const actionRowRef = useRef<HTMLDivElement>(null);
  const [actionRowHidden, setActionRowHidden] = useState(false);

  // Show the compact fixed action bar once the header's Record button scrolls away.
  useEffect(() => {
    const el = actionRowRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setActionRowHidden(!entry.isIntersecting), {
      rootMargin: "-76px 0px 0px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const resetSheet = () => {
    setReadings({});
    setSerials({});
    setReadingDates({});
    setWasteOn(new Set());
    setSelected(new Set());
    setFailures({});
    setRecorded({});
  };

  const { data: buildings = [] } = useQuery({
    queryKey: ["utility-charges", "buildings"],
    queryFn: async () => {
      const res = await apiFetch<BuildingOption[]>("/api/v1/admin/buildings");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const allBuildings = buildingId === ALL_BUILDINGS;

  const {
    data: units = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ["utility-charges", "units", buildingId],
    enabled: !!buildingId,
    queryFn: async () => {
      const res = await apiFetch<UtilityChargeUnitRow[]>(
        allBuildings
          ? "/api/v1/admin/financial/utility-charges/units"
          : `/api/v1/admin/financial/utility-charges/units?buildingId=${encodeURIComponent(buildingId)}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return sortByUnit(
        res.data || [],
        (u) => u.building.name,
        (u) => u.unitNumber,
      );
    },
  });

  // Billable types on the sheet = those an in-house provider has rates for.
  const meteredTypes = useMemo(
    () => METERED_TYPES.filter((t) => units.some((u) => u.rates[t])),
    [units],
  );
  const hasWaste = units.some((u) => u.rates.WASTE);
  const hasProvider = meteredTypes.length > 0 || hasWaste;

  const serialOf = (u: UtilityChargeUnitRow, t: MeteredType) =>
    serials[key(u.unitId, t)] ?? u.meterSerials?.[t] ?? "";
  const readingDateOf = (unitId: string) => readingDates[unitId] ?? defaultReadingDate;

  /** Does this unit have anything entered (a reading or the waste fee)? */
  const hasInput = (
    unitId: string,
    nextReadings: Record<ChargeKey, string> = readings,
    nextWaste: Set<string> = wasteOn,
  ) =>
    METERED_TYPES.some((t) => (nextReadings[key(unitId, t)] ?? "").trim() !== "") ||
    nextWaste.has(unitId);

  const rowPricing = (u: UtilityChargeUnitRow) => {
    const lines: Partial<Record<UtilityChargeType, PricedLine>> = {};
    let total = 0;
    for (const t of meteredTypes) {
      const rate = u.rates[t];
      if (!rate || recorded[key(u.unitId, t)] !== undefined) continue;
      const priced = priceMetered(
        u.previousReadings[t] ?? 0,
        readings[key(u.unitId, t)] ?? "",
        rate.ratePerUnit ?? 0,
      );
      if (!priced) continue;
      if ("error" in priced) {
        lines[t] = { error: priced.error };
      } else {
        lines[t] = priced;
        total += priced.amount;
      }
    }
    const waste = u.rates.WASTE;
    if (waste && wasteOn.has(u.unitId) && recorded[key(u.unitId, "WASTE")] === undefined) {
      lines.WASTE = { amount: round2(waste.fixedAmount ?? 0) };
      total += waste.fixedAmount ?? 0;
    }
    return { lines, total: round2(total) };
  };

  const rows = units.map((u) => {
    const priced = rowPricing(u);
    const billable: UtilityChargeType[] = [
      ...meteredTypes.filter((t) => u.rates[t]),
      ...(u.rates.WASTE ? (["WASTE"] as const) : []),
    ];
    const pendingMeters = meteredTypes.filter(
      (t) => u.rates[t] && recorded[key(u.unitId, t)] === undefined,
    );
    return {
      unit: u,
      ...priced,
      billable,
      done: billable.length > 0 && billable.every((t) => recorded[key(u.unitId, t)] !== undefined),
      missing: pendingMeters.length > 0,
      errors: Object.values(priced.lines).filter((l) => l?.error).length,
      isSelected: selected.has(u.unitId),
    };
  });
  type SheetRow = (typeof rows)[number];

  const selectedRows = rows.filter((r) => r.isSelected && !r.done);
  const charges = selectedRows.flatMap(({ unit, lines }) =>
    (Object.keys(lines) as UtilityChargeType[])
      .filter((t) => !lines[t]?.error)
      .map((t) => {
        if (t === "WASTE") return { unitId: unit.unitId, type: t };
        const date = readingDateOf(unit.unitId);
        const serial = serialOf(unit, t).trim();
        return {
          unitId: unit.unitId,
          type: t,
          currentReading: Number(readings[key(unit.unitId, t)]),
          ...(date ? { readingDate: new Date(`${date}T00:00:00.000Z`).toISOString() } : {}),
          ...(serial ? { meterSerial: serial } : {}),
        };
      }),
  );
  const readingCount = charges.filter((c) => c.type !== "WASTE").length;
  const wasteCount = charges.length - readingCount;
  const grandTotal = round2(selectedRows.reduce((s, r) => s + r.total, 0));
  const selectedErrors = selectedRows.reduce((s, r) => s + r.errors, 0);
  const allErrors = rows.reduce((s, r) => s + r.errors, 0);
  const periodInvalid = !period.start || !period.end || period.end < period.start;
  const periodLabel = periodInvalid ? "Invalid period" : formatPeriodShort(period.start, period.end);
  const recordedList = Object.values(recorded);
  const recordedInvoices = new Set(
    recordedList.map((r) => r.invoice?.invoiceNumber).filter(Boolean),
  );
  const totalMeters = rows.reduce(
    (s, r) => s + r.billable.filter((t) => t !== "WASTE").length,
    0,
  );
  const enteredMeters = rows.reduce(
    (s, r) =>
      s +
      (Object.entries(r.lines) as [UtilityChargeType, PricedLine][]).filter(
        ([t, l]) => t !== "WASTE" && !l.error,
      ).length,
    0,
  );

  // Visible rows: search + "only missing readings".
  const q = search.trim().toLowerCase();
  const visibleRows = rows.filter((r) => {
    if (onlyMissing && !r.missing) return false;
    if (!q) return true;
    const u = r.unit;
    return [
      u.unitNumber,
      u.tenant?.displayName,
      u.building.name,
      u.meterSerials?.ELECTRICITY,
      u.meterSerials?.WATER,
    ].some((v) => (v ?? "").toLowerCase().includes(q));
  });
  const groups: { id: string; name: string; rows: SheetRow[] }[] = [];
  for (const r of visibleRows) {
    const last = groups[groups.length - 1];
    if (last && last.id === r.unit.building.id) last.rows.push(r);
    else groups.push({ id: r.unit.building.id, name: r.unit.building.name, rows: [r] });
  }
  const buildingGroups = (() => {
    const map = new Map<string, { id: string; name: string; unitIds: string[] }>();
    for (const r of rows) {
      if (r.done) continue;
      const g = map.get(r.unit.building.id) ?? {
        id: r.unit.building.id,
        name: r.unit.building.name,
        unitIds: [],
      };
      g.unitIds.push(r.unit.unitId);
      map.set(g.id, g);
    }
    return [...map.values()];
  })();

  const selectableVisible = visibleRows.filter((r) => !r.done);
  const allVisibleSelected =
    selectableVisible.length > 0 && selectableVisible.every((r) => r.isSelected);
  const someVisibleSelected = selectableVisible.some((r) => r.isSelected);

  const disabledReason = !buildingId
    ? "Choose a building first"
    : periodInvalid
      ? "Pick a valid billing period"
      : isLoading
        ? "Loading units…"
        : units.length === 0 || !hasProvider
          ? "No billable units in this building"
          : selectedRows.length === 0
            ? "Select at least one unit"
            : selectedErrors > 0
              ? `Fix ${plural(selectedErrors, "invalid reading")} first`
              : charges.length === 0
                ? "Enter a reading or add waste for the selected units"
                : null;

  const recordLabel =
    charges.length === 0
      ? "Record readings"
      : readingCount > 0
        ? `Record ${plural(readingCount, "reading")}${wasteCount > 0 ? ` + ${wasteCount} waste` : ""}`
        : `Record ${wasteCount} waste fee${wasteCount === 1 ? "" : "s"}`;

  /** Re-read the charges to learn which Invoice each new one landed on. */
  const resolveInvoices = async (chargeIds: string[]) => {
    const wanted = new Set(chargeIds);
    const found = new Map<string, UtilityChargeRow>();
    for (let page = 1; page <= 10 && found.size < wanted.size; page++) {
      const params = new URLSearchParams({
        ...(allBuildings ? {} : { buildingId }),
        page: String(page),
        limit: "200",
      });
      const res = await apiFetch<UtilityChargeRow[]>(
        `/api/v1/admin/financial/utility-charges?${params.toString()}`,
      );
      if (!res.success) break;
      for (const row of res.data || []) if (wanted.has(row.id)) found.set(row.id, row);
      if (page >= (res.pagination?.totalPages ?? 1)) break;
    }
    setRecorded((prev) => {
      const next = { ...prev };
      for (const [k, r] of Object.entries(next) as [ChargeKey, RecordedCharge][]) {
        if (!wanted.has(r.chargeId)) continue;
        const row = found.get(r.chargeId);
        next[k] = {
          ...r,
          resolved: true,
          invoice: row?.invoice
            ? { id: row.invoice.id, invoiceNumber: row.invoice.invoiceNumber }
            : null,
        };
      }
      return next;
    });
  };

  const submitMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<BulkChargeResult>(
        "/api/v1/admin/financial/utility-charges/bulk",
        {
          method: "POST",
          body: JSON.stringify({
            periodStart: new Date(`${period.start}T00:00:00.000Z`).toISOString(),
            periodEnd: new Date(`${period.end}T00:00:00.000Z`).toISOString(),
            charges,
          }),
        },
      );
      if (!res.data) throw new Error(formatApiError(res.error) || "Failed to record charges");
      return res.data;
    },
    onSuccess: (result) => {
      setConfirmOpen(false);
      const nextFailures: Record<ChargeKey, string> = {};
      for (const f of result.failures) nextFailures[key(f.unitId, f.type)] = f.error;
      setFailures(nextFailures);
      setRecorded((prev) => {
        const next = { ...prev };
        for (const s of result.successes) {
          next[key(s.unitId, s.type)] = { chargeId: s.chargeId, amount: s.amount };
        }
        return next;
      });
      setReadings((prev) => {
        const next = { ...prev };
        for (const s of result.successes) delete next[key(s.unitId, s.type)];
        return next;
      });
      // Rows that went through cleanly leave the selection; failed rows stay for a retry.
      const failedUnits = new Set(result.failures.map((f) => f.unitId));
      setSelected((prev) => new Set([...prev].filter((id) => failedUnits.has(id))));
      if (result.successes.length) {
        void resolveInvoices(result.successes.map((s) => s.chargeId));
      }
      queryClient.invalidateQueries({ queryKey: ["utility-charges", "list"] });
      queryClient.invalidateQueries({ queryKey: ["financial-invoices"] });
      const unitLabel = (unitId: string) => {
        const u = units.find((x) => x.unitId === unitId);
        return u ? (allBuildings ? `${u.building.name} · ${u.unitNumber}` : u.unitNumber) : "Unit";
      };
      const billedRows = result.successes.filter((s) => s.amount > 0);
      setSummary({
        createdCount: result.createdCount,
        failedCount: result.failedCount,
        billed: billedRows.length,
        notBilled: result.createdCount - billedRows.length,
        billedTotal: round2(billedRows.reduce((s, r) => s + r.amount, 0)),
        chargeIds: result.successes.map((s) => s.chargeId),
        failures: result.failures.map((f) => ({
          label: unitLabel(f.unitId),
          type: f.type,
          error: f.error,
        })),
      });
    },
    onError: (e) => {
      setConfirmOpen(false);
      adminToast({
        title: "Could not record charges",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      });
    },
  });

  const clearFailure = (k: ChargeKey) =>
    setFailures((prev) => {
      if (!(k in prev)) return prev;
      const next = { ...prev };
      delete next[k];
      return next;
    });

  const setRowSelected = (unitIds: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of unitIds) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const setReading = (unitId: string, type: UtilityChargeType, value: string) => {
    const nextReadings = { ...readings, [key(unitId, type)]: value };
    setReadings(nextReadings);
    clearFailure(key(unitId, type));
    // Typing a reading selects the row; clearing the last input unselects it.
    setRowSelected([unitId], hasInput(unitId, nextReadings));
  };

  const toggleWaste = (unitId: string, on: boolean) => {
    const next = new Set(wasteOn);
    if (on) next.add(unitId);
    else next.delete(unitId);
    setWasteOn(next);
    clearFailure(key(unitId, "WASTE"));
    setRowSelected([unitId], hasInput(unitId, readings, next));
  };

  const wasteEligible = (r: SheetRow) =>
    !!r.unit.rates.WASTE && recorded[key(r.unit.unitId, "WASTE")] === undefined;

  const addWasteTo = (target: SheetRow[], select: boolean) => {
    const ids = target.filter(wasteEligible).map((r) => r.unit.unitId);
    if (ids.length === 0) return;
    setWasteOn((prev) => new Set([...prev, ...ids]));
    if (select) setRowSelected(ids, true);
  };

  const removeWasteFrom = (target: SheetRow[]) => {
    const ids = new Set(target.map((r) => r.unit.unitId));
    const next = new Set([...wasteOn].filter((id) => !ids.has(id)));
    setWasteOn(next);
    setSelected((prev) => new Set([...prev].filter((id) => hasInput(id, readings, next))));
  };

  const selectWhere = (pred: (r: SheetRow) => boolean) =>
    setSelected(new Set(rows.filter((r) => !r.done && pred(r)).map((r) => r.unit.unitId)));

  /** Enter / Shift+Enter moves between current-reading inputs, top to bottom. */
  const onReadingKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const inputs = Array.from(
      tableRef.current?.querySelectorAll<HTMLInputElement>("input[data-reading-input]") ?? [],
    );
    const i = inputs.indexOf(e.currentTarget);
    const next = inputs[e.shiftKey ? i - 1 : i + 1];
    if (next) {
      next.focus();
      next.select();
    } else {
      e.currentTarget.blur();
    }
  };

  const onPeriodChange = () => {
    setRecorded({});
    setFailures({});
  };

  const renderRecorded = (r: RecordedCharge) => {
    if (!(r.amount > 0)) {
      return (
        <Badge tone="slate">
          <MinusCircle className="size-3" />
          No usage · not billed
        </Badge>
      );
    }
    if (r.invoice) {
      return (
        <span className="inline-flex flex-wrap items-center gap-1">
          <Badge tone="emerald">
            <CheckCircle2 className="size-3" />
            Invoiced
          </Badge>
          <Link
            href={`/dashboard/admin/financial/invoices/${r.invoice.id}`}
            className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-700 underline-offset-2 hover:underline"
          >
            <FileText className="size-3 text-slate-400" />
            {r.invoice.invoiceNumber}
          </Link>
        </span>
      );
    }
    return r.resolved ? (
      <Badge tone="emerald">
        <CheckCircle2 className="size-3" />
        Recorded
      </Badge>
    ) : (
      <Badge tone="emerald">
        <Loader2 className="size-3 animate-spin" />
        Invoicing…
      </Badge>
    );
  };

  const recordButton = (className?: string) => (
    <Button
      className={cn("h-9 bg-indigo-600 hover:bg-indigo-500", className)}
      disabled={!!disabledReason || submitMutation.isPending}
      title={disabledReason ?? undefined}
      onClick={() => setConfirmOpen(true)}
    >
      {submitMutation.isPending ? (
        <>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Recording…
        </>
      ) : (
        <>
          <Receipt className="mr-2 h-4 w-4" />
          {recordLabel}
        </>
      )}
    </Button>
  );

  const liveSummary = (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-slate-600">
      <span>
        <span className="font-semibold tabular-nums text-slate-900">{selectedRows.length}</span>{" "}
        {selectedRows.length === 1 ? "unit" : "units"} ·{" "}
        <span className="font-semibold tabular-nums text-slate-900">{charges.length}</span>{" "}
        {charges.length === 1 ? "charge" : "charges"} ·{" "}
        <span className="font-semibold tabular-nums text-slate-900">{formatMoney(grandTotal)}</span>
      </span>
      {selectedErrors > 0 && (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-600">
          <AlertTriangle className="size-3.5" />
          {plural(selectedErrors, "error")}
        </span>
      )}
    </span>
  );

  const showSheet = !!buildingId && !error && !isLoading && units.length > 0 && hasProvider;
  const resultCharges = summary
    ? recordedList.filter((r) => summary.chargeIds.includes(r.chargeId))
    : [];
  const resultInvoices = [
    ...new Map(
      resultCharges.filter((r) => r.invoice).map((r) => [r.invoice!.id, r.invoice!]),
    ).values(),
  ];
  const resultResolving = resultCharges.some((r) => r.amount > 0 && !r.resolved);
  const colCount = 9;

  return (
    <div className="space-y-5 pb-28 sm:pb-6">
      {/* Header — title, period, building and the primary Record action */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div
          ref={actionRowRef}
          className="flex flex-col gap-4 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="flex min-w-0 items-start gap-3">
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0 border-slate-200"
              asChild
            >
              <Link href="/dashboard/admin/financial/utility-charges" aria-label="Back to utility charges">
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
            <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 sm:flex">
              <Gauge className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                Record meter readings
              </h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500">
                <span className="font-medium text-slate-700">{periodLabel}</span>
                <span className="text-slate-300">·</span>
                {liveSummary}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-stretch gap-1 sm:items-end">
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="ghost" className="h-9 text-slate-600">
                <Link href="/dashboard/admin/reports/meter-readings">
                  <FileSpreadsheet className="mr-2 h-4 w-4" />
                  Report
                </Link>
              </Button>
              {recordButton("flex-1 sm:flex-none")}
            </div>
            {disabledReason && !submitMutation.isPending && (
              <p className="text-[11px] text-slate-400 sm:text-right">{disabledReason}</p>
            )}
          </div>
        </div>
        <div className="grid gap-4 border-t border-slate-100 bg-slate-50/60 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.8fr)]">
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <Building2 className="h-3.5 w-3.5 text-slate-400" />
              Building <span className="text-red-500">*</span>
            </Label>
            <SearchableSelect
              value={buildingId}
              onValueChange={(v) => {
                setBuildingId(v);
                resetSheet();
              }}
              placeholder="Select building"
              searchPlaceholder="Search buildings…"
              emptyText="No buildings found."
              options={[
                ...(buildings.length > 1 ? [{ value: ALL_BUILDINGS, label: "All buildings" }] : []),
                ...buildings.map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
          </div>
          <ChargePeriodPicker
            value={period}
            invalid={periodInvalid}
            onChange={(next) => {
              setPeriod(next);
              onPeriodChange();
            }}
          />
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-700">Reading date</Label>
            <DateInput
              value={defaultReadingDate}
              onChange={(e) => setDefaultReadingDate(e.target.value)}
              className="bg-white"
            />
            <p className="text-[11px] text-slate-400">Default for every unit; change per unit below.</p>
          </div>
        </div>
      </div>

      {/* Summary strip */}
      {showSheet && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <StatTile
            label="Selected"
            value={
              <>
                {selectedRows.length}
                <span className="text-sm font-normal text-slate-400"> / {rows.filter((r) => !r.done).length}</span>
              </>
            }
            sub="units to record"
          />
          <StatTile
            label="Readings entered"
            value={
              <>
                {enteredMeters}
                <span className="text-sm font-normal text-slate-400"> / {totalMeters}</span>
              </>
            }
            sub="meters on the sheet"
          />
          <StatTile
            label="Needs attention"
            value={allErrors + Object.keys(failures).length}
            sub={allErrors > 0 ? "readings below previous" : "invalid or failed"}
            tone={allErrors + Object.keys(failures).length > 0 ? "danger" : "default"}
          />
          <StatTile
            label="Recorded"
            value={recordedList.length}
            sub={
              recordedInvoices.size > 0
                ? `on ${plural(recordedInvoices.size, "invoice")}`
                : "this session"
            }
            tone={recordedList.length > 0 ? "success" : "default"}
          />
          <StatTile
            label="Total to bill"
            value={formatMoney(grandTotal)}
            sub="selected charges"
            tone="primary"
          />
        </div>
      )}

      <PlacementHelp />

      {/* Sheet */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {!buildingId ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Building2 className="mb-3 h-12 w-12 text-slate-300" />
            <p className="font-medium text-slate-700">Choose a building</p>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Its occupied units load here with their last meter readings and tariffs.
            </p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center bg-red-50 px-6 py-12 text-center">
            <AlertTriangle className="mb-3 h-10 w-10 text-red-500" />
            <h3 className="text-sm font-semibold text-red-900">Could not load units</h3>
            <p className="mt-1 text-sm text-red-700">{(error as Error).message}</p>
          </div>
        ) : isLoading ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-9 w-full" />
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : units.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Building2 className="mb-3 h-12 w-12 text-slate-300" />
            <p className="font-medium text-slate-700">No occupied units</p>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              {allBuildings ? "There are" : "This building has"} no units with an active lease to bill.
            </p>
          </div>
        ) : !hasProvider ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Zap className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">
              No in-house Utility Provider for this building
            </h2>
            <p className="mt-1 max-w-md text-sm text-slate-500">
              To bill utilities from here, set up an in-house Utility Provider (your own
              company&apos;s utility) with a rate per unit for electricity or water, or a
              fixed waste fee, and assign it to this building under Utilities.
            </p>
            {portal.kind === "admin" && (
              <Button asChild variant="outline" className="mt-4">
                <Link href="/dashboard/admin/utilities">
                  <Settings2 className="mr-2 h-4 w-4" />
                  Go to Utilities
                </Link>
              </Button>
            )}
          </div>
        ) : (
          <>
            {/* Toolbar */}
            <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative sm:w-72">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search unit, tenant or meter…"
                    className="h-9 pl-9 pr-8"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                  <TriCheckbox checked={onlyMissing} onChange={setOnlyMissing} />
                  Only missing readings
                </label>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-500">Quick select</span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  {[
                    { label: "All", run: () => selectWhere(() => true) },
                    { label: "With readings", run: () => selectWhere((r) => hasInput(r.unit.unitId)) },
                    { label: "Missing", run: () => selectWhere((r) => r.missing) },
                    { label: "None", run: () => setSelected(new Set()) },
                  ].map((o) => (
                    <button
                      key={o.label}
                      type="button"
                      onClick={o.run}
                      className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900 hover:shadow-sm"
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Contextual selection bar */}
            {selectedRows.length > 0 && (
              <div className="flex flex-col gap-2 border-b border-indigo-100 bg-indigo-50/70 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 text-sm text-indigo-900">
                  <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-indigo-600 px-2 text-xs font-semibold tabular-nums text-white">
                    {selectedRows.length}
                  </span>
                  <span className="font-medium">
                    {selectedRows.length === 1 ? "unit" : "units"} selected
                  </span>
                  <span className="text-indigo-300">·</span>
                  <span className="font-semibold tabular-nums">
                    {formatMoney(round2(selectedRows.reduce((sum, r) => sum + r.total, 0)))}
                  </span>
                  {selectedRows.length < selectableVisible.length && (
                    <button
                      type="button"
                      onClick={() =>
                        setRowSelected(selectableVisible.map((r) => r.unit.unitId), true)
                      }
                      className="ml-1 text-xs font-medium text-indigo-600 underline-offset-2 hover:underline"
                    >
                      Select all {selectableVisible.length}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {hasWaste && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 border-indigo-200 bg-white text-xs text-indigo-700 hover:bg-indigo-50"
                        onClick={() => addWasteTo(selectedRows, false)}
                      >
                        <Trash2 className="mr-1.5 size-3.5" />
                        Add waste fee
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 border-indigo-200 bg-white text-xs text-slate-600 hover:bg-slate-50"
                        disabled={!selectedRows.some((r) => wasteOn.has(r.unit.unitId))}
                        onClick={() => removeWasteFrom(selectedRows)}
                      >
                        Remove waste fee
                      </Button>
                    </>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 text-xs text-slate-500 hover:text-slate-900"
                    onClick={() => setSelected(new Set())}
                  >
                    <X className="mr-1 size-3.5" />
                    Clear selection
                  </Button>
                </div>
              </div>
            )}

            {visibleRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <Search className="mb-3 h-12 w-12 text-slate-300" />
                <p className="font-medium text-slate-700">No matching units</p>
                <p className="mt-1 text-sm text-slate-500">
                  {onlyMissing && !q
                    ? "Every unit's readings are recorded for this period."
                    : "Try a different search or clear the filters."}
                </p>
              </div>
            ) : (
              <div ref={tableRef} className="overflow-x-auto">
                <table className="w-full min-w-[1040px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-left text-[11px] uppercase tracking-wide text-slate-500">
                      <th className="w-10 px-4 py-2.5">
                        <TriCheckbox
                          label="Select all visible units"
                          checked={allVisibleSelected}
                          indeterminate={someVisibleSelected}
                          disabled={selectableVisible.length === 0}
                          onChange={(on) =>
                            setRowSelected(
                              selectableVisible.map((r) => r.unit.unitId),
                              on,
                            )
                          }
                        />
                      </th>
                      <th className="px-3 py-2.5 font-medium">Unit · Tenant</th>
                      <th className="px-3 py-2.5 font-medium">Utility</th>
                      <th className="px-3 py-2.5 text-right font-medium">Previous</th>
                      <th className="px-3 py-2.5 font-medium">Current</th>
                      <th className="px-3 py-2.5 text-right font-medium">Used</th>
                      <th className="px-3 py-2.5 text-right font-medium">Rate</th>
                      <th className="px-3 py-2.5 text-right font-medium">Amount</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((g) => {
                      const groupSelectable = g.rows.filter((r) => !r.done);
                      const groupAll =
                        groupSelectable.length > 0 && groupSelectable.every((r) => r.isSelected);
                      const groupSome = groupSelectable.some((r) => r.isSelected);
                      const groupTotal = round2(
                        g.rows.filter((r) => r.isSelected).reduce((s, r) => s + r.total, 0),
                      );
                      return (
                        <Fragment key={g.id}>
                          <tr className="border-b border-slate-200 bg-slate-100/70">
                            <td className="px-4 py-1.5">
                              <TriCheckbox
                                label={`Select all units in ${g.name}`}
                                checked={groupAll}
                                indeterminate={groupSome}
                                disabled={groupSelectable.length === 0}
                                onChange={(on) =>
                                  setRowSelected(
                                    groupSelectable.map((r) => r.unit.unitId),
                                    on,
                                  )
                                }
                              />
                            </td>
                            <td colSpan={colCount - 3} className="px-3 py-1.5 text-xs font-semibold text-slate-700">
                              <span className="inline-flex items-center gap-1.5">
                                <Building2 className="size-3.5 text-slate-400" />
                                {g.name}
                                <span className="font-normal text-slate-400">
                                  · {plural(g.rows.length, "unit")}
                                  {groupSome && ` · ${g.rows.filter((r) => r.isSelected).length} selected`}
                                </span>
                              </span>
                            </td>
                            <td className="px-3 py-1.5 text-right text-xs font-semibold tabular-nums text-slate-700">
                              {groupTotal > 0 ? formatMoney(groupTotal) : ""}
                            </td>
                            <td />
                          </tr>
                          {g.rows.map((r) => (
                            <UnitRows
                              key={r.unit.unitId}
                              row={r}
                              colCount={colCount}
                              readingDate={readingDateOf(r.unit.unitId)}
                              onReadingDate={(v) =>
                                setReadingDates((prev) => ({ ...prev, [r.unit.unitId]: v }))
                              }
                              onSelect={(on) => setRowSelected([r.unit.unitId], on)}
                              renderLine={(t) => {
                                const u = r.unit;
                                const k = key(u.unitId, t);
                                const done = recorded[k];
                                const failure = failures[k];
                                const line = r.lines[t];
                                const tone = CHARGE_TONES[t];
                                const Icon = TYPE_ICON[t];
                                const rate = u.rates[t];
                                const utilityCell = (
                                  <td className="px-3 py-2">
                                    <span
                                      className={cn(
                                        "inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium ring-1",
                                        tone.bg,
                                        tone.text,
                                        tone.ring,
                                      )}
                                    >
                                      <Icon className="size-3.5" />
                                      {UTILITY_TYPE_LABEL[t]}
                                    </span>
                                  </td>
                                );
                                const status = done ? (
                                  renderRecorded(done)
                                ) : failure ? (
                                  <span className="flex flex-col gap-0.5">
                                    <Badge tone="rose" title={failure}>
                                      <XCircle className="size-3" />
                                      Failed
                                    </Badge>
                                    <span className="max-w-[14rem] text-[11px] text-rose-600">{failure}</span>
                                  </span>
                                ) : line?.error ? (
                                  <Badge tone="rose">
                                    <AlertTriangle className="size-3" />
                                    Check reading
                                  </Badge>
                                ) : line ? (
                                  !r.isSelected ? (
                                    <span className="text-xs text-slate-400">Not selected</span>
                                  ) : line.usage === 0 ? (
                                    <Badge tone="slate">No usage · not billed</Badge>
                                  ) : (
                                    <Badge tone="indigo">Ready</Badge>
                                  )
                                ) : (
                                  <span className="text-xs text-slate-300">—</span>
                                );

                                if (t === "WASTE") {
                                  const fee = rate?.fixedAmount ?? 0;
                                  return (
                                    <>
                                      {utilityCell}
                                      <td className="px-3 py-2 text-right text-xs text-slate-300">—</td>
                                      <td className="px-3 py-2">
                                        {done ? null : (
                                          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                                            <TriCheckbox
                                              checked={wasteOn.has(u.unitId)}
                                              onChange={(v) => toggleWaste(u.unitId, v)}
                                              label={`Bill waste fee for ${u.unitNumber}`}
                                            />
                                            Bill fee
                                          </label>
                                        )}
                                      </td>
                                      <td className="px-3 py-2 text-right text-xs text-slate-300">—</td>
                                      <td className="px-3 py-2 text-right text-xs tabular-nums text-slate-500">flat</td>
                                      <td
                                        className={cn(
                                          "px-3 py-2 text-right tabular-nums",
                                          done
                                            ? "text-slate-500"
                                            : line
                                              ? cn("font-semibold", tone.text)
                                              : "text-slate-300",
                                        )}
                                      >
                                        {formatMoney(done ? done.amount : fee)}
                                      </td>
                                      <td className="px-4 py-2">{status}</td>
                                    </>
                                  );
                                }

                                const mt = t as MeteredType;
                                const previous = u.previousReadings[mt] ?? 0;
                                return (
                                  <>
                                    {utilityCell}
                                    <td className="px-3 py-2 text-right tabular-nums text-slate-500">
                                      {previous.toLocaleString()}
                                    </td>
                                    <td className="px-3 py-2">
                                      {done ? (
                                        <span className="text-xs text-slate-400">Recorded</span>
                                      ) : (
                                        <div className="space-y-0.5">
                                          <Input
                                            data-reading-input
                                            type="number"
                                            min={0}
                                            step="any"
                                            inputMode="decimal"
                                            enterKeyHint="next"
                                            placeholder="Current"
                                            aria-label={`${UTILITY_TYPE_LABEL[t]} current reading for ${u.unitNumber}`}
                                            aria-invalid={!!(line?.error || failure)}
                                            value={readings[k] ?? ""}
                                            onChange={(e) => setReading(u.unitId, t, e.target.value)}
                                            onKeyDown={onReadingKeyDown}
                                            className={cn(
                                              "h-8 w-28 bg-white px-2 text-right tabular-nums",
                                              line?.error || failure
                                                ? "border-red-400 bg-red-50 text-red-700 focus-visible:ring-red-300"
                                                : line && cn(tone.bg, tone.border),
                                            )}
                                          />
                                          {line?.error && (
                                            <p className="text-[11px] text-red-600">{line.error}</p>
                                          )}
                                        </div>
                                      )}
                                    </td>
                                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                                      {line && !line.error ? (
                                        <>
                                          {line.usage?.toLocaleString()}
                                          <span className="ml-1 text-[11px] text-slate-400">
                                            {rate?.unitLabel || "units"}
                                          </span>
                                        </>
                                      ) : (
                                        <span className="text-slate-300">—</span>
                                      )}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2 text-right text-xs tabular-nums text-slate-500">
                                      {formatRate(rate?.ratePerUnit ?? 0)}
                                      <span className="text-slate-400">/{rate?.unitLabel || "unit"}</span>
                                    </td>
                                    <td
                                      className={cn(
                                        "px-3 py-2 text-right tabular-nums",
                                        done
                                          ? "text-slate-500"
                                          : line && !line.error
                                            ? cn("font-semibold", tone.text)
                                            : "text-slate-300",
                                      )}
                                    >
                                      {done
                                        ? formatMoney(done.amount)
                                        : line && !line.error
                                          ? formatMoney(line.amount ?? 0)
                                          : "—"}
                                    </td>
                                    <td className="px-4 py-2">{status}</td>
                                  </>
                                );
                              }}
                            />
                          ))}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
                <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">
                  Tip: press <kbd className="rounded border border-slate-200 bg-slate-50 px-1">Enter</kbd> to
                  jump to the next reading, <kbd className="rounded border border-slate-200 bg-slate-50 px-1">Shift</kbd>
                  +<kbd className="rounded border border-slate-200 bg-slate-50 px-1">Enter</kbd> to go back. Only
                  selected units are recorded — typing a reading selects its unit.
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Compact action bar, pinned under the navbar once the header scrolls away (sm+) */}
      {showSheet && (
        <div
          className={cn(
            "fixed inset-x-0 z-40 hidden px-4 pt-2 transition-all duration-200 sm:block md:left-[var(--sidebar-width,15.625rem)] md:px-8",
            actionRowHidden
              ? "translate-y-0 opacity-100"
              : "pointer-events-none -translate-y-3 opacity-0",
          )}
          style={{ top: "calc(var(--banner-height, 0px) + 60px)" }}
          aria-hidden={!actionRowHidden}
        >
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-2.5 shadow-lg backdrop-blur">
            <div className="flex min-w-0 items-center gap-3">
              <ClipboardList className="hidden h-4 w-4 shrink-0 text-slate-400 lg:block" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">
                  Readings · {periodLabel}
                  <span className="ml-1.5 font-normal text-slate-400">
                    {allBuildings
                      ? "All buildings"
                      : buildings.find((b) => b.id === buildingId)?.name}
                  </span>
                </p>
                {liveSummary}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {disabledReason && (
                <span className="hidden text-[11px] text-slate-400 xl:inline">{disabledReason}</span>
              )}
              {recordButton()}
            </div>
          </div>
        </div>
      )}

      {/* Mobile: always-visible bottom bar */}
      {showSheet && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-4px_12px_rgba(15,23,42,0.06)] backdrop-blur sm:hidden">
          <div className="mb-2 flex items-center justify-between gap-2">
            {liveSummary}
          </div>
          {recordButton("w-full")}
          {disabledReason && !submitMutation.isPending && (
            <p className="mt-1 text-center text-[11px] text-slate-400">{disabledReason}</p>
          )}
        </div>
      )}

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={(o) => !submitMutation.isPending && setConfirmOpen(o)}
        title={`Record ${plural(charges.length, "charge")}?`}
        description={
          <>
            <p>
              <span className="font-medium text-slate-900">{periodLabel}</span> ·{" "}
              {plural(selectedRows.length, "unit")}
              {allBuildings
                ? " across all buildings"
                : ` in ${buildings.find((b) => b.id === buildingId)?.name ?? "this building"}`}
            </p>
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-center">
              <div>
                <p className="text-[11px] uppercase tracking-wide text-slate-400">Readings</p>
                <p className="text-lg font-semibold tabular-nums text-slate-900">{readingCount}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wide text-slate-400">Waste</p>
                <p className="text-lg font-semibold tabular-nums text-slate-900">{wasteCount}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wide text-indigo-500">Total</p>
                <p className="text-lg font-semibold tabular-nums text-indigo-900">
                  {formatMoney(grandTotal)}
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Each charge is invoiced to the tenant straight away. Zero-usage readings are
              recorded but not billed.
            </p>
          </>
        }
        confirmLabel={recordLabel}
        loading={submitMutation.isPending}
        loadingLabel="Recording…"
        preventAutoClose
        onConfirm={() => submitMutation.mutate()}
      />

      <Dialog open={!!summary} onOpenChange={(o) => !o && setSummary(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {summary && summary.failedCount === 0 ? (
                <CheckCircle2 className="size-5 text-emerald-600" />
              ) : (
                <AlertTriangle className="size-5 text-amber-600" />
              )}
              {summary?.failedCount
                ? `${summary.createdCount} recorded, ${summary.failedCount} failed`
                : `${plural(summary?.createdCount ?? 0, "charge")} recorded`}
            </DialogTitle>
            <DialogDescription>
              {periodLabel}
              {summary && summary.notBilled > 0
                ? ` · ${summary.notBilled} with no usage (recorded, not billed)`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {summary && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-slate-200 px-3 py-2">
                  <p className="text-[11px] uppercase tracking-wide text-slate-400">Invoiced</p>
                  <p className="text-lg font-semibold tabular-nums text-slate-900">{summary.billed}</p>
                </div>
                <div className="rounded-lg border border-slate-200 px-3 py-2">
                  <p className="text-[11px] uppercase tracking-wide text-slate-400">Failed</p>
                  <p
                    className={cn(
                      "text-lg font-semibold tabular-nums",
                      summary.failedCount > 0 ? "text-rose-700" : "text-slate-900",
                    )}
                  >
                    {summary.failedCount}
                  </p>
                </div>
                <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2">
                  <p className="text-[11px] uppercase tracking-wide text-indigo-500">Billed</p>
                  <p className="text-lg font-semibold tabular-nums text-indigo-900">
                    {formatMoney(summary.billedTotal)}
                  </p>
                </div>
              </div>
              {(resultInvoices.length > 0 || resultResolving) && (
                <div>
                  <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
                    Invoices
                  </p>
                  <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                    {resultInvoices.map((inv) => (
                      <Link
                        key={inv.id}
                        href={`/dashboard/admin/financial/invoices/${inv.id}`}
                        className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-xs text-emerald-700 ring-1 ring-emerald-100 hover:bg-emerald-100"
                      >
                        {inv.invoiceNumber}
                      </Link>
                    ))}
                    {resultResolving && (
                      <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                        <Loader2 className="size-3 animate-spin" />
                        Finding invoices…
                      </span>
                    )}
                  </div>
                </div>
              )}
              {summary.failures.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
                    Not recorded
                  </p>
                  <ul className="max-h-48 space-y-1.5 overflow-y-auto">
                    {summary.failures.map((f, i) => (
                      <li
                        key={`${f.label}-${f.type}-${i}`}
                        className="flex gap-2 rounded-md bg-red-50 px-2.5 py-1.5 text-xs text-red-800"
                      >
                        <XCircle className="mt-0.5 size-3.5 shrink-0" />
                        <span>
                          <span className="font-semibold">
                            {f.label} · {UTILITY_TYPE_LABEL[f.type]}
                          </span>{" "}
                          — {f.error}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    These rows stay selected on the sheet so you can fix and retry.
                  </p>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSummary(null)}>
              Keep recording
            </Button>
            <Button asChild className="bg-indigo-600 hover:bg-indigo-500">
              <Link href="/dashboard/admin/financial/utility-charges">View utility charges</Link>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** One unit's lines (one per billable utility); the unit cell spans them all. */
function UnitRows({
  row,
  colCount,
  readingDate,
  onReadingDate,
  onSelect,
  renderLine,
}: {
  row: {
    unit: UtilityChargeUnitRow;
    billable: UtilityChargeType[];
    total: number;
    done: boolean;
    isSelected: boolean;
  };
  colCount: number;
  readingDate: string;
  onReadingDate: (v: string) => void;
  onSelect: (on: boolean) => void;
  renderLine: (t: UtilityChargeType) => React.ReactNode;
}) {
  const u = row.unit;
  const span = Math.max(1, row.billable.length);
  const hasMeters = row.billable.some((t) => t !== "WASTE");
  const rowTone = row.done
    ? "bg-emerald-50/30"
    : row.isSelected
      ? "bg-indigo-50/60"
      : "bg-white";
  const toggleFromCell = (e: React.MouseEvent) => {
    if (row.done) return;
    if ((e.target as HTMLElement).closest("input,button,a,[role=checkbox]")) return;
    onSelect(!row.isSelected);
  };
  const unitCells = (
    <>
      <td
        rowSpan={span}
        className={cn(
          "border-b border-slate-200 px-4 py-2.5 align-top",
          rowTone,
          row.isSelected && !row.done && "shadow-[inset_3px_0_0_0_rgb(79_70_229)]",
        )}
      >
        <span className="mt-1 block">
          <TriCheckbox
            label={`Select unit ${u.unitNumber}`}
            checked={row.isSelected && !row.done}
            disabled={row.done}
            onChange={onSelect}
          />
        </span>
      </td>
      <td
        rowSpan={span}
        onClick={toggleFromCell}
        className={cn(
          "border-b border-slate-200 px-3 py-2.5 align-top",
          !row.done && "cursor-pointer",
          rowTone,
        )}
      >
        <div className="min-w-[11rem] space-y-1.5">
          <div>
            <p className="font-semibold text-slate-900">{u.unitNumber}</p>
            <p className="truncate text-xs text-slate-500">
              {u.tenant?.displayName || "—"}
              {u.lease?.occupantType === "OWNER" && (
                <span className="ml-1 rounded bg-slate-100 px-1 text-[10px] font-medium text-slate-500">
                  Owner-occupier
                </span>
              )}
            </p>
          </div>
          {hasMeters && !row.done && (
            <DateInput
              aria-label={`Reading date for ${u.unitNumber}`}
              title="Reading date"
              value={readingDate}
              onChange={(e) => onReadingDate(e.target.value)}
              className="h-7 w-[9.5rem] bg-white px-2 text-xs"
            />
          )}
          {row.total > 0 && (
            <p className="text-[11px] tabular-nums text-slate-500">
              Unit total{" "}
              <span className="font-semibold text-slate-900">{formatMoney(row.total)}</span>
            </p>
          )}
        </div>
      </td>
    </>
  );

  if (row.billable.length === 0) {
    return (
      <tr className={rowTone}>
        {unitCells}
        <td colSpan={colCount - 2} className="border-b border-slate-200 px-3 py-2.5 text-xs text-slate-400">
          No in-house rate for this unit&apos;s building — not billed here.
        </td>
      </tr>
    );
  }

  return (
    <>
      {row.billable.map((t, i) => (
        <tr
          key={t}
          className={cn(
            "align-top",
            rowTone,
            i === row.billable.length - 1 ? "border-b border-slate-200" : "border-b border-slate-100",
          )}
        >
          {i === 0 && unitCells}
          {renderLine(t)}
        </tr>
      ))}
    </>
  );
}
