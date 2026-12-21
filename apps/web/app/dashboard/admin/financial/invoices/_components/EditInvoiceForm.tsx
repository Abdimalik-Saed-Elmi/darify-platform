"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Building2,
  Calendar,
  FileText,
  Loader2,
  Smartphone,
  User,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateFinancialInvoiceCaches } from "@/lib/admin-query-invalidation";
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
import { FinancialFormShell } from "../../_components/FinancialFormShell";
import { ChargePeriodPicker, type PeriodValue } from "./ChargePeriodPicker";
import { formatPeriodShort, invoiceChargePeriods } from "@/lib/billing-period";
import type { InvoiceRow } from "../../_components/types";
import {
  CHARGE_LABELS,
  UTILITY_CHARGE_TYPES,
  invoiceChargeAmounts,
  utilitiesTotal,
} from "@/lib/charges";
import {
  formatMoney,
  formatRentPeriodWithMonths,
  rentPeriodMonths,
} from "../../_components/types";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { DateInput } from "@/components/ui/date-input";

const RENT_PERIODS = [
  { value: "WEEKLY", label: "Weekly" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "SEMI_ANNUALLY", label: "Semi-annually" },
  { value: "ANNUALLY", label: "Annually" },
] as const;

type InvoiceMode = "RENT" | "DEPOSIT" | "RENT_AND_DEPOSIT";

type ApartmentOption = {
  leaseId: string;
  unitId: string;
  unitNumber: string;
  buildingName: string;
  rentAmount: number;
  periodRentAmount?: number;
  paymentFrequency?: string;
  billingPeriodMonths?: number | null;
  securityDeposit?: number;
  securityDepositAvailable?: boolean;
};

function toDateInput(value: string | Date) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function deriveMode(invoice: InvoiceRow): InvoiceMode {
  const rent =
    invoice.rentAmount ??
    (invoice.includesSecurityDeposit
      ? Math.max(0, invoice.totalAmount - (invoice.securityDepositAmount ?? 0))
      : invoice.totalAmount);
  const hasDeposit = !!invoice.includesSecurityDeposit;
  const hasRent = rent > 0;
  if (hasRent && hasDeposit) return "RENT_AND_DEPOSIT";
  if (hasDeposit && !hasRent) return "DEPOSIT";
  return "RENT";
}

function deriveRentAmount(invoice: InvoiceRow): number {
  if (invoice.rentAmount != null) return invoice.rentAmount;
  if (invoice.includesSecurityDeposit) {
    return Math.max(
      0,
      invoice.totalAmount - (invoice.securityDepositAmount ?? 0),
    );
  }
  return invoice.totalAmount;
}

type Props = {
  invoice: InvoiceRow & {
    allowWaafiPay?: boolean;
    payments?: Array<{ id: string; amount: number }>;
  };
};

