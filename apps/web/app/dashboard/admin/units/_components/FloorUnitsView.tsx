"use client";

import { compareUnitNumbers } from "@/lib/unit-order";
import Link from "@/lib/portal-link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Building2,
  ChevronLeft,
  Home,
  Layers,
  PlusIcon,
} from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { UnitTypeRow } from "@/app/dashboard/admin/unit-types/_components/types";
import { columns, filterOptions } from "./Column";
import type { UnitRow } from "./types";
import {
  OCCUPANCY_LABELS,
  unitOccupancy,
  type Occupancy,
} from "@/lib/occupancy";

interface Props {
  buildingId: string;
  floorNumber: number;
}

export function FloorUnitsView({ buildingId, floorNumber }: Props) {
  const { data: units = [], isLoading, error } = useQuery({
    queryKey: ["units", "floor", buildingId, floorNumber],
    queryFn: async () => {
      const params = new URLSearchParams({
        buildingId,
        floorNumber: String(floorNumber),
        page: "1",
        limit: "100",
      });
      const response = await apiFetch<UnitRow[]>(
        `/api/v1/admin/units?${params}`,
      );
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to fetch units");
      }
      const list = response.data ?? [];
      return list.sort((a, b) => compareUnitNumbers(a.unitNumber, b.unitNumber));
    },
    staleTime: 30 * 1000,
  });

  const { data: unitTypes = [] } = useQuery({
    queryKey: ["unit-types", "options"],
    queryFn: async () => {
      const response = await apiFetch<UnitTypeRow[]>(
        "/api/v1/admin/unit-types?limit=100&isActive=true",
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to load unit types",
        );
      }
      return (response.data ?? []).filter((t) => t.isActive);
    },
    staleTime: 60 * 1000,
  });

  const buildingName = units[0]?.building?.name;
  const statusCounts = useMemo(() => {
    const counts: Record<Occupancy, number> = {
      RENTED: 0,
      OWNER_OCCUPIED: 0,
      VACANT: 0,
    };
    for (const unit of units) counts[unitOccupancy(unit)] += 1;
    return counts;
  }, [units]);

  const floorUnitColumns = useMemo(
    () => columns.filter((col) => col.id !== "building"),
    [],
  );

  const tableFilterOptions = useMemo(
    () => ({
      ...filterOptions,
      details: [
        { label: "No type", value: "__none__" },
        ...unitTypes.map((t) => ({ label: t.name, value: t.id })),
      ],
    }),
    [unitTypes],
  );

  if (error) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">Could not load floor</h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          {(error as Error).message}
        </p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href="/dashboard/admin/units">
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to floors
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Button variant="ghost" size="sm" className="-ml-2 mb-2 h-8 px-2 text-slate-600" asChild>
            <Link href="/dashboard/admin/units">
              <ChevronLeft className="mr-1 h-4 w-4" />
              All floors
            </Link>
          </Button>
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white shadow-sm">
              <Layers className="h-5 w-5 text-slate-600" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                Floor {floorNumber}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500">
                {buildingName && (
                  <span className="inline-flex items-center gap-1">
                    <Building2 className="h-3.5 w-3.5" />
                    {buildingName}
                  </span>
                )}
                {!isLoading && (
                  <>
                    <span className="text-slate-300">·</span>
                    <span>
                      {units.length}{" "}
                      {units.length === 1 ? "apartment" : "apartments"}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>
        </div>

        <Link
          href="/dashboard/admin/units/new"
          className="inline-flex shrink-0 items-center justify-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800"
        >
          <PlusIcon className="mr-2 h-4 w-4" />
          Add apartments
        </Link>
      </div>

      {!isLoading && units.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {(Object.keys(OCCUPANCY_LABELS) as Occupancy[]).map(
            (status) => (
              <span
                key={status}
                className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                {OCCUPANCY_LABELS[status]}: {statusCounts[status]}
              </span>
            ),
          )}
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : units.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Home className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">No apartments on this floor</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Units assigned to floor {floorNumber} in this building will appear here.
            </p>
          </div>
        ) : (
          <DataTable
            columns={floorUnitColumns}
            dateFilter
            data={units}
            searchColumn="unitNumber"
            filterColumn="details"
            filterOptions={tableFilterOptions}
            filterTitle="Unit Type"
            variant="clean"
            getRowHref={(row) => `/dashboard/admin/units/${row.id}`}
          />
        )}
      </div>
    </div>
  );
}
