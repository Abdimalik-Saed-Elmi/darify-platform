"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  FileText,
  Home,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Receipt,
  ShieldAlert,
  User,
  Wallet,
} from "lucide-react";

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
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateLeaseRelatedCaches } from "@/lib/admin-query-invalidation";
import { formatLeaseLabelFromLease } from "@/lib/lease-display";
import {
  tenantDisplayEmail,
  tenantDisplayName,
  tenantDisplayPhone,
} from "@/lib/tenant-display";
import { cn } from "@/lib/utils";

import type { LeaseDetailResponse } from "./types";
import {
  calcLeaseDurationMonths,
  formatCurrency,
  formatDate,
  REFUND_STATUSES,
  TERMINATION_REASONS,
} from "./types";
import { currencyInputPadding, currencySymbol, getActiveCurrency } from "@/lib/money";
import { CircleCurrencyIcon } from "@/components/ui/currency-icon";
import {
  CashAndBankAccountSelect,
  useActiveCashAndBankAccounts,
} from "../../financial/_components/CashAndBankAccountSelect";
import { DateInput } from "@/components/ui/date-input";

type StepId = "details" | "settlement" | "forwarding" | "confirm";

const STEPS: { id: StepId; title: string; subtitle: string; icon: typeof FileText }[] = [
  {
    id: "details",
    title: "Termination Details",
    subtitle: "Dates and reason for ending the lease",
    icon: FileText,
  },
  {
    id: "settlement",
    title: "Deposit Settlement",
    subtitle: "Calculate refund and deductions",
    icon: Wallet,
  },
  {
    id: "forwarding",
    title: "Forwarding Contact",
    subtitle: "Where to reach the tenant after move-out",
    icon: Mail,
  },
  {
    id: "confirm",
    title: "Review & Confirm",
    subtitle: "Verify everything before processing",
    icon: ShieldAlert,
  },
];

const baseInput =
  "h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900";

function StepHeader({
  step,
  index,
  total,
}: {
  step: (typeof STEPS)[number];
  index: number;
  total: number;
}) {
  const Icon = step.icon;
  return (
    <div className="flex items-start gap-4 border-b border-slate-100 px-6 py-5 md:px-8">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          Step {index + 1} of {total}
        </p>
        <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
          {step.title}
        </h2>
        <p className="mt-0.5 text-sm text-slate-500">{step.subtitle}</p>
      </div>
    </div>
  );
}

function FieldLabel({
  htmlFor,
  required,
  children,
}: {
  htmlFor?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <Label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
      {children}
      {required && <span className="ml-0.5 text-red-500">*</span>}
    </Label>
  );
}

function DeductionInput({
  id,
  label,
  value,
  onChange,
  hint,
  note,
  invalid,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Error text (rose). */
  hint?: string;
  /** Neutral helper text (slate). */
  note?: string;
  invalid?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">
          {currencySymbol()}
        </span>
        <Input
          id={id}
          type="number"
          min={0}
          step="0.01"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            baseInput,
            "tabular-nums",
            currencyInputPadding(),
            invalid && "border-red-300",
          )}
        />
      </div>
      {note && <p className="text-xs text-slate-500">{note}</p>}
      {hint && <p className="text-xs text-rose-600">{hint}</p>}
    </div>
  );
}

function SummaryRow({
  label,
  value,
  tone,
  bold,
}: {
  label: string;
  value: string;
  tone?: "default" | "negative" | "positive";
  bold?: boolean;
}) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-slate-600">{label}</span>
      <span
        className={cn(
          "tabular-nums",
          bold ? "font-bold text-slate-900" : "font-medium text-slate-900",
          tone === "negative" && "text-rose-600",
          tone === "positive" && "text-emerald-600",
        )}
      >
        {value}
      </span>
    </div>
  );
}

type Props = {
  leaseId: string;
};

