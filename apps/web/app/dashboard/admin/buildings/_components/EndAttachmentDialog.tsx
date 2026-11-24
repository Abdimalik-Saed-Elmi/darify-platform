// Follows: components/cancel-with-reason-dialog.tsx (a Dialog with its one field, Keep and a destructive confirm; catalogue pattern 11 row 3).
// A local dialog because the shared one has a fixed "Reason" textarea and no date field (pattern 11 rule: none is extended).
// Clearing a tick on an open building attachment asks for the day it ends; nothing is deleted, the period is closed.
"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function EndAttachmentDialog({
  open,
  onOpenChange,
  title,
  description,
  /** The day the period started: it cannot end before it. */
  min,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description: ReactNode;
  min?: string;
  pending: boolean;
  onConfirm: (effectiveTo: string) => void;
}) {
  const [endsOn, setEndsOn] = useState("");
  useEffect(() => {
    if (open) setEndsOn("");
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription asChild>
            <div className="text-sm text-muted-foreground">{description}</div>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label>Ends on</Label>
          <DateInput value={endsOn} onChange={(e) => setEndsOn(e.target.value)} min={min} required />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Keep
          </Button>
          <Button type="button" variant="destructive" disabled={!endsOn || pending} onClick={() => onConfirm(endsOn)}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            End it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
