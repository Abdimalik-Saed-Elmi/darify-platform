"use client";

// Follows: app/dashboard/admin/units/_components/List.tsx (catalogue row 19)
// StatCard is written inline in the units list (and copied locally here, pattern 1).
// The listing read carries unitId only, so the unit label is a second read of GET /units (R9-9 default b).

import React, { useMemo } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon, Tag, Megaphone, Handshake, KeyRound } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { cn } from "@/lib/utils";
import { fetchAllUnits } from "@/app/dashboard/admin/units/_components/floor-utils";
import { buildColumns, filterOptions } from "./Column";
import { useListings } from "./listing-api";
import { useSalesUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { joinUnit } from "./types";

function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  iconClass,
}: {
  label: string;
  value: number | string;
  sub?: string;
  icon: React.ElementType;
  iconClass?: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
          {sub && <p className="mt-0.5 truncate text-xs text-slate-500">{sub}</p>}
        </div>
        <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-100", iconClass)}>
          <Icon className="h-4 w-4 text-slate-600" />
        </div>
      </div>
    </div>
  );
}

export function ListingList() {
  const router = useRouter();
  const { readOnly } = useSalesUse();
  const listingsQuery = useListings();
  const unitsQuery = useQuery({ queryKey: ["units", "all"], queryFn: fetchAllUnits, staleTime: 30 * 1000 });

  const isLoading = listingsQuery.isLoading || unitsQuery.isLoading;
  const error = listingsQuery.error ?? unitsQuery.error;

  const rows = useMemo(() => {
    const byId = new Map((unitsQuery.data ?? []).map((u) => [u.id, u]));
    return (listingsQuery.data ?? []).map((l) => joinUnit(l, byId.get(l.unitId)));
  }, [listingsQuery.data, unitsQuery.data]);

  const columns = useMemo(() => buildColumns(readOnly), [readOnly]);

  const stats = useMemo(
    () => ({
      total: rows.length,
      listed: rows.filter((r) => r.state === "LISTED").length,
      underOffer: rows.filter((r) => r.state === "UNDER_OFFER").length,
      tenanted: rows.filter((r) => r.possession === "SUBJECT_TO_TENANCY" && ["DRAFT", "LISTED", "UNDER_OFFER"].includes(r.state)).length,
    }),
    [rows],
  );

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Error loading listings: {(error as Error).message}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Listings</h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Apartments and plots offered for sale — asking price, state, and whether a tenant is in possession.
          </p>
        </div>

        {!readOnly ? (
          <Link
            href="/dashboard/admin/real-estate/listings/new"
            className="inline-flex shrink-0 items-center justify-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
          >
            <PlusIcon className="mr-2 h-4 w-4" />
            New Listing
          </Link>
        ) : null}
      </div>

      {!isLoading && rows.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Total listings" value={stats.total} icon={Tag} />
          <StatCard label="Listed" value={stats.listed} icon={Megaphone} iconClass="bg-sky-50 [&_svg]:text-sky-600" />
          <StatCard label="Under offer" value={stats.underOffer} icon={Handshake} iconClass="bg-amber-50 [&_svg]:text-amber-600" />
          <StatCard
            label="Subject to tenancy"
            value={stats.tenanted}
            sub="Open listings with a tenant in place"
            icon={KeyRound}
          />
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Tag className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">No listings yet</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Put a unit in sales inventory, then list it with an asking price — it will appear here.
            </p>
            {!readOnly ? (
              <button
                type="button"
                onClick={() => router.push("/dashboard/admin/real-estate/listings/new")}
                className="mt-4 inline-flex items-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
              >
                <PlusIcon className="mr-2 h-4 w-4" />
                Add first listing
              </button>
            ) : null}
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={rows}
            searchColumn="unitNumber"
            searchPlaceholder="Search by unit..."
            filterColumn="status"
            filterOptions={filterOptions}
            filterTitle="State"
            variant="clean"
            getRowHref={(row) => `/dashboard/admin/real-estate/listings/${row.id}`}
          />
        )}
      </div>
    </div>
  );
}
