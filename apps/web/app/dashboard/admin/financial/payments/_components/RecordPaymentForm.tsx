"use client";

import { useEffect, useState } from "react";
import Link from "@/lib/portal-link";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  FileText,
  Loader2,
  Smartphone,
  User,
  X,
} from "lucide-react";
import { WaafiPayPayDialog } from "@/app/dashboard/_components/WaafiPayPayDialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateFinancialPaymentCaches } from "@/lib/admin-query-invalidation";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { MonthPicker } from "@/components/ui/month-picker";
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
import { SearchableSelect } from "@/components/ui/searchable-select";
import { FinancialFormShell } from "../../_components/FinancialFormShell";
import type { AccountRow, PaymentMethodRow, InvoiceRow } from "../../_components/types";
import { formatMoney } from "../../_components/types";
import { InvoiceStatusDisplay } from "../../_components/InvoiceStatusDisplay";
import {
  allocationFromDraft,
  defaultAllocation,
  defaultSplitDraft,
  emptySplitDraft,
  invoiceHasSplit,
  splitDraftError,
  splitDraftPayload,
  type ChargeSplitDraft,
} from "../../_components/payment-allocation";
import {
  PaymentAllocationBreakdown,
  allocationHasSplit,
} from "../../_components/PaymentAllocationBreakdown";
import { ChargeSplitFields } from "../../_components/ChargeSplitFields";
import { InvoiceChargeLines } from "../../_components/InvoiceChargeLines";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { DateInput } from "@/components/ui/date-input";

