"use client";

// Follows: app/dashboard/admin/financial/payments/_components/RecordPaymentForm.tsx (catalogue row 24): money into a Cash & Bank
// Account, a payment method, a dated section card (DateInput as RecordPaymentForm "Payment date", sent as `occurredAt`) in FinancialFormShell, "Are you sure?" confirm, toast. Save is POST.
// Reserving takes the deposit and moves the deal from Offer to Reservation; the API holds it for the buyer, never as income.

import { useState } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Wallet } from "lucide-react";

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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/date-input";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { todayLocal } from "@/lib/local-day";
import { FinancialFormShell } from "@/app/dashboard/admin/financial/_components/FinancialFormShell";
import { CashAndBankAccountSelect } from "@/app/dashboard/admin/financial/_components/CashAndBankAccountSelect";
import { PaymentMethodSelect } from "@/app/dashboard/admin/financial/_components/PaymentMethodSelect";
import { dealPaths, unitLabel, useDeal, useUnitLabels } from "./deal-api";
import { dealHref, dealKeys, dealOccurredAt, moneyMinor, toCents } from "./deal-types";

export function ReserveDepositForm({ dealId }: { dealId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const deal = useDeal(dealId);
  const units = useUnitLabels(deal.data ? [deal.data.unitId] : []);

  const [deposit, setDeposit] = useState("");
  const [agreed, setAgreed] = useState("");
  const [accountId, setAccountId] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [receivedOn, setReceivedOn] = useState(todayLocal());
  const [confirmOpen, setConfirmOpen] = useState(false);

  const depositCents = toCents(deposit);
  const agreedCents = toCents(agreed);

  const reserveMutation = useMutation({
    mutationFn: async () => {
      if (!depositCents) throw new Error("Valid deposit is required");
      if (!accountId) throw new Error("Cash & Bank Account is required");
      if (!receivedOn) throw new Error("Deposit date is required");
      const res = await apiFetch(dealPaths.reserve(dealId), {
        method: "POST",
        body: JSON.stringify({
          depositMinor: depositCents,
          moneyAccountId: accountId,
          paymentMethodId: paymentMethodId || undefined,
          agreedPriceMinor: agreedCents || undefined,
          occurredAt: dealOccurredAt(receivedOn),
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async () => {
      setConfirmOpen(false);
      adminToast({ title: "Deposit received", description: "The deal is now a reservation." });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: dealKeys.list }),
        queryClient.invalidateQueries({ queryKey: dealKeys.one(dealId) }),
        queryClient.invalidateQueries({ queryKey: ["cash-and-bank-accounts"] }),
      ]);
      router.push(dealHref.detail(dealId));
    },
    onError: (e) => {
      setConfirmOpen(false);
      adminToast({ title: "Reserve failed", description: e instanceof Error ? e.message : "Failed", variant: "destructive" });
    },
  });

  const d = deal.data;
  return (
    <FinancialFormShell
      backHref={dealHref.detail(dealId)}
      backLabel="Back to deal"
      title="Take Deposit"
      subtitle={d ? `Reservation deposit for ${unitLabel(units.data?.[d.unitId]) || "the unit"}` : "Reservation deposit"}
    >
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-linear-to-r from-violet-50 to-purple-50 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-100">
              <Wallet className="h-4 w-4 text-violet-600" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Reservation Deposit</h2>
              <p className="text-xs text-slate-500">Held for the buyer. It is applied to the price, refunded, or forfeited to the seller.</p>
            </div>
          </div>
        </div>
        <div className="p-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Deposit amount <span className="text-red-500">*</span>
              </Label>
              <div className="relative">
                <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={deposit}
                  onChange={(e) => setDeposit(e.target.value)}
                  className="pl-9"
                  placeholder="0.00"
                />
              </div>
              <p className="text-xs text-slate-500">It cannot be more than the agreed price.</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">Agreed price</Label>
              <div className="relative">
                <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={agreed}
                  onChange={(e) => setAgreed(e.target.value)}
                  className="pl-9"
                  placeholder={d ? (d.offerPriceMinor / 100).toFixed(2) : "0.00"}
                />
              </div>
              <p className="text-xs text-slate-500">{d ? `Leave empty to agree the offer of ${moneyMinor(d.offerPriceMinor)}.` : ""}</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Receive into (Cash &amp; Bank) <span className="text-red-500">*</span>
              </Label>
              <CashAndBankAccountSelect value={accountId} onValueChange={setAccountId} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">Payment method</Label>
              <PaymentMethodSelect value={paymentMethodId} onValueChange={setPaymentMethodId} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Deposit date <span className="text-red-500">*</span>
              </Label>
              <DateInput value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} max={todayLocal()} />
              <p className="text-xs text-slate-500">The day the deposit was received. Not before the offer, not in the future.</p>
            </div>
          </div>
          <div className="mt-6 flex items-center justify-between gap-4 border-t border-slate-100 pt-6">
            <Button variant="outline" asChild>
              <Link href={dealHref.detail(dealId)}>Cancel</Link>
            </Button>
            <Button
              className="bg-emerald-600 shadow-sm hover:bg-emerald-700"
              disabled={!depositCents || !accountId || !receivedOn || reserveMutation.isPending}
              onClick={() => setConfirmOpen(true)}
            >
              {reserveMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              Take deposit
            </Button>
          </div>
        </div>
      </section>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-slate-600">
                <p>Are you sure you want to take this deposit and reserve the unit for the buyer?</p>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-500">Deposit</span>
                    <span className="font-semibold tabular-nums text-slate-900">{moneyMinor(depositCents)}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-4 border-t border-slate-200 pt-2">
                    <span className="text-slate-500">Deposit date</span>
                    <span className="font-medium text-slate-900">{receivedOn}</span>
                  </div>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-emerald-600 hover:bg-emerald-700"
              disabled={reserveMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                reserveMutation.mutate();
              }}
            >
              {reserveMutation.isPending ? "Recording…" : "Yes, take deposit"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FinancialFormShell>
  );
}
