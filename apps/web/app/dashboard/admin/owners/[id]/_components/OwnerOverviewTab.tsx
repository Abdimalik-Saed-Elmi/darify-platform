"use client";

import { Building2, ChevronRight, Home, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import type { OwnerSummary } from "./types";

function CountBar({
  rented,
  ownerOccupied,
  vacant,
  total,
}: {
  rented: number;
  ownerOccupied: number;
  vacant: number;
  total: number;
}) {
  if (total === 0) return null;
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div className="bg-slate-500" style={{ width: pct(rented) }} />
      <div className="bg-teal-500" style={{ width: pct(ownerOccupied) }} />
      <div className="bg-amber-400" style={{ width: pct(vacant) }} />
    </div>
  );
}

function Legend({ className, label, value }: { className: string; label: string; value: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
      <span className={`h-2 w-2 rounded-full ${className}`} />
      {label}
      <span className="font-semibold tabular-nums text-slate-900">{value}</span>
    </span>
  );
}

/** Units grouped by Building with rented / owner-occupied / vacant counts. */
export function OwnerOverviewTab({
  summary,
  onOpenBuilding,
  onAssignUnits,
}: {
  summary: OwnerSummary;
  onOpenBuilding: (buildingId: string) => void;
  onAssignUnits: () => void;
}) {
  const { buildings, units, serviceCharge } = summary;

  if (units.total === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center shadow-sm">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 ring-1 ring-slate-200">
          <Home className="h-7 w-7 text-slate-400" />
        </div>
        <h3 className="text-sm font-semibold text-slate-900">No units owned yet</h3>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          Assign units to {summary.owner.name} to see them grouped by building.
        </p>
        <Button
          type="button"
          className="mt-4 bg-slate-900 text-white hover:bg-slate-800"
          onClick={onAssignUnits}
        >
          <UserPlus className="mr-1.5 h-4 w-4" />
          Assign units
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <Legend className="bg-slate-500" label="Rented" value={units.rented} />
          <Legend className="bg-teal-500" label="Owner-occupied" value={units.ownerOccupied} />
          <Legend className="bg-amber-400" label="Vacant" value={units.vacant} />
        </div>
        <p className="text-xs text-slate-500">
          Monthly owner service charge:{" "}
          <span className="font-semibold tabular-nums text-slate-900">
            {formatMoney(serviceCharge.monthlyTotal)}
          </span>
          {serviceCharge.unitsWithoutRate > 0 && (
            <span className="text-amber-600">
              {" "}
              · {serviceCharge.unitsWithoutRate} unit
              {serviceCharge.unitsWithoutRate === 1 ? "" : "s"} without a rate
            </span>
          )}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {buildings.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => onOpenBuilding(b.id)}
            className="group flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-all hover:border-slate-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                  <Building2 className="h-4 w-4 text-slate-600" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">{b.name}</p>
                  <p className="text-xs text-slate-500">
                    {b.total} unit{b.total === 1 ? "" : "s"}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 transition-colors group-hover:text-slate-500" />
            </div>
            <CountBar {...b} />
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                { label: "Rented", value: b.rented },
                { label: "Owner-occ.", value: b.ownerOccupied },
                { label: "Vacant", value: b.vacant },
              ].map((c) => (
                <div key={c.label} className="rounded-lg bg-slate-50 px-2 py-1.5">
                  <p className="text-base font-bold tabular-nums text-slate-900">{c.value}</p>
                  <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    {c.label}
                  </p>
                </div>
              ))}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
