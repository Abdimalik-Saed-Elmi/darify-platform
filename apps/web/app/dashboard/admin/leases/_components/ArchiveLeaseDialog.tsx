"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, Info, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateLeaseRelatedCaches } from "@/lib/admin-query-invalidation";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leaseId: string;
  leaseLabel: string;
};

export function ArchiveLeaseDialog({
  open,
  onOpenChange,
  leaseId,
  leaseLabel,
}: Props) {
  const queryClient = useQueryClient();

  const archiveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/leases/${leaseId}/archive`, {
        method: "PATCH",
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to archive lease");
      }
      return res;
    },
    onSuccess: async () => {
      adminToast({
        title: "Lease archived",
        description: "Moved to the Archived list.",
      });
      await invalidateLeaseRelatedCaches(queryClient);
      onOpenChange(false);
    },
    onError: (e: Error) => {
      adminToast({
        title: "Could not archive",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-0 overflow-hidden rounded-2xl p-0">
        <DialogHeader className="space-y-3 border-b border-slate-100 px-6 py-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100">
            <Archive className="h-5 w-5 text-slate-600" />
          </div>
          <DialogTitle className="text-lg font-semibold text-slate-900">Archive</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-slate-600">
            Archive this lease? It will be moved to the Archived list and hidden from the
            main view.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-6 py-5">
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800">
            {leaseLabel}
          </p>
          <div className="flex gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            You can restore it anytime from the Archived tab.
          </div>
        </div>

        <DialogFooter className="gap-2 border-t border-slate-100 bg-slate-50/50 px-6 py-4">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            <X className="mr-1.5 h-4 w-4" />
            Cancel
          </Button>
          <Button
            type="button"
            className="bg-slate-800 hover:bg-slate-900"
            disabled={archiveMutation.isPending}
            onClick={() => archiveMutation.mutate()}
          >
            <Archive className="mr-1.5 h-4 w-4" />
            {archiveMutation.isPending ? "Archiving…" : "Archive"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
