"use client";

import { useRouter, useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import {
  ArrowLeft,
  BarChart3,
  Users,
  AlertCircle,
  Building2,
  Home,
  Wrench,
  FileText,
} from "lucide-react";
import { formatMoney } from "@/lib/money";
import { CurrencyIcon } from "@/components/ui/currency-icon";

type BuildingReportPayload = {
  branch: {
    id: string;
    name: string;
    address?: string | null;
    city?: string | null;
    buildingKind?: string;
    floors?: number | null;
  };
  metrics: {
    totalUsers: number;
    activeUsers: number;
    usersByRole: Record<string, number>;
    totalUnits: number;
    unitsByStatus: Record<string, number>;
    unitsByOccupancy?: { rented: number; ownerOccupied: number; vacant: number };
    occupancyRate: number;
    maintenanceTotal: number;
    maintenanceOpen: number;
    leasesActive: number;
    rentCollectedMTD: number;
    rentExpectedMTD: number;
    collectionRateMTD: number;
    outstanding: number;
    overdueCount: number;
    overdueAmount: number;
  };
};

export default function BranchReportPage() {
  const router = useRouter();
  const params = useParams();
  const branchId = params?.branchId as string;

  const { data: report, isLoading, error } = useQuery({
    queryKey: ["branch-report", branchId],
    queryFn: async () => {
      const response = await apiFetch<BuildingReportPayload>(
        `/api/v1/admin/branches/${branchId}/report`,
      );
      if (!response.success || !response.data) {
        throw new Error(response.error || "Failed to fetch report");
      }
      return response.data;
    },
    enabled: !!branchId,
    refetchInterval: 60_000,
  });

  if (isLoading) {
    return (
      <main
        className="min-h-screen p-4 md:p-8"
        style={{
          background:
            "radial-gradient(circle at 15% 10%, rgba(249,115,22,0.08) 0%, #f8fafc 28%, #fff7ed 100%)",
        }}
      >
        <div className="mx-auto max-w-6xl space-y-6">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={() => router.back()}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div className="h-8 w-48 animate-pulse rounded-lg bg-slate-200" />
          </div>
          <div className="grid gap-4 md:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-32 animate-pulse rounded-2xl bg-slate-200" />
            ))}
          </div>
        </div>
      </main>
    );
  }

  if (error || !report) {
    return (
      <main className="min-h-screen p-4 md:p-8 bg-slate-50">
        <div className="mx-auto max-w-6xl">
          <Button variant="outline" onClick={() => router.back()} className="mb-6">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back
          </Button>
          <div className="rounded-3xl border border-red-200 bg-red-50 p-8">
            <div className="flex gap-3">
              <AlertCircle className="h-6 w-6 shrink-0 text-red-600" />
              <div>
                <h2 className="font-semibold text-red-900">Failed to load report</h2>
                <p className="mt-1 text-sm text-red-700">
                  {error instanceof Error ? error.message : "Something went wrong"}
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const { metrics: m } = report;
  const u = m.unitsByStatus ?? {};

  const StatCard = ({
    icon: Icon,
    label,
    value,
    subValue,
    colorClass,
  }: {
    icon: typeof CurrencyIcon;
    label: string;
    value: string | number;
    subValue?: string;
    colorClass: string;
  }) => (
    <div className="rounded-2xl border border-slate-200 bg-white/90 p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-slate-600">{label}</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
          {subValue ? <p className="mt-1 text-xs text-slate-500">{subValue}</p> : null}
        </div>
        <div className={`rounded-lg p-3 shrink-0 ${colorClass}`}>
          <Icon className="h-6 w-6 text-slate-800" />
        </div>
      </div>
    </div>
  );

  const pct = (x: number) =>
    `${(x * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;

  const roleRows = [
    { key: "MANAGER", label: "Managers" },
    { key: "ADMIN", label: "Admins" },
    { key: "PROPERTY_OWNER", label: "Owners" },
    { key: "TENANT", label: "Tenants" },
    { key: "GLOBAL_ADMIN", label: "Global admins" },
  ].filter((r) => (m.usersByRole[r.key] ?? 0) > 0 || true);

  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{
        background:
          "radial-gradient(circle at 15% 10%, rgba(249,115,22,0.08) 0%, #f8fafc 28%, #fff7ed 100%)",
      }}
    >
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => router.back()}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-6 w-6 text-orange-600" />
              <h1 className="text-2xl font-bold text-slate-900">Building report</h1>
            </div>
            <p className="text-sm text-slate-600">{report.branch.name}</p>
            <p className="text-xs text-slate-500">
              {[report.branch.address, report.branch.city].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <StatCard
            icon={CurrencyIcon}
            label="Rent collected (MTD)"
            value={formatMoney(m.rentCollectedMTD)}
            subValue={`Expected ${formatMoney(m.rentExpectedMTD)} · ${pct(m.collectionRateMTD)} collected`}
            colorClass="bg-emerald-100"
          />
          <StatCard
            icon={Home}
            label="Occupancy"
            value={pct(m.occupancyRate)}
            subValue={
              m.unitsByOccupancy
                ? `${m.unitsByOccupancy.rented} rented · ${m.unitsByOccupancy.ownerOccupied} owner-occupied · ${m.unitsByOccupancy.vacant} vacant`
                : `${u.OCCUPIED ?? 0} occupied · ${u.AVAILABLE ?? 0} vacant`
            }
            colorClass="bg-sky-100"
          />
          <StatCard
            icon={FileText}
            label="Active leases"
            value={m.leasesActive}
            subValue={`${m.totalUnits} units in building`}
            colorClass="bg-violet-100"
          />
          <StatCard
            icon={Wrench}
            label="Maintenance"
            value={m.maintenanceOpen}
            subValue={`${m.maintenanceTotal} total requests`}
            colorClass="bg-orange-100"
          />
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <StatCard
            icon={CurrencyIcon}
            label="Outstanding balance"
            value={formatMoney(m.outstanding)}
            subValue={`${m.overdueCount} overdue schedules · ${formatMoney(m.overdueAmount)}`}
            colorClass="bg-amber-100"
          />
          <StatCard
            icon={Building2}
            label="Assigned staff"
            value={m.totalUsers}
            subValue={`${m.activeUsers} active · linked to this building`}
            colorClass="bg-zinc-100"
          />
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white/90 p-8 shadow-sm">
          <div className="mb-6 flex items-center gap-2">
            <Users className="h-5 w-5 text-slate-700" />
            <h2 className="text-xl font-bold text-slate-900">Team by role</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
            {roleRows.map((item) => (
              <div
                key={item.key}
                className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-4"
              >
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  {item.label}
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {m.usersByRole[item.key] ?? 0}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-3xl border border-orange-100 bg-orange-50/60 p-6">
          <p className="text-sm text-orange-950">
            Operational snapshot for this building (branch route uses the same building record).
            Financial figures are scoped to this building only.
          </p>
        </div>
      </div>
    </main>
  );
}
