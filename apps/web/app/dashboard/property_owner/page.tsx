"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Building2, Home, Wrench, AlertTriangle, ArrowRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatApiError } from "@/lib/format-api-error";
import {
  MaintenanceDonut,
  MaintenanceTrendChart,
  HorizontalBarChart,
} from "@/components/dashboard-charts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatMoney } from "../admin/reports/_components/types";

type MaintenanceStatus =
  | "OPEN"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

/** Legacy mirror of Occupancy: AVAILABLE = vacant, OCCUPIED = rented or owner-occupied. */
type UnitStatusKey = "AVAILABLE" | "OCCUPIED";

type MaintenanceTrendPoint = {
  date: string;
  timestamp: string;
  total: number;
  open: number;
  inProgress: number;
  completed: number;
  cancelled: number;
};

type OwnerFinancialsData = {
  perUnit: Array<{
    unitId: string;
    unitNumber: string;
    buildingName: string;
    activeLeaseId: string | null;
    rentCollectedYTD: number;
    outstanding: number;
    lastPaymentAt: string | null;
    /** Set on a unit the owner no longer owns, or that was deleted, listed for its rent of this year. */
    formerUnit?: true;
  }>;
  totals: {
    rentYTD: number;
    outstanding: number;
    overdueCount: number;
  };
};

type OwnerDashboardData = {
  ownerships: Array<{
    id: string;
    startDate: string;
    endDate: string | null;
    isActive: boolean;
    unit: {
      id: string;
      unitNumber: string;
      unitType: string;
      status: string;
      floorNumber: number;
      building?: {
        id: string;
        name: string;
        address?: string | null;
        city?: string | null;
        country?: string | null;
      } | null;
    } | null;
  }>;
  counts: {
    units: number;
    maintenanceRequests: number;
    maintenanceAttention: number;
  };
  maintenanceByStatus: Record<MaintenanceStatus, number>;
  maintenanceTrend: MaintenanceTrendPoint[];
  unitsByStatus: Record<UnitStatusKey, number>;
  recentMaintenance: Array<{
    id: string;
    title: string;
    status: MaintenanceStatus;
    priority: string;
    createdAt: string;
    unit: { unitNumber: string } | null;
    building: { name: string };
  }>;
  hasAssignedUnits: boolean;
  generatedAt: string;
};

