"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, Loader2, Wallet } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  OWNER_INVOICE_API,
  ownerInvoiceKeys,
  ownerInvoiceMoney,
  type OwnerInvoiceDetail,
  type OwnerInvoicePayment,
  type OwnerInvoicePaymentSource,
} from "@/lib/owner-invoices";
import {
  ACTIVE_CASH_AND_BANK_QUERY_KEY,
  CashAndBankAccountSelect,
} from "../../_components/CashAndBankAccountSelect";
import { DateInput } from "@/components/ui/date-input";

type MethodRow = { id: string; name: string; isActive?: boolean };

function todayInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Record an Owner Invoice Payment: partial allowed; "From owner balance"
 * (capped at the Owner Ledger balance, writes a ledger debit) or a payment
 * method + Cash & Bank Account (Owner Ledger untouched).
 */
export function RecordOwnerPaymentDialog({
  open,
  onOpenChange,
  invoice,
  onRecorded,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  invoice: OwnerInvoiceDetail;
  onRecorded?: (payment: OwnerInvoicePayment) => void;
}) {
  const queryClient = useQueryClient();
  const [source, setSource] = useState<OwnerInvoicePaymentSource>("ACCOUNT");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [methodId, setMethodId] = useState("");
  const [reference, setReference] = useState("");
  const [paidAt, setPaidAt] = useState(todayInput());
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    setSource("ACCOUNT");
    setAmount(String(invoice.balance));
    setReference("");
    setNotes("");
    setPaidAt(todayInput());
  }, [open, invoice.balance]);

  const { data: methods = [] } = useQuery({
    queryKey: ["financial-payment-methods"],
    enabled: open,
    queryFn: async () => {
      const res = await apiFetch<MethodRow[]>("/api/v1/admin/financial/payment-methods");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
  });
  const activeMethods = methods.filter((m) => m.isActive !== false);

  // Opened only for a whole invoice (ownerInvoiceCan), so its balance is there. The owner's balance may not be given to
  // a manager: he may still pay from it, up to what is owed, and the server refuses more than it holds.
  const maxFromBalance = invoice.maxFromBalance;
  const available = invoice.ownerBalance == null ? null : Math.max(0, invoice.ownerBalance);
  const owed = invoice.balance ?? 0;
  const cap = source === "OWNER_BALANCE" ? (maxFromBalance ?? owed) : owed;
  const value = Number(amount);
  const amountError =
    !(value > 0)
      ? "Enter an amount"
      : value > cap + 0.001
        ? source === "OWNER_BALANCE" && maxFromBalance != null
          ? `At most ${formatMoney(cap)} can be taken from the owner's balance`
          : `At most ${formatMoney(cap)} is still owed`
        : null;
  const missing =
    source === "ACCOUNT" && (!accountId || !methodId) ? "Choose a payment method and account" : null;

  const pickSource = (next: OwnerInvoicePaymentSource) => {
    setSource(next);
    if (next === "OWNER_BALANCE") {
      setAmount(maxFromBalance == null ? "" : String(maxFromBalance));
    } else {
      setAmount(String(invoice.balance));
    }
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<OwnerInvoicePayment>(OWNER_INVOICE_API.recordPayment(invoice.id), {
        method: "POST",
        body: JSON.stringify({
          amount: value,
          source,
          accountId: source === "ACCOUNT" ? accountId : undefined,
          paymentMethodId: source === "ACCOUNT" ? methodId : undefined,
          reference: reference.trim() || undefined,
          notes: notes.trim() || undefined,
          paidAt: paidAt ? new Date(`${paidAt}T12:00:00`).toISOString() : undefined,
        }),
      });
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Could not record payment");
      return res.data;
    },
    onSuccess: (p) => {
      adminToast({
        title: `Payment ${p.receiptNumber} recorded`,
        description: `Outstanding now ${formatMoney(p.invoiceBalanceAfter)}`,
      });
      queryClient.invalidateQueries({ queryKey: ownerInvoiceKeys.all });
      queryClient.invalidateQueries({ queryKey: ["owner-ledger", invoice.owner.id] });
      queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      queryClient.invalidateQueries({ queryKey: ACTIVE_CASH_AND_BANK_QUERY_KEY });
      onOpenChange(false);
      onRecorded?.(p);
    },
    onError: (e: Error) =>
      adminToast({ title: "Payment not recorded", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record payment · {invoice.invoiceNumber}</DialogTitle>
          <DialogDescription>
            {invoice.owner.name} owes {formatMoney(invoice.balance)}. Partial payments are allowed.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                {
                  value: "ACCOUNT",
                  icon: Landmark,
                  title: "Cash / bank",
                  sub: "Into a Cash & Bank Account",
                },
                {
                  value: "OWNER_BALANCE",
                  icon: Wallet,
                  title: "From owner balance",
                  sub: `Available: ${ownerInvoiceMoney(available)}`,
                },
              ] as const
            ).map((o) => (
              <button
                key={o.value}
                type="button"
                onClick={() => pickSource(o.value)}
                disabled={o.value === "OWNER_BALANCE" && maxFromBalance != null && maxFromBalance <= 0}
                className={cn(
                  "flex items-start gap-2.5 rounded-lg border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50",
                  source === o.value
                    ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                    : "border-slate-200 hover:bg-slate-50",
                )}
              >
                <o.icon className="mt-0.5 h-4 w-4 text-slate-600" />
                <span>
                  <span className="block text-sm font-medium text-slate-900">{o.title}</span>
                  <span className="block text-xs text-slate-500">{o.sub}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Amount</Label>
              <Input
                type="number"
                inputMode="decimal"
                min={0.01}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="border-slate-200"
              />
              <p className={cn("text-xs", amountError && amount ? "text-red-600" : "text-slate-500")}>
                {amountError && amount
                  ? amountError
                  : source === "OWNER_BALANCE" && maxFromBalance == null
                    ? `Up to the ${formatMoney(cap)} owed, if the owner's balance is enough`
                    : `Max ${formatMoney(cap)}`}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label>Date</Label>
              <DateInput value={paidAt} onChange={(e) => setPaidAt(e.target.value)} className="border-slate-200" />
            </div>
          </div>

          {source === "ACCOUNT" ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Payment method</Label>
                <Select value={methodId} onValueChange={setMethodId}>
                  <SelectTrigger className="border-slate-200">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeMethods.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Cash & Bank Account</Label>
                <CashAndBankAccountSelect value={accountId} onValueChange={setAccountId} />
              </div>
            </div>
          ) : (
            <p className="rounded-lg border border-violet-100 bg-violet-50 px-3 py-2 text-xs text-violet-900">
              Takes the amount from {invoice.owner.name}&apos;s owner ledger (balance{" "}
              {ownerInvoiceMoney(invoice.ownerBalance)}). No money moves into a Cash & Bank Account.
            </p>
          )}

          <div className="space-y-1.5">
            <Label>Reference (optional)</Label>
            <Input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Transaction ID, cheque no…"
              className="border-slate-200"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Note (optional)</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="border-slate-200" />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            type="button"
            className="bg-slate-900 text-white hover:bg-slate-800"
            disabled={Boolean(amountError || missing) || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Record {value > 0 ? formatMoney(value) : "payment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Cancel an Owner Invoice or an Owner Invoice Payment — a reason is required. */
export { CancelWithReasonDialog } from "@/components/cancel-with-reason-dialog";
