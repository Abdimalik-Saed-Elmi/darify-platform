"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  RefreshCw,
  Settings2,
  Smartphone,
  Wallet,
  XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  extractWaafiPaymentState,
  getWaafiFriendlyMessage,
  isWaafiPaymentCompletedState,
  isWaafiPaymentSuccessful,
  isWaafiTerminalStatus,
  resolveWaafiOutcome,
  WAAFI_CHECKING_MESSAGE,
  waafiCheckingMessage,
  type WaafiPaymentInProgressData,
  type WaafiPayOutcomeKey,
} from "@/lib/waafipay-errors";
import { WaafiSettleForm } from "./WaafiSettleForm";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";

export type WaafiPayResult = {
  referenceId: string;
  transactionId: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED" | "CANCELLED";
  responseCode: string;
  responseMsg: string;
  userMessage?: string;
  financialPaymentId?: string;
  rawResponse?: Record<string, unknown> | null;
  /** The pay answer: WaafiPay's answer to this attempt is not known (the API's outcomeUnknown). */
  outcomeUnknown?: boolean;
  /** The status answer: when the answer became unknown, null once known (the API's outcomeUnknownAt). */
  outcomeUnknownAt?: string | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoiceId: string;
  invoiceNumber: string;
  balance: number;
  /** Amount to collect; defaults to invoice balance */
  amount?: number;
  defaultPhone?: string | null;
  /** Controlled phone from parent form (e.g. Record Payment) */
  phone?: string;
  onPhoneChange?: (phone: string) => void;
  /** Skip in-dialog phone entry; open directly at confirmation when phone is set */
  confirmOnly?: boolean;
  /** Admin uses admin API; tenant uses tenant API */
  mode: "admin" | "tenant";
  onSuccess?: (result: WaafiPayResult) => void;
};

type OutcomeKey =
  | "input"
  | "confirm"
  | "initiating"
  | "pending"
  | "processing"
  | "success"
  | "in_progress_blocked"
  | WaafiPayOutcomeKey;

function apiBase(mode: "admin" | "tenant", invoiceId: string) {
  return mode === "admin"
    ? `/api/v1/admin/financial/invoices/${invoiceId}`
    : `/api/v1/tenant/invoices/${invoiceId}`;
}

function parsePayResponse(res: {
  success: boolean;
  data?: WaafiPayResult;
  error?: unknown;
  code?: string;
  status?: number;
}): WaafiPayResult {
  if (res.data) {
    const data = res.data;
    const terminal = isWaafiTerminalStatus(data.status);
    if (res.success || terminal) {
      return {
        ...data,
        responseMsg:
          data.userMessage ??
          data.responseMsg ??
          getWaafiFriendlyMessage(data.responseCode, data.responseMsg),
      };
    }
  }

  // OUTCOME_UNKNOWN: an earlier attempt is being checked with WaafiPay; it blocks like one still pending.
  if ((res.code === "PAYMENT_IN_PROGRESS" || res.code === "OUTCOME_UNKNOWN") && res.data) {
    const err = new Error(
      formatApiError(res.error) ||
        "A previous payment attempt is still pending",
    ) as Error & {
      code: string;
      inProgress: WaafiPaymentInProgressData;
    };
    err.code = "PAYMENT_IN_PROGRESS";
    err.inProgress = {
      ...(res.data as WaafiPaymentInProgressData),
      checking: res.code === "OUTCOME_UNKNOWN",
    };
    throw err;
  }

  throw new Error(formatApiError(res.error) || "Payment failed");
}

