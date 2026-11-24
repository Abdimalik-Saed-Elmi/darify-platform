"use client";

import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Trash2 } from "lucide-react";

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { currencySymbol, formatMoney } from "@/lib/money";
import { CurrencyIcon } from "@/components/ui/currency-icon";

export type FeeAmountKind = "PERCENTAGE" | "FIXED";

export type FeeSettingsValue = {
  serviceFeeType: FeeAmountKind;
  serviceFeeValue: number;
  additionalFees: Array<{
    name: string;
    type: FeeAmountKind;
    value: number;
  }>;
};

type FeeDraft = {
  name: string;
  type: FeeAmountKind;
  value: string;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  unitId: string | null;
  unitLabel?: string;
  initial?: FeeSettingsValue | null;
  invalidateKeys?: string[][];
};

function formatAmount(type: FeeAmountKind, value: number) {
  if (type === "PERCENTAGE") return `${value}%`;
  return formatMoney(Number(value));
}

/** Flatten stored service + additional fees into one editable list. */
function toDraftList(next: FeeSettingsValue | null | undefined): FeeDraft[] {
  const rows: FeeDraft[] = [];
  if (next && Number(next.serviceFeeValue) > 0) {
    rows.push({
      name: "Service fee",
      type: next.serviceFeeType ?? "PERCENTAGE",
      value: String(next.serviceFeeValue),
    });
  }
  for (const f of next?.additionalFees ?? []) {
    rows.push({
      name: f.name,
      type: f.type,
      value: String(f.value),
    });
  }
  return rows;
}

