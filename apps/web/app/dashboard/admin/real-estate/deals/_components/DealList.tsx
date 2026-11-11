"use client";

// Follows: app/dashboard/admin/leases/_components/List.tsx (catalogue row 22): header with icon tile and count, primary
// action top right, a status tab strip, one white card holding the skeleton, the empty state or the DataTable.

import Link from "@/lib/portal-link";
import { useMemo, useState } from "react";
import { Handshake, PlusIcon } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { useSalesUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { cn } from "@/lib/utils";
import { buildDealColumns, type DealListRow } from "./DealColumns";
import { unitLabel, useDealParties, useDeals, usePartyNames, useUnitLabels } from "./deal-api";
import { DEAL_LIST_TABS, DEAL_LIST_TAB_LABELS, dealHref, ENDED_STATES, type DealListTab } from "./deal-types";

export function DealList() {
  const { readOnly } = useSalesUse();
  const [tab, setTab] = useState<DealListTab>("ALL");
  const { data: deals = [], isLoading, error } = useDeals();
  const unitIds = useMemo(() => deals.map((d) => d.unitId), [deals]);
  const units = useUnitLabels(unitIds);
  const parties = usePartyNames(unitIds);
  const dealParties = useDealParties(deals.map((d) => d.id));

  const rows: DealListRow[] = useMemo(
    () =>
      deals.map((d) => ({
        ...d,
        buyerName: dealParties.data?.[d.id]?.buyer || (parties.names.get(d.buyerPersonId) ?? ""),
        unitText: unitLabel(units.data?.[d.unitId]) || dealParties.data?.[d.id]?.unitNumber || "",
      })),
    [deals, parties.names, units.data, dealParties.data],
  );
  const shown = useMemo(
    () => rows.filter((r) => (tab === "ALL" ? true : tab === "ENDED" ? ENDED_STATES.includes(r.state) : r.state === tab)),
    [rows, tab],
  );
  const columns = useMemo(() => buildDealColumns(), []);

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        Error loading deals: {(error as Error).message}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-800 ring-1 ring-inset ring-teal-600/10">
            <Handshake className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              Deals
              {!isLoading ? <span className="ml-2 text-sm font-medium tabular-nums text-slate-400">{deals.length}</span> : null}
            </h1>
            <p className="mt-0.5 max-w-xl text-sm text-slate-500">Offers, reservations and closings, with the deposit held on each.</p>
          </div>
        </div>
        {!readOnly ? (
        <Link
          href={dealHref.new}
          className="inline-flex h-9 shrink-0 items-center justify-center rounded-md bg-slate-900 px-3.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <PlusIcon className="mr-1.5 h-4 w-4" />
          New offer
        </Link>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5" role="tablist" aria-label="Deal status">
          {DEAL_LIST_TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                tab === t ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80" : "text-slate-500 hover:text-slate-800",
              )}
            >
              {DEAL_LIST_TAB_LABELS[t]}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="px-3 py-2">
            <DataTableSkeleton />
          </div>
        ) : deals.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
              <Handshake className="h-5 w-5 text-slate-400" />
            </div>
            <h2 className="text-sm font-semibold text-slate-900">No deals yet</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">An offer on a listed unit opens a deal.</p>
            <Link
              href={dealHref.new}
              className="mt-4 inline-flex h-9 items-center rounded-md bg-slate-900 px-3.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              <PlusIcon className="mr-1.5 h-4 w-4" />
              Record first offer
            </Link>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={shown}
            searchColumn="deal"
            searchPlaceholder="Search buyer or unit…"
            variant="clean"
            emptyMessage="No deals match this search."
            getRowHref={(row) => dealHref.detail(row.id)}
          />
        )}
      </div>
    </div>
  );
}
