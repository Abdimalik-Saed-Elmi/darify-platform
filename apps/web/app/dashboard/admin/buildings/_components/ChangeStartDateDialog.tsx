// Follows: EndAttachmentDialog.tsx (same folder: a Dialog with a date field, Keep and a confirm) with the reason Textarea of the Businesses step.
// Changes the start of a building's open Property Management period (POST .../pm/buildings/:id/attachment/start). Earlier opens days and
// invalidates nothing; later is refused by the API with the sentence and the documents that stand in the way, both shown here.
"use client";

import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { adminToast } from "@/lib/admin-toast";

import { AttachmentRefusal, postAttachment } from "./businesses-api";
import { FeedbackBlock, Field } from "./businesses-parts";

type StrandedDocument = { label?: string };

export function ChangeStartDateDialog({
  open,
  onOpenChange,
  buildingId,
  currentStart,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  buildingId: string;
  /** The open period's effectiveFrom (ISO); its first ten characters are the day. */
  currentStart: string;
  /** Runs after a success, to refresh what "Change units" refreshes. */
  onChanged: () => Promise<unknown> | void;
}) {
  const [from, setFrom] = useState("");
  const [reason, setReason] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  const [documents, setDocuments] = useState<StrandedDocument[]>([]);
  const current = currentStart.slice(0, 10);

  useEffect(() => {
    if (open) {
      setFrom(current);
      setReason("");
      setRefusal(null);
      setDocuments([]);
    }
  }, [open, current]);

  const change = useMutation({
    mutationFn: () => postAttachment("pm", buildingId, { effectiveFrom: from, reason: reason.trim() }, "attachment/start"),
    onSuccess: async () => {
      setRefusal(null);
      setDocuments([]);
      onOpenChange(false);
      adminToast({ title: "Start date changed for this building" });
      await onChanged();
    },
    onError: (e) => {
      const message = e instanceof Error ? e.message : "Failed";
      setRefusal(message);
      const details = e instanceof AttachmentRefusal && e.code === "START_MOVE_STRANDS_DOCUMENTS" ? (e.details as { documents?: StrandedDocument[] } | undefined) : undefined;
      setDocuments(details?.documents ?? []);
      adminToast({ title: "Could not change the start date", description: message, variant: "destructive" });
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change start date</DialogTitle>
          <DialogDescription asChild>
            <div className="text-sm text-muted-foreground">
              An earlier date opens those days for billing; a later date is refused while invoices, leases or charges stand on the days it
              would close.
            </div>
          </DialogDescription>
        </DialogHeader>
        {refusal && <FeedbackBlock message={refusal} />}
        {documents.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            {documents.map((d, i) => (
              <li key={i}>{d.label}</li>
            ))}
          </ul>
        )}
        <Field label="New start date" htmlFor="pm-new-start">
          <DateInput id="pm-new-start" value={from} onChange={(e) => setFrom(e.target.value)} required />
        </Field>
        <Field label="Reason" htmlFor="pm-new-start-reason">
          <Textarea
            id="pm-new-start-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={500}
            className="border-slate-200 bg-white focus-visible:ring-slate-900/10"
          />
        </Field>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Keep
          </Button>
          <Button
            type="button"
            className="bg-slate-900 hover:bg-slate-800"
            disabled={!from || from === current || !reason.trim() || change.isPending}
            onClick={() => change.mutate()}
          >
            {change.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Change start date
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
