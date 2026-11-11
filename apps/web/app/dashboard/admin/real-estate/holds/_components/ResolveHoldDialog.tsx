// Follows: components/hard-delete-confirm-dialog.tsx (typed confirmation for an irreversible act) and components/cancel-with-reason-dialog.tsx
// (a reason field), per catalogue row 31 and run ruling 3: shared dialogs are not extended, so this is a local dialog that adds the note
// (at least 20 characters, API double-sale.ts MIN_RESOLUTION_NOTE) and its own wording. A refusal is shown inside the dialog as the red
// FeedbackBlock of financial/invoices/_components/CreateInvoiceForm.tsx:1597-1652, with the API's own sentence, never a dead button.
"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, Loader2 } from "lucide-react";

import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { todayLocal, dayToApiInstant } from "@/lib/local-day";
import { holdPaths } from "./hold-api";
import { holdKeys, MIN_RESOLUTION_NOTE, SELF_CLEARANCE_CODE, type HoldRow } from "./hold-types";

type Outcome = "CLEARED" | "UPHELD";
type Refusal = { message: string; code?: string };

const UPHOLD_WORD = "UPHOLD";

export function ResolveHoldDialog({
  open,
  onOpenChange,
  hold,
  outcome,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  hold: HoldRow;
  outcome: Outcome;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        {open && <Form hold={hold} outcome={outcome} onClose={() => onOpenChange(false)} />}
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Form({ hold, outcome, onClose }: { hold: HoldRow; outcome: Outcome; onClose: () => void }) {
  const queryClient = useQueryClient();
  const upheld = outcome === "UPHELD";
  const today = todayLocal();
  const [note, setNote] = useState("");
  const [resolvedOn, setResolvedOn] = useState(today);
  const [typed, setTyped] = useState("");
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const noteOk = note.trim().length >= MIN_RESOLUTION_NOTE;
  const confirmOk = !upheld || typed.trim() === UPHOLD_WORD;

  const resolve = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(holdPaths.resolve(hold.id), {
        method: "POST",
        body: JSON.stringify({ outcome, note: note.trim(), resolvedOn: dayToApiInstant(resolvedOn) }),
      });
      if (!res.success) {
        const err = new Error(formatApiError(res.error)) as Error & { code?: string };
        err.code = res.code;
        throw err;
      }
      return res;
    },
    onSuccess: async () => {
      adminToast({ title: upheld ? "Hold upheld" : "Hold cleared", description: upheld ? "The sale stays blocked." : "The matched hits stop blocking." });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: holdKeys.one(hold.id) }),
        queryClient.invalidateQueries({ queryKey: holdKeys.list }),
      ]);
      onClose();
    },
    onError: (e) => setRefusal({ message: e instanceof Error ? e.message : "Failed", code: (e as { code?: string }).code }),
  });

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle className="flex items-center gap-2">
          {upheld && <AlertTriangle className="h-5 w-5 text-red-600" />}
          {upheld ? "Uphold this hold?" : "Clear this hold?"}
        </AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="space-y-3 text-sm text-slate-600">
            {upheld ? (
              <p className="rounded-lg border border-red-200 bg-red-50 p-3 font-medium text-red-700">
                Upholding says this is a double sale. The deal stays blocked for good and this cannot be undone or resolved again.
              </p>
            ) : (
              <p>
                Clearing says the parties established it is not a double sale, and the matched hits stop blocking the deal. It cannot be
                resolved again.
              </p>
            )}
            <p className="text-xs text-slate-500">The note and date are kept on the hold and in the unit&apos;s history.</p>
          </div>
        </AlertDialogDescription>
      </AlertDialogHeader>

      <div className="space-y-3 py-1">
        <div className="space-y-1.5">
          <Label htmlFor="hold-note" className="text-xs text-slate-600">
            What the parties established (at least {MIN_RESOLUTION_NOTE} characters)
          </Label>
          <Textarea id="hold-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="border-slate-200" disabled={resolve.isPending} />
          <p className={`text-xs ${noteOk ? "text-slate-400" : "text-amber-700"}`}>
            {note.trim().length} / {MIN_RESOLUTION_NOTE}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-slate-600">Resolved with the parties on</Label>
          <DateInput value={resolvedOn} onChange={(e) => setResolvedOn(e.target.value)} max={today} />
        </div>
        {upheld && (
          <div className="space-y-1.5">
            <Label htmlFor="hold-uphold-confirm" className="text-xs text-slate-600">
              Type <span className="font-mono font-semibold text-slate-900">{UPHOLD_WORD}</span> to confirm
            </Label>
            <Input id="hold-uphold-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={UPHOLD_WORD} autoComplete="off" disabled={resolve.isPending} />
          </div>
        )}
      </div>

      {refusal && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3" role="alert" data-testid="hold-refusal">
          <p className="flex items-start gap-1.5 text-xs font-medium text-red-700">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {refusal.message}
          </p>
          {refusal.code === SELF_CLEARANCE_CODE && (
            <p className="mt-1 text-[11px] text-red-600/80">
              Why: a hold cannot be cleared by anyone who opened the deal, moved it, raised this hold, or is its buyer or seller, and a second login of
              the same person counts as the same person. Another administrator who has not touched this deal must clear it. Upholding is open to anyone,
              because it keeps the deal blocked.
            </p>
          )}
        </div>
      )}

      <AlertDialogFooter>
        <AlertDialogCancel disabled={resolve.isPending}>Cancel</AlertDialogCancel>
        <Button variant={upheld ? "destructive" : "default"} className={upheld ? undefined : "bg-slate-900"} disabled={!noteOk || !confirmOk || !resolvedOn || resolve.isPending} onClick={() => resolve.mutate()}>
          {resolve.isPending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Saving…
            </>
          ) : upheld ? (
            "Uphold hold"
          ) : (
            "Clear hold"
          )}
        </Button>
      </AlertDialogFooter>
    </>
  );
}
