"use client";

// Follows: app/dashboard/global/(pages)/modules/_components/ModuleSwitchPage.tsx (catalogue row 36:
// header and breadcrumb, a table of the platform's own records, adminToast, a reason dialog).
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Layers, Plus } from "lucide-react";
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink,
  BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { formatMoney } from "@/lib/money";
import {
  allowanceWords, changePricing, createPlan, fetchPlans, PLANS_KEY, retirePlan, unretirePlan, type Plan,
} from "./plans-api";
import { PlanPricingDialog, type PricingDraft } from "./PlanPricingDialog";

/**
 * THE PLANS SCREEN (the owner, PLATFORM.md section 3: "Pricing lives on a screen, not in the code").
 *
 * Its four rules are visible on it rather than hidden behind it:
 *
 *   1. a plan is **retired**, never deleted - there is no delete button on this screen, because
 *      there is no delete route behind it;
 *   2. a price change is a **new version** and moves nobody's bill - the dialog says so, and the
 *      version column shows how many there have been;
 *   3. **how many companies are on each plan** is a column, because "a plan nobody has chosen in six
 *      months is a pricing question" and nobody can ask it from a screen that does not say;
 *   4. discounts are **not here**: they are overrides on one company (item 3).
 *
 * And no allowance is ever printed as a number below zero: "Unlimited is the word Unlimited."
 */
export function PlansPage() {
  const queryClient = useQueryClient();
  const [dialogFor, setDialogFor] = useState<Plan | null | undefined>(undefined);

  const { data, isLoading, error } = useQuery({ queryKey: PLANS_KEY, queryFn: fetchPlans });
  const plans = data?.plans ?? [];

  const done = (title: string) => {
    adminToast({ title });
    setDialogFor(undefined);
    void queryClient.invalidateQueries({ queryKey: PLANS_KEY });
  };
  const failed = (e: Error) => adminToast({ title: "That did not save", description: e.message, variant: "destructive" });

  const saveMutation = useMutation({
    mutationFn: async (draft: PricingDraft) => {
      const res = dialogFor ? await changePricing(dialogFor.id, draft) : await createPlan(draft);
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: () => done(dialogFor ? "A new version of the plan is live" : "The plan is created"),
    onError: failed,
  });

  const retireMutation = useMutation({
    mutationFn: async (plan: Plan) => {
      const res = plan.retired ? await unretirePlan(plan.id) : await retirePlan(plan.id);
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: () => done("The plan's availability is changed"),
    onError: failed,
  });

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="/dashboard/global">Platform</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>Plans</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-semibold text-slate-900">
              <Layers className="h-5 w-5 text-slate-500" />
              Plans
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              What a company is sold: a price, the buildings included, and what one more building costs. Buildings are
              the only thing counted for money.
            </p>
          </div>
          <Button type="button" onClick={() => setDialogFor(null)} className="gap-2">
            <Plus className="h-4 w-4" />
            New plan
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">The price list</CardTitle>
            <CardDescription>
              Changing a price creates a new version. The companies already on a plan keep paying what they joined on
              until you move them, one at a time.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? <p className="text-sm text-slate-500">Loading…</p> : null}
            {error ? <p className="text-sm text-red-600">{(error as Error).message}</p> : null}
            {!isLoading && !error && plans.length === 0 ? (
              <p className="text-sm text-slate-500">No plans yet. The first one you create is version 1 of its own price list.</p>
            ) : null}
            {plans.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Plan</TableHead>
                    <TableHead className="text-right">Per month</TableHead>
                    <TableHead className="text-right">Setup</TableHead>
                    <TableHead>Buildings included</TableHead>
                    <TableHead className="text-right">Extra building</TableHead>
                    <TableHead>Staff logins</TableHead>
                    <TableHead className="text-right">Companies on it</TableHead>
                    <TableHead>Version</TableHead>
                    <TableHead className="text-right">…</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {plans.map((p) => (
                    <TableRow key={p.id} className={p.retired ? "opacity-70" : undefined}>
                      <TableCell className="font-medium text-slate-900">
                        {p.name}
                        {p.retired ? (
                          <Badge variant="outline" className="ml-2 border-amber-200 bg-amber-50 text-amber-800">
                            Retired{p.retiredAt ? ` ${format(new Date(p.retiredAt), "d MMM yyyy")}` : ""}
                          </Badge>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(p.monthlyPrice)}</TableCell>
                      <TableCell className="text-right tabular-nums">{p.setupPrice ? formatMoney(p.setupPrice) : "—"}</TableCell>
                      <TableCell>{allowanceWords(p.maxBuildings, "building")}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {p.pricePerExtraBuilding ? `${formatMoney(p.pricePerExtraBuilding)} / month` : "—"}
                      </TableCell>
                      <TableCell>{allowanceWords(p.maxStaffUsers, "staff login")}</TableCell>
                      <TableCell className="text-right tabular-nums">{p.companiesOnPlan}</TableCell>
                      <TableCell className="tabular-nums">v{p.currentVersion}</TableCell>
                      <TableCell className="space-x-2 text-right">
                        <Button type="button" variant="outline" size="sm" className="border-slate-200" disabled={p.retired} onClick={() => setDialogFor(p)}>
                          Re-price
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="border-slate-200"
                          disabled={retireMutation.isPending}
                          onClick={() => retireMutation.mutate(p)}
                        >
                          {p.retired ? "Put back on sale" : "Retire"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
            <p className="mt-4 text-xs text-slate-500">
              Retiring a plan takes it off the list a new company can be put on. Every company already on it keeps it,
              at the version they joined. Nothing is deleted.
            </p>
          </CardContent>
        </Card>

        {plans.some((p) => (p.versions?.length ?? 0) > 1) ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Price history</CardTitle>
              <CardDescription>Every version, with the reason it was made. A company pays the version it is pinned to.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {plans
                .filter((p) => (p.versions?.length ?? 0) > 1)
                .map((p) => (
                  <div key={p.id}>
                    <h3 className="text-sm font-medium text-slate-900">{p.name}</h3>
                    <ul className="mt-1 space-y-1 text-sm text-slate-600">
                      {(p.versions ?? []).map((v) => (
                        <li key={v.id} className="tabular-nums">
                          v{v.version} · {formatMoney(v.monthlyPrice)} / month · {allowanceWords(v.maxBuildings, "building")} ·{" "}
                          {format(new Date(v.effectiveFrom), "d MMM yyyy")} — <span className="text-slate-500">{v.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </CardContent>
          </Card>
        ) : null}
      </div>

      <PlanPricingDialog
        open={dialogFor !== undefined}
        onOpenChange={(open) => !open && setDialogFor(undefined)}
        plan={dialogFor}
        pending={saveMutation.isPending}
        onConfirm={(draft) => saveMutation.mutate(draft)}
      />
    </main>
  );
}
