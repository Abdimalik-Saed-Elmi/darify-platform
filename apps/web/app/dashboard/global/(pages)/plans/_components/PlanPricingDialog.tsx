"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { allowanceWords, type Plan, type PricingInput } from "./plans-api";

/**
 * A PRICE IS A DECISION, SO IT CARRIES ITS REASON (the owner, PLATFORM.md section 3).
 *
 * The same dialog creates a plan and re-prices one, because a person is doing the same thing in both
 * cases: setting what something costs and saying why. On a re-price it says in one line what will
 * NOT happen - no company's bill moves - because that is the rule most likely to be misread:
 *
 *   "Changing a plan's price does not silently change what a company pays. A price change creates a
 *    new version; existing companies stay on the version they joined on until somebody moves them,
 *    deliberately, with a date."
 */
export type PricingDraft = PricingInput & { name: string; reason: string };

const EMPTY: PricingDraft = {
  name: "",
  monthlyPrice: 0,
  setupPrice: 0,
  pricePerExtraBuilding: 0,
  maxBuildings: 5,
  maxStaffUsers: -1,
  reason: "",
};

export function PlanPricingDialog({
  open,
  onOpenChange,
  plan,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Absent: a new plan. Present: a new version of that plan. */
  plan?: Plan | null;
  pending?: boolean;
  onConfirm: (draft: PricingDraft) => void;
}) {
  const [draft, setDraft] = useState<PricingDraft>(EMPTY);
  const [touched, setTouched] = useState(false);

  // Fill from the plan the first time the dialog is opened for it.
  if (open && !touched) {
    setTouched(true);
    setDraft(
      plan
        ? {
            name: plan.name,
            monthlyPrice: plan.monthlyPrice,
            setupPrice: plan.setupPrice,
            pricePerExtraBuilding: plan.pricePerExtraBuilding,
            maxBuildings: plan.maxBuildings,
            maxStaffUsers: plan.maxStaffUsers,
            reason: "",
          }
        : EMPTY,
    );
  }
  if (!open && touched) setTouched(false);

  const num = (key: keyof PricingInput) => ({
    value: String(draft[key]),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft((d) => ({ ...d, [key]: Number(e.target.value) })),
    type: "number",
    disabled: pending,
  });

  const ready = draft.reason.trim().length > 0 && (plan ? true : draft.name.trim().length > 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{plan ? `Re-price ${plan.name}` : "New plan"}</DialogTitle>
          <DialogDescription>
            {plan
              ? `This becomes version ${plan.currentVersion + 1}. No company's bill changes: the ${plan.companiesOnPlan} ${plan.companiesOnPlan === 1 ? "company" : "companies"} on this plan stay on the version they joined, until you move them one at a time.`
              : "What a new company will be sold. Buildings are the only thing counted for money."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {!plan ? (
            <div className="space-y-1.5">
              <Label htmlFor="plan-name">Name</Label>
              <Input id="plan-name" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="Growth" disabled={pending} />
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="plan-monthly">Price per month</Label>
              <Input id="plan-monthly" {...num("monthlyPrice")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="plan-setup">One-off setup</Label>
              <Input id="plan-setup" {...num("setupPrice")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="plan-buildings">Buildings included</Label>
              <Input id="plan-buildings" {...num("maxBuildings")} />
              <p className="text-xs text-slate-500">{allowanceWords(draft.maxBuildings, "building")}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="plan-extra">Per extra building, per month</Label>
              <Input id="plan-extra" {...num("pricePerExtraBuilding")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="plan-staff">Staff logins</Label>
              <Input id="plan-staff" {...num("maxStaffUsers")} />
              <p className="text-xs text-slate-500">{allowanceWords(draft.maxStaffUsers, "staff login")} · −1 means unlimited</p>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="plan-reason">
              Why <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="plan-reason"
              value={draft.reason}
              onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))}
              placeholder={plan ? "e.g. 2027 price list" : "e.g. The first price list"}
              rows={2}
              disabled={pending}
            />
            <p className="text-xs text-slate-500">Kept with the version, so anyone reading the price list later knows what this was.</p>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button type="button" onClick={() => onConfirm({ ...draft, reason: draft.reason.trim() })} disabled={!ready || pending}>
            {pending ? "Saving…" : plan ? "Save as a new version" : "Create the plan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
