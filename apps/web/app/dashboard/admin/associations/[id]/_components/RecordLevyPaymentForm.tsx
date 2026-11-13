"use client";

// Follows: app/dashboard/admin/financial/payments/_components/RecordPaymentForm.tsx (catalogue row 11)
// Record a levy payment: a section card in FinancialFormShell, "Are you sure?" confirm, toast, then the receipt.
// The owner comes from the association's owners (no persons endpoint, R9-2); the money lands in the association's
// own Cash & Bank Account (the API refuses any other, and returns no name for it), so that account is stated, not chosen. Nothing is allocated
// here: the API applies the payment oldest-due-first.

import { useState } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CreditCard, Loader2 } from "lucide-react";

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
import { Textarea } from "@/components/ui/textarea";
import { DateInput } from "@/components/ui/date-input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { apiFetch } from "@/lib/api-client";
import { todayLocal, dayToApiInstant } from "@/lib/local-day";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { FinancialFormShell } from "@/app/dashboard/admin/financial/_components/FinancialFormShell";
import { PaymentMethodSelect } from "@/app/dashboard/admin/financial/_components/PaymentMethodSelect";
import { levyHref, levyPaths, useAssociation, useOwnerOptions } from "./levy-api";
import { levyKeys, moneyMinor, toCents } from "./levy-types";

export function RecordLevyPaymentForm({ associationId }: { associationId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const association = useAssociation(associationId);
  const owners = useOwnerOptions(association.data);

  const [personId, setPersonId] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [paidAt, setPaidAt] = useState(todayLocal());
  const [notes, setNotes] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  const ownerName = owners.find((o) => o.personId === personId)?.name;
  const cents = toCents(amount);

  const recordMutation = useMutation({
    mutationFn: async () => {
      if (!personId) throw new Error("Owner is required");
      if (!cents) throw new Error("Valid amount is required");
      const res = await apiFetch<{ id: string }>(levyPaths.payments(associationId), {
        method: "POST",
        body: JSON.stringify({
          personId,
          amountMinor: cents,
          paidAt: dayToApiInstant(paidAt),
          paymentMethodId: paymentMethodId || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data as { id: string };
    },
    onSuccess: async (data) => {
      setConfirmOpen(false);
      adminToast({ title: "Payment recorded successfully" });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: levyKeys.payments(associationId) }),
        queryClient.invalidateQueries({ queryKey: ["levy-arrears", associationId] }),
        queryClient.invalidateQueries({ queryKey: levyKeys.levies(associationId) }),
      ]);
      router.push(data?.id ? levyHref.payment(associationId, data.id) : levyHref.payments(associationId));
    },
    onError: (e) => {
      setConfirmOpen(false);
      adminToast({ title: "Error", description: e instanceof Error ? e.message : "Failed", variant: "destructive" });
    },
  });

  return (
    <FinancialFormShell
      backHref={levyHref.payments(associationId)}
      backLabel="Back to payments"
      title="Record Payment"
      subtitle={association.data ? `Levy payment for ${association.data.name}` : "Levy payment"}
    >
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-linear-to-r from-emerald-50 to-teal-50 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100">
              <CreditCard className="h-4 w-4 text-emerald-600" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Record Levy Payment</h2>
              <p className="text-xs text-slate-500">Owner, amount, method and date. It is applied to the oldest levy due first.</p>
            </div>
          </div>
        </div>
        <div className="p-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5 md:col-span-2">
              <Label className="text-sm font-medium text-slate-700">
                Owner <span className="text-red-500">*</span>
              </Label>
              <SearchableSelect
                value={personId}
                onValueChange={setPersonId}
                placeholder={association.isLoading ? "Loading owners…" : "Select owner"}
                searchPlaceholder="Search owners…"
                emptyText="No owners found."
                options={owners.map((o) => ({ value: o.personId, label: o.name }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Payment amount <span className="text-red-500">*</span>
              </Label>
              <div className="relative">
                <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="pl-9"
                  placeholder="0.00"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">Payment method</Label>
              <PaymentMethodSelect value={paymentMethodId} onValueChange={setPaymentMethodId} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">Receive into (Cash &amp; Bank)</Label>
              <Input value="The association's own Cash & Bank Account" readOnly className="bg-slate-50" />
              {association.data && !association.data.moneyAccountId ? (
                <p className="text-xs text-amber-700">
                  This association has no Cash &amp; Bank Account yet, so a payment cannot be recorded. Set one on the{" "}
                  <Link href={levyHref.association(associationId)} className="font-medium underline">
                    association&apos;s page
                  </Link>
                  : Edit, then Cash &amp; Bank Account.
                </p>
              ) : (
                <p className="text-xs text-slate-500">A levy payment always goes into the association&apos;s own account.</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Payment date <span className="text-red-500">*</span>
              </Label>
              <DateInput value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label className="text-sm font-medium text-slate-700">Notes</Label>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional payment notes..." />
            </div>
          </div>
          <div className="mt-6 flex items-center justify-between gap-4 border-t border-slate-100 pt-6">
            <Button variant="outline" asChild>
              <Link href={levyHref.payments(associationId)}>Cancel</Link>
            </Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700 shadow-sm"
              disabled={!personId || !cents || !paidAt || recordMutation.isPending}
              onClick={() => setConfirmOpen(true)}
            >
              {recordMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              Record Payment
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
                <p>Are you sure you want to record this payment?</p>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-500">Owner</span>
                    <span className="font-medium text-slate-900">{ownerName ?? "—"}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-4 border-t border-slate-200 pt-2">
                    <span className="text-slate-500">Amount</span>
                    <span className="font-semibold tabular-nums text-slate-900">{moneyMinor(cents)}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-4 border-t border-slate-200 pt-2">
                    <span className="text-slate-500">Cash &amp; Bank</span>
                    <span className="font-medium text-slate-900">The association&apos;s own account</span>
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
              onClick={(event) => {
                event.preventDefault();
                recordMutation.mutate();
              }}
            >
              {recordMutation.isPending ? "Recording…" : "Yes, record payment"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FinancialFormShell>
  );
}
