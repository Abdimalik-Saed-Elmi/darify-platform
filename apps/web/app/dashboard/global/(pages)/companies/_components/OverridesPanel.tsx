"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { formatMoney } from "@/lib/money";
import {
  fetchOverrides, grantOverride, overrideWords, overridesKey, revokeOverride,
  type CompanyOverride, type GrantInput,
} from "./overrides-api";

/**
 * WHAT WE GAVE THIS COMPANY, AND WHAT IT PAYS (item 3; the owner, PLATFORM.md section 2).
 *
 *   "An Override is what we give this one company on top of their plan: a discount, extra buildings,
 *    a module they did not buy, a trial end date. It is a record with a reason and a date, never an
 *    edited plan."
 *
 * So this panel has no edit. An override is granted, and it is revoked with its own reason - and
 * both are shown, because the point of a record is that it can be read afterwards.
 *
 * The figure at the top is the API's own calculation, not this screen's: the sentence a client is
 * told has to come from one place.
 */
export function OverridesPanel({ companyId }: { companyId: string }) {
  const queryClient = useQueryClient();
  const [grantOpen, setGrantOpen] = useState(false);
  const [revoking, setRevoking] = useState<CompanyOverride | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [draft, setDraft] = useState<GrantInput>({ kind: "discount_amount", amount: 0, reason: "" });

  const { data, isLoading, error } = useQuery({ queryKey: overridesKey(companyId), queryFn: () => fetchOverrides(companyId, true) });
  const overrides = data?.overrides ?? [];
  const billing = data?.billing;
  const live = overrides.filter((o) => !o.revokedAt);
  const past = overrides.filter((o) => o.revokedAt);

  const after = (title: string) => {
    adminToast({ title });
    setGrantOpen(false);
    setRevoking(null);
    setRevokeReason("");
    setDraft({ kind: "discount_amount", amount: 0, reason: "" });
    void queryClient.invalidateQueries({ queryKey: overridesKey(companyId) });
  };
  const failed = (e: Error) => adminToast({ title: "That did not save", description: e.message, variant: "destructive" });

  const grantMutation = useMutation({
    mutationFn: async () => {
      const res = await grantOverride(companyId, draft);
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: () => after("The override is granted"),
    onError: failed,
  });

  const revokeMutation = useMutation({
    mutationFn: async () => {
      const res = await revokeOverride(revoking!.id, revokeReason.trim());
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: () => after("The override is revoked"),
    onError: failed,
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="text-base">What they pay, and what we gave them</CardTitle>
          <CardDescription>
            An override is a record with a reason and a date — never an edit to the plan, because editing a plan
            changes it for every company on it.
          </CardDescription>
        </div>
        <Button type="button" size="sm" onClick={() => setGrantOpen(true)}>
          Grant an override
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? <p className="text-sm text-slate-500">Loading…</p> : null}
        {error ? <p className="text-sm text-red-600">{(error as Error).message}</p> : null}

        {billing ? (
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
            <p className="font-medium text-slate-900">
              {billing.plan ? `${billing.plan.name}${billing.plan.version ? ` (v${billing.plan.version})` : ""}` : "No plan"} ·{" "}
              <span className="tabular-nums">{formatMoney(billing.effectiveMonthly)}</span> a month
            </p>
            <ul className="mt-1 space-y-0.5 text-slate-600">
              <li>
                {billing.unlimitedBuildings
                  ? `${billing.buildingsUsed} buildings, unlimited allowance`
                  : `${billing.buildingsUsed} of ${billing.buildingAllowance} buildings${billing.extraBuildingsGranted ? ` (${billing.extraBuildingsGranted} granted)` : ""}`}
                {billing.buildingsOverAllowance > 0
                  ? ` — ${billing.buildingsOverAllowance} over, charged ${formatMoney(billing.extraBuildingCharge)}`
                  : ""}
              </li>
              {billing.pinned ? (
                <li className="tabular-nums">
                  Plan price {formatMoney(billing.pinned.monthlyPrice)}
                  {billing.discountPercent ? ` · less ${billing.discountPercent}%` : ""}
                  {billing.discountAmount ? ` · less ${formatMoney(billing.discountAmount)}` : ""}
                </li>
              ) : null}
              {billing.listPrice && billing.pinned && billing.listPrice.monthlyPrice !== billing.pinned.monthlyPrice ? (
                <li className="text-slate-500">
                  The plan now lists at {formatMoney(billing.listPrice.monthlyPrice)}; this company stays on what it
                  joined until somebody moves it.
                </li>
              ) : null}
            </ul>
          </div>
        ) : null}

        {live.length ? (
          <ul className="space-y-2">
            {live.map((o) => (
              <li key={o.id} className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-slate-200 p-3 text-sm">
                <div>
                  <p className="font-medium text-slate-900">{overrideWords(o)}</p>
                  <p className="text-slate-600">{o.reason}</p>
                  <p className="text-xs text-slate-500">
                    From {format(new Date(o.startsOn), "d MMM yyyy")}
                    {o.endsOn ? ` until ${format(new Date(o.endsOn), "d MMM yyyy")}` : " until revoked"}
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" className="border-slate-200" onClick={() => setRevoking(o)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          !isLoading && <p className="text-sm text-slate-500">Nothing granted on top of their plan.</p>
        )}

        {past.length ? (
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Revoked</h4>
            <ul className="mt-1 space-y-1 text-sm text-slate-600">
              {past.map((o) => (
                <li key={o.id}>
                  <span className="line-through">{overrideWords(o)}</span> — {o.reason}
                  <span className="text-slate-500">
                    {" "}· revoked {o.revokedAt ? format(new Date(o.revokedAt), "d MMM yyyy") : ""}: {o.revokedReason}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>

      <Dialog open={grantOpen} onOpenChange={setGrantOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Grant an override</DialogTitle>
            <DialogDescription>On top of their plan, with a reason that will still make sense next year.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="override-kind">What</Label>
              <Select value={draft.kind} onValueChange={(v) => setDraft({ kind: v as GrantInput["kind"], reason: draft.reason })}>
                <SelectTrigger id="override-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="discount_amount">Money off every month</SelectItem>
                  <SelectItem value="discount_percent">Per cent off every month</SelectItem>
                  <SelectItem value="extra_buildings">Extra buildings</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {draft.kind === "discount_amount" ? (
              <div className="space-y-1.5">
                <Label htmlFor="override-amount">How much, per month</Label>
                <Input id="override-amount" type="number" value={String(draft.amount ?? 0)} onChange={(e) => setDraft((d) => ({ ...d, amount: Number(e.target.value) }))} />
              </div>
            ) : null}
            {draft.kind === "discount_percent" ? (
              <div className="space-y-1.5">
                <Label htmlFor="override-percent">Per cent</Label>
                <Input id="override-percent" type="number" value={String(draft.percent ?? 0)} onChange={(e) => setDraft((d) => ({ ...d, percent: Number(e.target.value) }))} />
              </div>
            ) : null}
            {draft.kind === "extra_buildings" ? (
              <div className="space-y-1.5">
                <Label htmlFor="override-buildings">How many buildings</Label>
                <Input id="override-buildings" type="number" value={String(draft.buildings ?? 0)} onChange={(e) => setDraft((d) => ({ ...d, buildings: Number(e.target.value) }))} />
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="override-ends">Until (optional)</Label>
              <Input id="override-ends" type="date" onChange={(e) => setDraft((d) => ({ ...d, endsOn: e.target.value ? new Date(e.target.value).toISOString() : undefined }))} />
              <p className="text-xs text-slate-500">Leave it empty and it runs until somebody revokes it.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="override-reason">
                Why <span className="text-red-500">*</span>
              </Label>
              <Textarea id="override-reason" value={draft.reason} onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))} rows={2} placeholder="e.g. Signed three buildings at once" />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setGrantOpen(false)} disabled={grantMutation.isPending}>
              Cancel
            </Button>
            <Button type="button" onClick={() => grantMutation.mutate()} disabled={!draft.reason.trim() || grantMutation.isPending}>
              {grantMutation.isPending ? "Saving…" : "Grant it"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!revoking} onOpenChange={(open) => !open && setRevoking(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Revoke this override</DialogTitle>
            <DialogDescription>
              {revoking ? `${overrideWords(revoking)} — granted for: ${revoking.reason}` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="revoke-reason">
              Why <span className="text-red-500">*</span>
            </Label>
            <Textarea id="revoke-reason" value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} rows={2} placeholder="e.g. Introductory period over" />
            <p className="text-xs text-slate-500">The original terms stay readable; this is recorded beside them.</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRevoking(null)} disabled={revokeMutation.isPending}>
              Cancel
            </Button>
            <Button type="button" onClick={() => revokeMutation.mutate()} disabled={!revokeReason.trim() || revokeMutation.isPending}>
              {revokeMutation.isPending ? "Saving…" : "Revoke it"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
