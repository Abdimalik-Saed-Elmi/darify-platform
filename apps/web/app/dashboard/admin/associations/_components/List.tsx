"use client";

// Follows: app/dashboard/admin/buildings/_components/List.tsx (catalogue row 1)
// StatCard is copied locally, as the buildings list declares its own (pattern 1).

import React, { useMemo } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { PlusIcon, Building2, Layers, CheckCircle2, XCircle } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { cn } from "@/lib/utils";
import { columns, filterOptions } from "./Column";
import { useAssociations } from "./association-api";
import { useAssociationUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { FULL_QUOTA } from "./types";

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

export function AssociationList() {
  const router = useRouter();
  const { readOnly } = useAssociationUse();
  const { data: associations = [], isLoading, error } = useAssociations();

  const stats = useMemo(() => {
    const total = associations.length;
    const complete = associations.filter((a) => a.quotaSum === FULL_QUOTA).length;
    const incomplete = total - complete;
    const totalUnits = associations.reduce((sum, a) => sum + a.unitCount, 0);
    const proRata = associations.filter((a) => a.periodApportionment === "PRO_RATA").length;
    return { total, complete, incomplete, totalUnits, proRata };
  }, [associations]);

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Error loading associations: {(error as Error).message}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Associations</h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Manage your owners&apos; associations — their units, owners and participation quotas from one place.
          </p>
        </div>

        {!readOnly ? (
          <Link
            href="/dashboard/admin/associations/new"
            className="inline-flex shrink-0 items-center justify-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
          >
            <PlusIcon className="mr-2 h-4 w-4" />
            New Association
          </Link>
        ) : null}
      </div>

      {!isLoading && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Total associations"
            value={stats.total}
            sub={stats.proRata > 0 ? `${stats.proRata} pro rata` : undefined}
            icon={Building2}
          />
          <StatCard
            label="Quotas complete"
            value={stats.complete}
            sub={
              stats.incomplete > 0
                ? `${stats.incomplete} not at 100%`
                : stats.total > 0
                  ? "All associations at 100%"
                  : undefined
            }
            icon={CheckCircle2}
            iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
          />
          <StatCard
            label="Units"
            value={stats.totalUnits}
            sub={
              stats.total > 0
                ? `Across ${stats.total} ${stats.total === 1 ? "association" : "associations"}`
                : undefined
            }
            icon={Layers}
          />
        </div>
      )}

      {!isLoading && stats.total > 0 && stats.incomplete > 0 && (
        <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2 text-sm text-amber-900">
          <XCircle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            <strong>{stats.incomplete}</strong>{" "}
            {stats.incomplete === 1 ? "association has" : "associations have"} participation quotas that do not
            add up to 100%.
          </span>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : associations.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Building2 className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">No associations yet</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Register your first association to start recording its units, owners and participation quotas.
            </p>
            {!readOnly ? (
              <button
                type="button"
                onClick={() => router.push("/dashboard/admin/associations/new")}
                className="mt-4 inline-flex items-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
              >
                <PlusIcon className="mr-2 h-4 w-4" />
                Add first association
              </button>
            ) : null}
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={associations}
            searchColumn="name"
            filterColumn="periodApportionment"
            filterOptions={filterOptions}
            filterTitle="Apportionment"
            variant="clean"
            getRowHref={(row) => `/dashboard/admin/associations/${row.id}`}
          />
        )}
      </div>
    </div>
  );
}
