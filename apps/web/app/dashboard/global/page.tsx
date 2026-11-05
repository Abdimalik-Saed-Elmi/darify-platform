"use client";

import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import {
  Activity,
  Building,
  Users,
  DollarSign,
  BarChart3,
  LineChart,
  PieChart,
  Eye,
  AlertCircle,
  UserCheck,
  RefreshCw,
  Layers,
  Home,
  Wallet,
  MessageSquare,
} from "lucide-react";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { BRAND } from "@/lib/brand-theme";
import StatCard from "./_components/StatCard";
import ChartWrapper from "./_components/ChartWrapper";
import PieChartComponent from "./_components/PieChartComponent";
import AreaChartComponent from "./_components/AreaChartComponent";
import LoadingSkeleton from "./_components/LoadingSkeleton";

interface DashboardStats {
  companies: {
    total: number;
    active: number;
    inactive: number;
  };
  buildings: number;
  users: number;
  totalUnits: number;
  propertyOwners: number;
  propertyFinancials?: {
    rentCollectedMTD: number;
    outstandingTotal: number;
    expensesMTD: number;
    activeLeases: number;
    occupiedUnits: number;
    occupancyRate: number;
    monthlyRevenue: Array<{ month: string; revenue: number }>;
  };
  topCompanies?: Array<{
    companyId: string;
    name: string;
    rentCollected: number;
    noi: number;
    occupancyRate: number;
    activeLeases: number;
  }>;
  topPropertyOwners: Array<{
    userId: string;
    name: string;
    email: string | null;
    unitsOwned: number;
  }>;
  sms?: {
    totalMonthToDate: number;
    topCompanies: Array<{ companyId: string; name: string; smsCount: number }>;
  };
}

const INITIAL_STATS: DashboardStats = {
  companies: { total: 0, active: 0, inactive: 0 },
  buildings: 0,
  users: 0,
  totalUnits: 0,
  propertyOwners: 0,
  propertyFinancials: undefined,
  topCompanies: undefined,
  topPropertyOwners: [],
  sms: { totalMonthToDate: 0, topCompanies: [] },
};

const COLORS = {
  primary: BRAND.chartAccent,
  secondary: BRAND.chartMuted,
  accent: "#10B981",
  midBlue: "#71717a",
};

