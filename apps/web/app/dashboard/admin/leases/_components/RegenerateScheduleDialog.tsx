"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateLeaseRelatedCaches } from "@/lib/admin-query-invalidation";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type Scope = "unpaid" | "future" | "all";

type Props = {
  leaseId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
};

export function RegenerateScheduleDialog({
  leaseId,
  open,
  onOpenChange,
}: Props) {
  const queryClient = useQueryClient();
  const [scope, setScope] = useState<Scope>("unpaid");

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(
        `/api/v1/admin/leases/${leaseId}/schedules/regenerate`,
        {
          method: "POST",
          body: JSON.stringify({ scope }),
        },
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Regeneration failed");
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Schedules regenerated" });
      onOpenChange(false);
      await invalidateLeaseRelatedCaches(queryClient);
    },
    onError: (e: Error) => {
      adminToast({
        title: "Could not regenerate",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Regenerate rent schedules</AlertDialogTitle>
          <AlertDialogDescription>
            Regenerates schedule rows from the lease billing rules. Scope{" "}
            <strong>all</strong> may be rejected if payments already exist.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2 py-2">
          <Label required>Scope</Label>
          <Select
            value={scope}
            onValueChange={(v) => setScope(v as Scope)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="unpaid">Unpaid</SelectItem>
              <SelectItem value="future">Future</SelectItem>
              <SelectItem value="all">All</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex justify-end gap-2">
          <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
          <Button
            type="button"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
          >
            {mutation.isPending ? "Working…" : "Regenerate"}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
