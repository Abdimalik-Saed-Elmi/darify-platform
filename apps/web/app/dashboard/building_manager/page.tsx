"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Building2, FileText, Home, RefreshCw, Users, Wrench } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { useCompanyBranding } from "@/hooks/useCompanyBranding";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import {
  AdminDashboardView,
  type DashboardFilterState,
} from "../admin/_components/AdminDashboardView";
import { CurrencyIcon } from "@/components/ui/currency-icon";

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
    maintenanceRequests: number;
    tenants?: number;
    leasesActive?: number;
    leasesPending?: number;
  };
  unitsByStatus: Record<UnitStatusKey, number>;
  /** Derived from each Unit's active Lease. */
  unitsByOccupancy?: { rented: number; ownerOccupied: number; vacant: number };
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

type DashboardFinancials = {
  rentCollectedMTD: number;
  rentPortionCollected?: number;
  depositPortionCollected?: number;
  waterPortionCollected?: number;
  electricityPortionCollected?: number;
  wastePortionCollected?: number;
  expensesInPeriod?: number;
  outstanding: number;
  incomeLast12Months: Array<{ month: string; total: number }>;
};

type BuildingOption = { id: string; name: string };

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

const MANAGER_DASHBOARD_LINKS = {
  reports: null,
  maintenance: "/dashboard/building_manager/maintenance",
  maintenanceItem: (id: string) => `/dashboard/building_manager/maintenance/${id}`,
  maintenanceNew: null,
  expenses: null,
  expenseItem: undefined,
  expenseNew: null,
  quickActions: [
    { href: "/dashboard/building_manager/tenants", label: "Tenants", Icon: Users },
    { href: "/dashboard/building_manager/financial/invoices?status=UNPAID", label: "Record Payment", Icon: CurrencyIcon },
    { href: "/dashboard/building_manager/leases", label: "Leases", Icon: FileText },
    // The owner, 16 November 2026, 01:00: "the system says Unit, everywhere… the thing is not
    // always a flat. It is a shop, an office, a store, a floor." The record was already `unit`;
    // this was the one screen that said otherwise.
    { href: "/dashboard/building_manager/units", label: "Units", Icon: Home },
    { href: "/dashboard/building_manager/maintenance", label: "Maintenance", Icon: Wrench },
    { href: "/dashboard/building_manager/buildings", label: "Buildings", Icon: Building2 },
  ],
};

export default function BuildingManagerDashboardPage() {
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

  const periodLabel = useMemo(
    () => periodLabelFromFilters(appliedFilters),
    [appliedFilters],
  );

  const { data: buildings = [], isLoading: buildingsLoading } = useQuery({
    queryKey: ["manager", "buildings", "dashboard"],
    queryFn: async () => {
      const res = await apiFetch<BuildingOption[]>("/api/v1/manager/buildings");
      if (!res.success || !res.data) {
        throw new Error(res.error || "Failed to load buildings");
      }
      return res.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["dashboard", "manager", "property", appliedFilters.buildingId],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (appliedFilters.buildingId) {
        params.set("buildingId", appliedFilters.buildingId);
      }
      const qs = params.toString();
      const res = await apiFetch<PropertyDashboardData>(
        `/api/v1/manager/dashboard${qs ? `?${qs}` : ""}`,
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

  const { data: dashboardFinancials, isLoading: financialsLoading, isFetching: financialsFetching } = useQuery({
    queryKey: [
      "dashboard",
      "manager",
      "financials",
      appliedFilters.periodMode,
      appliedFilters.month,
      appliedFilters.year,
      appliedFilters.customFrom,
      appliedFilters.customTo,
      appliedFilters.buildingId,
    ],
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
      const qs = params.toString();
      const res = await apiFetch<DashboardFinancials>(
        `/api/v1/manager/financials${qs ? `?${qs}` : ""}`,
      );
      if (!res.success || !res.data) return null;
      return res.data;
    },
    staleTime: 60 * 1000,
    retry: 1,
  });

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
  const periodSpend = dashboardFinancials?.expensesInPeriod ?? 0;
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

  const userName = session?.user?.name || "Manager";

  /**
   * Backlog 12: the hero names what they manage, not the company. One building is named; two are
   * both named; more than two name the first and count the rest.
   */
  const managedHeading = useMemo(() => {
    if (buildings.length === 0) return "Your buildings";
    if (buildings.length === 1) return buildings[0].name;
    if (buildings.length === 2) return `${buildings[0].name} and ${buildings[1].name}`;
    return `${buildings[0].name} and ${buildings.length - 1} more`;
  }, [buildings]);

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
      variant="manager"
      heroHeading={managedHeading}
      companyName={companyName}
      // Backlog 12: the band names the buildings, so the company's logo does not belong on it.
      companyLogo={null}
      userName={userName}
      now={now}
      filters={draftFilters}
      onFiltersChange={handleFiltersChange}
      buildings={buildings}
      buildingsLoading={buildingsLoading}
      periodLabel={periodLabel}
      onApplyFilter={handleApplyFilter}
      onResetFilter={handleResetFilter}
      totalUnits={totalUnits}
      occupiedUnits={occupiedUnits}
      vacantUnits={vacantUnits}
      totalTenants={data?.counts.tenants ?? 0}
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
      statusLabel={(s) => STATUS_LABELS[s]}
      statusClass={statusChipClass}
      formatDate={formatShortDate}
      links={MANAGER_DASHBOARD_LINKS}
      statsLoading={statsLoading}
      financialsLoading={showFinancialsLoading}
    />
  );
}