export default function Page() {
  const { data: stats = INITIAL_STATS, isLoading: loading, error, refetch } = useQuery<DashboardStats>({
    queryKey: ["dashboard", "global", "overview"],
    queryFn: async () => {
      const response = await apiFetch<DashboardStats>(
        "/api/v1/global/dashboard/overview",
      );
      if (response.success && response.data) {
        return response.data;
      }
      throw new Error(response.error || "Failed to fetch dashboard data");
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    retry: 2,
  });

  const occupancyPortfolioData = useMemo(() => {
    const pf = stats.propertyFinancials;
    const total = stats.totalUnits || 0;
    const occ = pf?.occupiedUnits ?? 0;
    return [
      { name: "Occupied units", value: occ, color: COLORS.accent },
      { name: "Vacant / other", value: Math.max(0, total - occ), color: COLORS.secondary },
    ];
  }, [stats.propertyFinancials, stats.totalUnits]);

  const rentTrendData = useMemo(() => {
    if (stats.propertyFinancials?.monthlyRevenue?.length) {
      return stats.propertyFinancials.monthlyRevenue.map((m) => ({
        name: m.month,
        value: m.revenue,
      }));
    }
    return [];
  }, [stats.propertyFinancials?.monthlyRevenue]);

  const topCompaniesList = useMemo(
    () => stats.topCompanies ?? [],
    [stats.topCompanies],
  );

  const maxRent = useMemo(
    () => Math.max(...topCompaniesList.map((c) => c.rentCollected), 1),
    [topCompaniesList],
  );

  const companyStatusData = useMemo(
    () => [
      { name: "Active", value: stats.companies.active, color: COLORS.primary },
      { name: "Inactive", value: stats.companies.inactive, color: COLORS.midBlue },
    ],
    [stats.companies.active, stats.companies.inactive],
  );

  const pf = stats.propertyFinancials;

  if (loading) {
    return <LoadingSkeleton />;
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-orange-50/90 to-zinc-50 px-4 py-8">
        <div className="mb-8">
          <h1 className="mb-2 text-3xl font-bold text-zinc-900">Platform dashboard</h1>
          <p className="text-primary">Property portfolio overview</p>
        </div>
        <div className="rounded-lg border border-red-300 bg-red-100 p-6 text-red-800 shadow">
          <div className="mb-4 flex items-center gap-2">
            <AlertCircle className="h-5 w-5" />
            <span className="font-semibold">Could not load dashboard</span>
          </div>
          <p className="mb-4">{error instanceof Error ? error.message : String(error)}</p>
          <Button onClick={() => refetch()} variant="outline" size="sm">
            <RefreshCw className="mr-2 h-4 w-4" />
            Retry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-orange-50/90 to-zinc-50 px-4 py-8">
      <div className="mb-8">
        <h1 className="mb-2 text-3xl font-bold text-zinc-900">Platform dashboard</h1>
        <p className="text-primary">
          Companies, rent roll, and occupancy across all organizations
        </p>
      </div>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Companies"
          value={stats.companies.total}
          icon={Building}
          href="/dashboard/global/companies"
          gradient="from-primary/12 to-orange-700/12"
          iconGradient="from-primary to-orange-700"
          subtitle="Registered"
        />
        <StatCard
          title="Active leases"
          value={pf?.activeLeases ?? 0}
          icon={Layers}
          href="/dashboard/global/companies"
          gradient="from-emerald-500/10 to-green-600/10"
          iconGradient="from-emerald-500 to-green-600"
          subtitle="Platform-wide"
        />
        <StatCard
          title="Rent collected (MTD)"
          value={`$${(pf?.rentCollectedMTD ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
          icon={DollarSign}
          href="/dashboard/global/companies"
          gradient="from-yellow-500/10 to-amber-600/10"
          iconGradient="from-yellow-500 to-amber-600"
          subtitle={`Outstanding $${(pf?.outstandingTotal ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
        />
        <StatCard
          title="Units"
          value={stats.totalUnits}
          icon={Home}
          href="/dashboard/global/companies"
          gradient="from-zinc-600/12 to-zinc-900/12"
          iconGradient="from-zinc-700 to-zinc-900"
          subtitle={`${stats.propertyOwners} property owners`}
        />
      </div>

      <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card className="rounded-2xl border border-zinc-200 bg-white p-4 text-center shadow-sm">
          <Users className="mx-auto mb-2 h-6 w-6 text-primary" />
          <p className="text-xs font-medium text-slate-600">Users</p>
          <p className="text-xl font-bold text-zinc-900">{stats.users}</p>
        </Card>
        <Card className="rounded-2xl border border-zinc-200 bg-white p-4 text-center shadow-sm">
          <Building className="mx-auto mb-2 h-6 w-6 text-primary" />
          <p className="text-xs font-medium text-slate-600">Buildings</p>
          <p className="text-xl font-bold text-zinc-900">{stats.buildings}</p>
        </Card>
        <Card className="rounded-2xl border border-zinc-200 bg-white p-4 text-center shadow-sm">
          <Activity className="mx-auto mb-2 h-6 w-6 text-emerald-600" />
          <p className="text-xs font-medium text-slate-600">Active companies</p>
          <p className="text-xl font-bold text-zinc-900">{stats.companies.active}</p>
        </Card>
        <Card className="rounded-2xl border border-zinc-200 bg-white p-4 text-center shadow-sm">
          <Wallet className="mx-auto mb-2 h-6 w-6 text-amber-600" />
          <p className="text-xs font-medium text-slate-600">Expenses (MTD)</p>
          <p className="text-xl font-bold text-zinc-900">
            ${(pf?.expensesMTD ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </p>
        </Card>
      </div>

      <Card className="mb-8 rounded-2xl border border-teal-200 bg-teal-50/40 p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <MessageSquare className="h-5 w-5 text-teal-800" />
          <h3 className="text-base font-semibold text-zinc-900">
            SMS traffic (month to date)
          </h3>
        </div>
        <p className="text-sm text-zinc-700">
          Total outbound SMS across all companies this calendar month:{" "}
          <span className="font-bold text-teal-950">
            {(stats.sms?.totalMonthToDate ?? 0).toLocaleString()}
          </span>
        </p>
        {(stats.sms?.topCompanies?.length ?? 0) > 0 ? (
          <ul className="mt-3 space-y-2 text-sm text-zinc-800">
            {(stats.sms?.topCompanies ?? []).slice(0, 8).map((c) => (
              <li key={c.companyId} className="flex justify-between gap-2 border-b border-teal-100/80 py-1">
                <span className="truncate font-medium">{c.name}</span>
                <span className="shrink-0 font-mono text-xs text-teal-900">
                  {c.smsCount.toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-zinc-600">No SMS sends recorded MTD.</p>
        )}
      </Card>

      <div className="mb-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm lg:col-span-2">
          <div className="mb-4 flex items-center gap-3">
            <div className="rounded-lg bg-gradient-to-br from-primary to-orange-700 p-2 shadow-lg">
              <BarChart3 className="h-4 w-4 text-white" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-zinc-900">Portfolio snapshot</h3>
              <p className="text-xs text-muted-foreground">Aggregated property KPIs</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-4">
              <p className="text-xs font-medium text-emerald-800">Occupancy</p>
              <p className="mt-1 text-2xl font-bold text-emerald-900">
                {pf?.occupancyRate != null
                  ? `${(pf.occupancyRate * 100).toFixed(1)}%`
                  : "—"}
              </p>
              <p className="text-xs text-emerald-700">
                {pf?.occupiedUnits ?? 0} of {stats.totalUnits} units occupied
              </p>
            </div>
            <div className="rounded-xl border border-amber-100 bg-amber-50/60 p-4">
              <p className="text-xs font-medium text-amber-900">Receivables</p>
              <p className="mt-1 text-2xl font-bold text-amber-950">
                ${(pf?.outstandingTotal ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </p>
              <p className="text-xs text-amber-800">Outstanding rent balance</p>
            </div>
          </div>
        </Card>

        <Card className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-3">
            <div className="rounded-lg bg-gradient-to-br from-emerald-500 to-green-600 p-2 shadow-lg">
              <PieChart className="h-4 w-4 text-white" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-zinc-900">Unit occupancy</h3>
              <p className="text-xs text-muted-foreground">Occupied vs vacant</p>
            </div>
          </div>
          <PieChartComponent
            variant="donut"
            data={occupancyPortfolioData}
            height={240}
            hideSliceLabels
            valueFormatter={(v) => v.toLocaleString()}
          />
        </Card>
      </div>

      <Card className="mb-8 rounded-xl border border-yellow-100 bg-gradient-to-br from-yellow-50 to-amber-50 p-6 shadow-lg">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-yellow-100 p-2">
              <DollarSign className="h-6 w-6 text-yellow-600" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-yellow-900">Rent revenue trend</h3>
              <p className="text-xs text-yellow-700">Trailing months (completed payments)</p>
            </div>
          </div>
        </div>
        <AreaChartComponent
          data={rentTrendData.length ? rentTrendData : [{ name: "—", value: 0 }]}
          height={288}
          gradientId="globalRentTrend"
          tooltipLabel="Revenue"
        />
      </Card>

      <div className="mb-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="border border-zinc-200 bg-white p-4 shadow-sm transition-all hover:shadow-md">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-primary/12 p-2">
                <Layers className="h-4 w-4 text-primary" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">Top companies by rent</h3>
                <p className="text-xs text-slate-500">YTD collected (ranked)</p>
              </div>
            </div>
            <Link href="/dashboard/global/companies">
              <Button variant="outline" size="sm">
                <Eye className="mr-1 h-3 w-3" />
                View all
              </Button>
            </Link>
          </div>
          <div className="space-y-2">
            {topCompaniesList.slice(0, 8).map((c, index) => (
              <div
                key={c.companyId}
                className="group rounded-lg border border-zinc-100 p-2 transition-all hover:border-emerald-300 hover:bg-emerald-50"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{c.name}</span>
                      <Badge variant="default" className="bg-emerald-600 text-xs">
                        {c.activeLeases} leases
                      </Badge>
                    </div>
                    <div className="text-xs text-slate-600">
                      ${c.rentCollected.toLocaleString()} collected · NOI $
                      {c.noi.toLocaleString(undefined, { maximumFractionDigits: 0 })} · Occ{" "}
                      {(c.occupancyRate * 100).toFixed(1)}%
                    </div>
                  </div>
                  <span className="text-xs text-slate-400">#{index + 1}</span>
                </div>
              </div>
            ))}
            {topCompaniesList.length === 0 ? (
              <p className="text-xs text-slate-500">No company financials yet.</p>
            ) : null}
          </div>
        </Card>

        <Card className="border border-zinc-200 bg-white p-4 shadow-sm transition-all hover:shadow-md">
          <div className="mb-4 flex items-center gap-3">
            <div className="rounded-lg bg-primary/12 p-2">
              <UserCheck className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">Property owners</h3>
              <p className="text-xs text-slate-500">Recent owners by signup</p>
            </div>
          </div>
          <div className="space-y-2">
            {stats.topPropertyOwners.length === 0 ? (
              <p className="text-xs text-slate-500">No owners yet.</p>
            ) : (
              stats.topPropertyOwners.slice(0, 8).map((owner, index) => (
                <div
                  key={owner.userId}
                  className="group rounded-lg border border-zinc-100 p-2 transition-all hover:border-primary/30 hover:bg-orange-50/60"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{owner.name}</span>
                        <Badge variant="secondary" className="text-xs">
                          {owner.unitsOwned} units
                        </Badge>
                      </div>
                      {owner.email ? (
                        <div className="text-xs text-slate-600">{owner.email}</div>
                      ) : null}
                    </div>
                    <span className="text-xs text-slate-400">#{index + 1}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <Card className="mb-8 rounded-2xl border border-zinc-200 bg-white p-5 shadow-lg">
        <div className="mb-4 flex items-center gap-3">
          <div className="rounded-lg bg-gradient-to-br from-zinc-700 to-zinc-900 p-2 shadow-lg">
            <Activity className="h-4 w-4 text-white" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-zinc-900">Company activation</h3>
            <p className="text-xs text-muted-foreground">Active vs inactive</p>
          </div>
        </div>
        <PieChartComponent
          variant="donut"
          data={companyStatusData}
          height={260}
          hideSliceLabels
          valueFormatter={(v) => v.toLocaleString()}
        />
      </Card>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <Card className="rounded-xl border border-zinc-100 bg-gradient-to-br from-orange-50/70 to-zinc-50 p-6 shadow-lg">
          <div className="mb-6 flex items-center gap-3">
            <div className="rounded-lg bg-primary/12 p-2">
              <Building className="h-6 w-6 text-primary" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-zinc-900">Top companies — rent share</h3>
              <p className="text-xs text-primary">YTD rent vs leader</p>
            </div>
          </div>
          <div className="space-y-4">
            {topCompaniesList.slice(0, 5).map((item, index) => (
              <div key={item.companyId}>
                <div className="flex items-center justify-between gap-4 rounded-xl border border-white/50 bg-white/70 p-4 shadow-sm backdrop-blur-sm">
                  <div className="flex items-center gap-4">
                    <div
                      className={`flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br shadow-lg ${index === 0
                        ? "from-primary to-orange-700"
                        : index === 1
                          ? "from-orange-500 to-orange-800"
                          : "from-emerald-500 to-green-600"
                        }`}
                    >
                      <span className="text-sm font-bold text-white">#{index + 1}</span>
                    </div>
                    <div>
                      <div className="text-sm font-bold text-zinc-900">{item.name}</div>
                      <div className="text-xs text-primary">
                        {item.activeLeases} leases ·{" "}
                        {maxRent > 0
                          ? ((item.rentCollected / maxRent) * 100).toFixed(0)
                          : 0}
                        % of top YTD rent
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-bold text-zinc-900">
                      ${(item.rentCollected / 1000).toFixed(1)}k
                    </div>
                    <div className="text-xs text-muted-foreground">YTD</div>
                  </div>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-200">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-primary to-orange-700 transition-all duration-500"
                    style={{
                      width: `${Math.min((item.rentCollected / maxRent) * 100, 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="rounded-xl border border-green-100 bg-gradient-to-br from-green-50 to-emerald-50 p-6 shadow-lg">
          <div className="mb-6 flex items-center gap-3">
            <div className="rounded-lg bg-green-100 p-2">
              <LineChart className="h-6 w-6 text-green-600" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-green-900">Rent trend</h3>
              <p className="text-xs text-green-600">Monthly series</p>
            </div>
          </div>
          <ChartWrapper type="line" data={rentTrendData.length ? rentTrendData : [{ name: "—", value: 0 }]} />
        </Card>
      </div>
    </div>
  );
}
