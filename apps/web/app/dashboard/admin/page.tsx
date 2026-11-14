"use client";

import type { UtilityUsage } from "@/components/utility/UtilityUsageSection";
import { useEffect, useMemo, useState } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { useCompanyBranding } from "@/hooks/useCompanyBranding";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import type {
  BuildingOverviewRow,
  BuildingProfile,
} from "./_components/DashboardBuildings";
import {
  AdminDashboardView,
  type DashboardFilterState,
} from "./_components/AdminDashboardView";

type MaintenanceStatus =
  | "OPEN"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

/** Legacy mirror of Occupancy: AVAILABLE = vacant, OCCUPIED = rented or owner-occupied. */
type UnitStatusKey = "AVAILABLE" | "OCCUPIED";

type PropertyDashboardData = {
  counts: {
    buildings: number;
    units: number;
    propertyOwners: number;
    maintenanceRequests: number;
    tenants: number;
    facilities: number;
    leasesActive: number;
    leasesPending: number;
  };
  unitsByStatus: Record<UnitStatusKey, number>;
  /** Derived from each Unit's active Lease. */
  unitsByOccupancy?: { rented: number; ownerOccupied: number; vacant: number };
  /** Per-building unit and occupied counts (API: buildingsOverview). */
  buildingsOverview?: BuildingOverviewRow[];
  unresolvedMaintenance: Array<{
    id: string;
    title: string;
    status: MaintenanceStatus;
    createdAt: string;
    building: { name: string };
    unit: { unitNumber: string } | null;
  }>;
  generatedAt: string;
};

type ExpenseOverviewResponse = {
  expenses: Array<{
    id: string;
    title: string;
    amount: number;
    createdAt: string;
    building?: { id: string; name: string } | null;
  }>;
};

type DashboardFinancials = {
  rentCollectedMTD: number;
  rentPortionCollected?: number;
  depositPortionCollected?: number;
  waterPortionCollected?: number;
  electricityPortionCollected?: number;
  wastePortionCollected?: number;
  /** Electricity KW, water m³ and waste collections with money collected. */
  utilityUsage?: UtilityUsage[];
  expensesInPeriod?: number;
  outstanding: number;
  incomeLast12Months: Array<{ month: string; total: number }>;
};


const STATUS_LABELS: Record<MaintenanceStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In Progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

function statusChipClass(s: MaintenanceStatus) {
  if (s === "OPEN") return "bg-orange-100 text-orange-800";
  if (s === "IN_PROGRESS") return "bg-amber-100 text-amber-800";
  if (s === "COMPLETED") return "bg-emerald-100 text-emerald-800";
  return "bg-slate-200 text-slate-700";
}

function formatShortDate(iso: string) {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function defaultDashboardFilters(): DashboardFilterState {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return {
    periodMode: "all",
    month: `${y}-${m}`,
    year: String(y),
    customFrom: `${y}-${m}-01`,
    customTo: now.toISOString().slice(0, 10),
    buildingId: "",
  };
}

function periodRangeFromFilters(filters: DashboardFilterState): {
  from: Date;
  to: Date;
} | null {
  if (filters.periodMode === "all") return null;
  if (filters.periodMode === "month") {
    const [y, m] = filters.month.split("-").map(Number);
    return {
      from: new Date(y, (m || 1) - 1, 1),
      to: new Date(y, m || 1, 0, 23, 59, 59, 999),
    };
  }
  if (filters.periodMode === "year") {
    const y = Number(filters.year);
    return {
      from: new Date(y, 0, 1),
      to: new Date(y, 11, 31, 23, 59, 59, 999),
    };
  }
  const from = new Date(filters.customFrom);
  from.setHours(0, 0, 0, 0);
  const to = new Date(filters.customTo);
  to.setHours(23, 59, 59, 999);
  return { from, to };
}

function periodLabelFromFilters(filters: DashboardFilterState): string {
  if (filters.periodMode === "all") return "All time";
  if (filters.periodMode === "month") {
    const [y, m] = filters.month.split("-").map(Number);
    return new Date(y, (m || 1) - 1, 1).toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    });
  }
  if (filters.periodMode === "year") return filters.year;
  return `${filters.customFrom} – ${filters.customTo}`;
}


