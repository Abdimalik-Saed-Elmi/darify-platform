"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  Droplets,
  FileText,
  Gauge,
  Home,
  Layers,
  Loader2,
  Receipt,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  User,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateFinancialInvoiceCaches } from "@/lib/admin-query-invalidation";
import { formatMoney } from "@/lib/money";
import { sortByUnit } from "@/lib/unit-order";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { FinancialFormShell } from "../../_components/FinancialFormShell";
import { ChargePeriodPicker, type PeriodValue } from "./ChargePeriodPicker";
import {
  formatPeriodShort,
  invoiceDueDateFor,
  monthBounds,
  monthOf,
} from "@/lib/billing-period";
import {
  formatRentPeriodWithMonths,
  rentPeriodMonths,
} from "../../_components/types";
import { DateInput } from "@/components/ui/date-input";

// ---------------------------------------------------------------------------
// Types & constants
// ---------------------------------------------------------------------------

const RENT_PERIODS = [
  { value: "WEEKLY", label: "Weekly" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "SEMI_ANNUALLY", label: "Semi-annually" },
  { value: "ANNUALLY", label: "Annually" },
] as const;

type ChargeKey = "RENT" | "DEPOSIT" | "WATER" | "ELECTRICITY" | "WASTE";
type UtilityType = "ELECTRICITY" | "WATER" | "WASTE";
type MeterType = "ELECTRICITY" | "WATER";

const CHARGE_ORDER: ChargeKey[] = ["RENT", "DEPOSIT", "WATER", "ELECTRICITY", "WASTE"];
const UTILITY_KEYS: UtilityType[] = ["WATER", "ELECTRICITY", "WASTE"];
const METER_TYPES: MeterType[] = ["WATER", "ELECTRICITY"];

type Accent = {
  icon: string;
  iconBg: string;
  selected: string;
  check: string;
  dot: string;
};

const CHARGE_META: Record<
  ChargeKey,
  { label: string; short: string; icon: LucideIcon; accent: Accent }
> = {
  RENT: {
    label: "Rent",
    short: "Rent",
    icon: Home,
    accent: {
      icon: "text-indigo-600",
      iconBg: "bg-indigo-100",
      selected: "border-indigo-400 bg-indigo-50/70 ring-2 ring-indigo-200",
      check: "text-indigo-600",
      dot: "bg-indigo-500",
    },
  },
  DEPOSIT: {
    label: "Security deposit",
    short: "Deposit",
    icon: ShieldCheck,
    accent: {
      icon: "text-violet-600",
      iconBg: "bg-violet-100",
      selected: "border-violet-400 bg-violet-50/70 ring-2 ring-violet-200",
      check: "text-violet-600",
      dot: "bg-violet-500",
    },
  },
  WATER: {
    label: "Water",
    short: "Water",
    icon: Droplets,
    accent: {
      icon: "text-sky-600",
      iconBg: "bg-sky-100",
      selected: "border-sky-400 bg-sky-50/70 ring-2 ring-sky-200",
      check: "text-sky-600",
      dot: "bg-sky-500",
    },
  },
  ELECTRICITY: {
    label: "Electricity",
    short: "Electricity",
    icon: Zap,
    accent: {
      icon: "text-amber-600",
      iconBg: "bg-amber-100",
      selected: "border-amber-400 bg-amber-50/70 ring-2 ring-amber-200",
      check: "text-amber-600",
      dot: "bg-amber-500",
    },
  },
  WASTE: {
    label: "Waste",
    short: "Waste",
    icon: Trash2,
    accent: {
      icon: "text-emerald-600",
      iconBg: "bg-emerald-100",
      selected: "border-emerald-400 bg-emerald-50/70 ring-2 ring-emerald-200",
      check: "text-emerald-600",
      dot: "bg-emerald-500",
    },
  },
};

type ApartmentOption = {
  leaseId: string;
  unitId: string;
  unitNumber: string;
  buildingName: string;
  rentAmount: number;
  /** Period rent (frequency × monthly); preferred for invoice amount. */
  periodRentAmount?: number;
  /** Set when a lease discount lowers the rent of the period: the rent before it, and what it takes off. */
  periodFullRent?: number;
  periodRentDiscount?: number;
  paymentFrequency?: string;
  billingPeriodMonths?: number | null;
  securityDeposit?: number;
  securityDepositAvailable?: boolean;
  /** Current open billing period (from payment-context). */
  suggestedPeriodStart?: string;
  suggestedPeriodEnd?: string;
  suggestedDueDate?: string;
  /** Lease start ("yyyy-MM-dd"): the due date is never before it. */
  leaseStartDate?: string;
  /** Company Invoice Due Day (1–28, default 5). */
  invoiceDueDay?: number;
};

type InHouseRate = {
  utilityCompanyId: string;
  ratePerUnit: number | null;
  fixedAmount: number | null;
  unitLabel: string;
};

type UtilityUnitRow = {
  unitId: string;
  unitNumber: string;
  building: { id: string; name: string };
  meterSerials: { ELECTRICITY: string | null; WATER: string | null };
  lease: { id: string; rentAmount: number; occupantType: string } | null;
  tenant: { id: string; displayName: string } | null;
  rates: Partial<Record<UtilityType, InHouseRate>>;
  previousReadings: Partial<Record<MeterType, number>>;
  pendingCount: number;
  pendingAmount: number;
};

type MeterDraft = { meterSerial: string; readingDate: string; currentReading: string };

type LineItem = {
  key: ChargeKey;
  label: string;
  detail?: string;
  /** Billing Period of this charge ("Aug 2026"); none for the deposit. */
  period?: string;
  amount: number | null;
  problem?: string;
};

/** Problem with a charge's Billing Period, or undefined when it is set and valid. */
function periodProblem(p: PeriodValue, what: string): string | undefined {
  if (!p.start || !p.end) return `Set the ${what} period`;
  if (p.end < p.start) return `The ${what} period ends before it starts`;
  return undefined;
}

/** Local "yyyy-MM-dd" as the ISO instant the API stores (same as the other dates). */
function dayIso(ymd: string): string {
  return new Date(ymd).toISOString();
}

function selectableRentPeriod(
  frequency: string | undefined,
  billingPeriodMonths?: number | null,
): string {
  if (billingPeriodMonths != null && billingPeriodMonths >= 1) {
    switch (billingPeriodMonths) {
      case 1:
        return "MONTHLY";
      case 3:
        return "QUARTERLY";
      case 6:
        return "SEMI_ANNUALLY";
      case 12:
        return "ANNUALLY";
      default:
        return RENT_PERIODS.some((p) => p.value === frequency)
          ? (frequency as string)
          : "MONTHLY";
    }
  }
  if (!frequency) return "MONTHLY";
  if (RENT_PERIODS.some((p) => p.value === frequency)) return frequency;
  return "MONTHLY";
}

