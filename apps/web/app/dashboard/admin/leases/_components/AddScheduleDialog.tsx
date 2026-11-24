"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateLeaseRelatedCaches } from "@/lib/admin-query-invalidation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DateInput } from "@/components/ui/date-input";

type Props = {
  leaseId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
};

export function AddScheduleDialog({ leaseId, open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [expectedAmount, setExpectedAmount] = useState("");
  const [notes, setNotes] = useState("");

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(
        `/api/v1/admin/leases/${leaseId}/schedules`,
        {
          method: "POST",
          body: JSON.stringify({
            periodStartDate: new Date(periodStart).toISOString(),
            periodEndDate: new Date(periodEnd).toISOString(),
            dueDate: new Date(dueDate).toISOString(),
            expectedAmount: Number(expectedAmount),
            notes: notes.trim() || undefined,
          }),
        },
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to create");
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Schedule added" });
      onOpenChange(false);
      setPeriodStart("");
      setPeriodEnd("");
      setDueDate("");
      setExpectedAmount("");
      setNotes("");
      await invalidateLeaseRelatedCaches(queryClient);
    },
    onError: (e: Error) => {
      adminToast({
        title: "Error",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add schedule row</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 py-2">
          <div className="space-y-2">
            <Label required>Period start</Label>
            <DateInput
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label required>Period end</Label>
            <DateInput
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label required>Due date</Label>
            <DateInput
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label required>Expected amount</Label>
            <Input
              type="number"
              step="0.01"
              value={expectedAmount}
              onChange={(e) => setExpectedAmount(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Notes</Label>
            <Textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={
              mutation.isPending ||
              !periodStart ||
              !periodEnd ||
              !dueDate ||
              !expectedAmount
            }
            onClick={() => mutation.mutate()}
          >
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
