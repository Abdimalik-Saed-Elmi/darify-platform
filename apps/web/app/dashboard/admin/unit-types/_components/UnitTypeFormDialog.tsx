"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { currencySymbol } from "@/lib/money";
import {
  EMPTY_UNIT_TYPE_FORM,
  type UnitTypeFormValues,
} from "./types";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  initialValues?: UnitTypeFormValues;
  showActiveToggle?: boolean;
  isPending?: boolean;
  onSubmit: (values: UnitTypeFormValues) => void;
};

export function UnitTypeFormDialog({
  open,
  onOpenChange,
  title,
  description,
  initialValues,
  showActiveToggle = false,
  isPending,
  onSubmit,
}: Props) {
  const [form, setForm] = useState<UnitTypeFormValues>(
    initialValues ?? EMPTY_UNIT_TYPE_FORM,
  );
  const [error, setError] = useState<string | null>(null);
  const [rateError, setRateError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm(initialValues ?? EMPTY_UNIT_TYPE_FORM);
      setError(null);
      setRateError(null);
    }
  }, [open, initialValues]);

  const setField = <K extends keyof UnitTypeFormValues>(
    key: K,
    value: UnitTypeFormValues[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError("Name is required");
      return;
    }
    const rate = form.serviceChargeRate.trim();
    if (rate && (Number.isNaN(Number(rate)) || Number(rate) < 0)) {
      setRateError("Service charge rate must be 0 or more");
      return;
    }
    setError(null);
    setRateError(null);
    onSubmit(form);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ut-name">
              Name <span className="text-red-500">*</span>
            </Label>
            <Input
              id="ut-name"
              value={form.name}
              onChange={(e) => setField("name", e.target.value)}
              placeholder="e.g. 2+1"
              autoFocus
            />
            {error ? <p className="text-xs text-red-600">{error}</p> : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ut-rooms">Rooms</Label>
              <Input
                id="ut-rooms"
                type="number"
                min={0}
                value={form.rooms}
                onChange={(e) => setField("rooms", e.target.value)}
                placeholder="3"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ut-bathrooms">Bathrooms</Label>
              <Input
                id="ut-bathrooms"
                type="number"
                min={0}
                value={form.bathrooms}
                onChange={(e) => setField("bathrooms", e.target.value)}
                placeholder="2"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ut-laundry">Laundry rooms</Label>
              <Input
                id="ut-laundry"
                type="number"
                min={0}
                value={form.laundryRooms}
                onChange={(e) => setField("laundryRooms", e.target.value)}
                placeholder="1"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ut-kitchens">Kitchens</Label>
              <Input
                id="ut-kitchens"
                type="number"
                min={0}
                value={form.kitchens}
                onChange={(e) => setField("kitchens", e.target.value)}
                placeholder="1"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ut-size">Unit size (m²)</Label>
            <Input
              id="ut-size"
              type="number"
              min={0}
              step={0.01}
              value={form.unitSizeSm}
              onChange={(e) => setField("unitSizeSm", e.target.value)}
              placeholder="132.06"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ut-service-charge">
              Owner service charge rate ({currencySymbol()}/month)
            </Label>
            <Input
              id="ut-service-charge"
              type="number"
              min={0}
              step={0.01}
              value={form.serviceChargeRate}
              onChange={(e) => {
                setField("serviceChargeRate", e.target.value);
                setRateError(null);
              }}
              placeholder="e.g. 50"
            />
            {rateError ? (
              <p className="text-xs text-red-600">{rateError}</p>
            ) : (
              <p className="text-xs text-slate-500">
                Billed to the Owner each month for every Unit of this type
                (unless the Unit has its own override). Not the Service Fee
                taken from rent. Leave empty for no rate.
              </p>
            )}
          </div>

          {showActiveToggle ? (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5">
              <div>
                <p className="text-sm font-medium text-slate-800">Active</p>
                <p className="text-xs text-slate-500">
                  Inactive types stay hidden from new assignments
                </p>
              </div>
              <Switch
                checked={form.isActive}
                onCheckedChange={(v) => setField("isActive", v)}
              />
            </div>
          ) : null}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