export function RecordPaymentForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const invoiceIdParam = searchParams.get("invoiceId") || "";

  const [amount, setAmount] = useState("");
  const [split, setSplit] = useState<ChargeSplitDraft>(emptySplitDraft);
  const [billedAmount, setBilledAmount] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [discountType, setDiscountType] = useState("NONE");
  const [discountValue, setDiscountValue] = useState("");
  const [paymentMonth, setPaymentMonth] = useState(
    new Date().toISOString().slice(0, 7),
  );
  const [paidAt, setPaidAt] = useState(new Date().toISOString().slice(0, 10));
  const [paymentPeriod, setPaymentPeriod] = useState("");
  const [notes, setNotes] = useState("");
  const [waafiOpen, setWaafiOpen] = useState(false);
  const [waafiExpanded, setWaafiExpanded] = useState(false);
  const [waafiAmount, setWaafiAmount] = useState("");
  const [waafiPhone, setWaafiPhone] = useState("");
  const [confirmRecordOpen, setConfirmRecordOpen] = useState(false);

  const {
    data: invoice,
    isLoading: invoiceLoading,
    error: invoiceError,
  } = useQuery({
    queryKey: ["financial-invoice", invoiceIdParam],
    enabled: !!invoiceIdParam,
    queryFn: async () => {
      const res = await apiFetch<InvoiceRow>(
        `/api/v1/admin/financial/invoices/${invoiceIdParam}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
  });

  useEffect(() => {
    if (invoice) {
      const bal = invoice.balance;
      setAmount(String(bal));
      setWaafiAmount(String(bal));
      setBilledAmount(String(invoice.totalAmount));
      setSplit(defaultSplitDraft(invoice, bal));
      setPaymentMonth(
        new Date(invoice.periodStartDate).toISOString().slice(0, 7),
      );
      setPaymentPeriod(
        `${new Date(invoice.periodStartDate).toLocaleDateString()} – ${new Date(invoice.periodEndDate).toLocaleDateString()}`,
      );
      setWaafiPhone(invoice.tenant.contactPhone ?? "");
    }
  }, [invoice]);

  const { data: accounts = [] } = useQuery({
    queryKey: ["financial-accounts"],
    queryFn: async () => {
      const res = await apiFetch<AccountRow[]>("/api/v1/admin/financial/accounts");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const { data: methods = [] } = useQuery({
    queryKey: ["financial-payment-methods"],
    queryFn: async () => {
      const res = await apiFetch<PaymentMethodRow[]>(
        "/api/v1/admin/financial/payment-methods",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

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

  const recordMutation = useMutation({
    mutationFn: async () => {
      if (!invoice) throw new Error("Invoice is required");
      const res = await apiFetch("/api/v1/admin/financial/payments", {
        method: "POST",
        body: JSON.stringify({
          invoiceId: invoice.id,
          tenantId: invoice.tenant.id,
          unitId: invoice.unit.id,
          leaseId: invoice.lease?.id || undefined,
          amount: parseFloat(amount),
          billedAmount: billedAmount ? parseFloat(billedAmount) : undefined,
          ...splitDraftPayload(invoice, parseFloat(amount), split),
          paymentMethodId,
          accountId,
          discountType,
          discountValue: discountValue ? parseFloat(discountValue) : undefined,
          paymentMonth,
          paidAt: new Date(paidAt).toISOString(),
          paymentPeriod: paymentPeriod || undefined,
          notes: notes || undefined,
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data as { id: string };
    },
    onSuccess: async (data) => {
      adminToast({ title: "Payment recorded successfully" });
      await invalidateFinancialPaymentCaches(queryClient, {
        invoiceId: invoice?.id,
        tenantId: invoice?.tenant.id,
        paymentId: data?.id,
      });
      if (data?.id) {
        router.push(`/dashboard/admin/financial/payments/${data.id}`);
      } else {
        router.push("/dashboard/admin/financial/payments");
      }
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  if (!invoiceIdParam) {
    return (
      <FinancialFormShell
        backHref="/dashboard/admin/financial/invoices?status=UNPAID"
        backLabel="Back to invoices"
        title="Record Payment"
        subtitle="Select an invoice first"
      >
        <div className="flex flex-col items-center justify-center rounded-2xl border border-amber-200 bg-amber-50/50 px-6 py-16 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-100">
            <AlertCircle className="h-7 w-7 text-amber-600" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">
            Invoice required
          </h2>
          <p className="mt-2 max-w-md text-sm text-slate-600">
            Every payment must be linked to an invoice. Please select an unpaid
            invoice from the invoices list first.
          </p>
          <Button className="mt-6 bg-slate-900 hover:bg-slate-800" asChild>
            <Link href="/dashboard/admin/financial/invoices?status=UNPAID">
              <FileText className="mr-2 h-4 w-4" />
              Go to Invoices
            </Link>
          </Button>
        </div>
      </FinancialFormShell>
    );
  }

  if (invoiceLoading) {
    return (
      <FinancialFormShell
        backHref="/dashboard/admin/financial/invoices"
        backLabel="Back to invoices"
        title="Record Payment"
        subtitle="Loading invoice..."
      >
        <div className="flex flex-col items-center justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
          <p className="mt-3 text-sm text-slate-500">Loading invoice details...</p>
        </div>
      </FinancialFormShell>
    );
  }

  if (invoiceError || !invoice) {
    return (
      <FinancialFormShell
        backHref="/dashboard/admin/financial/invoices"
        backLabel="Back to invoices"
        title="Record Payment"
        subtitle="Invoice not found"
      >
        <div className="flex flex-col items-center justify-center rounded-2xl border border-red-200 bg-red-50/50 px-6 py-16 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-100">
            <AlertCircle className="h-7 w-7 text-red-600" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">
            Invoice not found
          </h2>
          <p className="mt-2 max-w-md text-sm text-slate-600">
            {invoiceError instanceof Error
              ? invoiceError.message
              : "The invoice could not be loaded."}
          </p>
          <Button variant="outline" className="mt-6" asChild>
            <Link href="/dashboard/admin/financial/invoices">
              Back to invoices
            </Link>
          </Button>
        </div>
      </FinancialFormShell>
    );
  }

  const isPaidOrCancelled =
    invoice.status === "PAID" || invoice.status === "CANCELLED";
  const canWaafiPay =
    !isPaidOrCancelled &&
    waafiAvailable &&
    invoice.allowWaafiPay !== false &&
    invoice.balance > 0;

  const parsedAmount = parseFloat(amount);
  const parsedWaafiAmount = parseFloat(waafiAmount);
  const waafiCollectAmount =
    !isNaN(parsedWaafiAmount) && parsedWaafiAmount > 0
      ? Math.min(parsedWaafiAmount, invoice.balance)
      : invoice.balance;
  const isWaafiPartial =
    waafiCollectAmount > 0 && waafiCollectAmount < invoice.balance;
  const waafiAmountInvalid =
    waafiAmount !== "" &&
    (isNaN(parsedWaafiAmount) ||
      parsedWaafiAmount <= 0 ||
      parsedWaafiAmount > invoice.balance);

  const selectedMethod = methods.find((m) => m.id === paymentMethodId);
  const selectedAccount = accounts.find((a) => a.id === accountId);

  const hasSplit = invoiceHasSplit(invoice);
  const safeAmount =
    Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;
  const paymentAllocation = allocationFromDraft(invoice, safeAmount, split);
  const allocationError =
    hasSplit && safeAmount > 0
      ? splitDraftError(invoice, safeAmount, split)
      : null;

  const waafiAllocation = defaultAllocation(invoice, waafiCollectAmount);

  const onAmountChange = (raw: string) => {
    setAmount(raw);
    const next = parseFloat(raw);
    setSplit(defaultSplitDraft(invoice, Number.isNaN(next) ? 0 : next));
  };

  const handleSendWaafiRequest = () => {
    if (!waafiPhone.trim()) {
      adminToast({
        title: "Mobile number required",
        description: "Enter the tenant's mobile wallet number before sending.",
        variant: "destructive",
      });
      return;
    }
    if (waafiCollectAmount <= 0 || waafiAmountInvalid) {
      adminToast({
        title: "Invalid amount",
        description: `Enter an amount between ${formatMoney(0.01)} and ${formatMoney(invoice.balance)}.`,
        variant: "destructive",
      });
      return;
    }
    setWaafiOpen(true);
  };

  return (
    <FinancialFormShell
      backHref={`/dashboard/admin/financial/invoices/${invoice.id}`}
      backLabel="Back to invoice"
      title="Record Payment"
      subtitle={`Invoice ${invoice.invoiceNumber}`}
    >
      {/* Invoice Summary Banner */}
      <div className="mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-linear-to-r from-emerald-500 via-teal-500 to-cyan-500" />
        <div className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-emerald-50 to-teal-50 ring-1 ring-emerald-100">
                <FileText className="h-6 w-6 text-emerald-600" />
              </div>
              <div>
                <div className="flex items-center gap-3">
                  <h3 className="text-lg font-bold text-slate-900">
                    {invoice.invoiceNumber}
                  </h3>
                  <InvoiceStatusDisplay
                    status={invoice.status}
                    dueDate={invoice.dueDate}
                  />
                </div>
                <p className="mt-1 text-sm text-slate-500">
                  Due {new Date(invoice.dueDate).toLocaleDateString()} · Period:{" "}
                  {new Date(invoice.periodStartDate).toLocaleDateString()} –{" "}
                  {new Date(invoice.periodEndDate).toLocaleDateString()}
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Balance due
              </p>
              <p className="text-2xl font-bold tabular-nums text-slate-900">
                {formatMoney(invoice.balance)}
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-500">Total amount</p>
              <p className="text-sm font-semibold text-slate-900">
                {formatMoney(invoice.totalAmount)}
              </p>
            </div>
            <div className="rounded-lg bg-emerald-50 px-3 py-2">
              <p className="text-xs text-emerald-600">Paid so far</p>
              <p className="text-sm font-semibold text-emerald-700">
                {formatMoney(invoice.paidAmount)}
              </p>
            </div>
            <div className="rounded-lg bg-amber-50 px-3 py-2">
              <p className="text-xs text-amber-700">Remaining / due</p>
              <p className="text-sm font-semibold text-amber-800">
                {formatMoney(invoice.balance)}
              </p>
            </div>
            <div className="rounded-lg bg-blue-50 px-3 py-2">
              <p className="text-xs text-blue-600">Rent period</p>
              <p className="text-sm font-semibold text-blue-700">
                {invoice.rentPeriod}
              </p>
            </div>
          </div>

          {hasSplit && <InvoiceChargeLines invoice={invoice} className="mt-3" />}
        </div>
      </div>

      {isPaidOrCancelled ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center shadow-sm">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100">
            <CheckCircle2 className="h-7 w-7 text-emerald-600" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">
            {invoice.status === "PAID"
              ? "Invoice fully paid"
              : "Invoice cancelled"}
          </h2>
          <p className="mt-2 max-w-md text-sm text-slate-600">
            This invoice cannot accept further payments.
          </p>
          <Button variant="outline" className="mt-6" asChild>
            <Link href={`/dashboard/admin/financial/invoices/${invoice.id}`}>
              View Invoice
            </Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          {canWaafiPay && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              {!waafiExpanded ? (
                <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-100">
                      <Smartphone className="h-5 w-5 text-teal-700" />
                    </div>
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        Collect via mobile wallet
                      </h2>
                      <p className="mt-0.5 text-sm text-slate-600">
                        Send a Waafi Pay request — full or partial amount.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="lg"
                    className="shrink-0 bg-teal-600 shadow-sm hover:bg-teal-700"
                    onClick={() => setWaafiExpanded(true)}
                  >
                    <Smartphone className="mr-2 h-4 w-4" />
                    Waafi Pay
                    <ChevronDown className="ml-2 h-4 w-4 opacity-80" />
                  </Button>
                </div>
              ) : (
                <>
                  <div className="h-1 bg-linear-to-r from-teal-500 via-emerald-500 to-cyan-500" />
                  <div className="p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-100">
                          <Smartphone className="h-5 w-5 text-teal-700" />
                        </div>
                        <div>
                          <h2 className="text-base font-semibold text-slate-900">
                            Collect via Waafi Pay
                          </h2>
                          <p className="mt-0.5 max-w-xl text-sm text-slate-600">
                            Send a mobile wallet prompt to the tenant. Payment
                            is recorded automatically when approved.
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="shrink-0 text-slate-500 hover:text-slate-700"
                        onClick={() => setWaafiExpanded(false)}
                        aria-label="Collapse Waafi Pay section"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>

                    <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
                      <div className="space-y-1.5">
                        <Label
                          htmlFor="waafi-amount"
                          className="text-sm font-medium text-slate-700"
                        >
                          Amount to collect
                        </Label>
                        <div className="relative">
                          <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <Input
                            id="waafi-amount"
                            type="number"
                            min="0.01"
                            max={invoice.balance}
                            step="0.01"
                            value={waafiAmount}
                            onChange={(e) => setWaafiAmount(e.target.value)}
                            className="pl-9 tabular-nums"
                            placeholder="0.00"
                          />
                        </div>
                        {waafiAmountInvalid ? (
                          <p className="text-xs text-red-600">
                            Enter an amount between {formatMoney(0.01)} and{" "}
                            {formatMoney(invoice.balance)}
                          </p>
                        ) : waafiCollectAmount > 0 ? (
                          <div className="space-y-1">
                            <p className="text-xs text-teal-700">
                              Collecting{" "}
                              <span className="font-semibold">
                                {formatMoney(waafiCollectAmount)}
                              </span>{" "}
                              of{" "}
                              <span className="font-semibold">
                                {formatMoney(invoice.balance)}
                              </span>{" "}
                              balance
                              {isWaafiPartial && (
                                <>
                                  {" "}
                                  · Remaining{" "}
                                  {formatMoney(
                                    invoice.balance - waafiCollectAmount,
                                  )}{" "}
                                  after payment
                                </>
                              )}
                            </p>
                            {allocationHasSplit(waafiAllocation) && (
                              <PaymentAllocationBreakdown
                                allocation={waafiAllocation}
                              />
                            )}
                          </div>
                        ) : null}
                      </div>

                      <div className="space-y-1.5">
                        <Label
                          htmlFor="waafi-customer-phone"
                          className="text-sm font-medium text-slate-700"
                        >
                          Customer mobile number
                        </Label>
                        <Input
                          id="waafi-customer-phone"
                          type="tel"
                          inputMode="tel"
                          placeholder="61XXXXXXX or 25261XXXXXXX"
                          value={waafiPhone}
                          onChange={(e) => setWaafiPhone(e.target.value)}
                          autoComplete="tel"
                        />
                        <p className="text-xs text-slate-500">
                          {invoice.tenant.contactPhone
                            ? "Pre-filled from tenant contact. Verify before sending."
                            : "Somalia format: 61XXXXXXX (252 prefix added automatically)"}
                        </p>
                      </div>

                      <Button
                        type="button"
                        size="lg"
                        className="shrink-0 bg-teal-600 shadow-sm hover:bg-teal-700 lg:w-auto"
                        disabled={
                          !waafiPhone.trim() ||
                          waafiCollectAmount <= 0 ||
                          waafiAmountInvalid
                        }
                        onClick={handleSendWaafiRequest}
                      >
                        <Smartphone className="mr-2 h-4 w-4" />
                        Send to Customer
                      </Button>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-teal-100 bg-teal-50/50 px-4 py-3 text-sm">
                      <div>
                        <span className="text-teal-700">Balance due</span>
                        <span className="ml-2 font-bold tabular-nums text-slate-900">
                          {formatMoney(invoice.balance)}
                        </span>
                      </div>
                      <span className="hidden text-teal-300 sm:inline">·</span>
                      <div>
                        <span className="text-teal-700">Collecting</span>
                        <span className="ml-2 font-bold tabular-nums text-teal-800">
                          {formatMoney(waafiCollectAmount)}
                        </span>
                      </div>
                      {isWaafiPartial && (
                        <>
                          <span className="hidden text-teal-300 sm:inline">
                            ·
                          </span>
                          <div>
                            <span className="text-teal-700">After payment</span>
                            <span className="ml-2 font-semibold tabular-nums text-slate-700">
                              {formatMoney(
                                invoice.balance - waafiCollectAmount,
                              )}{" "}
                              remaining
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-3">
          {/* Tenant & Property Info */}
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
                  <p className="text-xs text-slate-500">Invoice context</p>
                </div>
              </div>
            </div>
            <div className="space-y-4 p-5">
              <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                <div className="flex items-center gap-2">
                  <User className="h-4 w-4 text-slate-400" />
                  <span className="text-sm font-medium text-slate-900">
                    {invoice.tenant.displayName || "—"}
                  </span>
                </div>
                {invoice.tenant.contactEmail && (
                  <p className="mt-1 pl-6 text-xs text-slate-500">
                    {invoice.tenant.contactEmail}
                  </p>
                )}
                {invoice.tenant.contactPhone && (
                  <p className="pl-6 text-xs text-slate-500">
                    {invoice.tenant.contactPhone}
                  </p>
                )}
              </div>
              <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-slate-400" />
                  <span className="text-sm font-medium text-slate-900">
                    {invoice.unit.building.name}
                  </span>
                </div>
                <p className="mt-1 pl-6 text-xs text-slate-500">
                  {invoice.unit.unitNumber}
                </p>
              </div>
              {invoice.lease?.contractNumber && (
                <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-slate-400" />
                    <span className="text-sm text-slate-700">
                      Contract: {invoice.lease.contractNumber}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Payment Details */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
            <div className="border-b border-slate-100 bg-linear-to-r from-emerald-50 to-teal-50 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100">
                  <CreditCard className="h-4 w-4 text-emerald-600" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Record Offline Payment
                  </h2>
                  <p className="text-xs text-slate-500">
                    Amount, method, account, and metadata
                  </p>
                </div>
              </div>
            </div>
            <div className="p-5">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Payment amount <span className="text-red-500">*</span>
                  </Label>
                  <div className="relative">
                    <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={amount}
                      onChange={(e) => onAmountChange(e.target.value)}
                      className="pl-9"
                      placeholder="0.00"
                    />
                  </div>
                  {amount && parseFloat(amount) > invoice.balance && (
                    <p className="text-xs text-amber-600">
                      Amount exceeds remaining balance
                    </p>
                  )}
                  {amount &&
                    parseFloat(amount) > 0 &&
                    parseFloat(amount) < invoice.balance && (
                      <p className="text-xs text-emerald-700">
                        Partial payment —{" "}
                        {formatMoney(invoice.balance - parseFloat(amount))}{" "}
                        will remain after recording
                      </p>
                    )}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Billed amount
                  </Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={billedAmount}
                    onChange={(e) => setBilledAmount(e.target.value)}
                    className="bg-slate-50"
                    readOnly
                  />
                </div>
                {hasSplit && (
                  <div className="space-y-2 md:col-span-2 rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                    <ChargeSplitFields
                      invoice={invoice}
                      amount={safeAmount}
                      draft={split}
                      onChange={setSplit}
                      error={allocationError}
                    />
                    {!allocationError && (
                      <PaymentAllocationBreakdown
                        allocation={paymentAllocation}
                        className="mt-0"
                      />
                    )}
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Payment method <span className="text-red-500">*</span>
                  </Label>
                  <SearchableSelect
                    value={paymentMethodId}
                    onValueChange={setPaymentMethodId}
                    placeholder="Select method"
                    searchPlaceholder="Search methods…"
                    emptyText="No methods found."
                    options={methods.map((m) => ({
                      value: m.id,
                      label: m.name,
                    }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Receive into (Cash & Bank) <span className="text-red-500">*</span>
                  </Label>
                  <SearchableSelect
                    value={accountId}
                    onValueChange={setAccountId}
                    placeholder="Select Cash & Bank Account"
                    searchPlaceholder="Search Cash & Bank…"
                    emptyText="No Cash & Bank Accounts found."
                    options={accounts.map((a) => ({
                      value: a.id,
                      label: a.name,
                    }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Discount
                  </Label>
                  <Select value={discountType} onValueChange={setDiscountType}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NONE">None</SelectItem>
                      <SelectItem value="FIXED">Fixed</SelectItem>
                      <SelectItem value="PERCENTAGE">%</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {discountType !== "NONE" && (
                  <div className="space-y-1.5">
                    <Label className="text-sm font-medium text-slate-700">
                      Discount value
                    </Label>
                    <Input
                      type="number"
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                    />
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Payment month <span className="text-red-500">*</span>
                  </Label>
                  <MonthPicker
                    aria-label="Payment month"
                    value={paymentMonth}
                    onChange={setPaymentMonth}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Payment date <span className="text-red-500">*</span>
                  </Label>
                  <DateInput
                    value={paidAt}
                    onChange={(e) => setPaidAt(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <Label className="text-sm font-medium text-slate-700">
                    Payment period
                  </Label>
                  <Input
                    value={paymentPeriod}
                    onChange={(e) => setPaymentPeriod(e.target.value)}
                    placeholder="e.g. Jun 1 – Jun 30, 2026"
                  />
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <Label className="text-sm font-medium text-slate-700">
                    Notes
                  </Label>
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional payment notes..."
                  />
                </div>
              </div>
              <div className="mt-6 flex items-center justify-between gap-4 border-t border-slate-100 pt-6">
                <Button variant="outline" asChild>
                  <Link href={`/dashboard/admin/financial/invoices/${invoice.id}`}>
                    Cancel
                  </Link>
                </Button>
                <Button
                  className="bg-emerald-600 hover:bg-emerald-700 shadow-sm"
                  disabled={
                    !amount ||
                    !paymentMethodId ||
                    !accountId ||
                    !paymentMonth ||
                    !paidAt ||
                    !!allocationError ||
                    recordMutation.isPending
                  }
                  onClick={() => setConfirmRecordOpen(true)}
                >
                  {recordMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                  )}
                  Record Payment
                </Button>
              </div>
            </div>
          </section>
          </div>
        </div>
      )}

      <AlertDialog open={confirmRecordOpen} onOpenChange={setConfirmRecordOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-slate-600">
                <p>Are you sure you want to record this payment?</p>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-500">Amount</span>
                    <span className="font-semibold tabular-nums text-slate-900">
                      {formatMoney(parsedAmount)}
                    </span>
                  </div>
                  {allocationHasSplit(paymentAllocation) &&
                    Number.isFinite(parsedAmount) &&
                    parsedAmount > 0 && (
                      <div className="mt-2 border-t border-slate-200 pt-2">
                        <PaymentAllocationBreakdown
                          allocation={paymentAllocation}
                          className="mt-0"
                        />
                      </div>
                    )}
                  <div className="mt-2 flex items-center justify-between gap-4 border-t border-slate-200 pt-2">
                    <span className="text-slate-500">Method</span>
                    <span className="font-medium text-slate-900">
                      {selectedMethod?.name ?? "—"}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-4 border-t border-slate-200 pt-2">
                    <span className="text-slate-500">Cash &amp; Bank</span>
                    <span className="font-medium text-slate-900">
                      {selectedAccount?.name ?? "—"}
                    </span>
                  </div>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-emerald-600 hover:bg-emerald-700"
              disabled={recordMutation.isPending}
              onClick={() => recordMutation.mutate()}
            >
              {recordMutation.isPending ? "Recording…" : "Yes, record payment"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {invoice && canWaafiPay && (
        <WaafiPayPayDialog
          open={waafiOpen}
          onOpenChange={setWaafiOpen}
          invoiceId={invoice.id}
          invoiceNumber={invoice.invoiceNumber}
          balance={invoice.balance}
          amount={waafiCollectAmount}
          defaultPhone={invoice.tenant.contactPhone}
          phone={waafiPhone}
          onPhoneChange={setWaafiPhone}
          confirmOnly
          mode="admin"
          onSuccess={async (result) => {
            setWaafiOpen(false);
            adminToast({ title: "Waafi Pay payment collected" });
            await invalidateFinancialPaymentCaches(queryClient, {
              invoiceId: invoice.id,
              tenantId: invoice.tenant.id,
              paymentId: result.financialPaymentId,
            });
            if (result.financialPaymentId) {
              router.push(
                `/dashboard/admin/financial/payments/${result.financialPaymentId}`,
              );
            } else {
              router.push(`/dashboard/admin/financial/invoices/${invoice.id}`);
            }
          }}
        />
      )}
    </FinancialFormShell>
  );
}
