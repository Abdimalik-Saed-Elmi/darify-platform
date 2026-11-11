"use client";

// Follows: components/cancel-with-reason-dialog.tsx (catalogue row 11; ruling 3: shared dialogs are not extended)
// A correction cancels the payment by a Reversal and records a replacement in one step: the reason, then the
// replacement's amount, date, method and notes. The replacement goes into the association's own account, so
// no account is chosen. The amount is typed in major units and sent in cents (pattern 10).

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PaymentMethodSelect } from "@/app/dashboard/admin/financial/_components/PaymentMethodSelect";
import { toDayInput } from "@/lib/owner-invoices";
import { todayLocal, dayToApiInstant } from "@/lib/local-day";
import { toCents, type LevyPaymentRow } from "./levy-types";

export type LevyCorrection = {
  reason: string;
  replacement: { amountMinor: number; paidAt: string; paymentMethodId?: string; notes?: string };
};

export function CorrectLevyPaymentDialog({
  open,
  onOpenChange,
  payment,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  payment: LevyPaymentRow;
  pending: boolean;
  onConfirm: (correction: LevyCorrection) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* The content unmounts when the dialog closes, so each opening starts from the payment's own values. */}
        <CorrectForm payment={payment} pending={pending} onConfirm={onConfirm} onKeep={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function CorrectForm({
  payment,
  pending,
  onConfirm,
  onKeep,
}: {
  payment: LevyPaymentRow;
  pending: boolean;
  onConfirm: (correction: LevyCorrection) => void;
  onKeep: () => void;
}) {
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState(String(payment.amountMinor / 100));
  const [paidAt, setPaidAt] = useState(toDayInput(payment.paidAt));
  const [methodId, setMethodId] = useState(payment.paymentMethodId ?? "");
  const [notes, setNotes] = useState(payment.notes ?? "");
  const cents = toCents(amount);

  return (
    <>
        <DialogHeader>
          <DialogTitle>Correct payment {payment.receiptNumber}?</DialogTitle>
          <DialogDescription asChild>
            <div className="text-sm text-muted-foreground">
              <p>
                The payment is cancelled with your reason, the levies it paid are reopened, and the replacement below is
                recorded under a new receipt.
              </p>
              <p className="mt-1 text-xs text-slate-500">The cancelled payment stays on record as Cancelled.</p>
            </div>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Reason</Label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="Why is this payment being corrected?"
              className="border-slate-200"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Replacement amount</Label>
              <Input type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Payment date</Label>
              <DateInput value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Payment method</Label>
            <PaymentMethodSelect value={methodId} onValueChange={setMethodId} />
          </div>
          <div className="space-y-1.5">
            <Label>Notes</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="border-slate-200" />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onKeep}>
            Keep
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={reason.trim().length < 3 || !cents || !paidAt || pending}
            onClick={() =>
              onConfirm({
                reason: reason.trim(),
                replacement: {
                  amountMinor: cents,
                  paidAt: dayToApiInstant(paidAt),
                  paymentMethodId: methodId || undefined,
                  notes: notes.trim() || undefined,
                },
              })
            }
          >
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Correct payment
          </Button>
        </DialogFooter>
    </>
  );
}