export default function PropertyOwnerDashboardPage() {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["property-owner-dashboard"],
    queryFn: async () => {
      const res = await apiFetch<OwnerDashboardData>(
        "/api/v1/property-owner/dashboard",
      );
      if (!res.success || !res.data) {
        throw new Error(
          formatApiError(res.error) || "Failed to load dashboard",
        );
      }
      return res.data;
    },
  });

  const { data: ownerFin } = useQuery({
    queryKey: ["property-owner-financials"],
    queryFn: async () => {
      const res = await apiFetch<OwnerFinancialsData>(
        "/api/v1/property-owner/financials",
      );
      if (!res.success || !res.data) return null;
      return res.data;
    },
  });

  const occupancyBarData = useMemo(() => {
    if (!data?.unitsByStatus || !data.hasAssignedUnits) return [];
    const u = data.unitsByStatus;
    return [
      { name: "Vacant", value: u.AVAILABLE ?? 0, color: "#94a3b8" },
      { name: "Occupied", value: u.OCCUPIED ?? 0, color: "#10b981" },
    ];
  }, [data?.unitsByStatus, data?.hasAssignedUnits]);

  if (isLoading) {
    return (
      <div className="space-y-6 p-4 md:p-8">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="p-8">
        <Card className="border-red-200 bg-red-50">
          <CardHeader>
            <CardTitle className="text-red-800">Unable to load dashboard</CardTitle>
            <CardDescription className="text-red-700">
              {(error as Error)?.message || "Check your account and try again."}
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-8 p-4 md:p-8">
      <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm font-medium text-slate-500">Property owner</p>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">
            Your home overview
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Everything here is scoped to your units and your activity.
          </p>
        </div>
        <Button asChild variant="outline" className="shrink-0">
          <Link href="/dashboard/property_owner/maintenance">
            My requests
            <ArrowRight className="ml-2 h-4 w-4" />
          </Link>
        </Button>
      </div>

      {!data.hasAssignedUnits ? (
        <Card className="border-amber-200 bg-amber-50">
          <CardHeader>
            <CardTitle>No unit assigned yet</CardTitle>
            <CardDescription>
              When your administrator links you to a unit, it will appear here.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-orange-100 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold text-slate-600">
              My units
            </CardTitle>
            <span className="rounded-full bg-orange-100 p-2 text-orange-800">
              <Home className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-black text-slate-900">
              {data.counts.units}
            </p>
            <p className="text-xs text-slate-500">Active ownerships</p>
          </CardContent>
        </Card>

        <Card className="border-amber-100 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold text-slate-600">
              Needs attention
            </CardTitle>
            <span className="rounded-full bg-amber-100 p-2 text-amber-700">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-black text-slate-900">
              {data.counts.maintenanceAttention}
            </p>
            <p className="text-xs text-slate-500">Open or in progress</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold text-slate-600">
              All requests
            </CardTitle>
            <span className="rounded-full bg-slate-100 p-2 text-slate-700">
              <Wrench className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-black text-slate-900">
              {data.counts.maintenanceRequests}
            </p>
            <p className="text-xs text-slate-500">Maintenance you can see</p>
          </CardContent>
        </Card>
      </div>

      {ownerFin && (data.hasAssignedUnits || ownerFin.perUnit.length > 0) ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Rent receivables</CardTitle>
            <CardDescription>
              Rent credited to you this year, before fees, and what is outstanding and overdue on the
              units you own now.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
                <p className="text-xs font-semibold uppercase text-slate-500">Rent YTD</p>
                <p className="text-xl font-black text-slate-900">
                  {formatMoney(ownerFin.totals.rentYTD)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
                <p className="text-xs font-semibold uppercase text-slate-500">Outstanding</p>
                <p className="text-xl font-black text-slate-900">
                  {formatMoney(ownerFin.totals.outstanding)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
                <p className="text-xs font-semibold uppercase text-slate-500">Overdue rows</p>
                <p className="text-xl font-black text-slate-900">
                  {ownerFin.totals.overdueCount}
                </p>
              </div>
            </div>
            <div className="max-h-[360px] overflow-auto rounded-xl border border-slate-100">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Unit</TableHead>
                    <TableHead>Building</TableHead>
                    <TableHead className="text-right">YTD rent</TableHead>
                    <TableHead className="text-right">Outstanding</TableHead>
                    <TableHead>Last payment</TableHead>
                    <TableHead className="w-[80px]">Unit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ownerFin.perUnit.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center text-sm text-slate-500">
                        No units in scope.
                      </TableCell>
                    </TableRow>
                  ) : (
                    ownerFin.perUnit.map((u) => (
                      <TableRow key={u.unitId}>
                        <TableCell className="font-medium">
                          {u.unitNumber}
                          {u.formerUnit ? (
                            <span className="ml-2 text-xs font-normal text-slate-500">Former unit</span>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-sm text-slate-600">{u.buildingName}</TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {formatMoney(u.rentCollectedYTD)}
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {formatMoney(u.outstanding)}
                        </TableCell>
                        <TableCell className="text-xs text-slate-500">
                          {u.lastPaymentAt
                            ? new Date(u.lastPaymentAt).toLocaleDateString()
                            : "—"}
                        </TableCell>
                        <TableCell>
                          {u.formerUnit ? null : (
                            <Link
                              href={`/dashboard/property_owner/my-unit/${u.unitId}`}
                              className="text-primary text-sm font-medium hover:underline"
                            >
                              Open
                            </Link>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {data.ownerships.filter((o) => o.unit).length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Building2 className="h-5 w-5 text-slate-600" />
              Your units
            </CardTitle>
            <CardDescription>Building and unit details</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {data.ownerships
              .filter((o) => o.unit)
              .map((o) => (
                <Link
                  key={o.id}
                  href={`/dashboard/property_owner/my-unit/${o.unit!.id}`}
                  className="rounded-xl border border-slate-100 bg-slate-50/80 px-4 py-3 transition hover:border-primary/25 hover:bg-orange-50/40"
                >
                  <p className="font-semibold text-slate-900">
                    {o.unit!.unitNumber}
                  </p>
                  <p className="text-xs text-slate-500">
                    {o.unit!.building?.name ?? "Building"}
                    {o.unit!.building?.city
                      ? ` · ${o.unit!.building.city}`
                      : ""}
                  </p>
                  <p className="mt-1 text-xs capitalize text-slate-600">
                    {o.unit!.status.toLowerCase().replace("_", " ")} ·{" "}
                    {o.unit!.unitType.replace("_", " ").toLowerCase()}
                  </p>
                </Link>
              ))}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="text-lg">Request status</CardTitle>
            <CardDescription>Maintenance for your units</CardDescription>
          </CardHeader>
          <CardContent>
            <MaintenanceDonut maintenanceByStatus={data.maintenanceByStatus} height={220} />
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg">7-day trend</CardTitle>
            <CardDescription>New requests visible to you</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <MaintenanceTrendChart trend={data.maintenanceTrend} height={260} stacked />
          </CardContent>
        </Card>
      </div>

      {data.hasAssignedUnits ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Your units — occupancy</CardTitle>
            <CardDescription>Status across units linked to your ownership</CardDescription>
          </CardHeader>
          <CardContent>
            <HorizontalBarChart data={occupancyBarData} valueLabel="Units" />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-lg">Recent activity</CardTitle>
            <CardDescription>Latest maintenance updates</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link href="/dashboard/property_owner/maintenance">View all</Link>
          </Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.recentMaintenance.length === 0 ? (
            <p className="text-sm text-slate-600">No maintenance requests yet.</p>
          ) : (
            data.recentMaintenance.map((row) => (
              <Link
                key={row.id}
                href={`/dashboard/property_owner/maintenance/${row.id}`}
                className="flex items-start justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm hover:bg-slate-50"
              >
                <div>
                  <p className="font-medium text-slate-900">{row.title}</p>
                  <p className="text-xs text-slate-500">
                    {row.status.replace("_", " ")}
                    {row.unit ? ` · ${row.unit.unitNumber}` : ""}
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
              </Link>
            ))
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-slate-400">
        Updated {new Date(data.generatedAt).toLocaleString()}
      </p>
    </div>
  );
}
