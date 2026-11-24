"use client";

// Follows: app/dashboard/admin/financial/expenses/_components/ExpenseForm.tsx:277-569 (catalogue rows 1 and 2)
// Shape 1 of pattern 3: section cards in FinancialFormShell. Save is POST /associations (the API's verb).
// Quotas are typed in percent and sent as basis points, parsed with a local Math.round(n * 100) (pattern 10);
// the API checks that the quotas add up to 10,000 and answers in its own words.

import { useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers, Loader2, Settings2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { FinancialFormShell } from "@/app/dashboard/admin/financial/_components/FinancialFormShell";
import { fetchAllUnits } from "@/app/dashboard/admin/units/_components/floor-utils";
import { APPORTIONMENT_LABELS, type PeriodApportionment } from "./types";

/** "YYYY-MM-DD" in the viewer's calendar, for the date input. */
const toDateInput = (value: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
};

/** Percent typed by the user to basis points (10,000 = 100%). */
const basisPoints = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

export function AssociationForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [apportionment, setApportionment] = useState<PeriodApportionment>("WHOLE_PERIOD");
  const [effectiveFrom, setEffectiveFrom] = useState(toDateInput(new Date()));
  const [picked, setPicked] = useState<Record<string, string>>({});

  const { data: units = [], isLoading } = useQuery({
    queryKey: ["units", "all"],
    queryFn: fetchAllUnits,
  });

  const sortedUnits = useMemo(
    () =>
      [...units].sort((a, b) =>
        `${a.building?.name ?? ""} ${a.unitNumber}`.localeCompare(`${b.building?.name ?? ""} ${b.unitNumber}`, undefined, {
          numeric: true,
        }),
      ),
    [units],
  );

  const mutation = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error("Name is required");
      if (!effectiveFrom) throw new Error("Effective from is required");
      const quotas = Object.entries(picked).map(([unitId, pct]) => ({ unitId, basisPoints: basisPoints(pct) }));
      if (quotas.length === 0) throw new Error("At least one Unit with its quota is required");
      const res = await apiFetch<{ id: string }>("/api/v1/admin/associations", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          periodApportionment: apportionment,
          effectiveFrom,
          quotas,
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async (res) => {
      adminToast({ title: "Association created" });
      await queryClient.invalidateQueries({ queryKey: ["associations"] });
      router.push(res.data?.id ? `/dashboard/admin/associations/${res.data.id}` : "/dashboard/admin/associations");
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  return (
    <FinancialFormShell
      backHref="/dashboard/admin/associations"
      backLabel="Back to associations"
      title="New Association"
      subtitle="Register an owners' association with its units and their participation quotas."
    >
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-1">
          <div className="border-b border-slate-100 bg-linear-to-r from-orange-50 to-amber-50 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-orange-100">
                <Settings2 className="h-4 w-4 text-orange-600" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Association</h2>
                <p className="text-xs text-slate-500">Name & apportionment</p>
              </div>
            </div>
          </div>
          <div className="space-y-4 p-5">
            <div className="space-y-1.5">
              <Label htmlFor="assoc-name" className="text-sm font-medium text-slate-700">
                Name <span className="text-red-500">*</span>
              </Label>
              <Input
                id="assoc-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Waberi Heights Owners"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">Period apportionment</Label>
              <Select value={apportionment} onValueChange={(v) => setApportionment(v as PeriodApportionment)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(APPORTIONMENT_LABELS) as PeriodApportionment[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {APPORTIONMENT_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-slate-500">How a levy period is shared when an owner changes mid-period.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="assoc-from" className="text-sm font-medium text-slate-700">
                Effective from <span className="text-red-500">*</span>
              </Label>
              <DateInput id="assoc-from" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} required />
              <p className="text-xs text-slate-500">The day the units join and the first quota schedule takes effect.</p>
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
          <div className="border-b border-slate-100 bg-linear-to-r from-indigo-50 to-violet-50 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-100">
                <Layers className="h-4 w-4 text-indigo-600" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Units & participation quotas</h2>
                <p className="text-xs text-slate-500">Tick each unit and give its quota in percent; they must add up to 100%</p>
              </div>
            </div>
          </div>
          <div className="p-5">
            <form
              className="space-y-5"
              onSubmit={(e) => {
                e.preventDefault();
                mutation.mutate();
              }}
            >
              {isLoading ? (
                <p className="text-sm text-slate-500">Loading units…</p>
              ) : sortedUnits.length === 0 ? (
                <p className="text-sm text-slate-500">No units to add yet.</p>
              ) : (
                <ul className="max-h-[420px] space-y-2 overflow-auto">
                  {sortedUnits.map((u) => {
                    const on = u.id in picked;
                    return (
                      <li
                        key={u.id}
                        className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5"
                      >
                        <Checkbox
                          checked={on}
                          onCheckedChange={(v) =>
                            setPicked((p) => {
                              const next = { ...p };
                              if (v) next[u.id] = next[u.id] ?? "";
                              else delete next[u.id];
                              return next;
                            })
                          }
                          aria-label={`Include unit ${u.unitNumber}`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-900">Unit {u.unitNumber}</p>
                          <p className="truncate text-xs text-slate-500">
                            {[u.building?.name, `Floor ${u.floorNumber}`].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        <div className="relative w-28 shrink-0">
                          <Input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step="0.01"
                            disabled={!on}
                            value={picked[u.id] ?? ""}
                            onChange={(e) => setPicked((p) => ({ ...p, [u.id]: e.target.value }))}
                            placeholder="0.00"
                            className="pr-7 text-right font-mono tabular-nums"
                            aria-label={`Quota for unit ${u.unitNumber} in percent`}
                          />
                          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                            %
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-4">
                <Button type="submit" className="bg-slate-900 hover:bg-slate-800" disabled={mutation.isPending}>
                  {mutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving…
                    </>
                  ) : (
                    "Save association"
                  )}
                </Button>
                <Button type="button" variant="outline" asChild>
                  <Link href="/dashboard/admin/associations">Cancel</Link>
                </Button>
              </div>
            </form>
          </div>
        </section>
      </div>
    </FinancialFormShell>
  );
}
