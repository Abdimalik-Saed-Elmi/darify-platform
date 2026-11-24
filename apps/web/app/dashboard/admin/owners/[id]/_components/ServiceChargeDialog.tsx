"use client";

import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { formatMoney } from "@/lib/money";
import { ownerProfileKey, type OwnerUnitRow } from "./types";

/**
 * Edit a Unit's Owner Service Charge override — the monthly amount billed to
 * the Owner on an Owner Invoice. Not the Service Fee (Fee settings), which is
 * taken out of rent income.
 */
export function ServiceChargeDialog({
  ownerId,
  row,
  onOpenChange,
}: {
  ownerId: string;
  row: OwnerUnitRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState("");

  useEffect(() => {
    if (row) {
      setValue(
        row.serviceCharge.override != null
          ? String(row.serviceCharge.override)
          : "",
      );
    }
  }, [row]);

  const mutation = useMutation({
    mutationFn: async (override: number | null) => {
      if (!row) return;
      const res = await apiFetch(
        `/api/v1/admin/owners/${ownerId}/units/${row.unit.id}/service-charge`,
        {
          method: "PUT",
          body: JSON.stringify({ serviceChargeOverride: override }),
        },
      );
      if (!res.success) {
        throw new Error(
          formatApiError(res.error) || "Failed to update service charge",
        );
      }
    },
    onSuccess: (_d, override) => {
      adminToast({
        title:
          override == null
            ? "Service charge override removed"
            : "Service charge updated",
      });
      queryClient.invalidateQueries({ queryKey: ownerProfileKey(ownerId) });
      queryClient.invalidateQueries({ queryKey: ["units"] });
      onOpenChange(false);
    },
    onError: (e: Error) =>
      adminToast({
        title: "Could not update service charge",
        description: e.message,
        variant: "destructive",
      }),
  });

  const typeRate = row?.serviceCharge.unitTypeRate ?? null;
  const parsed = value.trim() === "" ? null : Number(value);
  const invalid = parsed != null && (!Number.isFinite(parsed) || parsed < 0);

  return (
    <Dialog open={!!row} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Owner service charge</DialogTitle>
          <DialogDescription>
            {row
              ? `${row.unit.building ? `${row.unit.building.name} — ` : ""}${row.unit.unitNumber}`
              : null}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <p className="text-sm text-slate-500">
            The monthly amount billed to the owner for this unit on their owner
            invoice. This is separate from the service fee taken out of rent.
            Changes apply to future owner invoices only.
          </p>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">
            <span className="text-slate-500">Unit type rate: </span>
            <span className="font-medium text-slate-900">
              {typeRate != null
                ? `${formatMoney(typeRate)} / month`
                : "None set"}
            </span>
            {row?.unit.unitType ? (
              <span className="text-slate-400"> ({row.unit.unitType})</span>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="service-charge-override">
              Override for this unit (monthly)
            </Label>
            <Input
              id="service-charge-override"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              placeholder={
                typeRate != null
                  ? `Leave empty to use ${formatMoney(typeRate)}`
                  : "Leave empty for no rate"
              }
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="border-slate-200"
            />
            {invalid ? (
              <p className="text-xs text-red-600">Enter 0 or more.</p>
            ) : (
              <p className="text-xs text-slate-500">
                Empty uses the unit type rate.
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          {row?.serviceCharge.override != null && (
            <Button
              type="button"
              variant="outline"
              className="border-slate-200"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate(null)}
            >
              Remove override
            </Button>
          )}
          <Button
            type="button"
            className="bg-slate-900 text-white hover:bg-slate-800"
            disabled={mutation.isPending || invalid}
            onClick={() => mutation.mutate(parsed)}
          >
            {mutation.isPending && (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            )}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