export default function AdminDashboardPage() {
  const { data: session } = useSession();
  const { companyName, logoUrl: companyLogo } = useCompanyBranding();
  const [now, setNow] = useState(() => new Date());
  const [draftFilters, setDraftFilters] = useState(defaultDashboardFilters);
  const [appliedFilters, setAppliedFilters] = useState(defaultDashboardFilters);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setAppliedFilters((prev) => ({
      ...prev,
      periodMode: draftFilters.periodMode,
      month: draftFilters.month,
      year: draftFilters.year,
      customFrom: draftFilters.customFrom,
      customTo: draftFilters.customTo,
    }));
  }, [
    draftFilters.periodMode,
    draftFilters.month,
    draftFilters.year,
    draftFilters.customFrom,
    draftFilters.customTo,
  ]);

  const periodRange = useMemo(
    () => periodRangeFromFilters(appliedFilters),
    [appliedFilters],
  );
  const isAllTime = appliedFilters.periodMode === "all";

  const periodLabel = useMemo(
    () => periodLabelFromFilters(appliedFilters),
    [appliedFilters],
  );

  const { data: buildings = [], isLoading: buildingsLoading } = useQuery({
    queryKey: ["admin", "buildings", "dashboard"],
    queryFn: async () => {
      const res = await apiFetch<BuildingProfile[]>("/api/v1/admin/buildings");
      if (!res.success || !res.data) {
        throw new Error(res.error || "Failed to load buildings");
      }
      return res.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const dashboardQueryKey = [
    "dashboard",
    "admin",
    "property",
    appliedFilters.buildingId,
  ] as const;

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: dashboardQueryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (appliedFilters.buildingId) {
        params.set("buildingId", appliedFilters.buildingId);
      }
      const qs = params.toString();
      const res = await apiFetch<PropertyDashboardData>(
        `/api/v1/admin/dashboard${qs ? `?${qs}` : ""}`,
      );
      if (!res.success || !res.data) {
        throw new Error(res.error || "Failed to load dashboard");
      }
      return res.data;
    },
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 2,
  });

  const expenseQueryKey = [
    "dashboard",
    "admin",
    "expenses-overview",
    appliedFilters.periodMode,
    appliedFilters.month,
    appliedFilters.year,
    appliedFilters.customFrom,
    appliedFilters.customTo,
    appliedFilters.buildingId,
  ] as const;

  const { data: expenseOverview } = useQuery({
    queryKey: expenseQueryKey,
    queryFn: async () => {
      const params = new URLSearchParams({ take: "100" });
      if (appliedFilters.buildingId) {
        params.set("branchId", appliedFilters.buildingId);
      }
      const res = await apiFetch<ExpenseOverviewResponse>(
        `/api/v1/admin/expenses?${params}`,
      );
      if (!res.success || !res.data) {
        throw new Error(res.error || "Failed to load expense overview");
      }
      return res.data;
    },
    staleTime: 60 * 1000,
    retry: 1,
  });

  const financialsQueryKey = [
    "dashboard",
    "admin",
    "dashboard-financials",
    appliedFilters.periodMode,
    appliedFilters.month,
    appliedFilters.year,
    appliedFilters.customFrom,
    appliedFilters.customTo,
    appliedFilters.buildingId,
  ] as const;

  const { data: dashboardFinancials, isLoading: financialsLoading, isFetching: financialsFetching } = useQuery({
    queryKey: financialsQueryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("periodMode", appliedFilters.periodMode);
      if (appliedFilters.periodMode === "month") {
        params.set("month", appliedFilters.month);
      }
      if (appliedFilters.periodMode === "year") {
        params.set("year", appliedFilters.year);
      }
      if (appliedFilters.periodMode === "custom") {
        if (appliedFilters.customFrom) params.set("dateFrom", appliedFilters.customFrom);
        if (appliedFilters.customTo) params.set("dateTo", appliedFilters.customTo);
      }
      if (appliedFilters.buildingId) {
        params.set("buildingId", appliedFilters.buildingId);
      }
      const qs = params.toString();
      const res = await apiFetch<DashboardFinancials>(
        `/api/v1/admin/reports/dashboard-financials${qs ? `?${qs}` : ""}`,
      );
      if (!res.success || !res.data) return null;
      return res.data;
    },
    staleTime: 60 * 1000,
    retry: 1,
  });

  const recentExpenses = useMemo(() => {
    const rows = expenseOverview?.expenses ?? [];
    if (isAllTime) return rows.slice(0, 6);
    if (!periodRange) return rows.slice(0, 6);
    return rows
      .filter((row) => {
        const created = new Date(row.createdAt);
        return created >= periodRange.from && created <= periodRange.to;
      })
      .slice(0, 6);
  }, [expenseOverview?.expenses, periodRange, isAllTime]);

  const periodSpend =
    dashboardFinancials?.expensesInPeriod ??
    (() => {
      const rows = expenseOverview?.expenses ?? [];
      if (isAllTime) {
        return rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
      }
      if (!periodRange) return 0;
      return rows.reduce((sum, row) => {
        const created = new Date(row.createdAt);
        if (created >= periodRange.from && created <= periodRange.to) {
          return sum + Number(row.amount || 0);
        }
        return sum;
      }, 0);
    })();

  const incomeChartData = useMemo(() => {
    return (dashboardFinancials?.incomeLast12Months ?? []).map((r) => ({
      name: r.month,
      value: r.total,
    }));
  }, [dashboardFinancials?.incomeLast12Months]);

  const statsLoading = isLoading && !data;
  const showFinancialsLoading = financialsLoading || financialsFetching;

  const totalUnits = data?.counts.units ?? 0;
  const occupiedUnits = data?.unitsByStatus.OCCUPIED ?? 0;
  const vacantUnits = data?.unitsByStatus.AVAILABLE ?? 0;
  const occupancyRate = totalUnits > 0 ? (occupiedUnits / totalUnits) * 100 : 0;
  const totalIncome = dashboardFinancials?.rentCollectedMTD ?? 0;
  const rentCollected = dashboardFinancials?.rentPortionCollected ?? totalIncome;
  const depositCollected = dashboardFinancials?.depositPortionCollected ?? 0;
  const utilityCollected = {
    water: dashboardFinancials?.waterPortionCollected ?? 0,
    electricity: dashboardFinancials?.electricityPortionCollected ?? 0,
    waste: dashboardFinancials?.wastePortionCollected ?? 0,
  };
  const pendingRent = dashboardFinancials?.outstanding ?? 0;
  const netIncome = totalIncome - periodSpend;

  const ownerOccupiedUnits = data?.unitsByOccupancy?.ownerOccupied ?? 0;
  const occupancyPieData = useMemo(
    () => [
      {
        name: "Rented",
        value: Math.max(occupiedUnits - ownerOccupiedUnits, 0),
        color: "#10b981",
      },
      { name: "Owner-occupied", value: ownerOccupiedUnits, color: "#8b5cf6" },
      { name: "Vacant", value: vacantUnits, color: "#f59e0b" },
    ],
    [occupiedUnits, ownerOccupiedUnits, vacantUnits],
  );

  const userName = session?.user?.name || "Admin";

  const handleFiltersChange = (patch: Partial<DashboardFilterState>) => {
    setDraftFilters((prev) => ({ ...prev, ...patch }));
  };

  const handleApplyFilter = () => {
    setAppliedFilters({ ...draftFilters });
  };

  const handleResetFilter = () => {
    const defaults = defaultDashboardFilters();
    setDraftFilters(defaults);
    setAppliedFilters(defaults);
  };

  if (error) {
    return (
      <div className="mx-auto max-w-3xl rounded-xl border border-red-200 bg-white p-8 shadow-sm">
        <div className="mb-4 flex items-center gap-3 text-red-700">
          <AlertCircle className="h-6 w-6" />
          <h1 className="text-xl font-semibold">Dashboard failed to load</h1>
        </div>
        <p className="mb-6 text-sm text-slate-600">
          {error instanceof Error ? error.message : "Unexpected error"}
        </p>
        <Button onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
          Retry
        </Button>
      </div>
    );
  }

  return (
    <AdminDashboardView
      utilityUsage={dashboardFinancials?.utilityUsage ?? []}
      companyName={companyName}
      companyLogo={companyLogo}
      userName={userName}
      now={now}
      filters={draftFilters}
      onFiltersChange={handleFiltersChange}
      buildings={buildings}
      buildingsLoading={buildingsLoading}
      buildingsOverview={data?.buildingsOverview}
      buildingProfiles={buildings}
      periodLabel={periodLabel}
      onApplyFilter={handleApplyFilter}
      onResetFilter={handleResetFilter}
      totalUnits={totalUnits}
      occupiedUnits={occupiedUnits}
      vacantUnits={vacantUnits}
      totalTenants={data?.counts.tenants ?? 0}
      totalBuildings={data?.counts.buildings}
      occupancyRate={occupancyRate}
      totalIncome={totalIncome}
      rentCollected={rentCollected}
      depositCollected={depositCollected}
      utilityCollected={utilityCollected}
      pendingRent={pendingRent}
      totalExpenses={periodSpend}
      netIncome={netIncome}
      incomeChartData={incomeChartData}
      occupancyPieData={occupancyPieData}
      pendingMaintenance={data?.unresolvedMaintenance.slice(0, 6) ?? []}
      recentExpenses={recentExpenses}
      statusLabel={(s) => STATUS_LABELS[s]}
      statusClass={statusChipClass}
      formatDate={formatShortDate}
      statsLoading={statsLoading}
      financialsLoading={showFinancialsLoading}
    />
  );
}