function resolveOutcome(
  result: WaafiPayResult | null,
  isInitiating: boolean,
  step: "input" | "confirm",
  inProgressBlocked: WaafiPaymentInProgressData | null,
): OutcomeKey {
  if (inProgressBlocked) return "in_progress_blocked";
  if (!result) {
    if (isInitiating) return "initiating";
    if (step === "confirm") return "confirm";
    return "input";
  }
  if (isWaafiPaymentSuccessful(result)) return "success";
  if (result.status === "PENDING") return "pending";
  if (result.status === "PROCESSING") {
    const paymentState = extractWaafiPaymentState(result.rawResponse);
    if (isWaafiPaymentCompletedState(paymentState)) return "success";
    const codeOutcome = resolveWaafiOutcome({
      status: result.status,
      responseCode: result.responseCode,
      responseMsg: result.responseMsg,
      errorCode:
        typeof result.rawResponse?.errorCode === "string"
          ? result.rawResponse.errorCode
          : undefined,
    });
    return codeOutcome ?? "processing";
  }

  const terminalOutcome = resolveWaafiOutcome({
    status: result.status,
    responseCode: result.responseCode,
    responseMsg: result.responseMsg,
  });
  return terminalOutcome ?? "failed";
}

const OUTCOME_UI: Record<
  Exclude<
    OutcomeKey,
    "input" | "confirm" | "initiating" | "in_progress_blocked"
  >,
  {
    title: string;
    description: string;
    icon: React.ElementType;
    className: string;
    spin?: boolean;
  }
> = {
  pending: {
    title: "Awaiting approval",
    description:
      "Waiting for the customer to approve the payment on their phone. A mobile wallet prompt has been sent.",
    icon: Clock,
    className: "text-amber-800 bg-amber-50 border-amber-200",
  },
  processing: {
    title: "Processing payment",
    description:
      "The payment is being processed. This usually takes a few moments after approval.",
    icon: Loader2,
    className: "text-sky-800 bg-sky-50 border-sky-200",
    spin: true,
  },
  success: {
    title: "Payment approved",
    description:
      "The customer approved the payment. The invoice balance has been updated automatically.",
    icon: CheckCircle2,
    className: "text-emerald-800 bg-emerald-50 border-emerald-200",
  },
  declined: {
    title: "Payment declined",
    description: "Customer declined the payment.",
    icon: AlertCircle,
    className: "text-amber-800 bg-amber-50 border-amber-200",
  },
  cancelled: {
    title: "Payment cancelled",
    description: "Customer cancelled the payment.",
    icon: AlertCircle,
    className: "text-amber-800 bg-amber-50 border-amber-200",
  },
  timeout: {
    title: "Payment timed out",
    description:
      "The customer did not approve within the 5-minute window. Ask them to keep their phone nearby and try again.",
    icon: Clock,
    className: "text-orange-800 bg-orange-50 border-orange-200",
  },
  wrong_pin: {
    title: "Incorrect PIN",
    description:
      "The customer entered the wrong PIN. Ask them to try again and enter the correct mobile wallet PIN.",
    icon: KeyRound,
    className: "text-amber-800 bg-amber-50 border-amber-200",
  },
  insufficient_balance: {
    title: "Insufficient balance",
    description:
      "The customer's mobile wallet does not have enough funds for this amount. Ask them to top up their wallet or try a lower payment amount.",
    icon: Wallet,
    className: "text-amber-800 bg-amber-50 border-amber-200",
  },
  invalid_account: {
    title: "Invalid mobile wallet",
    description:
      "No payment route was found for this number. Verify the mobile number is correct and that the customer has an active Waafi, EVC Plus, or ZAAD wallet.",
    icon: Smartphone,
    className: "text-red-800 bg-red-50 border-red-200",
  },
  config_error: {
    title: "Configuration error",
    description:
      "Waafi Pay is not configured correctly. Contact your administrator before trying again.",
    icon: Settings2,
    className: "text-red-800 bg-red-50 border-red-200",
  },
  failed: {
    title: "Payment failed",
    description:
      "The payment could not be completed. Check the mobile number and Waafi Pay settings, then try again.",
    icon: XCircle,
    className: "text-red-800 bg-red-50 border-red-200",
  },
};

