"use client";

import React, { useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useQuery } from "@tanstack/react-query";
import {
  PlusIcon,
  Building2,
  Users,
  Layers,
  CheckCircle2,
  XCircle,
} from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { cn } from "@/lib/utils";
import type { ColumnFiltersState } from "@tanstack/react-table";
import { buildingExportQuery } from "@/lib/building-export-query";
import { columns, filterOptions } from "./Column";
import { SheetImportExport } from "./SheetImportExport";
import type { Building } from "./types";
import { usePortal } from "@/lib/portal";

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
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {label}
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
            {value}
          </p>
          {sub && (
            <p className="mt-0.5 truncate text-xs text-slate-500">{sub}</p>
          )}
        </div>
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-100",
            iconClass,
          )}
        >
          <Icon className="h-4 w-4 text-slate-600" />
        </div>
      </div>
    </div>
  );
}

export function BuildingList() {
  const router = useRouter();
  const { canCreateBuilding } = usePortal();

  /*
   * THE LIST OWNS ITS FILTERS NOW, so the export can be "the rows the screen is showing" (ticket 02).
   * DataTable keeps its own state when these are not passed; handing it controlled state is the
   * supported way (`columnFilters` / `onColumnFiltersChange`) and changes nothing about how the
   * table behaves. Without this the export could only ever be the whole scoped set, and a workbook
   * that claims to be what you are looking at and is not is worse than one that does not claim it.
   */
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);

  const { data: buildings = [], isLoading, error } = useQuery({
    queryKey: ["buildings"],
    queryFn: async () => {
      const response = await apiFetch<Building[]>("/api/v1/admin/buildings");
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to fetch buildings",
        );
      }
      const list = response.data || [];
      return list.sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    },
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });

  const stats = useMemo(() => {
    const total = buildings.length;
    const active = buildings.filter((b) => b.isActive).length;
    const inactive = total - active;
    const totalUnits = buildings.reduce(
      (sum, b) => sum + (b.metrics?.totalUnits ?? 0),
      0,
    );
    const totalUsers = buildings.reduce(
      (sum, b) => sum + (b.metrics?.totalUsers ?? 0),
      0,
    );
    const headOffices = buildings.filter((b) => b.isHeadOffice).length;

    const byKind = buildings.reduce<Record<string, number>>((acc, b) => {
      const key = b.buildingKind?.replace(/_/g, " ") ?? "Mixed use";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    const topKind = Object.entries(byKind).sort((a, b) => b[1] - a[1])[0];

    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const addedRecently = buildings.filter(
      (b) => new Date(b.createdAt).getTime() >= thirtyDaysAgo,
    ).length;

    const withLocation = buildings.filter(
      (b) => b.location || b.city || b.address,
    ).length;

    return {
      total,
      active,
      inactive,
      totalUnits,
      totalUsers,
      headOffices,
      topKind,
      addedRecently,
      withLocation,
    };
  }, [buildings]);

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Error loading buildings: {(error as Error).message}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Buildings
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Manage your property portfolio — buildings, units, teams, and
            occupancy from one place.
          </p>
        </div>

        {canCreateBuilding ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {/*
              EXCEL IN AND OUT, ON THE BUILDINGS SCREEN (item Z, tickets 01-04; the owner's decision
              7 of 23 November 2026: build them "from the Buildings screen as the tickets say").
              Behind `canCreateBuilding` with the New Building link, because importing a sheet CREATES
              buildings - a door that makes records must be shut to somebody who may not make them,
              and an export control that appeared for a reader while the importer did not would be
              two different answers to one permission.
            */}
            <SheetImportExport exportQuery={buildingExportQuery(columnFilters)} />
            <Link
              href="/dashboard/admin/buildings/new"
              className="inline-flex shrink-0 items-center justify-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              New Building
            </Link>
          </div>
        ) : null}
      </div>

      {!isLoading && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Total buildings"
            value={stats.total}
            sub={
              stats.addedRecently > 0
                ? `${stats.addedRecently} added in last 30 days`
                : stats.topKind
                  ? `Most common: ${stats.topKind[0]}`
                  : undefined
            }
            icon={Building2}
          />
          <StatCard
            label="Active"
            value={stats.active}
            sub={
              stats.inactive > 0
                ? `${stats.inactive} inactive`
                : stats.total > 0
                  ? "All buildings active"
                  : undefined
            }
            icon={CheckCircle2}
            iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
          />
          <StatCard
            label="Portfolio units"
            value={stats.totalUnits}
            sub={
              stats.total > 0
                ? `Across ${stats.total} ${stats.total === 1 ? "building" : "buildings"}`
                : undefined
            }
            icon={Layers}
          />
          <StatCard
            label="Team members"
            value={stats.totalUsers}
            sub={
              stats.headOffices > 0
                ? `${stats.headOffices} head office${stats.headOffices > 1 ? "s" : ""}`
                : stats.withLocation > 0
                  ? `${stats.withLocation} with location set`
                  : undefined
            }
            icon={Users}
          />
        </div>
      )}

      {!isLoading && stats.total > 0 && stats.inactive > 0 && (
        <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2 text-sm text-amber-900">
          <XCircle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            <strong>{stats.inactive}</strong>{" "}
            {stats.inactive === 1 ? "building is" : "buildings are"} inactive
            and hidden from active workflows until reactivated.
          </span>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : buildings.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Building2 className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">
              No buildings yet
            </h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Register your first building to start adding units, assigning
              staff, and tracking occupancy.
            </p>
            <button
              type="button"
              onClick={() => router.push("/dashboard/admin/buildings/new")}
              className="mt-4 inline-flex items-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              Add first building
            </button>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={buildings}
            searchColumn="name"
            filterColumn="isActive"
            filterOptions={filterOptions}
            filterTitle="Status"
            variant="clean"
            columnFilters={columnFilters}
            onColumnFiltersChange={setColumnFilters}
            getRowHref={(row) => `/dashboard/admin/buildings/${row.id}`}
          />
        )}
      </div>
    </div>
  );
}