export function EditInvoiceForm({ invoice }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const paidAmount = invoice.paidAmount ?? 0;
  const hasPayments =
    paidAmount > 0 || (invoice.payments?.length ?? 0) > 0;
  const isFullyPaid =
    invoice.status === "PAID" || paidAmount >= invoice.totalAmount;
  const isCancelled = invoice.status === "CANCELLED";
  const lockParty = hasPayments || isFullyPaid;
  const amountsLocked = isFullyPaid;

  const [tenantId, setTenantId] = useState(invoice.tenant.id);
  const [unitId, setUnitId] = useState(invoice.unit.id);
  const [leaseId, setLeaseId] = useState(invoice.lease?.id ?? "");
  const [amount, setAmount] = useState(String(deriveRentAmount(invoice)));
  const [invoiceMode, setInvoiceMode] = useState<InvoiceMode>(
    deriveMode(invoice),
  );
  const [rentPeriod, setRentPeriod] = useState(
    RENT_PERIODS.some((p) => p.value === invoice.rentPeriod)
      ? invoice.rentPeriod
      : "MONTHLY",
  );
  const [dueDate, setDueDate] = useState(toDateInput(invoice.dueDate));
  const [periodStart, setPeriodStart] = useState(
    toDateInput(invoice.periodStartDate),
  );
  const [periodEnd, setPeriodEnd] = useState(
    toDateInput(invoice.periodEndDate),
  );
  const [notes, setNotes] = useState(invoice.notes ?? "");
  const [allowWaafiPay, setAllowWaafiPay] = useState(
    invoice.allowWaafiPay !== false,
  );
  const [securityDeposit, setSecurityDeposit] = useState(
    invoice.securityDepositAmount ?? 0,
  );
  const [securityDepositAvailable, setSecurityDepositAvailable] = useState(
    !!invoice.includesSecurityDeposit,
  );
  const [tenantRoom, setTenantRoom] = useState(
    `${invoice.unit.building.name} · ${invoice.unit.unitNumber}`,
  );
  const [leaseDefaultRentPeriod, setLeaseDefaultRentPeriod] = useState<
    string | null
  >(invoice.lease?.paymentFrequency ?? null);
  const [duplicateInvoice, setDuplicateInvoice] = useState<{
    id: string;
    invoiceNumber?: string;
    message: string;
  } | null>(null);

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
      const res = await apiFetch<
        Array<{ id: string; displayName?: string | null }>
      >("/api/v1/admin/tenants?limit=200");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    enabled: !lockParty,
  });

  // Load lease amounts whenever they can still be edited (including partially paid).
  const { data: tenantContext } = useQuery({
    queryKey: ["tenant-payment-context", tenantId],
    enabled: !!tenantId && !amountsLocked,
    queryFn: async () => {
      const res = await apiFetch<{ apartments: ApartmentOption[] }>(
        `/api/v1/admin/financial/tenants/${tenantId}/payment-context`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
  });

  useEffect(() => {
    if (amountsLocked || !tenantId || !tenantContext) return;
    const apt = tenantContext.apartments?.find((a) => a.unitId === unitId);
    setTenantRoom(
      apt
        ? `${apt.buildingName} · ${apt.unitNumber}`
        : `${invoice.unit.building.name} · ${invoice.unit.unitNumber}`,
    );
    if (!apt) return;

    if (!lockParty) {
      setLeaseId(apt.leaseId);
    }
    setLeaseDefaultRentPeriod(apt.paymentFrequency ?? null);

    // Moved to another lease, the rent is that lease's period rent, same as create. On its own lease the
    // Invoice keeps the rent it was made with: a later change of rent or discount does not touch it.
    const periodAmt = apt.periodRentAmount ?? apt.rentAmount;
    setAmount(String(apt.leaseId === invoice.lease?.id ? deriveRentAmount(invoice) : periodAmt));
    const deposit = apt.securityDeposit ?? 0;
    setSecurityDeposit(deposit);
    setSecurityDepositAvailable(
      !!apt.securityDepositAvailable || !!invoice.includesSecurityDeposit,
    );
  }, [
    tenantId,
    unitId,
    tenantContext,
    amountsLocked,
    lockParty,
    invoice,
  ]);

  const includeRent =
    invoiceMode === "RENT" || invoiceMode === "RENT_AND_DEPOSIT";
  const includeSecurityDeposit =
    invoiceMode === "DEPOSIT" || invoiceMode === "RENT_AND_DEPOSIT";

  const rentAmountNum = includeRent ? Number(amount) || 0 : 0;
  const depositAmountNum = includeSecurityDeposit ? securityDeposit : 0;
  // Utility Charges come from metering/billing — read-only here, but part of the total.
  const invoiceUtilities = invoiceChargeAmounts(invoice);
  const utilityTypes = UTILITY_CHARGE_TYPES.filter((t) => invoiceUtilities[t] > 0);
  const utilitiesAmount = utilitiesTotal(invoiceUtilities);
  // Each Utility Charge keeps its own Billing Period (may differ from the rent period).
  const savedUtilityPeriods = useMemo(() => invoiceChargePeriods(invoice), [invoice]);
  const [utilityPeriods, setUtilityPeriods] = useState<Partial<Record<string, PeriodValue>>>(() => {
    const out: Partial<Record<string, PeriodValue>> = {};
    for (const t of UTILITY_CHARGE_TYPES) {
      const p = savedUtilityPeriods[t];
      if (p) out[t] = { start: p.start, end: p.end };
    }
    return out;
  });
  const changedUtilityPeriods = utilityTypes.filter((t) => {
    const now = utilityPeriods[t];
    const saved = savedUtilityPeriods[t];
    return !!now && (!saved || now.start !== saved.start || now.end !== saved.end);
  });
  const utilityPeriodsValid = utilityTypes.every((t) => {
    const p = utilityPeriods[t];
    return !p || (!!p.start && !!p.end && p.end >= p.start);
  });
  const invoiceTotal =
    Math.round((rentAmountNum + depositAmountNum + utilitiesAmount) * 100) / 100;

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!amountsLocked && !(invoiceTotal > 0)) {
        throw new Error("Invoice total must be greater than 0");
      }
      setDuplicateInvoice(null);
      const payload: Record<string, unknown> = {
        dueDate: new Date(dueDate).toISOString(),
        notes: notes || null,
        allowWaafiPay,
      };

      if (!amountsLocked) {
        payload.rentPeriod = rentPeriod;
        payload.periodStartDate = new Date(periodStart).toISOString();
        payload.periodEndDate = new Date(periodEnd).toISOString();
        payload.includeRent = includeRent;
        payload.includeSecurityDeposit = includeSecurityDeposit;
        payload.rentAmount = includeRent ? parseFloat(amount) : 0;
        if (includeSecurityDeposit) {
          payload.securityDepositAmount = securityDeposit;
        }
        if (changedUtilityPeriods.length > 0) {
          payload.utilityPeriods = changedUtilityPeriods.map((t) => ({
            type: t,
            periodStart: new Date(utilityPeriods[t]!.start).toISOString(),
            periodEnd: new Date(utilityPeriods[t]!.end).toISOString(),
          }));
        }
      }

      if (!lockParty) {
        payload.tenantId = tenantId;
        payload.unitId = unitId;
        payload.leaseId = leaseId || null;
      }

      const res = await apiFetch(
        `/api/v1/admin/financial/invoices/${invoice.id}`,
        {
          method: "PUT",
          body: JSON.stringify(payload),
        },
      );
      if (!res.success) {
        if (res.status === 409 && res.existingInvoiceId) {
          const message =
            formatApiError(res.error) ||
            "An invoice for this billing period already exists.";
          const dup = {
            id: res.existingInvoiceId,
            invoiceNumber: res.invoiceNumber,
            message,
          };
          setDuplicateInvoice(dup);
          const err = new Error(message) as Error & {
            existingInvoiceId?: string;
          };
          err.existingInvoiceId = dup.id;
          throw err;
        }
        throw new Error(formatApiError(res.error));
      }
      return res.data as { id: string };
    },
    onSuccess: async () => {
      adminToast({ title: "Invoice updated" });
      await invalidateFinancialInvoiceCaches(queryClient, {
        invoiceId: invoice.id,
        tenantId: tenantId || invoice.tenant.id,
      });
      router.push(`/dashboard/admin/financial/invoices/${invoice.id}`);
    },
    onError: (e) => {
      if (
        e &&
        typeof e === "object" &&
        "existingInvoiceId" in e &&
        (e as { existingInvoiceId?: string }).existingInvoiceId
      ) {
        return;
      }
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      });
    },
  });

  const apartments = tenantContext?.apartments || [];
  const selectedMonths = rentPeriodMonths(rentPeriod);

  const modeOptions = useMemo(() => {
    const options: Array<{ value: InvoiceMode; label: string; hint: string }> =
      [{ value: "RENT", label: "Rent only", hint: "Bill the rent period" }];
    if (securityDepositAvailable || includeSecurityDeposit) {
      options.push(
        {
          value: "DEPOSIT",
          label: "Deposit only",
          hint: `Security deposit (${formatMoney(securityDeposit)})`,
        },
        {
          value: "RENT_AND_DEPOSIT",
          label: "Rent + deposit",
          hint: "Combined invoice with both line items",
        },
      );
    }
    return options;
  }, [securityDeposit, securityDepositAvailable, includeSecurityDeposit]);

  const canSubmit =
    !isCancelled &&
    !!dueDate &&
    (amountsLocked ||
      (!!periodStart &&
        !!periodEnd &&
        periodEnd >= periodStart &&
        utilityPeriodsValid &&
        invoiceTotal > 0 &&
        invoiceTotal >= paidAmount &&
        (!includeRent || (!!amount && rentAmountNum > 0)) &&
        (!includeSecurityDeposit ||
          (!!leaseId && depositAmountNum > 0)))) &&
    (!lockParty ? !!tenantId && !!unitId : true) &&
    !updateMutation.isPending;

  if (isCancelled) {
    return (
      <FinancialFormShell
        backHref={`/dashboard/admin/financial/invoices/${invoice.id}`}
        backLabel="Back to invoice"
        title="Edit Invoice"
        subtitle={invoice.invoiceNumber}
      >
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-8 text-center">
          <p className="text-sm font-medium text-amber-900">
            Cancelled invoices cannot be edited.
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link href={`/dashboard/admin/financial/invoices/${invoice.id}`}>
              View invoice
            </Link>
          </Button>
        </div>
      </FinancialFormShell>
    );
  }

  return (
    <FinancialFormShell
      backHref={`/dashboard/admin/financial/invoices/${invoice.id}`}
      backLabel="Back to invoice"
      title="Edit Invoice"
      subtitle={`${invoice.invoiceNumber}${isFullyPaid ? " · paid — limited fields" : hasPayments ? " · has payments" : ""}`}
    >
      {isFullyPaid && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          This invoice is fully paid. You can update notes, due date, and Waafi
          Pay only.
        </div>
      )}
      {!isFullyPaid && hasPayments && (
        <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          Payments recorded ({formatMoney(paidAmount)}). Tenant and unit are
          locked. Total must stay at least the paid amount.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-1">
          <div className="border-b border-slate-100 bg-linear-to-r from-blue-50 to-indigo-50 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-100">
                <User className="h-4 w-4 text-blue-600" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Tenant & Property
                </h2>
                <p className="text-xs text-slate-500">
                  {lockParty ? "Locked after payment" : "Who to bill"}
                </p>
              </div>
            </div>
          </div>
          <div className="space-y-4 p-5">
            {lockParty ? (
              <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                <p className="text-sm font-medium text-slate-900">
                  {invoice.tenant.displayName}
                </p>
                <div className="mt-2 flex items-center gap-2 text-sm text-slate-600">
                  <Building2 className="h-4 w-4 text-slate-400" />
                  {tenantRoom}
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Tenant <span className="text-red-500">*</span>
                  </Label>
                  <SearchableSelect
                    value={tenantId}
                    onValueChange={(v) => {
                      setTenantId(v);
                      setUnitId("");
                      setLeaseId("");
                      setDuplicateInvoice(null);
                    }}
                    placeholder="Select tenant"
                    searchPlaceholder="Search tenants…"
                    emptyText="No tenants found."
                    options={(tenants.length
                      ? tenants
                      : [
                          {
                            id: invoice.tenant.id,
                            displayName: invoice.tenant.displayName,
                          },
                        ]
                    ).map((t) => ({
                      value: t.id,
                      label: t.displayName || t.id,
                    }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Unit <span className="text-red-500">*</span>
                  </Label>
                  <SearchableSelect
                    value={unitId}
                    onValueChange={(v) => {
                      setUnitId(v);
                      setDuplicateInvoice(null);
                    }}
                    disabled={!tenantId}
                    placeholder="Select unit"
                    searchPlaceholder="Search units…"
                    emptyText="No units found."
                    options={
                      apartments.length
                        ? apartments.map((a) => ({
                            value: a.unitId,
                            label: `${a.buildingName} · ${a.unitNumber}`,
                          }))
                        : [
                            {
                              value: invoice.unit.id,
                              label: `${invoice.unit.building.name} · ${invoice.unit.unitNumber}`,
                            },
                          ]
                    }
                  />
                </div>
                {tenantRoom && (
                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-slate-400" />
                      <span className="text-sm font-medium text-slate-700">
                        {tenantRoom}
                      </span>
                    </div>
                    {leaseDefaultRentPeriod && (
                      <p className="mt-2 text-xs text-slate-500">
                        Lease payment:{" "}
                        <span className="font-medium text-slate-700">
                          {formatRentPeriodWithMonths(leaseDefaultRentPeriod)}
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
          <div className="border-b border-slate-100 bg-linear-to-r from-emerald-50 to-teal-50 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100">
                <FileText className="h-4 w-4 text-emerald-600" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Invoice Details
                </h2>
                <p className="text-xs text-slate-500">
                  Amount, dates, and billing period
                </p>
              </div>
            </div>
          </div>
          <div className="p-5">
            <div className="grid gap-4 md:grid-cols-2">
              {!amountsLocked && leaseId && (
                <div className="space-y-2 md:col-span-2">
                  <Label className="text-sm font-medium text-slate-700">
                    Invoice contents <span className="text-red-500">*</span>
                  </Label>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {modeOptions.map((opt) => {
                      const selected = invoiceMode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setInvoiceMode(opt.value)}
                          className={`rounded-lg border px-3 py-3 text-left transition-colors ${
                            selected
                              ? "border-emerald-400 bg-emerald-50 ring-1 ring-emerald-300"
                              : "border-slate-200 bg-white hover:border-slate-300"
                          }`}
                        >
                          <p className="text-sm font-semibold text-slate-900">
                            {opt.label}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {opt.hint}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {!amountsLocked && includeRent && (
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Rent amount <span className="text-red-500">*</span>
                  </Label>
                  <div className="relative">
                    <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="pl-9"
                      placeholder="0.00"
                    />
                  </div>
                  {paidAmount > 0 && (
                    <p className="text-xs text-slate-500">
                      Already paid: {formatMoney(paidAmount)}. Total must be ≥
                      paid.
                    </p>
                  )}
                </div>
              )}

              {!amountsLocked && includeSecurityDeposit && (
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Security deposit <span className="text-red-500">*</span>
                  </Label>
                  <div className="relative">
                    <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={securityDeposit}
                      onChange={(e) =>
                        setSecurityDeposit(Number(e.target.value) || 0)
                      }
                      className="pl-9"
                      placeholder="0.00"
                    />
                  </div>
                  {paidAmount > 0 && (
                    <p className="text-xs text-slate-500">
                      Already paid: {formatMoney(paidAmount)}. Total must be ≥
                      paid.
                    </p>
                  )}
                </div>
              )}

              {!amountsLocked && (includeRent || includeSecurityDeposit) && (
                <div
                  className={`rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 ${
                    includeRent && includeSecurityDeposit
                      ? "md:col-span-2"
                      : includeRent
                        ? ""
                        : "md:col-span-2"
                  }`}
                >
                  {utilityTypes.length > 0 && (
                    <div className="mb-2 space-y-1 border-b border-slate-200 pb-2 text-xs">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Service Bills (read-only)
                      </p>
                      {utilityTypes.map((t) => (
                        <div
                          key={t}
                          className="flex items-center justify-between gap-2"
                        >
                          <span className="text-slate-600">
                            {CHARGE_LABELS[t]}
                            {utilityPeriods[t]?.start && utilityPeriods[t]?.end && (
                              <span className="ml-1.5 text-slate-400">
                                {formatPeriodShort(utilityPeriods[t]!.start, utilityPeriods[t]!.end)}
                              </span>
                            )}
                          </span>
                          <span className="tabular-nums text-slate-800">
                            {formatMoney(invoiceUtilities[t])}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="text-slate-600">Invoice total</span>
                    <span className="text-base font-bold tabular-nums text-slate-900">
                      {formatMoney(invoiceTotal)}
                    </span>
                  </div>
                  {invoiceTotal <= 0 && (
                    <p
                      role="alert"
                      className="mt-2 flex items-center gap-1.5 text-xs font-medium text-rose-600"
                    >
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      Invoice total must be greater than 0
                    </p>
                  )}
                </div>
              )}

              {amountsLocked && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 md:col-span-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-600">Total (locked)</span>
                    <span className="font-bold tabular-nums">
                      {formatMoney(invoice.totalAmount)}
                    </span>
                  </div>
                </div>
              )}

              {!amountsLocked && includeRent && (
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Billing period <span className="text-red-500">*</span>
                  </Label>
                  <Select value={rentPeriod} onValueChange={setRentPeriod}>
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
                      Period rent = monthly × {selectedMonths}.
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-sm font-medium text-slate-700">
                  Due date <span className="text-red-500">*</span>
                </Label>
                <div className="relative">
                  <Calendar className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <DateInput
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="pl-9"
                  />
                </div>
              </div>

              {!amountsLocked && (
                <>
                  <ChargePeriodPicker
                    label={includeRent ? "Rent period covers" : "Billing period"}
                    value={{ start: periodStart, end: periodEnd }}
                    onChange={(p) => {
                      setPeriodStart(p.start);
                      setPeriodEnd(p.end);
                      setDuplicateInvoice(null);
                    }}
                    invalid={!!duplicateInvoice}
                  />
                  {utilityTypes.map((t) =>
                    utilityPeriods[t] ? (
                      <ChargePeriodPicker
                        key={t}
                        label={`${CHARGE_LABELS[t]} period covers`}
                        value={utilityPeriods[t]!}
                        onChange={(p) => setUtilityPeriods((prev) => ({ ...prev, [t]: p }))}
                      />
                    ) : null,
                  )}
                </>
              )}

              {duplicateInvoice && (
                <div className="space-y-1 md:col-span-2">
                  <p className="text-xs text-red-600">{duplicateInvoice.message}</p>
                  <Link
                    href={`/dashboard/admin/financial/invoices/${duplicateInvoice.id}`}
                    className="text-xs font-medium text-red-600 underline underline-offset-2 hover:text-red-700"
                  >
                    {duplicateInvoice.invoiceNumber
                      ? `View ${duplicateInvoice.invoiceNumber}`
                      : "View existing invoice"}
                  </Link>
                </div>
              )}

              <div className="space-y-1.5 md:col-span-2">
                <Label className="text-sm font-medium text-slate-700">
                  Notes
                </Label>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional notes for this invoice..."
                />
              </div>

              {waafiAvailable && (
                <div className="md:col-span-2 flex items-start gap-3 rounded-lg border border-teal-100 bg-teal-50/50 p-4">
                  <Checkbox
                    id="allow-waafi-edit"
                    checked={allowWaafiPay}
                    onCheckedChange={(v) => setAllowWaafiPay(v === true)}
                  />
                  <div className="space-y-1">
                    <Label
                      htmlFor="allow-waafi-edit"
                      className="flex cursor-pointer items-center gap-2 text-sm font-medium text-teal-900"
                    >
                      <Smartphone className="h-4 w-4" />
                      Allow Waafi Pay (online)
                    </Label>
                    <p className="text-xs text-teal-800/80">
                      Tenants can pay this invoice from their portal using EVC
                      Plus or ZAAD mobile wallet.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6 flex items-center justify-between gap-4 border-t border-slate-100 pt-6">
              <Button variant="outline" asChild>
                <Link
                  href={`/dashboard/admin/financial/invoices/${invoice.id}`}
                >
                  Cancel
                </Link>
              </Button>
              <Button
                className="bg-linear-to-r from-slate-800 to-slate-900 shadow-sm hover:from-slate-700 hover:to-slate-800"
                disabled={!canSubmit}
                onClick={() => updateMutation.mutate()}
              >
                {updateMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <FileText className="mr-2 h-4 w-4" />
                )}
                Save changes
              </Button>
            </div>
          </div>
        </section>
      </div>
    </FinancialFormShell>
  );
}
