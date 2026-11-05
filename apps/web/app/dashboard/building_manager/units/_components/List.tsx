"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import type { ColumnFiltersState, OnChangeFn } from "@tanstack/react-table";
import { Building2 } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { floorColumns } from "./FloorColumn";
import {
  fetchAllUnits,
  floorDetailPath,
  groupUnitsByFloor,
} from "./floor-utils";

function selectedBuildingId(columnFilters: ColumnFiltersState): string | null {
  const buildingFilter = columnFilters.find((f) => f.id === "building");
  if (!buildingFilter?.value) return null;
  if (Array.isArray(buildingFilter.value) && buildingFilter.value.length > 0) {
    return String(buildingFilter.value[0]);
  }
  return null;
}

function floorsForBuildingFilter<T extends { building: { id: string } }>(
  rows: T[],
  columnFilters: ColumnFiltersState,
): T[] {
  const buildingId = selectedBuildingId(columnFilters);
  if (!buildingId) return rows;
  return rows.filter((row) => row.building.id === buildingId);
}

export function UnitList() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const buildingFromUrl = searchParams.get("building") ?? "";

  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>(() =>
    buildingFromUrl ? [{ id: "building", value: [buildingFromUrl] }] : [],
  );

  const { data: units = [], isLoading, error } = useQuery({
    queryKey: ["manager", "units"],
    queryFn: fetchAllUnits,
    staleTime: 30 * 1000,
    gcTime: 5 * 60 * 1000,
  });

  const floors = useMemo(() => groupUnitsByFloor(units), [units]);

  const buildingFilterOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const floor of floors) {
      byId.set(floor.building.id, floor.building.name);
    }
    return Array.from(byId.entries())
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([id, name]) => ({ label: name, value: id }));
  }, [floors]);

  useEffect(() => {
    setColumnFilters((prev) => {
      const currentId = selectedBuildingId(prev);
      if (buildingFromUrl === (currentId ?? "")) return prev;
      if (!buildingFromUrl) {
        return prev.filter((f) => f.id !== "building");
      }
      return [
        ...prev.filter((f) => f.id !== "building"),
        { id: "building", value: [buildingFromUrl] },
      ];
    });
  }, [buildingFromUrl]);

  const handleColumnFiltersChange: OnChangeFn<ColumnFiltersState> = useCallback(
    (updater) => {
      setColumnFilters((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        const nextBuildingId = selectedBuildingId(next);
        const params = new URLSearchParams(searchParams.toString());
        if (nextBuildingId) {
          params.set("building", nextBuildingId);
        } else {
          params.delete("building");
        }
        const query = params.toString();
        router.replace(query ? `${pathname}?${query}` : pathname, {
          scroll: false,
        });
        return next;
      });
    },
    [pathname, router, searchParams],
  );

  const statsFloors = useMemo(
    () => floorsForBuildingFilter(floors, columnFilters),
    [floors, columnFilters],
  );

  const stats = useMemo(() => {
    const buildingIds = new Set(statsFloors.map((f) => f.building.id));
    return {
      floorCount: statsFloors.length,
      buildingCount: buildingIds.size,
      unitCount: statsFloors.reduce((sum, f) => sum + f.unitCount, 0),
    };
  }, [statsFloors]);

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Error loading apartments: {(error as Error).message}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Apartments
        </h1>
        <p className="mt-1 max-w-xl text-sm text-slate-500">
          Browse by building and floor — open a floor to see every apartment,
          its pricing, status, and photos.
        </p>
      </div>

      {!isLoading && floors.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Floors
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
              {stats.floorCount}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Buildings
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
              {stats.buildingCount}
            </p>
          </div>
          <div className="col-span-2 rounded-lg border border-slate-200 bg-white px-4 py-3.5 lg:col-span-1">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Total apartments
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
              {stats.unitCount}
            </p>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : floors.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Building2 className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">No floors yet</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Apartments in your assigned buildings will appear here grouped by
              floor.
            </p>
          </div>
        ) : (
          <DataTable
            columns={floorColumns}
            dateFilter
            data={floors}
            searchColumn="search"
            searchPlaceholder="Search by building or floor..."
            filterColumn="building"
            filterOptions={{ building: buildingFilterOptions }}
            filterTitle="Building"
            columnFilters={columnFilters}
            onColumnFiltersChange={handleColumnFiltersChange}
            variant="clean"
            getRowHref={(row) =>
              floorDetailPath(row.building.id, row.floorNumber)
            }
          />
        )}
      </div>
    </div>
  );
}