export function formatFeeSummary(fees: FeeSettingsValue | null | undefined) {
  if (!fees) return null;
  const parts: string[] = [];
  if (Number(fees.serviceFeeValue) > 0) {
    parts.push(
      `Service fee ${formatAmount(fees.serviceFeeType, fees.serviceFeeValue)}`,
    );
  }
  for (const f of fees.additionalFees ?? []) {
    if (!f.name?.trim()) continue;
    parts.push(`${f.name.trim()} ${formatAmount(f.type, f.value)}`);
  }
  if (parts.length === 0) return "No fees configured";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} + ${parts.length - 1} more`;
}

export function FeeSettingsDialog({
  open,
  onOpenChange,
  unitId,
  unitLabel,
  initial,
  invalidateKeys = [
    ["unit-assignments"],
    ["unit-assignment-detail"],
    ["owner-ledger"],
  ],
}: Props) {
  const queryClient = useQueryClient();
  const [fees, setFees] = useState<FeeDraft[]>(() => toDraftList(initial));
  const [formError, setFormError] = useState<string | null>(null);

  const resetFromInitial = (next: FeeSettingsValue | null | undefined) => {
    setFees(toDraftList(next));
    setFormError(null);
  };

  useEffect(() => {
    if (open) resetFromInitial(initial);
  }, [open, initial]);

  const handleOpenChange = (next: boolean) => {
    if (next) resetFromInitial(initial);
    onOpenChange(next);
  };

  const updateFee = (idx: number, patch: Partial<FeeDraft>) => {
    setFees((prev) => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], ...patch };
      return copy;
    });
    setFormError(null);
  };

  const addFee = () => {
    setFees((prev) => [...prev, { name: "", type: "FIXED", value: "" }]);
    setFormError(null);
  };

  const removeFee = (idx: number) => {
    setFees((prev) => prev.filter((_, i) => i !== idx));
    setFormError(null);
  };

  const feeMutation = useMutation({
    mutationFn: async () => {
      if (!unitId) throw new Error("No unit selected");

      const cleaned: Array<{
        name: string;
        type: FeeAmountKind;
        value: number;
      }> = [];

      for (const row of fees) {
        const name = row.name.trim();
        const raw = row.value.trim();
        const empty = !name && (raw === "" || raw === "0");
        if (empty) continue;

        if (!name) {
          throw new Error("Each fee needs a name (e.g. Management, Cleaning).");
        }
        if (raw === "") {
          throw new Error(`Enter an amount for “${name}”.`);
        }
        const value = Number(raw);
        if (!Number.isFinite(value) || value < 0) {
          throw new Error(`“${name}” must have a valid amount (≥ 0).`);
        }
        if (row.type === "PERCENTAGE" && value > 100) {
          throw new Error(`“${name}” percentage cannot exceed 100.`);
        }
        cleaned.push({ name, type: row.type, value });
      }

      const res = await apiFetch(`/api/v1/admin/units/${unitId}/fee-settings`, {
        method: "PUT",
        body: JSON.stringify({
          // Service fee is optional — custom named fees live in additionalFees.
          serviceFeeType: "PERCENTAGE",
          serviceFeeValue: 0,
          additionalFees: cleaned,
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
    onSuccess: async () => {
      adminToast({ title: "Fee settings saved" });
      await Promise.all(
        invalidateKeys.map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      onOpenChange(false);
    },
    onError: (e: Error) => {
      setFormError(e.message);
      adminToast({
        title: "Could not save fees",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const handleSave = () => {
    setFormError(null);
    feeMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-slate-200 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <CurrencyIcon className="h-5 w-5 text-teal-700" />
            Set owner fees
          </DialogTitle>
          <DialogDescription className="text-slate-500">
            Add custom recurring fees deducted from this owner&apos;s balance
            when rent is posted. Fee type is optional — leave empty for no
            deductions.
          </DialogDescription>
        </DialogHeader>

        {unitLabel ? (
          <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Unit
            </p>
            <p className="mt-0.5 text-sm font-medium text-slate-900">
              {unitLabel}
            </p>
          </div>
        ) : null}

        <div className="space-y-3 py-1">
          <div className="flex items-center justify-between gap-3">
            <div>
              <Label className="text-slate-800">Recurring fees</Label>
              <p className="mt-0.5 text-xs text-slate-500">
                Name each fee yourself — management, cleaning, or any label.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="shrink-0 border-teal-200 text-teal-800 hover:bg-teal-50"
              onClick={addFee}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add fee
            </Button>
          </div>

          {fees.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/80 px-4 py-8 text-center">
              <p className="text-sm font-medium text-slate-700">No fees yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Fees are optional. Click Add fee to create a custom deduction.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-4 border-slate-200"
                onClick={addFee}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Add fee
              </Button>
            </div>
          ) : (
            <ul className="space-y-3">
              {fees.map((fee, idx) => (
                <li
                  key={idx}
                  className="space-y-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Label
                        htmlFor={`fee-name-${idx}`}
                        className="text-xs text-slate-600"
                      >
                        Fee name
                      </Label>
                      <Input
                        id={`fee-name-${idx}`}
                        placeholder="e.g. Management, Cleaning"
                        value={fee.name}
                        onChange={(e) =>
                          updateFee(idx, { name: e.target.value })
                        }
                        className="border-slate-200"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="mt-6 h-9 w-9 shrink-0 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      onClick={() => removeFee(idx)}
                      aria-label={`Remove fee ${idx + 1}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className="text-xs text-slate-600">
                        Amount type
                      </Label>
                      <Select
                        value={fee.type}
                        onValueChange={(v) =>
                          updateFee(idx, {
                            type: v as FeeAmountKind,
                          })
                        }
                      >
                        <SelectTrigger className="border-slate-200">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PERCENTAGE">
                            Percentage of rent
                          </SelectItem>
                          <SelectItem value="FIXED">{`Fixed amount (${currencySymbol()})`}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label
                        htmlFor={`fee-value-${idx}`}
                        className="text-xs text-slate-600"
                      >
                        {fee.type === "PERCENTAGE" ? "Percent (%)" : `Amount (${currencySymbol()})`}
                      </Label>
                      <Input
                        id={`fee-value-${idx}`}
                        type="number"
                        min={0}
                        max={fee.type === "PERCENTAGE" ? 100 : undefined}
                        step="0.01"
                        placeholder={
                          fee.type === "PERCENTAGE" ? "e.g. 10" : "e.g. 50.00"
                        }
                        value={fee.value}
                        onChange={(e) =>
                          updateFee(idx, { value: e.target.value })
                        }
                        className="border-slate-200 tabular-nums"
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {formError ? (
            <p className="rounded-md border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
              {formError}
            </p>
          ) : null}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            className="border-slate-200"
            disabled={feeMutation.isPending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="bg-slate-900 text-white hover:bg-slate-800"
            disabled={feeMutation.isPending || !unitId}
            onClick={handleSave}
          >
            {feeMutation.isPending && (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            )}
            Save fees
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
