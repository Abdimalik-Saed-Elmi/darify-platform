"use client";

// Follows: components/cancel-with-reason-dialog.tsx (catalogue row 25, ruling 3: not extended; its "Reason" label, "Keep" button and
// cancellation wording do not fit a deposit correction, and it has no place for an amount). A local dialog with its own wording and a
// deposit field. A correction is a deliberate act: it needs a reason of at least 10 characters (the API's minimum) and is recorded on
// the deal with the amounts before and after. R9-16 default: a downward correction the account cannot cover is refused by the API with
// "Insufficient balance in {account}", shown in the standard red toast by the caller; the acknowledged-shortfall path is not built.

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { moneyMinor, toCents } from "./deal-types";

export const MIN_CORRECTION_REASON = 10;

export function CorrectDepositDialog({
  open,
  onOpenChange,
  currentMinor,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  currentMinor: number;
  pending: boolean;
  onConfirm: (input: { depositMinor: number; note: string }) => void;
}) {
  // The body mounts when the dialog opens, so its fields start fresh each time.
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <CorrectBody onOpenChange={onOpenChange} currentMinor={currentMinor} pending={pending} onConfirm={onConfirm} />
      </DialogContent>
    </Dialog>
  );
}

function CorrectBody({
  onOpenChange,
  currentMinor,
  pending,
  onConfirm,
}: {
  onOpenChange: (v: boolean) => void;
  currentMinor: number;
  pending: boolean;
  onConfirm: (input: { depositMinor: number; note: string }) => void;
}) {
  const [amount, setAmount] = useState((currentMinor / 100).toFixed(2));
  const [reason, setReason] = useState("");
  const cents = toCents(amount);
  const ok = cents > 0 && cents !== currentMinor && reason.trim().length >= MIN_CORRECTION_REASON;
  return (
    <>
        <DialogHeader>
          <DialogTitle>Correct the deposit</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                The deposit is recorded as <span className="font-semibold text-slate-900">{moneyMinor(currentMinor)}</span>. Correcting it moves
                the cash and the held amount together by the difference. The deal keeps its state, and the correction stays on its history with
                your reason.
              </p>
              <p className="text-xs text-amber-800">A correction down that the account cannot cover is refused.</p>
            </div>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>
              Corrected deposit <span className="text-red-500">*</span>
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
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>
              What was wrong <span className="text-red-500">*</span>
            </Label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="Say why the deposit is corrected"
              className="border-slate-200"
            />
            <p className="text-xs text-slate-500">At least {MIN_CORRECTION_REASON} characters.</p>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Keep as recorded
          </Button>
          <Button
            type="button"
            className="bg-amber-600 text-white hover:bg-amber-700"
            disabled={!ok || pending}
            onClick={() => onConfirm({ depositMinor: cents, note: reason.trim() })}
          >
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Correct deposit
          </Button>
        </DialogFooter>
    </>
  );
}
