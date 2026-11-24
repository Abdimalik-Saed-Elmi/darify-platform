"use client";

import Link from "@/lib/portal-link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/portal-nav";
import { useQuery } from "@tanstack/react-query";
import type { ColumnFiltersState, OnChangeFn } from "@tanstack/react-table";
import { Layers, PlusIcon, Building2 } from "lucide-react";

import { unitExportQuery } from "@/lib/unit-export-query";
import { SheetImportExport } from "@/app/dashboard/admin/buildings/_components/SheetImportExport";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { floorColumns } from "./FloorColumn";
import {
  fetchAllUnits,
  floorDetailPath,
  groupUnitsByFloor,
} from "./floor-utils";
import { usePortal } from "@/lib/portal";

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
  return rows.filter((row) => row.building?.id === buildingId);
}

export function UnitList() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { basePath } = usePortal();
  const buildingFromUrl = searchParams.get("building") ?? "";

  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>(() =>
    buildingFromUrl ? [{ id: "building", value: [buildingFromUrl] }] : [],
  );

  const { data: units = [], isLoading, error } = useQuery({
    queryKey: ["units"],
    queryFn: fetchAllUnits,
    staleTime: 30 * 1000,
    gcTime: 5 * 60 * 1000,
  });

  const floors = useMemo(() => groupUnitsByFloor(units), [units]);

  const buildingFilterOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const floor of floors) {
      if (floor.building) byId.set(floor.building.id, floor.building.name);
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
    const buildingIds = new Set(statsFloors.filter((f) => f.building).map((f) => f.building.id));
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
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Units
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Browse by building and floor — open a floor to see every apartment,
            its pricing, status, and photos.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {/*
            EXCEL IN AND OUT FOR UNITS (item Z, ticket 04: "A unit list imports and exports the way
            buildings do, except that a unit belongs to a building and may have a unit type - and the
            person filling the sheet types the names they know, not ids they have never seen").
            The name resolution and the near-matches are the SERVER's: this is the same component the
            Buildings screen mounts, with the units key. The export carries the screen's own building
            filter, whose option values are already building ids.
          */}
          <SheetImportExport
            sheetKey="units"
            noun="units"
            exportQuery={unitExportQuery(columnFilters)}
          />
          <Link
            href="/dashboard/admin/units/bulk"
            className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
          >
            <Layers className="mr-2 h-4 w-4" />
            Bulk pattern
          </Link>
          <Link
            href="/dashboard/admin/units/new"
            className="inline-flex items-center justify-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
          >
            <PlusIcon className="mr-2 h-4 w-4" />
            Add apartments
          </Link>
        </div>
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
              Add apartments with floor numbers — they will appear here grouped
              by building and floor.
            </p>
            <button
              type="button"
              onClick={() => router.push("/dashboard/admin/units/new")}
              className="mt-4 inline-flex items-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              Add apartments
            </button>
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
              row.building
                ? floorDetailPath(row.building.id, row.floorNumber, basePath)
                : undefined
            }
          />
        )}
      </div>
    </div>
  );
}