function todayLocal(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatReading(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function emptyMeters(): Record<MeterType, MeterDraft> {
  const today = todayLocal();
  return {
    WATER: { meterSerial: "", readingDate: today, currentReading: "" },
    ELECTRICITY: { meterSerial: "", readingDate: today, currentReading: "" },
  };
}

// ---------------------------------------------------------------------------
// Small presentational pieces
// ---------------------------------------------------------------------------

function SectionCard({
  step,
  title,
  description,
  icon: Icon,
  children,
  aside,
}: {
  step: number;
  title: string;
  description: string;
  icon: LucideIcon;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-linear-to-r from-slate-50 to-white px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
            <Icon className="h-4.5 w-4.5" />
            <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-indigo-600 text-[10px] font-bold">
              {step}
            </span>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500">{description}</p>
          </div>
        </div>
        {aside}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function FieldLabel({ children, required }: { children: ReactNode; required?: boolean }) {
  return (
    <Label className="text-xs font-medium uppercase tracking-wide text-slate-500">
      {children}
      {required && <span className="ml-0.5 text-red-500">*</span>}
    </Label>
  );
}

function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className={cn("mt-0.5 truncate text-sm font-semibold text-slate-900", tone)}>{value}</p>
    </div>
  );
}

function MoneyField({
  value,
  onChange,
  disabled,
  invalid,
}: {
  value: string;
  onChange?: (v: string) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  return (
    <div className="relative">
      <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <Input
        type="number"
        min="0"
        step="0.01"
        inputMode="decimal"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange?.(e.target.value)}
        className={cn(
          "pl-9 tabular-nums",
          disabled && "bg-slate-50",
          invalid && "border-red-300 focus-visible:ring-red-200",
        )}
        placeholder="0.00"
        aria-invalid={invalid}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main form
// ---------------------------------------------------------------------------

export function CreateInvoiceForm() {
  const router = useRouter();
  const queryClient = useQueryClient();

  // Who
  const [tenantId, setTenantId] = useState("");
  const [unitId, setUnitId] = useState("");
  const [leaseId, setLeaseId] = useState("");

  // What
  const [charges, setCharges] = useState<Set<ChargeKey>>(new Set());
  const [rentAmount, setRentAmount] = useState("");
  /** The rent follows the lease for the chosen period until it is typed. */
  const [rentTouched, setRentTouched] = useState(false);
  const [meters, setMeters] = useState<Record<MeterType, MeterDraft>>(emptyMeters);

  // Details
  const [rentPeriod, setRentPeriod] = useState("MONTHLY");
  const [leaseDefaultRentPeriod, setLeaseDefaultRentPeriod] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState("");
  /** The due date follows the rent month (company Invoice Due Day) until edited. */
  const dueDateTouched = useRef(false);
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  /** Utility Billing Periods the user picked; unset = previous month of the rent period. */
  const [utilityPeriods, setUtilityPeriods] = useState<Partial<Record<UtilityType, PeriodValue>>>({});
  const [notes, setNotes] = useState("");
  const [allowWaafiPay, setAllowWaafiPay] = useState(true);
  const [duplicateInvoice, setDuplicateInvoice] = useState<{
    id: string;
    invoiceNumber?: string;
    message: string;
  } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const { data: waafiAvailable } = useQuery({
    queryKey: ["waafipay-availability"],
    queryFn: async () => {
      const res = await apiFetch<{ available: boolean }>(
        "/api/v1/admin/financial/waafipay/availability",
      );
      if (!res.success) return false;
      return res.data?.available ?? false;
    },
  });

  const { data: tenants = [] } = useQuery({
    queryKey: ["tenants", "invoice-form"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; displayName?: string | null }>>(
        "/api/v1/admin/tenants?limit=200",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const { data: tenantContext, isFetching: loadingContext } = useQuery({
    queryKey: ["tenant-payment-context", tenantId],
    enabled: !!tenantId,
    queryFn: async () => {
      const res = await apiFetch<{ apartments: ApartmentOption[] }>(
        `/api/v1/admin/financial/tenants/${tenantId}/payment-context`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
  });

  const { data: utilityUnit, isLoading: loadingUtilities } = useQuery({
    queryKey: ["utility-charge-units", "invoice-form", unitId],
    enabled: !!unitId,
    queryFn: async () => {
      const res = await apiFetch<UtilityUnitRow[]>(
        `/api/v1/admin/financial/utility-charges/units?unitId=${encodeURIComponent(unitId)}`,
      );
      if (!res.success) return null;
      return (res.data || []).find((r) => r.unitId === unitId) ?? null;
    },
  });

  const apartments = useMemo(
    () =>
      sortByUnit(
        tenantContext?.apartments || [],
        (a) => a.buildingName,
        (a) => a.unitNumber,
      ),
    [tenantContext],
  );
  const apartment = apartments.find((a) => a.unitId === unitId) ?? null;
  // The rent of the chosen period, from the API: a lease discount can differ from one period to the next.
  const askedMonths = rentPeriod === leaseDefaultRentPeriod ? null : rentPeriodMonths(rentPeriod);
  const { data: rentQuotes, isFetching: loadingRent } = useQuery({
    queryKey: ["tenant-payment-context", tenantId, "rent", periodStart, askedMonths],
    enabled: !!tenantId && !!apartment && !!periodStart,
    queryFn: async () => {
      const query = new URLSearchParams({ periodStart });
      if (askedMonths != null) query.set("rentMonths", String(askedMonths));
      const res = await apiFetch<{ apartments: ApartmentOption[] }>(
        `/api/v1/admin/financial/tenants/${tenantId}/payment-context?${query}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data?.apartments ?? [];
    },
  });
  const rentQuote = rentQuotes?.find((a) => a.leaseId === apartment?.leaseId) ?? null;
  const quotedRent = rentQuote?.periodRentAmount;
  // Taken in once for each quote, while rendering (React's "adjusting state when a prop changes").
  const quoteKey = `${quotedRent}|${periodStart}|${rentPeriod}`;
  const [quoteTaken, setQuoteTaken] = useState("");
  if (quotedRent != null && !rentTouched && quoteTaken !== quoteKey) {
    setQuoteTaken(quoteKey);
    setRentAmount(quotedRent > 0 ? String(quotedRent) : "");
  }

  const securityDeposit = apartment?.securityDeposit ?? 0;
  const depositAvailable = !!apartment?.securityDepositAvailable && securityDeposit > 0;

  const sortedTenants = useMemo(
    () =>
      [...tenants].sort((a, b) =>
        (a.displayName ?? a.id).localeCompare(b.displayName ?? b.id, "en", {
          sensitivity: "base",
        }),
      ),
    [tenants],
  );

  // ---- availability of each charge type ----
  const availability = useMemo(() => {
    const out = {} as Record<ChargeKey, { ok: boolean; hint: string }>;
    const noUnit = { ok: false, hint: "Choose a unit first" };
    if (!apartment) {
      for (const k of CHARGE_ORDER) out[k] = noUnit;
      return out;
    }
    out.RENT = {
      ok: true,
      hint:
        (apartment.periodRentAmount ?? apartment.rentAmount) > 0
          ? `${formatMoney(apartment.periodRentAmount ?? apartment.rentAmount)} per period`
          : "No rent on this lease",
    };
    out.DEPOSIT = depositAvailable
      ? { ok: true, hint: formatMoney(securityDeposit) }
      : {
          ok: false,
          hint: securityDeposit > 0 ? "Already invoiced" : "No deposit on this lease",
        };
    for (const t of UTILITY_KEYS) {
      if (loadingUtilities) {
        out[t] = { ok: false, hint: "Checking rates…" };
        continue;
      }
      const rate = utilityUnit?.rates?.[t];
      if (!utilityUnit) out[t] = { ok: false, hint: "Unit has no active lease" };
      else if (!rate) out[t] = { ok: false, hint: "No in-house provider for this building" };
      else if (t === "WASTE")
        out[t] =
          (rate.fixedAmount ?? 0) > 0
            ? { ok: true, hint: `${formatMoney(rate.fixedAmount)} flat fee` }
            : { ok: false, hint: "Waste fee not set" };
      else
        out[t] =
          (rate.ratePerUnit ?? 0) > 0
            ? {
                ok: true,
                hint: `${formatMoney(rate.ratePerUnit)} / ${rate.unitLabel}`,
              }
            : { ok: false, hint: "Tariff not set" };
    }
    return out;
  }, [apartment, depositAvailable, securityDeposit, utilityUnit, loadingUtilities]);

  // ---- auto-select the only apartment ----
  useEffect(() => {
    if (!tenantId || !tenantContext) return;
    const apts = tenantContext.apartments || [];
    if (apts.length === 1) setUnitId(apts[0].unitId);
  }, [tenantId, tenantContext]);

  // ---- prefill from the chosen apartment ----
  const seededFor = useRef<string | null>(null);
  useEffect(() => {
    seededFor.current = null;
    setDuplicateInvoice(null);
    setSubmitError(null);
    setMeters(emptyMeters());
    setUtilityPeriods({});
    if (!apartment) {
      setLeaseId("");
      setLeaseDefaultRentPeriod(null);
      setRentAmount("");
      setCharges(new Set());
      setDueDate("");
      setPeriodStart("");
      setPeriodEnd("");
      return;
    }
    setLeaseId(apartment.leaseId);
    const defaultPeriod = selectableRentPeriod(
      apartment.paymentFrequency,
      apartment.billingPeriodMonths,
    );
    setLeaseDefaultRentPeriod(defaultPeriod);
    setRentPeriod(defaultPeriod);
    const periodAmt = apartment.periodRentAmount ?? apartment.rentAmount;
    setRentTouched(false);
    setRentAmount(periodAmt > 0 ? String(periodAmt) : "");
    setCharges(new Set(periodAmt > 0 ? (["RENT"] as ChargeKey[]) : []));
    dueDateTouched.current = false;
    setDueDate(apartment.suggestedDueDate ?? "");
    // Rent covers the lease's open period, else the current month.
    const thisMonth = monthBounds(monthOf(todayLocal()));
    setPeriodStart(apartment.suggestedPeriodStart || thisMonth.start);
    setPeriodEnd(apartment.suggestedPeriodEnd || thisMonth.end);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apartment?.unitId, apartment?.leaseId]);

  // ---- once rates load: prefill meter serials, drop unavailable utilities ----
  useEffect(() => {
    if (!utilityUnit || loadingUtilities) return;
    if (seededFor.current !== utilityUnit.unitId) {
      seededFor.current = utilityUnit.unitId;
      setMeters((prev) => ({
        WATER: { ...prev.WATER, meterSerial: utilityUnit.meterSerials?.WATER ?? "" },
        ELECTRICITY: {
          ...prev.ELECTRICITY,
          meterSerial: utilityUnit.meterSerials?.ELECTRICITY ?? "",
        },
      }));
      // No rent to bill (e.g. owner-occupier lease): start from its utilities.
      const rent = apartment ? apartment.periodRentAmount ?? apartment.rentAmount : 0;
      if (!(rent > 0)) {
        const r = utilityUnit.rates ?? {};
        const billable = UTILITY_KEYS.filter((t) =>
          t === "WASTE" ? (r.WASTE?.fixedAmount ?? 0) > 0 : (r[t]?.ratePerUnit ?? 0) > 0,
        );
        setCharges(new Set<ChargeKey>(billable));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [utilityUnit, loadingUtilities]);

  useEffect(() => {
    setCharges((prev) => {
      const next = new Set([...prev].filter((k) => availability[k]?.ok));
      return next.size === prev.size ? prev : next;
    });
  }, [availability]);

  // ---- charge selection ----
  const toggleCharge = (k: ChargeKey) => {
    if (!availability[k]?.ok) return;
    setDuplicateInvoice(null);
    setSubmitError(null);
    setCharges((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const applyPreset = (keys: ChargeKey[]) => {
    setDuplicateInvoice(null);
    setSubmitError(null);
    setCharges(new Set(keys.filter((k) => availability[k]?.ok)));
  };

  const availableUtilities = UTILITY_KEYS.filter((k) => availability[k]?.ok);
  const availableAll = CHARGE_ORDER.filter((k) => availability[k]?.ok);
  const presets: Array<{ id: string; label: string; icon: LucideIcon; keys: ChargeKey[] }> = [
    { id: "rent", label: "Rent only", icon: Home, keys: ["RENT"] },
    { id: "utilities", label: "Services only", icon: Gauge, keys: availableUtilities },
    { id: "all", label: "Everything", icon: Sparkles, keys: availableAll },
  ];
  const sameSet = (keys: ChargeKey[]) =>
    keys.length > 0 && keys.length === charges.size && keys.every((k) => charges.has(k));

  const updateMeter = (t: MeterType, patch: Partial<MeterDraft>) => {
    setSubmitError(null);
    setMeters((prev) => ({ ...prev, [t]: { ...prev[t], ...patch } }));
  };

  const onRentPeriodChange = (v: string) => {
    setRentPeriod(v);
    setRentTouched(false);
  };

  // ---- Billing Periods: rent = the invoice period, utilities default to the month before ----
  const rentPeriodValue: PeriodValue = { start: periodStart, end: periodEnd };
  const defaultUtilityPeriod: PeriodValue = monthBounds(monthOf(periodStart || todayLocal(), -1));
  const utilityPeriodOf = (t: UtilityType): PeriodValue => utilityPeriods[t] ?? defaultUtilityPeriod;
  const setUtilityPeriod = (t: UtilityType, p: PeriodValue) => {
    setSubmitError(null);
    setUtilityPeriods((prev) => ({ ...prev, [t]: p }));
  };
  const setRentPeriodValue = (p: PeriodValue) => {
    setPeriodStart(p.start);
    setPeriodEnd(p.end);
    if (!dueDateTouched.current && apartment && p.start) {
      setDueDate(invoiceDueDateFor(monthOf(p.start), apartment.invoiceDueDay, apartment.leaseStartDate));
    }
    setDuplicateInvoice(null);
    setSubmitError(null);
  };
  const shortPeriod = (p: PeriodValue) =>
    p.start && p.end && p.end >= p.start ? formatPeriodShort(p.start, p.end) : undefined;
  const selectedUtilities = UTILITY_KEYS.filter((k) => charges.has(k));
  /** Deposit-only invoices have no charge period to pick: they keep an invoice period. */
  const needsInvoicePeriod = !charges.has("RENT") && selectedUtilities.length === 0;

  // ---- pricing ----
  const meterCalc = (t: MeterType) => {
    const rate = utilityUnit?.rates?.[t];
    const previous = utilityUnit?.previousReadings?.[t] ?? 0;
    const hasPrevious = utilityUnit?.previousReadings?.[t] != null;
    const raw = meters[t].currentReading.trim();
    const current = raw === "" ? null : Number(raw);
    const validNumber = current != null && Number.isFinite(current) && current >= 0;
    const below = validNumber && current! < previous;
    const usage = validNumber && !below ? round2(current! - previous) : null;
    const tariff = rate?.ratePerUnit ?? 0;
    const amount = usage != null ? round2(usage * tariff) : null;
    let problem: string | undefined;
    if (current == null) problem = `Enter the current ${t.toLowerCase()} reading`;
    else if (!validNumber) problem = `The ${t.toLowerCase()} reading is not a valid number`;
    else if (below)
      problem = `${CHARGE_META[t].label} reading is below the previous reading (${formatReading(previous)})`;
    else if (!meters[t].readingDate) problem = `Set the ${t.toLowerCase()} reading date`;
    return {
      rate,
      previous,
      hasPrevious,
      usage,
      tariff,
      amount,
      problem,
      unitLabel: rate?.unitLabel ?? "units",
    };
  };

  const water = meterCalc("WATER");
  const electricity = meterCalc("ELECTRICITY");
  const wasteFee = utilityUnit?.rates?.WASTE?.fixedAmount ?? 0;
  const rentNum = Number(rentAmount) || 0;

  const lineItems: LineItem[] = CHARGE_ORDER.filter((k) => charges.has(k)).map((k) => {
    switch (k) {
      case "RENT":
        return {
          key: k,
          label: "Rent",
          detail: formatRentPeriodWithMonths(rentPeriod),
          period: shortPeriod(rentPeriodValue),
          amount: rentNum > 0 ? rentNum : null,
          problem:
            loadingRent && !rentTouched
              ? "Working out the rent of this period"
              : rentNum > 0
                ? undefined
                : "Enter the rent amount",
        };
      case "DEPOSIT":
        return { key: k, label: "Security deposit", detail: "From lease", amount: securityDeposit };
      case "WASTE":
        return {
          key: k,
          label: "Waste",
          detail: "Flat fee",
          period: shortPeriod(utilityPeriodOf("WASTE")),
          amount: wasteFee,
        };
      default: {
        const c = k === "WATER" ? water : electricity;
        return {
          key: k,
          label: CHARGE_META[k].label,
          detail:
            c.usage != null
              ? `${formatReading(c.usage)} ${c.unitLabel} × ${formatMoney(c.tariff)}`
              : "Awaiting reading",
          period: shortPeriod(utilityPeriodOf(k)),
          amount: c.amount,
          problem: c.problem,
        };
      }
    }
  });

  const total = round2(lineItems.reduce((s, li) => s + (li.amount ?? 0), 0));

  const blocker: string | null = (() => {
    if (!tenantId) return "Choose a tenant to bill";
    if (!unitId || !apartment) return "Choose the unit to bill";
    if (charges.size === 0) return "Choose at least one charge to bill";
    const bad = lineItems.find((li) => li.problem);
    if (bad) return bad.problem!;
    if (charges.has("RENT")) {
      const p = periodProblem(rentPeriodValue, "rent");
      if (p) return p;
    }
    for (const t of selectedUtilities) {
      const p = periodProblem(utilityPeriodOf(t), CHARGE_META[t].label.toLowerCase());
      if (p) return p;
    }
    if (needsInvoicePeriod) {
      const p = periodProblem(rentPeriodValue, "billing");
      if (p) return p;
    }
    if (!dueDate) return "Set the due date";
    if (!(total > 0)) return "Invoice total must be greater than 0";
    return null;
  })();

  // ---- submit ----
  const createMutation = useMutation({
    mutationFn: async () => {
      if (blocker) throw new Error(blocker);
      setDuplicateInvoice(null);
      setSubmitError(null);
      const includeRent = charges.has("RENT");
      const utilities = selectedUtilities.map((type) => {
        // Each Utility Charge carries its own Billing Period.
        const p = utilityPeriodOf(type);
        const period = { periodStart: dayIso(p.start), periodEnd: dayIso(p.end) };
        if (type === "WASTE") return { type, ...period };
        const m = meters[type];
        return {
          type,
          currentReading: Number(m.currentReading),
          readingDate: new Date(m.readingDate).toISOString(),
          meterSerial: m.meterSerial.trim() || undefined,
          ...period,
        };
      });
      // Invoice period = the rent period; a utility-only invoice spans its utilities.
      const utilityOnly = !includeRent && !charges.has("DEPOSIT") && selectedUtilities.length > 0;
      const invoicePeriod = utilityOnly
        ? {
            start: selectedUtilities.map((t) => utilityPeriodOf(t).start).sort()[0],
            end: selectedUtilities.map((t) => utilityPeriodOf(t).end).sort().reverse()[0],
          }
        : rentPeriodValue.start && rentPeriodValue.end
          ? rentPeriodValue
          : {
              start: selectedUtilities.map((t) => utilityPeriodOf(t).start).sort()[0],
              end: selectedUtilities.map((t) => utilityPeriodOf(t).end).sort().reverse()[0],
            };
      const res = await apiFetch<{ id: string }>("/api/v1/admin/financial/invoices", {
        method: "POST",
        body: JSON.stringify({
          tenantId,
          unitId,
          leaseId: leaseId || undefined,
          includeRent,
          rentAmount: includeRent ? rentNum : 0,
          includeSecurityDeposit: charges.has("DEPOSIT"),
          utilities,
          rentPeriod,
          dueDate: new Date(dueDate).toISOString(),
          periodStartDate: dayIso(invoicePeriod.start),
          periodEndDate: dayIso(invoicePeriod.end),
          notes: notes.trim() || undefined,
          allowWaafiPay,
        }),
      });
      if (!res.success) {
        if (res.status === 409 && res.existingInvoiceId) {
          const message =
            formatApiError(res.error) || "A rent invoice for this billing period already exists.";
          setDuplicateInvoice({
            id: res.existingInvoiceId,
            invoiceNumber: res.invoiceNumber,
            message,
          });
          const err = new Error(message) as Error & { duplicate?: boolean };
          err.duplicate = true;
          throw err;
        }
        throw new Error(formatApiError(res.error));
      }
      return res.data as { id: string };
    },
    onSuccess: async (data) => {
      adminToast({ title: "Invoice created", description: formatMoney(total) });
      await invalidateFinancialInvoiceCaches(queryClient, {
        invoiceId: data.id,
        tenantId: tenantId || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ["utility-charge-units"] });
      router.push(`/dashboard/admin/financial/invoices/${data.id}`);
    },
    onError: (e) => {
      if (e && typeof e === "object" && "duplicate" in e) return;
      const msg = e instanceof Error ? e.message : "Failed to create invoice";
      setSubmitError(msg);
      adminToast({ title: "Could not create invoice", description: msg, variant: "destructive" });
    },
  });

  const canSubmit = !blocker && !createMutation.isPending;
  const selectedMonths = rentPeriodMonths(rentPeriod);
  const tenantName =
    tenants.find((t) => t.id === tenantId)?.displayName ?? utilityUnit?.tenant?.displayName ?? "";

  const createButton = (full?: boolean) => (
    <Button
      className={cn(
        "h-11 bg-linear-to-r from-slate-800 to-slate-900 text-sm font-semibold shadow-sm hover:from-slate-700 hover:to-slate-800",
        full && "w-full",
      )}
      disabled={!canSubmit}
      onClick={() => createMutation.mutate()}
    >
      {createMutation.isPending ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <FileText className="mr-2 h-4 w-4" />
      )}
      Create invoice
      {!createMutation.isPending && total > 0 && !blocker ? (
        <span className="ml-2 rounded-md bg-white/15 px-1.5 py-0.5 text-xs tabular-nums">
          {formatMoney(total)}
        </span>
      ) : null}
    </Button>
  );

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <FinancialFormShell
      backHref="/dashboard/admin/financial/invoices"
      backLabel="Back to invoices"
      title="Create Invoice"
      subtitle="Bill rent, security deposit, water, electricity and waste — one invoice or any mix."
    >
      <div className="grid gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_340px] lg:pb-0">
        <div className="min-w-0 space-y-6">
          {/* ---------------- Step 1: Who ---------------- */}
          <SectionCard
            step={1}
            icon={User}
            title="Who"
            description="The tenant and the unit being billed"
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <FieldLabel required>Tenant</FieldLabel>
                <SearchableSelect
                  value={tenantId}
                  onValueChange={(v) => {
                    setTenantId(v);
                    setUnitId("");
                  }}
                  placeholder="Select tenant"
                  searchPlaceholder="Search tenants…"
                  emptyText="No tenants found."
                  options={sortedTenants.map((t) => ({
                    value: t.id,
                    label: t.displayName || t.id,
                  }))}
                />
              </div>
              <div className="space-y-1.5">
                <FieldLabel required>Unit</FieldLabel>
                <SearchableSelect
                  value={unitId}
                  onValueChange={setUnitId}
                  disabled={!tenantId || loadingContext}
                  placeholder={loadingContext ? "Loading units…" : "Select unit"}
                  searchPlaceholder="Search units…"
                  emptyText="No leased units for this tenant."
                  options={apartments.map((a) => ({
                    value: a.unitId,
                    label: `${a.buildingName} · ${a.unitNumber}`,
                  }))}
                />
              </div>
            </div>

            {tenantId && tenantContext && apartments.length === 0 && (
              <p className="mt-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertCircle className="h-4 w-4 shrink-0" />
                This tenant has no active lease to invoice.
              </p>
            )}

            {apartment && (
              <div className="mt-5 overflow-hidden rounded-xl border border-slate-200">
                <div className="flex flex-wrap items-center gap-3 bg-linear-to-r from-indigo-600 to-slate-900 px-4 py-3 text-white">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-sm font-bold">
                    {(tenantName || "?").slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{tenantName || "Tenant"}</p>
                    <p className="flex items-center gap-1.5 truncate text-xs text-white/75">
                      <Building2 className="h-3.5 w-3.5" />
                      {apartment.buildingName} · Unit {apartment.unitNumber}
                    </p>
                  </div>
                  {utilityUnit && utilityUnit.pendingCount > 0 && (
                    <span className="rounded-full bg-amber-400/90 px-2.5 py-1 text-[11px] font-semibold text-amber-950">
                      {utilityUnit.pendingCount} pending service{" "}
                      {utilityUnit.pendingCount === 1 ? "charge" : "charges"} ·{" "}
                      {formatMoney(utilityUnit.pendingAmount)}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
                  <Stat label="Monthly rent" value={formatMoney(apartment.rentAmount)} />
                  <Stat
                    label="Lease billing"
                    value={
                      leaseDefaultRentPeriod
                        ? formatRentPeriodWithMonths(leaseDefaultRentPeriod)
                        : "—"
                    }
                  />
                  <Stat
                    label="Security deposit"
                    value={securityDeposit > 0 ? formatMoney(securityDeposit) : "None"}
                  />
                  <Stat
                    label="Deposit status"
                    value={
                      securityDeposit <= 0
                        ? "—"
                        : depositAvailable
                          ? "Not yet invoiced"
                          : "Already invoiced"
                    }
                    tone={
                      securityDeposit <= 0
                        ? undefined
                        : depositAvailable
                          ? "text-amber-600"
                          : "text-emerald-600"
                    }
                  />
                </div>
              </div>
            )}
          </SectionCard>

          {/* ---------------- Step 2: What ---------------- */}
          <SectionCard
            step={2}
            icon={Layers}
            title="What to bill"
            description="Pick any mix of charges — they all land on this one invoice"
            aside={
              <div className="flex flex-wrap gap-1.5">
                {presets.map((p) => {
                  const active = sameSet(p.keys.filter((k) => availability[k]?.ok));
                  const disabled = !apartment || !p.keys.some((k) => availability[k]?.ok);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => applyPreset(p.keys)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all",
                        active
                          ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900",
                        disabled && "cursor-not-allowed opacity-40 hover:border-slate-200",
                      )}
                    >
                      <p.icon className="h-3.5 w-3.5" />
                      {p.label}
                    </button>
                  );
                })}
              </div>
            }
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {CHARGE_ORDER.map((k) => {
                const meta = CHARGE_META[k];
                const Icon = meta.icon;
                const avail = availability[k];
                const selected = charges.has(k);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => toggleCharge(k)}
                    disabled={!avail?.ok}
                    aria-pressed={selected}
                    title={avail?.ok ? undefined : avail?.hint}
                    className={cn(
                      "group relative flex flex-col items-start gap-3 rounded-xl border p-3.5 text-left transition-all",
                      selected
                        ? meta.accent.selected
                        : "border-slate-200 bg-white hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md",
                      !avail?.ok &&
                        "cursor-not-allowed border-dashed bg-slate-50/60 hover:translate-y-0 hover:border-slate-200 hover:shadow-none",
                    )}
                  >
                    <div className="flex w-full items-start justify-between">
                      <span
                        className={cn(
                          "flex h-9 w-9 items-center justify-center rounded-lg transition-colors",
                          avail?.ok ? meta.accent.iconBg : "bg-slate-100",
                        )}
                      >
                        <Icon
                          className={cn(
                            "h-4.5 w-4.5",
                            avail?.ok ? meta.accent.icon : "text-slate-300",
                          )}
                        />
                      </span>
                      <span
                        className={cn(
                          "flex h-5 w-5 items-center justify-center rounded-full border transition-all",
                          selected
                            ? "border-transparent"
                            : "border-slate-300 bg-white",
                          !avail?.ok && "opacity-0",
                        )}
                      >
                        {selected && (
                          <CheckCircle2 className={cn("h-5 w-5", meta.accent.check)} />
                        )}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p
                        className={cn(
                          "text-sm font-semibold",
                          avail?.ok ? "text-slate-900" : "text-slate-400",
                        )}
                      >
                        {meta.label}
                      </p>
                      <p
                        className={cn(
                          "mt-0.5 line-clamp-2 text-[11px] leading-snug",
                          avail?.ok ? "text-slate-500" : "text-slate-400",
                        )}
                      >
                        {avail?.hint}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
            {apartment && !loadingUtilities && availableUtilities.length === 0 && (
              <p className="mt-3 text-xs text-slate-500">
                Services can be billed here only when the Company runs its own (in-house) water,
                electricity or waste provider for this building with a tariff set.
              </p>
            )}
          </SectionCard>

          {/* ---------------- Step 3: Details ---------------- */}
          <SectionCard
            step={3}
            icon={Receipt}
            title="Details"
            description="Amounts, meter readings and the billing period"
          >
            <div className="space-y-4">
              {charges.size === 0 && (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center">
                  <Layers className="h-6 w-6 text-slate-300" />
                  <p className="mt-2 text-sm font-medium text-slate-600">
                    Nothing selected yet
                  </p>
                  <p className="text-xs text-slate-400">
                    Choose one or more charges above to fill in their details.
                  </p>
                </div>
              )}

              {charges.has("RENT") && (
                <ChargeLine chargeKey="RENT" amount={rentNum > 0 ? rentNum : null}>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <FieldLabel required>Rent amount</FieldLabel>
                      <MoneyField
                        value={rentAmount}
                        onChange={(v) => {
                          setRentTouched(true);
                          setRentAmount(v);
                          setSubmitError(null);
                        }}
                        invalid={rentAmount !== "" && !(rentNum > 0)}
                      />
                      <p className="text-xs text-slate-500">
                        Prefilled from the lease — edit if needed.
                      </p>
                      {(rentQuote?.periodRentDiscount ?? 0) > 0 && (
                        <p className="text-xs text-slate-500">
                          Full rent {formatMoney(rentQuote?.periodFullRent ?? 0)}, lease discount{" "}
                          {formatMoney(rentQuote?.periodRentDiscount ?? 0)}
                        </p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <FieldLabel required>Rent period</FieldLabel>
                      <Select value={rentPeriod} onValueChange={onRentPeriodChange}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {RENT_PERIODS.map((p) => {
                            const months = rentPeriodMonths(p.value);
                            return (
                              <SelectItem key={p.value} value={p.value}>
                                {months != null
                                  ? `Every ${months} ${months === 1 ? "month" : "months"}`
                                  : p.label}
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                      {selectedMonths != null && (
                        <p className="text-xs text-slate-500">
                          Monthly {formatMoney(apartment?.rentAmount ?? 0)} × {selectedMonths}
                          {leaseDefaultRentPeriod && rentPeriod === leaseDefaultRentPeriod
                            ? " (lease default)"
                            : ""}
                        </p>
                      )}
                    </div>
                    <ChargePeriodPicker
                      label="Rent period covers"
                      value={rentPeriodValue}
                      onChange={setRentPeriodValue}
                      invalid={!!duplicateInvoice}
                    />
                  </div>
                </ChargeLine>
              )}

              {charges.has("DEPOSIT") && (
                <ChargeLine chargeKey="DEPOSIT" amount={securityDeposit}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-slate-500">
                      The deposit amount comes from the lease and can only be invoiced once.
                    </p>
                    <span className="rounded-lg bg-violet-50 px-3 py-1.5 text-sm font-semibold tabular-nums text-violet-700">
                      {formatMoney(securityDeposit)}
                    </span>
                  </div>
                </ChargeLine>
              )}

              {METER_TYPES.filter((t) => charges.has(t)).map((t) => {
                const c = t === "WATER" ? water : electricity;
                const m = meters[t];
                const raw = m.currentReading.trim();
                const showError = raw !== "" && !!c.problem;
                return (
                  <ChargeLine key={t} chargeKey={t} amount={c.amount}>
                    <ChargePeriodPicker
                      label={`${CHARGE_META[t].label} period covers`}
                      value={utilityPeriodOf(t)}
                      onChange={(p) => setUtilityPeriod(t, p)}
                      className="mb-4 max-w-sm"
                    />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <FieldLabel required>Reading date</FieldLabel>
                        <DateInput
                          value={m.readingDate}
                          onChange={(e) => updateMeter(t, { readingDate: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <FieldLabel required>Current reading</FieldLabel>
                        <div className="relative">
                          <Gauge className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <Input
                            type="number"
                            min="0"
                            step="any"
                            inputMode="decimal"
                            value={m.currentReading}
                            onChange={(e) => updateMeter(t, { currentReading: e.target.value })}
                            placeholder={`≥ ${formatReading(c.previous)}`}
                            className={cn(
                              "pl-9 pr-14 tabular-nums",
                              showError && "border-red-300 focus-visible:ring-red-200",
                            )}
                            aria-invalid={showError}
                          />
                          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                            {c.unitLabel}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Meter math strip */}
                    <div className="mt-4 grid grid-cols-2 overflow-hidden rounded-xl border border-slate-200 sm:grid-cols-4">
                      <MeterCell
                        label="Previous"
                        value={`${formatReading(c.previous)} ${c.unitLabel}`}
                        sub={c.hasPrevious ? "Last recorded" : "No earlier reading"}
                      />
                      <MeterCell
                        label="Consumption"
                        value={c.usage != null ? `${formatReading(c.usage)} ${c.unitLabel}` : "—"}
                        sub="Current − previous"
                        highlight={c.usage != null}
                      />
                      <MeterCell
                        label="Tariff"
                        value={formatMoney(c.tariff)}
                        sub={`per ${c.unitLabel}`}
                      />
                      <MeterCell
                        label="Amount"
                        value={c.amount != null ? formatMoney(c.amount) : "—"}
                        sub="Consumption × tariff"
                        strong
                      />
                    </div>
                    {showError && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-red-600">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        {c.problem}
                      </p>
                    )}
                  </ChargeLine>
                );
              })}

              {charges.has("WASTE") && (
                <ChargeLine chargeKey="WASTE" amount={wasteFee}>
                  <ChargePeriodPicker
                    label="Waste period covers"
                    value={utilityPeriodOf("WASTE")}
                    onChange={(p) => setUtilityPeriod("WASTE", p)}
                    className="mb-4 max-w-sm"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-slate-500">
                      Waste has no meter — the building&apos;s flat collection fee is billed.
                    </p>
                    <span className="rounded-lg bg-emerald-50 px-3 py-1.5 text-sm font-semibold tabular-nums text-emerald-700">
                      {formatMoney(wasteFee)}
                    </span>
                  </div>
                </ChargeLine>
              )}

              {/* Period, due date, notes */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                <div className="mb-3 flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-slate-500" />
                  <h3 className="text-sm font-semibold text-slate-800">
                    {needsInvoicePeriod ? "Billing period & due date" : "Due date"}
                  </h3>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  {needsInvoicePeriod && (
                    <>
                      <div className="space-y-1.5">
                        <FieldLabel required>Period start</FieldLabel>
                        <DateInput
                          value={periodStart}
                          onChange={(e) => {
                            setPeriodStart(e.target.value);
                            setDuplicateInvoice(null);
                          }}
                          className={cn(
                            "bg-white",
                            duplicateInvoice && "border-red-300 focus-visible:ring-red-200",
                          )}
                          aria-invalid={!!duplicateInvoice}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <FieldLabel required>Period end</FieldLabel>
                        <DateInput
                          value={periodEnd}
                          onChange={(e) => {
                            setPeriodEnd(e.target.value);
                            setDuplicateInvoice(null);
                          }}
                          className={cn(
                            "bg-white",
                            duplicateInvoice && "border-red-300 focus-visible:ring-red-200",
                          )}
                          aria-invalid={!!duplicateInvoice}
                        />
                      </div>
                    </>
                  )}
                  <div className="space-y-1.5">
                    <FieldLabel required>Due date</FieldLabel>
                    <DateInput
                      value={dueDate}
                      onChange={(e) => {
                        dueDateTouched.current = true;
                        setDueDate(e.target.value);
                      }}
                      className="bg-white"
                    />
                  </div>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {needsInvoicePeriod
                    ? "Suggested from the lease's current open period. A deposit-only invoice never clashes with the period's rent invoice."
                    : "Each charge above covers its own period — rent defaults to the lease's open period, services to the month before. Only rent is checked for a duplicate invoice."}
                </p>
              </div>

              <div className="space-y-1.5">
                <FieldLabel>Notes</FieldLabel>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional notes printed on this invoice…"
                  rows={3}
                />
              </div>

              {waafiAvailable && (
                <label
                  htmlFor="allow-waafi"
                  className="flex cursor-pointer items-start gap-3 rounded-xl border border-teal-100 bg-teal-50/50 p-4"
                >
                  <Checkbox
                    id="allow-waafi"
                    checked={allowWaafiPay}
                    onCheckedChange={(v) => setAllowWaafiPay(v === true)}
                  />
                  <div className="space-y-1">
                    <span className="flex items-center gap-2 text-sm font-medium text-teal-900">
                      <Smartphone className="h-4 w-4" />
                      Allow Waafi Pay (online)
                    </span>
                    <p className="text-xs text-teal-800/80">
                      Tenants can pay this invoice from their portal using EVC Plus or ZAAD
                      mobile wallet.
                    </p>
                  </div>
                </label>
              )}
            </div>
          </SectionCard>
        </div>

        {/* ---------------- Summary (sticky) ---------------- */}
        <aside className="min-w-0">
          <div className="space-y-4 lg:sticky lg:top-6">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="bg-linear-to-br from-slate-900 via-slate-800 to-indigo-900 px-5 py-5 text-white">
                <p className="text-[11px] font-medium uppercase tracking-widest text-white/60">
                  Invoice total
                </p>
                <p className="mt-1 text-3xl font-bold tabular-nums tracking-tight">
                  {formatMoney(total)}
                </p>
                <p className="mt-1 truncate text-xs text-white/70">
                  {apartment
                    ? `${tenantName || "Tenant"} · ${apartment.buildingName} · ${apartment.unitNumber}`
                    : "No tenant selected"}
                </p>
                {charges.size > 0 && (
                  <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-white/10">
                    {lineItems.map((li) =>
                      li.amount && total > 0 ? (
                        <div
                          key={li.key}
                          className={cn("h-full", CHARGE_META[li.key].accent.dot)}
                          style={{ width: `${(li.amount / total) * 100}%` }}
                        />
                      ) : null,
                    )}
                  </div>
                )}
              </div>

              <div className="px-5 py-4">
                {lineItems.length === 0 ? (
                  <p className="py-3 text-center text-xs text-slate-400">
                    Line items appear here as you pick charges.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {lineItems.map((li) => {
                      const Icon = CHARGE_META[li.key].icon;
                      return (
                        <li key={li.key} className="flex items-start gap-3 py-2.5">
                          <span
                            className={cn(
                              "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                              CHARGE_META[li.key].accent.iconBg,
                            )}
                          >
                            <Icon className={cn("h-3.5 w-3.5", CHARGE_META[li.key].accent.icon)} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-slate-800">{li.label}</p>
                            <p
                              className={cn(
                                "truncate text-[11px]",
                                li.problem ? "text-amber-600" : "text-slate-400",
                              )}
                            >
                              {li.problem && li.amount == null ? "Needs input" : li.detail}
                            </p>
                            {li.period && (
                              <p className="truncate text-[11px] font-medium text-slate-500">
                                {li.period}
                              </p>
                            )}
                          </div>
                          <span
                            className={cn(
                              "text-sm font-semibold tabular-nums",
                              li.amount == null ? "text-slate-300" : "text-slate-900",
                            )}
                          >
                            {li.amount == null ? "—" : formatMoney(li.amount)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <div className="mt-2 flex items-center justify-between border-t border-dashed border-slate-200 pt-3">
                  <span className="text-sm font-semibold text-slate-700">Total</span>
                  <span className="text-lg font-bold tabular-nums text-slate-900">
                    {formatMoney(total)}
                  </span>
                </div>
                {dueDate && (
                  <p className="mt-1 text-right text-[11px] text-slate-400">due {dueDate}</p>
                )}
              </div>

              <div className="space-y-3 border-t border-slate-100 bg-slate-50/60 px-5 py-4">
                <FeedbackBlock
                  blocker={blocker}
                  submitError={submitError}
                  duplicateInvoice={duplicateInvoice}
                />
                <div className="hidden lg:block">{createButton(true)}</div>
                <Button variant="outline" asChild className="hidden w-full lg:flex">
                  <Link href="/dashboard/admin/financial/invoices">Cancel</Link>
                </Button>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile bottom bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] uppercase tracking-wide text-slate-400">Total</p>
            <p className="text-lg font-bold tabular-nums text-slate-900">{formatMoney(total)}</p>
            {blocker && <p className="truncate text-[11px] text-amber-600">{blocker}</p>}
          </div>
          {createButton()}
        </div>
      </div>
    </FinancialFormShell>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function ChargeLine({
  chargeKey,
  amount,
  children,
}: {
  chargeKey: ChargeKey;
  amount: number | null;
  children: ReactNode;
}) {
  const meta = CHARGE_META[chargeKey];
  const Icon = meta.icon;
  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white">
      <span className={cn("absolute inset-y-0 left-0 w-1", meta.accent.dot)} aria-hidden />
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-3 pl-5 pr-4">
        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-lg",
              meta.accent.iconBg,
            )}
          >
            <Icon className={cn("h-4 w-4", meta.accent.icon)} />
          </span>
          <h3 className="text-sm font-semibold text-slate-900">{meta.label}</h3>
        </div>
        <span
          className={cn(
            "text-sm font-bold tabular-nums",
            amount == null ? "text-slate-300" : "text-slate-900",
          )}
        >
          {amount == null ? "—" : formatMoney(amount)}
        </span>
      </div>
      <div className="py-4 pl-5 pr-4">{children}</div>
    </div>
  );
}

function MeterCell({
  label,
  value,
  sub,
  highlight,
  strong,
}: {
  label: string;
  value: string;
  sub: string;
  highlight?: boolean;
  strong?: boolean;
}) {
  return (
    <div
      className={cn(
        "border-slate-100 px-3 py-2.5 [&:not(:last-child)]:border-r",
        strong ? "bg-slate-900 text-white" : highlight ? "bg-indigo-50/60" : "bg-slate-50/60",
      )}
    >
      <p
        className={cn(
          "text-[10px] font-medium uppercase tracking-wide",
          strong ? "text-white/60" : "text-slate-400",
        )}
      >
        {label}
      </p>
      <p
        className={cn(
          "mt-0.5 truncate text-sm font-semibold tabular-nums",
          strong ? "text-white" : "text-slate-900",
        )}
      >
        {value}
      </p>
      <p className={cn("truncate text-[10px]", strong ? "text-white/50" : "text-slate-400")}>
        {sub}
      </p>
    </div>
  );
}

function FeedbackBlock({
  blocker,
  submitError,
  duplicateInvoice,
}: {
  blocker: string | null;
  submitError: string | null;
  duplicateInvoice: { id: string; invoiceNumber?: string; message: string } | null;
}) {
  if (duplicateInvoice) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-3">
        <p className="flex items-start gap-1.5 text-xs font-medium text-red-700">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {duplicateInvoice.message}
        </p>
        <p className="mt-1 text-[11px] text-red-600/80">
          Add the services or deposit to that invoice instead, or untick Rent to bill them on
          their own invoice.
        </p>
        <Link
          href={`/dashboard/admin/financial/invoices/${duplicateInvoice.id}`}
          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-red-700 underline-offset-2 hover:underline"
        >
          {duplicateInvoice.invoiceNumber
            ? `Open ${duplicateInvoice.invoiceNumber}`
            : "Open existing invoice"}
          <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
    );
  }
  if (submitError) {
    return (
      <p className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {submitError}
      </p>
    );
  }
  if (blocker) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-amber-700">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {blocker}
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
      <CheckCircle2 className="h-3.5 w-3.5" />
      Ready to create
    </p>
  );
}
