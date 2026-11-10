// Follows: components/cancel-with-reason-dialog.tsx (reason dialog: Dialog, Label, Textarea, Keep/Confirm footer)
// with its own wording, and the unit multi-select table of app/dashboard/admin/owners/_components/BulkAssignUnitsDialog.tsx
// (Checkbox column, "Unit" cell with the floor beside it). Catalogue row 9 and ruling 3.
"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type ExclusionCandidate = { unitId: string; unitNumber: string; floorNumber: number | null };

/**
 * Record an exclusion: a unit with no owner on some day of the period is left out of the levy run, for a
 * stated reason, and the shortfall stays on the record (it is not a cancellation, so not the shared dialog).
 */
function ExclusionBody({
  onOpenChange,
  periodLabel,
  candidates,
  pending,
  onConfirm,
}: {
  onOpenChange: (v: boolean) => void;
  periodLabel: string;
  candidates: ExclusionCandidate[];
  pending: boolean;
  onConfirm: (unitIds: string[], reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const toggle = (unitId: string, on: boolean) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (on) next.add(unitId);
      else next.delete(unitId);
      return next;
    });

  return (
    <>
        <DialogHeader>
          <DialogTitle>Exclude units from {periodLabel}</DialogTitle>
          <DialogDescription>
            Only a unit with no owner on some day of the period can be left out. The share it would have
            paid is not levied on anyone, and stays on the statement as a shortfall with this reason. It
            can only be recorded before the levies are run.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label>Units</Label>
          <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200">
            {candidates.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-slate-500">
                Every unit has an owner for this period.
              </p>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {candidates.map((u) => (
                    <tr key={u.unitId} className="border-b border-slate-50 last:border-0">
                      <td className="w-8 px-3 py-2">
                        <Checkbox
                          checked={selected.has(u.unitId)}
                          onCheckedChange={(v) => toggle(u.unitId, !!v)}
                          aria-label={`Select unit ${u.unitNumber}`}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <span className="font-medium text-slate-900">{u.unitNumber}</span>
                        {u.floorNumber !== null && (
                          <span className="ml-1.5 text-xs text-slate-400">Floor {u.floorNumber}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Reason for the exclusion</Label>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            placeholder="Why is this unit left out of the levy?"
            className="border-slate-200"
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            className="bg-slate-900 text-white hover:bg-slate-800"
            disabled={selected.size === 0 || reason.trim().length < 3 || pending}
            onClick={() => onConfirm([...selected], reason.trim())}
          >
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Exclude {selected.size || ""} unit{selected.size === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
    </>
  );
}

export function LevyExclusionDialog({
  open,
  onOpenChange,
  ...rest
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  periodLabel: string;
  candidates: ExclusionCandidate[];
  pending: boolean;
  onConfirm: (unitIds: string[], reason: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <ExclusionBody onOpenChange={onOpenChange} {...rest} />
      </DialogContent>
    </Dialog>
  );
}
