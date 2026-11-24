"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UtilityPortalShell } from "./_components/UtilityPortalShell";
import {
  UtilityDashboardView,
  type DashboardCompanyCard,
  type DashboardPeriodFilters,
} from "./_components/UtilityDashboardView";
import type { UtilityCompanyProfile, UtilityType } from "./_components/types";
import type { UtilityUsage } from "@/components/utility/UtilityUsageSection";

type DashboardData = {
  companies?: DashboardCompanyCard[];
  aggregate?: {
    customerCount: number;
    totalBills: number;
    draft: number;
    sent: number;
    paid: number;
    outstandingAmount: number;
    occupiedUnits: number;
    usage?: UtilityUsage[];
  };
  company: UtilityCompanyProfile | null;
  stats: {
    customerCount: number;
    totalBills: number;
    draft: number;
    sent: number;
    paid: number;
    outstandingAmount: number;
  };
  recentBills: Array<{
    id: string;
    billNumber: string;
    totalAmount: number;
    status: string;
    issueDate: string;
    utilityCustomer: { houseNo: string; customerName: string };
    unit?: { unitNumber: string; building: { name: string } } | null;
    utilityCompany?: { id: string; name: string; type: UtilityType };
  }>;
};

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

function defaultPeriodFilters(): DashboardPeriodFilters {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return {
    periodMode: "month",
    month: `${y}-${m}`,
    year: String(y),
    customFrom: `${y}-${m}-01`,
    customTo: now.toISOString().slice(0, 10),
  };
}

function periodLabelFromFilters(filters: DashboardPeriodFilters): string {
  if (filters.periodMode === "all") return "All time";
  if (filters.periodMode === "month") {
    const [y, m] = filters.month.split("-").map(Number);
    const d = new Date(y, (m || 1) - 1, 1);
    return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  }
  if (filters.periodMode === "year") return filters.year;
  if (filters.customFrom && filters.customTo) {
    return `${filters.customFrom} → ${filters.customTo}`;
  }
  return "Custom range";
}

function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-[1400px] space-y-5 pb-8">
      <Skeleton className="h-28 rounded-xl" />
      <Skeleton className="h-36 rounded-xl" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-48 rounded-xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-80 rounded-xl" />
    </div>
  );
}

export default function UtilityDashboardPage() {
  const { data: session } = useSession();
  const [now, setNow] = useState(() => new Date());
  const [draftFilters, setDraftFilters] = useState(defaultPeriodFilters);
  const [appliedFilters, setAppliedFilters] = useState(defaultPeriodFilters);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // Period fields auto-apply (same pattern as admin dashboard).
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

  const periodLabel = useMemo(
    () => periodLabelFromFilters(appliedFilters),
    [appliedFilters],
  );

  const dashboardQueryKey = [
    "utility-dashboard",
    appliedFilters.periodMode,
    appliedFilters.month,
    appliedFilters.year,
    appliedFilters.customFrom,
    appliedFilters.customTo,
  ] as const;

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: dashboardQueryKey,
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
        if (appliedFilters.customFrom) {
          params.set("dateFrom", appliedFilters.customFrom);
        }
        if (appliedFilters.customTo) {
          params.set("dateTo", appliedFilters.customTo);
        }
      }
      const qs = params.toString();
      const res = await apiFetch<DashboardData>(
        `/api/v1/utility/dashboard${qs ? `?${qs}` : ""}`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load dashboard");
      }
      return res.data;
    },
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 2,
  });

  const companies: DashboardCompanyCard[] = useMemo(() => {
    if (data?.companies?.length) return data.companies;
    if (data?.company) {
      return [{ company: data.company, stats: data.stats }];
    }
    return [];
  }, [data]);

  const aggregate = useMemo(() => {
    const base = data?.aggregate ??
      data?.stats ?? {
        totalBills: 0,
        outstandingAmount: 0,
        sent: 0,
        paid: 0,
        draft: 0,
        customerCount: 0,
      };
    return {
      ...base,
      occupiedUnits: data?.aggregate?.occupiedUnits ?? 0,
      usage: data?.aggregate?.usage ?? [],
    };
  }, [data]);

  const recentBills = useMemo(
    () => (data?.recentBills ?? []).slice(0, 8),
    [data?.recentBills],
  );

  const userName = session?.user?.name || "User";

  const onFiltersChange = (patch: Partial<DashboardPeriodFilters>) => {
    setDraftFilters((prev) => ({ ...prev, ...patch }));
  };

  const onResetFilter = () => {
    const next = defaultPeriodFilters();
    setDraftFilters(next);
    setAppliedFilters(next);
  };

  if (error) {
    return (
      <UtilityPortalShell>
        <div className="mx-auto max-w-3xl rounded-xl border border-red-200 bg-white p-8 shadow-sm">
          <div className="mb-4 flex items-center gap-3 text-red-700">
            <AlertCircle className="h-6 w-6" />
            <h1 className="text-xl font-semibold">Dashboard failed to load</h1>
          </div>
          <p className="mb-6 text-sm text-slate-600">
            {error instanceof Error ? error.message : "Unexpected error"}
          </p>
          <Button onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw
              className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`}
            />
            Retry
          </Button>
        </div>
      </UtilityPortalShell>
    );
  }

  if (isLoading || !data) {
    return (
      <UtilityPortalShell>
        <DashboardSkeleton />
      </UtilityPortalShell>
    );
  }

  return (
    <UtilityPortalShell>
      <UtilityDashboardView
        userName={userName}
        now={now}
        filters={draftFilters}
        onFiltersChange={onFiltersChange}
        periodLabel={periodLabel}
        onApplyFilter={() => void refetch()}
        onResetFilter={onResetFilter}
        companies={companies}
        aggregate={aggregate}
        recentBills={recentBills}
        formatDate={formatShortDate}
        isFetching={isFetching}
      />
    </UtilityPortalShell>
  );
}