export function TerminationWizard({ leaseId }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);
  const [step, setStep] = useState<StepId>("details");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [terminationDate, setTerminationDate] = useState(today);
  const [moveOutDate, setMoveOutDate] = useState(today);
  const [terminationReason, setTerminationReason] = useState("");
  const [terminationNotes, setTerminationNotes] = useState("");
  const [cleaning, setCleaning] = useState("0");
  const [damages, setDamages] = useState("0");
  const [unpaidRent, setUnpaidRent] = useState("0");
  const [otherDeductions, setOtherDeductions] = useState("0");
  const [deductionNotes, setDeductionNotes] = useState("");
  const [refundStatus, setRefundStatus] = useState("FORFEITED");
  const [refundDate, setRefundDate] = useState(today);
  const [refundAccountId, setRefundAccountId] = useState("");
  const { data: cashAndBankAccounts = [] } = useActiveCashAndBankAccounts();
  const [forwardingAddress, setForwardingAddress] = useState("");
  const [forwardingPhone, setForwardingPhone] = useState("");
  const [forwardingEmail, setForwardingEmail] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["lease", leaseId, "terminate"],
    queryFn: async () => {
      const res = await apiFetch<LeaseDetailResponse>(
        `/api/v1/admin/leases/${leaseId}`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Lease not found");
      }
      return res.data;
    },
    enabled: !!leaseId,
  });

  const lease = data?.lease;
  const primary =
    lease?.tenants.find((t) => t.role === "PRIMARY") || lease?.tenants[0];
  const deposit = lease?.securityDeposit ?? 0;
  const outstanding = data?.outstandingBalance ?? 0;
  // Amounts are in the Company's currency (lease.currency is legacy, often a stale "USD").
  const currency = getActiveCurrency();
  // Security Deposit actually collected ≈ agreed deposit minus the deposit still
  // unpaid on Invoices. The server re-checks against the exact amount held.
  const depositHeld = Math.max(0, deposit - (data?.depositOutstanding ?? 0));
  const rentOutstanding = data?.rentOutstanding ?? outstanding;

  useEffect(() => {
    if (rentOutstanding > 0 && unpaidRent === "0") {
      setUnpaidRent(String(Math.min(rentOutstanding, depositHeld)));
    }
  }, [rentOutstanding, depositHeld, unpaidRent]);

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const unpaidRentToOwner = Number(unpaidRent) || 0;
  const damagesToOwner = Number(damages) || 0;
  const retainedByCompany = (Number(cleaning) || 0) + (Number(otherDeductions) || 0);
  const totalDeductions = round2(unpaidRentToOwner + damagesToOwner + retainedByCompany);
  const refundDue = round2(Math.max(0, depositHeld - totalDeductions));
  const overDeducted = totalDeductions > depositHeld + 0.005;
  // The server applies unpaid rent as Payments "from security deposit" against the
  // tenant's open rent Invoices, so it can't exceed the rent still owed.
  const unpaidRentTooHigh = unpaidRentToOwner > round2(rentOutstanding) + 0.005;
  // Refund is always the deposit held minus deductions (server enforces it);
  // anything kept back must be entered as a deduction.
  const refundAmount = refundDue;
  // A refund paid to the tenant now leaves a Cash & Bank Account.
  const refundPaidNow = refundStatus === "REFUNDED" && refundAmount > 0;
  const [submitError, setSubmitError] = useState<string | null>(null);

  const totalPaid = useMemo(() => {
    return (data?.recentPayments ?? [])
      .filter((p) => p.status !== "REFUNDED")
      .reduce((s, p) => s + p.amount, 0);
  }, [data?.recentPayments]);

  const terminateMutation = useMutation({
    mutationFn: async () => {
      setSubmitError(null);
      const res = await apiFetch(`/api/v1/admin/leases/${leaseId}/terminate`, {
        method: "POST",
        body: JSON.stringify({
          terminationDate: new Date(terminationDate).toISOString(),
          moveOutDate: new Date(moveOutDate).toISOString(),
          terminationReason,
          terminationNotes: terminationNotes.trim() || undefined,
          depositDeductionCleaning: Number(cleaning) || 0,
          depositDeductionDamages: Number(damages) || 0,
          depositDeductionUnpaidRent: Number(unpaidRent) || 0,
          depositDeductionOther: Number(otherDeductions) || 0,
          deductionNotes: deductionNotes.trim() || undefined,
          refundStatus,
          refundDate: refundDate ? new Date(refundDate).toISOString() : undefined,
          refundAmount,
          refundAccountId: refundPaidNow ? refundAccountId : undefined,
          forwardingAddress: forwardingAddress.trim() || undefined,
          forwardingPhone: forwardingPhone.trim() || undefined,
          forwardingEmail: forwardingEmail.trim() || undefined,
        }),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Termination failed");
      }
      return res;
    },
    onSuccess: async () => {
      adminToast({
        title: "Lease terminated",
        description: "Apartment marked vacant and termination recorded.",
      });
      await invalidateLeaseRelatedCaches(queryClient);
      router.push("/dashboard/admin/leases?tab=TERMINATED");
    },
    onError: (e: Error) => {
      setSubmitError(e.message);
      adminToast({
        title: "Termination failed",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  if (isLoading || !lease) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
      </div>
    );
  }

  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const currentStep = STEPS[stepIndex];

  const validateStep = (target: StepId): boolean => {
    const next: Record<string, string> = {};
    if (target === "details") {
      if (!terminationDate) next.terminationDate = "Required";
      if (!moveOutDate) next.moveOutDate = "Required";
      if (!terminationReason) next.terminationReason = "Choose a reason";
    }
    if (target === "settlement") {
      if (overDeducted) next.deductions = "Deductions exceed the deposit held";
      if (unpaidRentTooHigh) {
        next.unpaidRent = `Unpaid rent can't exceed the rent still owed (${formatCurrency(rentOutstanding, currency)})`;
      }
      if (refundPaidNow && !refundAccountId) {
        next.refundAccountId = "Choose the Cash & Bank Account the refund is paid from";
      }
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      adminToast({
        title: "Missing information",
        description:
          next.deductions ||
          next.unpaidRent ||
          next.refundAccountId ||
          "Please complete required fields before continuing.",
        variant: "destructive",
      });
      return false;
    }
    return true;
  };

  const goNext = () => {
    if (!validateStep(step)) return;
    const next = STEPS[stepIndex + 1];
    if (next) setStep(next.id);
  };

  const goBack = () => {
    const prev = STEPS[stepIndex - 1];
    if (prev) setStep(prev.id);
  };

  const goToStep = (target: StepId) => {
    const targetIndex = STEPS.findIndex((s) => s.id === target);
    if (targetIndex <= stepIndex) {
      setStep(target);
      return;
    }
    for (let i = stepIndex; i < targetIndex; i += 1) {
      if (!validateStep(STEPS[i].id)) return;
    }
    setStep(target);
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="icon" className="h-9 w-9 border-slate-200" asChild>
              <Link href={`/dashboard/admin/leases/${leaseId}`}>
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                Process Lease Termination
              </h1>
              <p className="text-xs text-slate-500">
                {formatLeaseLabelFromLease(lease)}
                {lease.unit.building.name
                  ? ` · ${lease.unit.building.name}`
                  : ""}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
            <AlertTriangle className="h-3.5 w-3.5" />
            Irreversible action
          </span>
        </div>
      </div>

      <div className="mx-auto grid max-w-6xl gap-6 px-6 py-8 lg:grid-cols-[260px_1fr]">
        <aside className="space-y-2 lg:sticky lg:top-6 lg:self-start">
          <ol className="space-y-1.5">
            {STEPS.map((s, i) => {
              const completed = i < stepIndex;
              const active = i === stepIndex;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => goToStep(s.id)}
                    className={cn(
                      "group flex w-full items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors",
                      active
                        ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                        : completed
                          ? "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                          : "border-slate-200 bg-white text-slate-500 hover:border-slate-300",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                        active
                          ? "bg-white text-slate-900"
                          : completed
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-slate-100 text-slate-500",
                      )}
                    >
                      {completed ? <Check className="h-3.5 w-3.5" /> : i + 1}
                    </span>
                    <span className="min-w-0">
                      <span
                        className={cn(
                          "block text-sm font-semibold",
                          active
                            ? "text-white"
                            : completed
                              ? "text-slate-900"
                              : "text-slate-700",
                        )}
                      >
                        {s.title}
                      </span>
                      <span
                        className={cn(
                          "block text-xs",
                          active ? "text-slate-300" : "text-slate-500",
                        )}
                      >
                        {s.subtitle}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>

          <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Lease snapshot
            </h3>
            <dl className="mt-3 space-y-2">
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Duration</dt>
                <dd className="font-medium text-slate-900">
                  {calcLeaseDurationMonths(lease.startDate, lease.endDate)}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Started</dt>
                <dd className="font-medium text-slate-900">
                  {formatDate(lease.startDate)}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Deposit</dt>
                <dd className="font-medium text-slate-900">
                  {formatCurrency(deposit, currency)}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Total paid</dt>
                <dd className="font-medium text-emerald-600">
                  {formatCurrency(totalPaid, currency)}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Outstanding</dt>
                <dd
                  className={cn(
                    "font-semibold",
                    outstanding > 0 ? "text-rose-600" : "text-slate-900",
                  )}
                >
                  {formatCurrency(outstanding, currency)}
                </dd>
              </div>
            </dl>
          </div>
        </aside>

        <div className="space-y-6">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <StepHeader step={currentStep} index={stepIndex} total={STEPS.length} />

            <div className="space-y-6 px-6 py-6 md:px-8 md:py-7">
              {step === "details" && (
                <>
                  <div className="grid gap-5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <FieldLabel htmlFor="terminationDate" required>
                        Termination date
                      </FieldLabel>
                      <DateInput
                        id="terminationDate"
                        value={terminationDate}
                        onChange={(e) => setTerminationDate(e.target.value)}
                        className={cn(
                          baseInput,
                          errors.terminationDate && "border-red-300",
                        )}
                      />
                      <p className="text-xs text-slate-500">
                        The legal end date of the lease agreement.
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <FieldLabel htmlFor="moveOutDate" required>
                        Move-out date
                      </FieldLabel>
                      <DateInput
                        id="moveOutDate"
                        value={moveOutDate}
                        onChange={(e) => setMoveOutDate(e.target.value)}
                        className={cn(
                          baseInput,
                          errors.moveOutDate && "border-red-300",
                        )}
                      />
                      <p className="text-xs text-slate-500">
                        When the tenant physically vacates the unit.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <FieldLabel htmlFor="reason" required>
                      Reason for termination
                    </FieldLabel>
                    <Select
                      value={terminationReason || undefined}
                      onValueChange={setTerminationReason}
                    >
                      <SelectTrigger
                        id="reason"
                        className={cn(
                          baseInput,
                          errors.terminationReason && "border-red-300",
                        )}
                      >
                        <SelectValue placeholder="Select a reason" />
                      </SelectTrigger>
                      <SelectContent>
                        {TERMINATION_REASONS.map((r) => (
                          <SelectItem key={r} value={r}>
                            {r}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <FieldLabel htmlFor="terminationNotes">
                      Internal notes
                    </FieldLabel>
                    <Textarea
                      id="terminationNotes"
                      rows={4}
                      value={terminationNotes}
                      onChange={(e) => setTerminationNotes(e.target.value)}
                      placeholder="Context, communication with tenant, or any other relevant detail."
                      className="border-slate-200"
                    />
                  </div>
                </>
              )}

              {step === "settlement" && (
                <>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white shadow-sm">
                        <Wallet className="h-4 w-4 text-slate-500" />
                      </div>
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                          Security deposit on file
                        </p>
                        <p className="text-xl font-bold tabular-nums text-slate-900">
                          {formatCurrency(deposit, currency)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-5 sm:grid-cols-2">
                    <DeductionInput
                      id="cleaning"
                      label="Cleaning · kept by Company"
                      value={cleaning}
                      onChange={setCleaning}
                    />
                    <DeductionInput
                      id="damages"
                      label="Damages · credited to Owner"
                      value={damages}
                      onChange={setDamages}
                    />
                    <DeductionInput
                      id="unpaidRent"
                      label="Unpaid rent · Owner rent income"
                      value={unpaidRent}
                      onChange={setUnpaidRent}
                      invalid={unpaidRentTooHigh}
                      note={`Settles open rent invoices; paid to the Owner as rent. Rent still owed: ${formatCurrency(rentOutstanding, currency)}.`}
                      hint={
                        unpaidRentTooHigh
                          ? `Can't exceed the rent still owed (${formatCurrency(rentOutstanding, currency)}).`
                          : undefined
                      }
                    />
                    <DeductionInput
                      id="other"
                      label="Other · kept by Company"
                      value={otherDeductions}
                      onChange={setOtherDeductions}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <FieldLabel htmlFor="deductionNotes">
                      Deduction notes
                    </FieldLabel>
                    <Textarea
                      id="deductionNotes"
                      rows={3}
                      value={deductionNotes}
                      onChange={(e) => setDeductionNotes(e.target.value)}
                      placeholder="Briefly itemize what the deductions cover."
                      className="border-slate-200"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="mb-3 text-sm font-semibold text-slate-900">
                      Settlement summary
                    </h3>
                    <div className="space-y-2.5">
                      <SummaryRow
                        label="Security deposit held"
                        value={formatCurrency(depositHeld, currency)}
                      />
                      {depositHeld !== deposit && (
                        <p className="-mt-1.5 text-xs text-slate-500">
                          Agreed deposit {formatCurrency(deposit, currency)}; only the
                          collected part can be settled.
                        </p>
                      )}
                      <SummaryRow
                        label="Unpaid rent → Owner (rent income)"
                        value={`− ${formatCurrency(unpaidRentToOwner, currency)}`}
                        tone="negative"
                      />
                      <SummaryRow
                        label="Damages → Owner"
                        value={`− ${formatCurrency(damagesToOwner, currency)}`}
                        tone="negative"
                      />
                      <SummaryRow
                        label="Cleaning & other → Company"
                        value={`− ${formatCurrency(retainedByCompany, currency)}`}
                        tone="negative"
                      />
                      <div className="border-t border-slate-100 pt-2.5">
                        <SummaryRow
                          label="Refund to tenant"
                          value={formatCurrency(refundDue, currency)}
                          tone="positive"
                          bold
                        />
                      </div>
                    </div>
                    {overDeducted && (
                      <p className="mt-3 flex items-start gap-1.5 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-800">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        Deductions ({formatCurrency(totalDeductions, currency)}) exceed the
                        Security Deposit held. Lower them — anything beyond the deposit must
                        be invoiced to the tenant separately.
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <FieldLabel htmlFor="refundAmount">Refund amount</FieldLabel>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">
                        {currencySymbol(currency)}
                      </span>
                      <Input
                        id="refundAmount"
                        type="number"
                        value={refundDue.toFixed(2)}
                        readOnly
                        tabIndex={-1}
                        aria-readonly="true"
                        className={cn(
                          baseInput,
                          "cursor-default bg-slate-50 font-semibold tabular-nums text-slate-900",
                          currencyInputPadding(currency),
                        )}
                      />
                    </div>
                    <p className="text-xs text-slate-500">
                      Deposit held minus deductions. What isn&apos;t deducted is refunded to
                      the tenant.
                    </p>
                  </div>

                  <div className="grid gap-5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <FieldLabel htmlFor="refundStatus">
                        Refund status
                      </FieldLabel>
                      <Select value={refundStatus} onValueChange={setRefundStatus}>
                        <SelectTrigger id="refundStatus" className={baseInput}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {REFUND_STATUSES.map((s) => (
                            <SelectItem key={s.value} value={s.value}>
                              {s.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <FieldLabel htmlFor="refundDate">Refund date</FieldLabel>
                      <DateInput
                        id="refundDate"
                        value={refundDate}
                        onChange={(e) => setRefundDate(e.target.value)}
                        className={baseInput}
                      />
                    </div>
                  </div>

                  {refundPaidNow && (
                    <div className="space-y-1.5">
                      <FieldLabel htmlFor="refundAccountId" required>
                        Paid from (Cash &amp; Bank)
                      </FieldLabel>
                      <CashAndBankAccountSelect
                        id="refundAccountId"
                        value={refundAccountId}
                        onValueChange={setRefundAccountId}
                        className={cn(baseInput, errors.refundAccountId && "border-red-300")}
                      />
                      <p className="text-xs text-slate-500">
                        The refund leaves this account&apos;s balance when the lease is terminated.
                      </p>
                    </div>
                  )}
                </>
              )}

              {step === "forwarding" && (
                <>
                  <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    Optional. Helpful for sending refund cheques, returning mail, or
                    deposit follow-up.
                  </p>
                  <div className="space-y-1.5">
                    <FieldLabel htmlFor="forwardingAddress">New address</FieldLabel>
                    <Textarea
                      id="forwardingAddress"
                      rows={3}
                      value={forwardingAddress}
                      onChange={(e) => setForwardingAddress(e.target.value)}
                      placeholder="Street, city, postal code, country"
                      className="border-slate-200"
                    />
                  </div>
                  <div className="grid gap-5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <FieldLabel htmlFor="forwardingPhone">Phone</FieldLabel>
                      <Input
                        id="forwardingPhone"
                        value={forwardingPhone}
                        onChange={(e) => setForwardingPhone(e.target.value)}
                        placeholder="+256…"
                        className={baseInput}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <FieldLabel htmlFor="forwardingEmail">Email</FieldLabel>
                      <Input
                        id="forwardingEmail"
                        type="email"
                        value={forwardingEmail}
                        onChange={(e) => setForwardingEmail(e.target.value)}
                        placeholder="name@example.com"
                        className={baseInput}
                      />
                    </div>
                  </div>
                  {primary && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                        Current tenant contact
                      </p>
                      <div className="grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
                        <span className="inline-flex items-center gap-2">
                          <Mail className="h-3.5 w-3.5 text-slate-400" />
                          {tenantDisplayEmail(primary.tenant)}
                        </span>
                        <span className="inline-flex items-center gap-2">
                          <Phone className="h-3.5 w-3.5 text-slate-400" />
                          {tenantDisplayPhone(primary.tenant) ?? "—"}
                        </span>
                      </div>
                    </div>
                  )}
                </>
              )}

              {step === "confirm" && (
                <>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                      <div className="text-sm text-amber-900">
                        <p className="font-semibold">
                          This action cannot be undone.
                        </p>
                        <ul className="mt-1.5 list-inside list-disc space-y-0.5 text-xs">
                          <li>The lease will be marked as terminated</li>
                          <li>The apartment will be set to vacant</li>
                          <li>The tenant move-out date will be recorded</li>
                          <li>A termination record is added to the audit log</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-white p-5">
                      <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <Calendar className="h-4 w-4 text-slate-500" />
                        Termination
                      </h4>
                      <dl className="space-y-2 text-sm">
                        <SummaryRow
                          label="Termination date"
                          value={formatDate(terminationDate)}
                        />
                        <SummaryRow
                          label="Move-out date"
                          value={formatDate(moveOutDate)}
                        />
                        <SummaryRow
                          label="Reason"
                          value={terminationReason || "—"}
                        />
                      </dl>
                      {terminationNotes && (
                        <p className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
                          {terminationNotes}
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5">
                      <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <CircleCurrencyIcon className="h-4 w-4 text-slate-500" />
                        Financial settlement
                      </h4>
                      <dl className="space-y-2 text-sm">
                        <SummaryRow
                          label="Deposit held"
                          value={formatCurrency(depositHeld, currency)}
                        />
                        <SummaryRow
                          label="To Owner (unpaid rent + damages)"
                          value={`− ${formatCurrency(unpaidRentToOwner + damagesToOwner, currency)}`}
                          tone="negative"
                        />
                        <SummaryRow
                          label="Kept by Company (cleaning + other)"
                          value={`− ${formatCurrency(retainedByCompany, currency)}`}
                          tone="negative"
                        />
                        <div className="border-t border-slate-100 pt-2">
                          <SummaryRow
                            label="Refund to tenant"
                            value={formatCurrency(refundAmount, currency)}
                            tone="positive"
                            bold
                          />
                        </div>
                        <SummaryRow
                          label="Refund status"
                          value={
                            REFUND_STATUSES.find((s) => s.value === refundStatus)
                              ?.label ?? refundStatus
                          }
                        />
                        {refundPaidNow && (
                          <SummaryRow
                            label="Paid from"
                            value={
                              cashAndBankAccounts.find((a) => a.id === refundAccountId)
                                ?.name ?? "—"
                            }
                          />
                        )}
                      </dl>
                    </div>

                    {(forwardingAddress || forwardingPhone || forwardingEmail) && (
                      <div className="rounded-xl border border-slate-200 bg-white p-5 md:col-span-2">
                        <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                          <MapPin className="h-4 w-4 text-slate-500" />
                          Forwarding contact
                        </h4>
                        <div className="grid gap-2 text-sm text-slate-700 sm:grid-cols-3">
                          {forwardingAddress && (
                            <p className="sm:col-span-3">{forwardingAddress}</p>
                          )}
                          {forwardingPhone && (
                            <span className="inline-flex items-center gap-2">
                              <Phone className="h-3.5 w-3.5 text-slate-400" />
                              {forwardingPhone}
                            </span>
                          )}
                          {forwardingEmail && (
                            <span className="inline-flex items-center gap-2">
                              <Mail className="h-3.5 w-3.5 text-slate-400" />
                              {forwardingEmail}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {submitError && (
                    <p className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      {submitError}
                    </p>
                  )}

                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 hover:border-slate-300">
                    <input
                      type="checkbox"
                      checked={acknowledged}
                      onChange={(e) => setAcknowledged(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                    />
                    <span className="text-sm text-slate-700">
                      I have reviewed all the details above and confirm this lease should
                      be terminated. The apartment will be marked vacant immediately.
                    </span>
                  </label>
                </>
              )}
            </div>

            <div className="flex flex-col-reverse items-stretch justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-6 py-4 md:flex-row md:items-center md:px-8">
              <Button
                type="button"
                variant="outline"
                className="border-slate-200"
                disabled={stepIndex === 0}
                onClick={goBack}
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back
              </Button>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Button variant="ghost" asChild>
                  <Link href={`/dashboard/admin/leases/${leaseId}`}>Cancel</Link>
                </Button>
                {step !== "confirm" ? (
                  <Button
                    type="button"
                    className="bg-slate-900 hover:bg-slate-800"
                    onClick={goNext}
                  >
                    Continue
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    className="bg-rose-600 hover:bg-rose-700 disabled:bg-rose-300"
                    disabled={!acknowledged || terminateMutation.isPending}
                    onClick={() => terminateMutation.mutate()}
                  >
                    {terminateMutation.isPending ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Processing…
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                        Confirm termination
                      </>
                    )}
                  </Button>
                )}
              </div>
            </div>
          </div>

          {primary && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Tenant being moved out
              </h3>
              <div className="mt-3 grid gap-4 md:grid-cols-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100">
                    <User className="h-4 w-4 text-slate-500" />
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Tenant</p>
                    <p className="font-medium text-slate-900">
                      {tenantDisplayName(primary.tenant)}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100">
                    <Home className="h-4 w-4 text-slate-500" />
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Apartment</p>
                    <p className="font-medium text-slate-900">
                      {lease.unit.building.name} · {lease.unit.unitNumber}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100">
                    <Receipt className="h-4 w-4 text-slate-500" />
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Contract</p>
                    <p className="font-medium text-slate-900">
                      {lease.contractNumber || formatLeaseLabelFromLease(lease)}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
