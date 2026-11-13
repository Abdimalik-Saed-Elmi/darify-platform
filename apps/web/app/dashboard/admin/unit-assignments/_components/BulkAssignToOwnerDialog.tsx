"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DateInput } from "@/components/ui/date-input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { todayLocal, dayToApiInstant } from "@/lib/local-day";
import {
  bulkAssignSummary,
  bulkAssignUnitsToOwner,
  invalidateAfterBulkAssign,
  type BulkAssignConflict,
} from "../../owners/_components/bulk-assign";
import { BulkAssignConflictsDialog } from "../../owners/_components/BulkAssignUnitsDialog";
import type { AssignmentRow, OwnerOption } from "./types";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  units: AssignmentRow[];
  onAssigned: () => void;
};

/** Unit Assignments bulk action: "Assign to owner…" for the ticked rows. */
export function BulkAssignToOwnerDialog({
  open,
  onOpenChange,
  units,
  onAssigned,
}: Props) {
  const queryClient = useQueryClient();
  const [ownerId, setOwnerId] = useState("");
  const [startDate, setStartDate] = useState(todayLocal());
  const [conflicts, setConflicts] = useState<BulkAssignConflict[] | null>(
    null,
  );

  useEffect(() => {
    if (!open) return;
    setOwnerId("");
    setStartDate(todayLocal());
    setConflicts(null);
  }, [open]);

  const { data: owners = [] } = useQuery({
    queryKey: ["owners", "unit-assignment-dialog"],
    queryFn: async () => {
      const res = await apiFetch<OwnerOption[]>(
        "/api/v1/admin/owners?limit=100",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    enabled: open,
    staleTime: 60_000,
  });

  const ownerOptions = useMemo(
    () =>
      owners.map((o) => ({
        value: o.id,
        label: `${o.name} (${o.email})`,
        keywords: o.email,
      })),
    [owners],
  );
  const ownerName = owners.find((o) => o.id === ownerId)?.name;

  const ownedByOther = units.filter(
    (u) => u.assignment && u.assignment.ownerId !== ownerId,
  ).length;

  const assignMutation = useMutation({
    mutationFn: (confirmReassign: boolean) =>
      bulkAssignUnitsToOwner(ownerId, {
        unitIds: units.map((u) => u.id),
        startDate: dayToApiInstant(startDate),
        confirmReassign,
      }),
    onSuccess: (outcome) => {
      if (outcome.kind === "conflicts") {
        setConflicts(outcome.conflicts);
        return;
      }
      adminToast({
        title: "Units assigned",
        description: bulkAssignSummary(outcome.result),
      });
      invalidateAfterBulkAssign(queryClient, ownerId);
      setConflicts(null);
      onAssigned();
      onOpenChange(false);
    },
    onError: (e: Error) =>
      adminToast({
        title: "Could not assign units",
        description: e.message,
        variant: "destructive",
      }),
  });

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-teal-700" />
              Assign {units.length} unit{units.length === 1 ? "" : "s"} to owner
            </DialogTitle>
            <DialogDescription>
              Occupancy follows each unit&apos;s active lease.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label>Owner</Label>
              <SearchableSelect
                options={ownerOptions}
                value={ownerId}
                onValueChange={setOwnerId}
                placeholder="Select owner…"
                searchPlaceholder="Search owners…"
                emptyText="No owners found."
              />
            </div>

            <div className="space-y-1.5">
              <Label>Ownership start date</Label>
              <DateInput
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                max={todayLocal()}
              />
              <p className="text-xs text-slate-500">
                The day the owner took the units. Not in the future. A handover
                of a unit later cannot be dated before it.
              </p>
            </div>

            {ownerId && ownedByOther > 0 && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                {ownedByOther} selected unit{ownedByOther === 1 ? " has" : "s have"}{" "}
                another owner — you&apos;ll be asked to confirm the reassign.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-slate-900 text-white hover:bg-slate-800"
              disabled={!ownerId || !startDate || units.length === 0 || assignMutation.isPending}
              onClick={() => assignMutation.mutate(false)}
            >
              {assignMutation.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Assign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BulkAssignConflictsDialog
        conflicts={conflicts}
        ownerName={ownerName}
        pending={assignMutation.isPending}
        onCancel={() => setConflicts(null)}
        onConfirm={() => assignMutation.mutate(true)}
      />
    </>
  );
}