export function WaafiPayPayDialog({
  open,
  onOpenChange,
  invoiceId,
  invoiceNumber,
  balance,
  amount,
  defaultPhone,
  phone: controlledPhone,
  onPhoneChange,
  confirmOnly = false,
  mode,
  onSuccess,
}: Props) {
  const queryClient = useQueryClient();
  const collectAmount = amount ?? balance;
  const isControlled = controlledPhone !== undefined;
  const [internalPhone, setInternalPhone] = useState(defaultPhone ?? "");
  const phone = isControlled ? controlledPhone : internalPhone;
  const [step, setStep] = useState<"input" | "confirm">("input");
  const [result, setResult] = useState<WaafiPayResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inProgressBlocked, setInProgressBlocked] =
    useState<WaafiPaymentInProgressData | null>(null);

  const updatePhone = (value: string) => {
    if (onPhoneChange) onPhoneChange(value);
    else setInternalPhone(value);
  };

  const resetFlow = () => {
    setResult(null);
    setError(null);
    setInProgressBlocked(null);
    if (!isControlled) setInternalPhone(defaultPhone ?? "");
    const initialPhone = isControlled ? controlledPhone : (defaultPhone ?? "");
    setStep(confirmOnly && initialPhone.trim() ? "confirm" : "input");
  };

  useEffect(() => {
    if (open) resetFlow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultPhone, confirmOnly]);

  const payMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<WaafiPayResult>(
        `${apiBase(mode, invoiceId)}/pay-waafi`,
        {
          method: "POST",
          body: JSON.stringify({ phone: phone.trim(), amount: collectAmount }),
        },
      );
      return parsePayResponse(res);
    },
    onSuccess: (data) => {
      setInProgressBlocked(null);
      setResult(data);
      if (isWaafiPaymentSuccessful(data)) {
        void queryClient.invalidateQueries();
        onSuccess?.(data);
      }
    },
    onError: (e) => {
      const err = e as Error & {
        code?: string;
        inProgress?: WaafiPaymentInProgressData;
      };
      if (err.code === "PAYMENT_IN_PROGRESS" && err.inProgress?.referenceId) {
        setInProgressBlocked(err.inProgress);
        setError(null);
        return;
      }
      setInProgressBlocked(null);
      setError(e instanceof Error ? e.message : "Payment failed");
      if (confirmOnly) setStep("confirm");
      else setStep("input");
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async (referenceId: string) => {
      const res = await apiFetch<{ referenceId: string; status: string }>(
        `${apiBase(mode, invoiceId)}/waafi-cancel/${referenceId}`,
        { method: "POST" },
      );
      if (!res.success) {
        throw new Error(
          waafiCheckingMessage(res.code) ||
            formatApiError(res.error) ||
            "Could not cancel payment",
        );
      }
      return res.data;
    },
    onSuccess: () => {
      setInProgressBlocked(null);
      payMutation.mutate();
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "Could not cancel payment");
    },
  });

  const resumePending = () => {
    if (!inProgressBlocked?.referenceId) return;
    setResult({
      referenceId: inProgressBlocked.referenceId,
      transactionId: inProgressBlocked.transactionId ?? "",
      status:
        (inProgressBlocked.status as WaafiPayResult["status"]) ?? "PROCESSING",
      responseCode: "",
      responseMsg: "",
    });
    setInProgressBlocked(null);
    setError(null);
  };

  const shouldPoll =
    !!result &&
    !inProgressBlocked &&
    (result.status === "PENDING" || result.status === "PROCESSING") &&
    !isWaafiPaymentSuccessful(result) &&
    !resolveWaafiOutcome({
      status: result.status,
      responseCode: result.responseCode,
      responseMsg: result.responseMsg,
      errorCode:
        typeof result.rawResponse?.errorCode === "string"
          ? result.rawResponse.errorCode
          : undefined,
    });

  const statusQuery = useQuery({
    queryKey: ["waafi-status", mode, invoiceId, result?.referenceId],
    enabled: shouldPoll && !!result?.referenceId,
    queryFn: async () => {
      const res = await apiFetch<{
        status: WaafiPayResult["status"];
        responseCode?: string;
        responseMsg?: string;
        financialPaymentId?: string;
        rawResponse?: Record<string, unknown> | null;
        outcomeUnknownAt?: string | null;
      }>(`${apiBase(mode, invoiceId)}/waafi-status/${result!.referenceId}`);
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Status check failed");
      }
      return res.data;
    },
    refetchInterval: (query) => {
      const data = query.state.data;
      const status = data?.status;
      const code = data?.responseCode;
      if (
        isWaafiPaymentSuccessful({
          status,
          responseCode: code,
          rawResponse: data?.rawResponse,
        }) ||
        status === "COMPLETED" ||
        status === "FAILED" ||
        status === "CANCELLED" ||
        resolveWaafiOutcome({
          status: status ?? "",
          responseCode: code,
          responseMsg: data?.responseMsg,
          errorCode:
            typeof data?.rawResponse?.errorCode === "string"
              ? data.rawResponse.errorCode
              : undefined,
        })
      ) {
        return false;
      }
      return 3000;
    },
  });

  useEffect(() => {
    if (!statusQuery.data || !result) return;
    const nextStatus = statusQuery.data.status;
    const nextCode = statusQuery.data.responseCode ?? result.responseCode;
    const nextMsg =
      statusQuery.data.responseMsg ??
      result.userMessage ??
      getWaafiFriendlyMessage(nextCode, result.responseMsg);
    const nextRawResponse =
      statusQuery.data.rawResponse ?? result.rawResponse ?? null;
    const paymentSucceeded = isWaafiPaymentSuccessful({
      status: nextStatus,
      responseCode: nextCode,
      rawResponse: nextRawResponse,
    });
    const resolvedStatus = paymentSucceeded ? "COMPLETED" : nextStatus;

    if (
      resolvedStatus !== result.status ||
      nextCode !== result.responseCode ||
      nextMsg !== result.responseMsg ||
      nextRawResponse !== result.rawResponse ||
      !!statusQuery.data.outcomeUnknownAt !== !!result.outcomeUnknownAt
    ) {
      const updated: WaafiPayResult = {
        ...result,
        status: resolvedStatus,
        responseCode: nextCode,
        responseMsg: nextMsg,
        rawResponse: nextRawResponse,
        financialPaymentId:
          statusQuery.data.financialPaymentId ?? result.financialPaymentId,
        outcomeUnknownAt: statusQuery.data.outcomeUnknownAt ?? null,
        outcomeUnknown: !!statusQuery.data.outcomeUnknownAt,
      };
      setResult(updated);
      if (paymentSucceeded) {
        void queryClient.invalidateQueries();
        onSuccess?.(updated);
      }
    }
  }, [statusQuery.data, result, queryClient, onSuccess]);

  const outcome = resolveOutcome(
    result,
    payMutation.isPending,
    step,
    inProgressBlocked,
  );
  const isBusy =
    payMutation.isPending ||
    cancelMutation.isPending ||
    (shouldPoll && !isWaafiTerminalStatus(result?.status ?? ""));
  const isTerminal =
    outcome === "success" ||
    outcome === "declined" ||
    outcome === "cancelled" ||
    outcome === "timeout" ||
    outcome === "wrong_pin" ||
    outcome === "insufficient_balance" ||
    outcome === "invalid_account" ||
    outcome === "config_error" ||
    outcome === "failed";
  const canRetry = isTerminal && outcome !== "success";
  const outcomeMeta =
    outcome !== "input" &&
    outcome !== "confirm" &&
    outcome !== "initiating" &&
    outcome !== "in_progress_blocked"
      ? OUTCOME_UI[outcome]
      : null;
  const OutcomeIcon = outcomeMeta?.icon ?? Smartphone;

  const isTenant = mode === "tenant";

  const tenantOutcomeDescription =
    outcomeMeta && isTenant
      ? ({
          pending:
            "Check your phone and approve the payment in your EVC Plus or ZAAD wallet app.",
          processing:
            "Your payment is being processed. This usually takes a few moments after you approve.",
          success:
            "Your payment was approved. Your invoice balance has been updated automatically.",
          declined: "You declined the payment request on your phone.",
          cancelled: "You cancelled the payment request on your phone.",
          timeout:
            "You did not approve the payment within 5 minutes. Keep your phone nearby and try again.",
          wrong_pin:
            "The PIN you entered was incorrect. Try again with the correct mobile wallet PIN.",
          insufficient_balance:
            "Your wallet does not have enough funds. Top up your account or pay a smaller amount.",
          invalid_account:
            "No payment route was found for this number. Check that you entered the correct mobile wallet number.",
          config_error:
            "Online payments are not set up correctly. Contact your property manager for help.",
          failed:
            "The payment could not be completed. Check your mobile number and try again.",
        }[outcome as keyof typeof OUTCOME_UI] ?? outcomeMeta.description)
      : outcomeMeta?.description;

  const handleOpenChange = (next: boolean) => {
    if (!next && isBusy) return;
    onOpenChange(next);
  };

  const handleSendToConfirm = () => {
    setError(null);
    if (!phone.trim()) {
      setError("Enter a mobile wallet number to continue.");
      return;
    }
    setStep("confirm");
  };

  const handleConfirmSend = () => {
    setError(null);
    payMutation.mutate();
  };

  const handleCancelConfirm = () => {
    if (confirmOnly) onOpenChange(false);
    else setStep("input");
  };

  // Being checked with WaafiPay: never offer another attempt; an administrator can settle it.
  const checking =
    !!inProgressBlocked?.checking ||
    // Round 4: the API's own flag, never the words of the message.
    (!!result && (!!result.outcomeUnknown || !!result.outcomeUnknownAt));
  const checkingReference = inProgressBlocked?.referenceId ?? result?.referenceId;
  const displayMessage =
    result?.userMessage ||
    result?.responseMsg ||
    (result?.responseCode
      ? getWaafiFriendlyMessage(result.responseCode, result.responseMsg)
      : null);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn("sm:max-w-md", isBusy && "[&>button]:hidden")}
        onInteractOutside={(e) => {
          if (isBusy) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (isBusy) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-teal-600" />
            {confirmOnly
              ? "Collect via Waafi Pay"
              : outcome === "confirm"
                ? "Confirm payment request"
                : "Pay with Waafi Pay"}
          </DialogTitle>
          <DialogDescription>
            Invoice {invoiceNumber} · {collectAmount === balance ? "Balance" : "Amount"}{" "}
            {formatMoney(collectAmount)}
          </DialogDescription>
        </DialogHeader>

        {outcome === "input" && (
          <div className="space-y-4 py-2">
            <div className="rounded-lg border border-teal-100 bg-teal-50/50 p-3 text-sm text-teal-900">
              {isTenant
                ? "Enter your mobile wallet number (EVC Plus / ZAAD). You will receive a prompt on your phone to approve the payment."
                : "Enter the tenant's mobile wallet number (EVC Plus / ZAAD). They will receive a prompt on their phone to approve the payment."}
            </div>

            <div className="space-y-2">
              <Label htmlFor="waafi-phone">
                {isTenant ? "Your mobile number" : "Mobile number"}
              </Label>
              <Input
                id="waafi-phone"
                type="tel"
                inputMode="tel"
                placeholder="61XXXXXXX or 25261XXXXXXX"
                value={phone}
                onChange={(e) => updatePhone(e.target.value)}
                autoComplete="tel"
              />
              <p className="text-xs text-slate-500">
                Somalia format: 61XXXXXXX (252 prefix added automatically)
              </p>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">Could not continue</p>
                  <p className="mt-0.5 opacity-90">{error}</p>
                </div>
              </div>
            )}
          </div>
        )}

        {outcome === "confirm" && (
          <div className="space-y-4 py-2">
            <div className="rounded-xl border-2 border-teal-200 bg-teal-50/60 p-4 text-center">
              <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                Mobile number
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums tracking-wide text-slate-900">
                {phone.trim()}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-slate-600">Amount to collect</span>
                <span className="text-lg font-bold tabular-nums text-slate-900">
                  {formatMoney(collectAmount)}
                </span>
              </div>
              {collectAmount < balance && (
                <div className="mt-2 flex items-center justify-between gap-4 border-t border-slate-200 pt-2">
                  <span className="text-sm text-slate-600">Balance due</span>
                  <span className="text-sm font-medium tabular-nums text-slate-700">
                    {formatMoney(balance)}
                  </span>
                </div>
              )}
              <div className="mt-2 flex items-center justify-between gap-4 border-t border-slate-200 pt-2">
                <span className="text-sm text-slate-600">Invoice</span>
                <span className="text-sm font-medium text-slate-900">
                  {invoiceNumber}
                </span>
              </div>
            </div>

            {collectAmount < balance && (
              <p className="text-xs text-teal-700">
                Partial payment — {formatMoney(balance - collectAmount)} will
                remain on the invoice after approval.
              </p>
            )}

            <p className="text-sm leading-relaxed text-slate-600">
              {isTenant
                ? "Are you sure this is your correct mobile number? You will receive a payment request on your phone and must approve it to complete the payment."
                : "Are you sure this is the correct number? The customer will receive a payment request on their mobile wallet and must approve it to complete the payment."}
            </p>

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">Could not send request</p>
                  <p className="mt-0.5 opacity-90">{error}</p>
                </div>
              </div>
            )}
          </div>
        )}

        {outcome === "in_progress_blocked" && inProgressBlocked && (
          <div className="space-y-4 py-2">
            <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900">
              <Clock className="mt-0.5 h-6 w-6 shrink-0" />
              <div>
                <p className="font-semibold">
                  {checking
                    ? "We are checking this payment with WaafiPay"
                    : "Previous payment still pending"}
                </p>
                <p className="mt-1 text-sm opacity-90">
                  {checking
                    ? WAAFI_CHECKING_MESSAGE
                    : "A payment request is already waiting for customer approval. You can keep waiting for that attempt, or cancel it and send a new request."}
                </p>
                {inProgressBlocked.phone && (
                  <p className="mt-2 text-xs opacity-75">
                    Pending number: {inProgressBlocked.phone}
                  </p>
                )}
                <p className="mt-2 font-mono text-xs opacity-75">
                  {inProgressBlocked.referenceId}
                </p>
              </div>
            </div>
            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>{error}</p>
              </div>
            )}
          </div>
        )}

        {checking && !isTenant && checkingReference && (
          <WaafiSettleForm
            invoiceId={invoiceId}
            referenceId={checkingReference}
            of="payment"
            onSettled={() => onOpenChange(false)}
          />
        )}

        {outcome === "initiating" && (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <Loader2 className="h-10 w-10 animate-spin text-teal-600" />
            <div>
              <p className="font-semibold text-slate-900">
                Sending payment request…
              </p>
              <p className="mt-1 text-sm text-slate-600">
                {isTenant
                  ? "Connecting to Waafi Pay. Check your phone for the approval prompt."
                  : "Connecting to Waafi Pay and notifying the customer's mobile wallet."}
              </p>
            </div>
          </div>
        )}

        {outcomeMeta && (
          <div className="space-y-4 py-2">
            <div
              className={cn(
                "flex items-start gap-3 rounded-lg border p-4",
                outcomeMeta.className,
              )}
            >
              <OutcomeIcon
                className={cn(
                  "mt-0.5 h-6 w-6 shrink-0",
                  outcomeMeta.spin && "animate-spin",
                )}
              />
              <div className="min-w-0">
                <p className="font-semibold">{outcomeMeta.title}</p>
                <p className="mt-1 text-sm opacity-90">
                  {displayMessage &&
                  outcome !== "failed" &&
                  outcome !== "invalid_account" &&
                  outcome !== "insufficient_balance" &&
                  outcome !== "wrong_pin"
                    ? displayMessage
                    : tenantOutcomeDescription ?? outcomeMeta.description}
                </p>
                {displayMessage &&
                  (outcome === "failed" ||
                    outcome === "invalid_account" ||
                    outcome === "insufficient_balance" ||
                    outcome === "wrong_pin") &&
                  displayMessage !== (tenantOutcomeDescription ?? outcomeMeta.description) && (
                    <p className="mt-2 text-xs opacity-75">{displayMessage}</p>
                  )}
                {checking && displayMessage !== WAAFI_CHECKING_MESSAGE && (
                  <p className="mt-2 text-sm font-medium">{WAAFI_CHECKING_MESSAGE}</p>
                )}
                {shouldPoll && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs opacity-75">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Checking status every few seconds…
                  </p>
                )}
              </div>
            </div>

            {outcome === "success" && result && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500">Amount paid</span>
                  <span className="font-semibold tabular-nums text-slate-900">
                    {formatMoney(collectAmount)}
                  </span>
                </div>
                <div className="mt-2 flex justify-between gap-4">
                  <span className="text-slate-500">Reference</span>
                  <span className="font-mono text-xs text-slate-700">
                    {result.referenceId}
                  </span>
                </div>
              </div>
            )}

            {result && !shouldPoll && outcome !== "success" && (
              <p className="text-xs text-slate-500">
                Reference:{" "}
                <span className="font-mono">{result.referenceId}</span>
              </p>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          {outcome === "input" && (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                className="bg-teal-600 hover:bg-teal-700"
                disabled={!phone.trim()}
                onClick={handleSendToConfirm}
              >
                Send to Customer
              </Button>
            </>
          )}

          {outcome === "confirm" && (
            <>
              <Button variant="outline" onClick={handleCancelConfirm}>
                {confirmOnly ? "Cancel" : "Edit number"}
              </Button>
              <Button
                className="bg-teal-600 hover:bg-teal-700"
                disabled={!phone.trim() || payMutation.isPending}
                onClick={handleConfirmSend}
              >
                Confirm & Send
              </Button>
            </>
          )}

          {outcome === "in_progress_blocked" && inProgressBlocked && (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              {/* Round 3: only once WaafiPay has answered the attempt can it be cancelled. */}
              {!checking && inProgressBlocked.cancellable !== false && (
                <Button
                  variant="outline"
                  disabled={cancelMutation.isPending || payMutation.isPending}
                  onClick={() =>
                    cancelMutation.mutate(inProgressBlocked.referenceId)
                  }
                >
                  {cancelMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  Cancel & try again
                </Button>
              )}
              <Button
                className="bg-teal-600 hover:bg-teal-700"
                disabled={cancelMutation.isPending || payMutation.isPending}
                onClick={resumePending}
              >
                Wait for approval
              </Button>
            </>
          )}

          {outcome === "initiating" && (
            <Button variant="outline" disabled>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Sending payment request…
            </Button>
          )}

          {shouldPoll && (
            <Button variant="outline" disabled>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {outcome === "pending"
                ? "Waiting for approval…"
                : "Processing payment…"}
            </Button>
          )}

          {outcome === "success" && (
            <Button
              className="bg-teal-600 hover:bg-teal-700"
              onClick={() => onOpenChange(false)}
            >
              Done
            </Button>
          )}

          {canRetry && (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              <Button
                className="bg-teal-600 hover:bg-teal-700"
                onClick={resetFlow}
              >
                <RefreshCw className="mr-2 h-4 w-4" />
                Try again
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
