"use client";

/**
 * RECORDING A PAYMENT, WITH THE THINGS A RECEIPT NEEDS ON IT.
 *
 * The owner, 17 November 2026, 01:20:
 *
 *   "'Record payment' that records nothing goes into the money lane, high. Worse than the dead Delete
 *    button: that one refused honestly. This one tells a service provider that money was received and
 *    writes a status and a timestamp — no amount, no method, no account, no entry. **A system that says
 *    money arrived when nothing was recorded is lying to the person who trusts it most.**"
 *
 * What stood here was an `AlertDialog` with no fields: a title, a sentence and a "Mark paid" button
 * that posted an empty body. The API now records an amount, a method and a reference, so the screen has
 * to ask for them — and if it did not, the button would answer 400 on every click and the dead button
 * would simply have moved from the record to the screen.
 *
 * TWO REFUSALS ARE SHOWN BEFORE THE REQUEST IS SENT, because the API refuses both and a provider should
 * not have to click to find out:
 *
 *   more than the bill asks, and
 *   less than the bill asks — a part payment cannot be recorded yet. The bill carries one amount and no
 *   history, so marking it paid for part would say the whole lot had arrived. That is the seventeen-hour
 *   `UtilityBillPayment` model, to be built when a provider asks for it.
 *
 * The amount is prefilled with the bill's total, which is what it almost always is, and the field stays
 * editable so that a provider who types a different number is told why it cannot be recorded instead of
 * being quietly prevented from typing it.
 */

import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Banknote, Building2, Loader2, Smartphone } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatMoney } from "../types";

/** The three the API accepts, in the owner's own words: "gacan, bangi ama mobile". */
const METHODS = [
  { value: "CASH", label: "Cash", icon: Banknote },
  { value: "BANK", label: "Bank", icon: Building2 },
  { value: "MOBILE", label: "Mobile money", icon: Smartphone },
] as const;

type Method = (typeof METHODS)[number]["value"];

export type RecordPaymentBill = {
  id: string;
  billNumber: string;
  totalAmount: number;
};

/** Two decimals, matching the API's own `round2`, so the comparison here is the one it will make. */
const round2 = (n: number) => Math.round(n * 100) / 100;

export function RecordPaymentDialog({
  bill,
  open,
  onOpenChange,
  onRecorded,
}: {
  bill: RecordPaymentBill;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRecorded?: () => void;
}) {
  const queryClient = useQueryClient();
  const total = round2(bill.totalAmount ?? 0);
  /*
   * THE FORM IS DERIVED, NOT RESET IN AN EFFECT.
   *
   * This used to reset the three fields in a `useEffect` keyed on `open`, which ESLint's
   * `react-hooks/set-state-in-effect` refuses - "avoid calling setState() directly within an effect" -
   * and it is right: that renders once with the old bill's amount and then again with the new one, so
   * a reopened dialog can show the previous bill's figure for a frame. On a money form that frame is
   * the wrong number in front of somebody about to record a payment.
   *
   * So `null` means "untouched", and an untouched amount simply reads as the bill's total. Closing the
   * dialog puts all three back to untouched, which is the one place a reset belongs: the event.
   */
  const [typedAmount, setTypedAmount] = useState<string | null>(null);
  const [typedMethod, setTypedMethod] = useState<Method | null>(null);
  const [reference, setReference] = useState("");

  const amount = typedAmount ?? String(total);
  const method: Method = typedMethod ?? "CASH";
  const setAmount = setTypedAmount;
  const setMethod = setTypedMethod;

  const close = (next: boolean) => {
    if (!next) {
      setTypedAmount(null);
      setTypedMethod(null);
      setReference("");
    }
    onOpenChange(next);
  };

  const problem = useMemo(() => {
    const trimmed = amount.trim();
    if (!trimmed) return "Enter the amount that was received.";
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return "Enter the amount as a number.";
    if (n <= 0) return "Enter the amount that was received.";
    const paid = round2(n);
    if (paid > total) {
      return `This bill is ${formatMoney(total)}, so ${formatMoney(paid)} is more than it asks.`;
    }
    if (paid < total) {
      return (
        `This bill is ${formatMoney(total)}, and a part payment cannot be recorded yet: the bill holds ` +
        `one amount and no history, so marking it paid for ${formatMoney(paid)} would say the whole ` +
        `${formatMoney(total)} had arrived. Record it when the remaining ${formatMoney(round2(total - paid))} comes in.`
      );
    }
    return null;
  }, [amount, total]);

  const payMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/utility/bills/${bill.id}/mark-paid`, {
        method: "POST",
        body: JSON.stringify({
          amount: round2(Number(amount)),
          method,
          reference: reference.trim() || undefined,
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: `Payment recorded: ${formatMoney(round2(Number(amount)))}` });
      await queryClient.invalidateQueries({ queryKey: ["utility-bills"] });
      await queryClient.invalidateQueries({ queryKey: ["utility-dashboard"] });
      onRecorded?.();
      close(false);
    },
    onError: (err: Error) =>
      adminToast({ title: "Not recorded", description: err.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Record payment for bill #{bill.billNumber}</DialogTitle>
          <DialogDescription>
            What was received, and how. This is what the bill will say afterwards, so it is worth
            getting right — there is no way to undo it yet.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rp-amount">Amount received</Label>
            <Input
              id="rp-amount"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-invalid={Boolean(problem)}
            />
            <p className="text-xs text-muted-foreground">
              This bill asks {formatMoney(total)}.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label>How it arrived</Label>
            <div className="grid grid-cols-3 gap-2">
              {METHODS.map((m) => {
                const Icon = m.icon;
                const active = method === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setMethod(m.value)}
                    aria-pressed={active}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-md border px-2 py-2.5 text-xs transition-colors",
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input text-muted-foreground hover:bg-accent",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rp-reference">Reference</Label>
            <Input
              id="rp-reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              maxLength={120}
              placeholder="Transaction number, or leave empty for cash"
            />
          </div>

          {problem ? (
            <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {problem}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => close(false)}
            disabled={payMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            onClick={() => payMutation.mutate()}
            disabled={payMutation.isPending || Boolean(problem)}
          >
            {payMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Recording…
              </>
            ) : (
              "Record payment"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
