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
  const [warnings, setWarnings] = useState<string[]>([]);
  const [documents, setDocuments] = useState<StrandedDocument[]>([]);
  const current = currentStart.slice(0, 10);

  useEffect(() => {
    if (open) {
      setFrom(current);
      setReason("");
      setRefusal(null);
      setWarnings([]);
      setDocuments([]);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the dialog opens, not when the refresh changes the current start
  }, [open]);

  const change = useMutation({
    mutationFn: () => postAttachment("pm", buildingId, { effectiveFrom: from, reason: reason.trim() }, "attachment/start"),
    onSuccess: async (res) => {
      setRefusal(null);
      setDocuments([]);
      // The change was made. A warning (a document raised at the same moment on closed days) keeps the dialog open until it is read.
      const found = ((res as { data?: { warnings?: { message?: string }[] } }).data?.warnings ?? [])
        .map((w) => w.message ?? "")
        .filter(Boolean);
      if (found.length > 0) {
        setWarnings(found);
        adminToast({ title: "Start date changed, but it needs your attention", description: found.join(" "), variant: "destructive" });
      } else {
        onOpenChange(false);
        adminToast({ title: "Start date changed for this building" });
      }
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
              would close, or while a unit was in Property Management on those days and has since been taken out.
            </div>
          </DialogDescription>
        </DialogHeader>
        {warnings.map((w, i) => (
          <FeedbackBlock key={i} message={w} />
        ))}
        {refusal && <FeedbackBlock message={refusal} />}
        {documents.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            {documents.map((d, i) => (
              <li key={i}>{d.label}</li>
            ))}
          </ul>
        )}
        {warnings.length === 0 && (
          <>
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
          </>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {warnings.length > 0 ? "Close" : "Keep"}
          </Button>
          {warnings.length === 0 && (
            <Button
              type="button"
              className="bg-slate-900 hover:bg-slate-800"
              disabled={!from || from === current || !reason.trim() || change.isPending}
              onClick={() => change.mutate()}
            >
              {change.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Change start date
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
