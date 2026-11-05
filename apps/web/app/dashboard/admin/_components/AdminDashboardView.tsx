"use client";

import {
    UtilityUsageSection,
    type UtilityUsage,
} from "@/components/utility/UtilityUsageSection";
import Link from "next/link";
import Image from "next/image";
import {
  Building2,
  Home,
  Users,
  DoorOpen,
  Clock3,
  Receipt,
  TrendingUp,
  Filter,
  RotateCcw,
  FileText,
  Wrench,
  BarChart3,
  Plus,
  ExternalLink,
  LineChart,
  PieChart,
  FolderOpen,
  ArrowUpRight,
  ArrowDownRight,
  Shield,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MonthPicker } from "@/components/ui/month-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import PieChartComponent from "@/app/dashboard/global/_components/PieChartComponent";
import AreaChartComponent from "@/app/dashboard/global/_components/AreaChartComponent";
import { formatMoney } from "../reports/_components/types";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { DateInput } from "@/components/ui/date-input";

type MaintenanceStatus = "OPEN" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export type PeriodMode = "all" | "month" | "year" | "custom";

export type DashboardFilterState = {
    periodMode: PeriodMode;
    month: string;
    year: string;
    customFrom: string;
    customTo: string;
    buildingId: string;
};

type BuildingOption = { id: string; name: string };

export type DashboardLinks = {
    reports?: string | null;
    maintenance: string;
    maintenanceItem: (id: string) => string;
    maintenanceNew?: string | null;
    expenses?: string | null;
    expenseItem?: (id: string) => string;
    expenseNew?: string | null;
    quickActions?: Array<{ href: string; label: string; Icon: React.ElementType }>;
};

const DEFAULT_QUICK_ACTIONS: Array<{ href: string; label: string; Icon: React.ElementType }> = [
    { href: "/dashboard/admin/tenants/new", label: "Add Tenant", Icon: Users },
    { href: "/dashboard/admin/financial/payments/record", label: "Record Payment", Icon: CurrencyIcon },
    { href: "/dashboard/admin/leases/new", label: "New Lease", Icon: FileText },
    { href: "/dashboard/admin/units/new", label: "Add Unit", Icon: Home },
    { href: "/dashboard/admin/maintenance/new", label: "Maintenance", Icon: Wrench },
    { href: "/dashboard/admin/reports", label: "Reports", Icon: BarChart3 },
];

const DEFAULT_DASHBOARD_LINKS: DashboardLinks = {
    reports: "/dashboard/admin/reports",
    maintenance: "/dashboard/admin/maintenance",
    maintenanceItem: (id) => `/dashboard/admin/maintenance/${id}/edit`,
    maintenanceNew: "/dashboard/admin/maintenance/new",
    expenses: "/dashboard/admin/expense",
    expenseItem: (id) => `/dashboard/admin/expense/${id}/edit`,
    expenseNew: "/dashboard/admin/expense/new",
};

const YEAR_OPTIONS = (() => {
    const current = new Date().getFullYear();
    return Array.from({ length: 12 }, (_, i) => String(current - 10 + i));
})();

type Props = {
    /** Electricity KW, water m³ and waste collections with money collected. */
    utilityUsage?: UtilityUsage[];
    companyName: string;
    companyLogo?: string | null;
    userName: string;
    now: Date;
    filters: DashboardFilterState;
    onFiltersChange: (patch: Partial<DashboardFilterState>) => void;
    buildings: BuildingOption[];
    buildingsLoading?: boolean;
    periodLabel: string;
    onApplyFilter: () => void;
    onResetFilter: () => void;
    totalUnits: number;
    occupiedUnits: number;
    vacantUnits: number;
    totalTenants: number;
    occupancyRate: number;
    totalIncome: number;
    rentCollected?: number;
    depositCollected?: number;
    /** Utility Charge portions of Payments collected in the period. */
    utilityCollected?: { water: number; electricity: number; waste: number };
    pendingRent: number;
    totalExpenses: number;
    netIncome: number;
    incomeChartData: Array<{ name: string; value: number }>;
    occupancyPieData: Array<{ name: string; value: number; color: string }>;
    pendingMaintenance: Array<{
        id: string;
        title: string;
        status: MaintenanceStatus;
        building: { name: string };
        unit: { unitNumber: string } | null;
    }>;
    recentExpenses: Array<{
        id: string;
        title: string;
        amount: number;
        createdAt: string;
    }>;
    statusLabel: (s: MaintenanceStatus) => string;
    statusClass: (s: MaintenanceStatus) => string;
    formatDate: (iso: string) => string;
    links?: DashboardLinks;
    statsLoading?: boolean;
    financialsLoading?: boolean;
};

function StatNumber({
    loading,
    children,
    className,
    skeletonClassName,
}: {
    loading?: boolean;
    children: React.ReactNode;
    className?: string;
    skeletonClassName?: string;
}) {
    if (loading) {
        return (
            <Skeleton
                className={cn("h-8 w-24 rounded-md sm:h-9 sm:w-28", skeletonClassName)}
            />
        );
    }
    return <span className={className}>{children}</span>;
}

function ColorStatCard({
    label,
    value,
    sub,
    icon: Icon,
    bg,
    watermark,
    valueLoading,
}: {
    label: string;
    value: string | number;
    sub: string;
    icon: React.ElementType;
    bg: string;
    watermark: string;
    valueLoading?: boolean;
}) {
    return (
        <article
            className={cn(
                "relative overflow-hidden rounded-xl p-5 text-white shadow-md transition-transform hover:scale-[1.01]",
                bg
            )}
        >
            <Icon
                className="pointer-events-none absolute -right-2 -bottom-2 h-24 w-24 opacity-15"
                strokeWidth={1.2}
            />
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/85">
                {label}
            </p>
            <div className="mt-2">
                <StatNumber
                    loading={valueLoading}
                    className="text-3xl font-bold tabular-nums tracking-tight sm:text-4xl"
                    skeletonClassName="bg-white/30"
                >
                    {value}
                </StatNumber>
            </div>
            <p className="mt-1 text-xs text-white/80">{sub}</p>
            <p className="sr-only">{watermark}</p>
        </article>
    );
}

function FinanceCard({
    label,
    value,
    sub,
    icon: Icon,
    iconBg,
    iconColor,
    badge,
    badgeVariant = "success",
    valueLoading,
}: {
    label: string;
    value: string;
    sub: string;
    icon: React.ElementType;
    iconBg: string;
    iconColor: string;
    badge?: string;
    badgeVariant?: "success" | "warning" | "secondary";
    valueLoading?: boolean;
}) {
    return (
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        {label}
                    </p>
                    <div className="mt-2">
                        <StatNumber
                            loading={valueLoading}
                            className="text-2xl font-bold text-slate-900 tabular-nums sm:text-3xl"
                        >
                            {value}
                        </StatNumber>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-500">{sub}</p>
                    {badge && !valueLoading && (
                        <Badge variant={badgeVariant} className="mt-2">
                            {badge}
                        </Badge>
                    )}
                </div>
                <div
                    className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
                        iconBg
                    )}
                >
                    <Icon className={cn("h-5 w-5", iconColor)} />
                </div>
            </div>
        </article>
    );
}

function PanelHeader({
    title,
    icon: Icon,
    iconColor,
    href,
}: {
    title: string;
    icon: React.ElementType;
    iconColor: string;
    href?: string | null;
}) {
    return (
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2.5">
                <Icon className={cn("h-5 w-5", iconColor)} />
                <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            </div>
            {href ? (
            <Link
                href={href}
                className="shrink-0 text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline sm:text-sm"
            >
                View all →
            </Link>
            ) : null}
        </div>
    );
}

export function AdminDashboardView({
    utilityUsage = [],
    companyName,
    companyLogo,
    userName,
    now,
    filters,
    onFiltersChange,
    buildings,
    buildingsLoading,
    periodLabel,
    onApplyFilter,
    onResetFilter,
    totalUnits,
    occupiedUnits,
    vacantUnits,
    totalTenants,
    occupancyRate,
    totalIncome,
    rentCollected = totalIncome,
    depositCollected = 0,
    utilityCollected,
    pendingRent,
    totalExpenses,
    netIncome,
    incomeChartData,
    occupancyPieData,
    pendingMaintenance,
    recentExpenses,
    statusLabel,
    statusClass,
    formatDate,
    links: linksProp,
    statsLoading = false,
    financialsLoading = false,
}: Props) {
    const links = { ...DEFAULT_DASHBOARD_LINKS, ...linksProp };
    const utilityParts = [
        ["Water", utilityCollected?.water ?? 0],
        ["Electricity", utilityCollected?.electricity ?? 0],
        ["Waste", utilityCollected?.waste ?? 0],
    ]
        .filter(([, v]) => (v as number) > 0)
        .map(([k, v]) => `${k} ${formatMoney(v as number)}`);
    const utilityTotal =
        (utilityCollected?.water ?? 0) +
        (utilityCollected?.electricity ?? 0) +
        (utilityCollected?.waste ?? 0);
    const timeStr = now.toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
    });
    const dateStr = now.toLocaleDateString(undefined, {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
    });
    const dateShort = now.toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
    });
    const firstName = userName.split(/\s+/)[0] || "Admin";
    const isProfitable = netIncome >= 0;

    return (
        <div className="mx-auto w-full min-w-0 max-w-[1400px] space-y-4 pb-8 sm:space-y-5">
            {/* Header */}
            <section className="rounded-2xl border border-slate-200/80 bg-white px-4 py-4 shadow-sm sm:rounded-xl sm:px-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                        {companyLogo ? (
                            <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 sm:h-14 sm:w-14 sm:rounded-lg">
                                <Image
                                    key={companyLogo}
                                    src={companyLogo}
                                    alt={companyName}
                                    fill
                                    className="object-cover"
                                    sizes="56px"
                                    unoptimized
                                />
                            </div>
                        ) : (
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-md sm:h-14 sm:w-14 sm:rounded-lg">
                                <Building2 className="h-6 w-6 sm:h-7 sm:w-7" />
                            </div>
                        )}
                        <div className="min-w-0 flex-1">
                            <h1 className="truncate text-lg font-bold text-slate-900 sm:text-xl">
                                {companyName}
                            </h1>
                            <p className="mt-0.5 text-sm text-slate-500">
                                Welcome back,{" "}
                                <span className="font-semibold text-slate-800">{firstName}</span>
                            </p>
                            <p className="text-xs text-slate-400 sm:hidden">Property dashboard</p>
                        </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3 sm:block sm:shrink-0 sm:bg-transparent sm:p-0 sm:text-right">
                        <div className="min-w-0 sm:hidden">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                Today
                            </p>
                            <p className="truncate text-xs text-slate-600">{dateShort}</p>
                        </div>
                        <div className="text-right">
                            <p className="text-2xl font-bold tabular-nums text-blue-600 tracking-tight sm:text-3xl">
                                {timeStr}
                            </p>
                            <p className="mt-0.5 hidden text-sm text-slate-500 sm:block">{dateStr}</p>
                        </div>
                    </div>
                </div>
            </section>

            {/* Filter + Quick actions */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm space-y-4 sm:rounded-xl">
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
                    <div className="space-y-1.5">
                        <Label className="text-xs font-medium text-slate-500">Period</Label>
                        <Tabs
                            value={filters.periodMode}
                            onValueChange={(v) =>
                                onFiltersChange({ periodMode: v as PeriodMode })
                            }
                        >
                            <TabsList className="h-9 bg-slate-100">
                                <TabsTrigger value="all" className="text-xs px-3">
                                    All time
                                </TabsTrigger>
                                <TabsTrigger value="month" className="text-xs px-3">
                                    Month
                                </TabsTrigger>
                                <TabsTrigger value="year" className="text-xs px-3">
                                    Year
                                </TabsTrigger>
                                <TabsTrigger value="custom" className="text-xs px-3">
                                    Custom
                                </TabsTrigger>
                            </TabsList>
                        </Tabs>
                    </div>

                    {filters.periodMode === "month" && (
                        <div className="space-y-1.5">
                            <Label className="text-xs font-medium text-slate-500">Month</Label>
                            <MonthPicker
                                aria-label="Month"
                                value={filters.month}
                                onChange={(m) => onFiltersChange({ month: m })}
                                className="h-10 w-full sm:h-9 sm:w-[180px]"
                            />
                        </div>
                    )}

                    {filters.periodMode === "year" && (
                        <div className="space-y-1.5">
                            <Label className="text-xs font-medium text-slate-500">Year</Label>
                            <Select
                                value={filters.year}
                                onValueChange={(v) => onFiltersChange({ year: v })}
                            >
                                <SelectTrigger className="h-10 w-full sm:h-9 sm:w-[140px]">
                                    <SelectValue placeholder="Select year" />
                                </SelectTrigger>
                                <SelectContent>
                                    {YEAR_OPTIONS.map((y) => (
                                        <SelectItem key={y} value={y}>
                                            {y}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}

                    {filters.periodMode === "custom" && (
                        <>
                            <div className="space-y-1.5">
                                <Label className="text-xs font-medium text-slate-500">
                                    Start date
                                </Label>
                                <DateInput
                                    value={filters.customFrom}
                                    onChange={(e) =>
                                        onFiltersChange({ customFrom: e.target.value })
                                    }
                                    className="h-10 w-full sm:h-9 sm:w-[160px]"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label className="text-xs font-medium text-slate-500">
                                    End date
                                </Label>
                                <DateInput
                                    value={filters.customTo}
                                    onChange={(e) =>
                                        onFiltersChange({ customTo: e.target.value })
                                    }
                                    className="h-10 w-full sm:h-9 sm:w-[160px]"
                                />
                            </div>
                        </>
                    )}

                    <div className="space-y-1.5 w-full sm:w-auto sm:min-w-[200px]">
                        <Label className="text-xs font-medium text-slate-500">Building</Label>
                        <SearchableSelect
                            value={filters.buildingId || "all"}
                            onValueChange={(v) =>
                                onFiltersChange({ buildingId: v === "all" ? "" : v })
                            }
                            disabled={buildingsLoading}
                            placeholder="All buildings"
                            searchPlaceholder="Search buildings…"
                            emptyText="No buildings found."
                            className="h-10 w-full sm:h-9 sm:min-w-[200px]"
                            options={[
                                { value: "all", label: "All buildings" },
                                ...buildings.map((b) => ({
                                    value: b.id,
                                    label: b.name,
                                })),
                            ]}
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:w-auto sm:items-center">
                        <Button
                            size="sm"
                            className="h-10 w-full bg-blue-600 hover:bg-blue-700 sm:h-9 sm:w-auto"
                            onClick={onApplyFilter}
                        >
                            <Filter className="h-4 w-4 mr-1.5" />
                            Apply
                        </Button>
                        <Button
                            size="sm"
                            variant="outline"
                            className="h-10 w-full sm:h-9 sm:w-auto"
                            onClick={onResetFilter}
                        >
                            <RotateCcw className="h-4 w-4 mr-1.5" />
                            Reset
                        </Button>
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-4 sm:flex sm:flex-wrap">
                        {(links.quickActions ?? DEFAULT_QUICK_ACTIONS).map(({ href, label, Icon }) => (
                            <Link
                                key={href}
                                href={href}
                                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 text-sm font-medium text-slate-700 transition hover:border-blue-200 hover:bg-white hover:text-blue-700 hover:shadow-sm sm:justify-start sm:rounded-lg sm:px-3.5 sm:py-2"
                            >
                                <Icon className="h-4 w-4 shrink-0 text-slate-500" />
                                <span className="truncate">{label}</span>
                            </Link>
                        ))}
                </div>
            </section>

            {/* Property stats */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <ColorStatCard
                        label="Total Apartments"
                        value={totalUnits}
                        sub="All units"
                        icon={Building2}
                        bg="bg-gradient-to-br from-blue-500 to-blue-600"
                        watermark="buildings"
                        valueLoading={statsLoading}
                    />
                    <ColorStatCard
                        label="Occupied Units"
                        value={occupiedUnits}
                        sub={
                            statsLoading
                                ? "Loading occupancy…"
                                : `${occupancyRate.toFixed(0)}% occupancy rate`
                        }
                        icon={Home}
                        bg="bg-gradient-to-br from-emerald-500 to-green-600"
                        watermark="occupied"
                        valueLoading={statsLoading}
                    />
                    <ColorStatCard
                        label="Vacant Units"
                        value={vacantUnits}
                        sub="Available for rent"
                        icon={DoorOpen}
                        bg="bg-gradient-to-br from-amber-400 to-yellow-500"
                        watermark="vacant"
                        valueLoading={statsLoading}
                    />
                    <ColorStatCard
                        label="Total Tenants"
                        value={totalTenants}
                        sub="Active tenants"
                        icon={Users}
                        bg="bg-gradient-to-br from-violet-500 to-purple-600"
                        watermark="tenants"
                        valueLoading={statsLoading}
                    />
            </section>

            {/* Financial overview: income on the first row, the rest on the second */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    <FinanceCard
                        label="Total Collected"
                        value={formatMoney(totalIncome)}
                        sub={`All income in ${periodLabel}`}
                        icon={ArrowUpRight}
                        iconBg="bg-emerald-50"
                        iconColor="text-emerald-600"
                        valueLoading={financialsLoading}
                    />
                    <FinanceCard
                        label="Rent Collected"
                        value={formatMoney(rentCollected)}
                        sub={`Rent portion · ${periodLabel}`}
                        icon={TrendingUp}
                        iconBg="bg-blue-50"
                        iconColor="text-blue-600"
                        valueLoading={financialsLoading}
                    />
                    <FinanceCard
                        label="Security Deposit"
                        value={formatMoney(depositCollected)}
                        sub={`Deposit portion · ${periodLabel}`}
                        icon={Shield}
                        iconBg="bg-violet-50"
                        iconColor="text-violet-600"
                        valueLoading={financialsLoading}
                    />
            </section>
            <section
                className={cn(
                    "grid grid-cols-1 gap-4 sm:grid-cols-2",
                    utilityTotal > 0 ? "xl:grid-cols-4" : "xl:grid-cols-3",
                )}
            >
                    {utilityTotal > 0 && (
                        <FinanceCard
                            label="Utilities Collected"
                            value={formatMoney(utilityTotal)}
                            sub={utilityParts.join(" · ")}
                            icon={Zap}
                            iconBg="bg-cyan-50"
                            iconColor="text-cyan-600"
                            valueLoading={financialsLoading}
                        />
                    )}
                    <FinanceCard
                        label="Outstanding"
                        value={formatMoney(pendingRent)}
                        sub={`Unpaid in ${periodLabel}`}
                        icon={Clock3}
                        iconBg="bg-amber-50"
                        iconColor="text-amber-600"
                        valueLoading={financialsLoading}
                    />
                    <FinanceCard
                        label="Total Expenses"
                        value={formatMoney(totalExpenses)}
                        sub={`Expenses in ${periodLabel}`}
                        icon={Receipt}
                        iconBg="bg-sky-50"
                        iconColor="text-sky-600"
                        valueLoading={financialsLoading}
                    />
                    <FinanceCard
                        label="Net Income"
                        value={formatMoney(netIncome)}
                        sub={`${periodLabel}: income minus expenses`}
                        icon={CurrencyIcon}
                        iconBg="bg-emerald-50"
                        iconColor="text-emerald-700"
                        badge={isProfitable ? "Profitable" : "Review needed"}
                        badgeVariant={isProfitable ? "success" : "warning"}
                        valueLoading={financialsLoading}
                    />
            </section>

            <UtilityUsageSection usage={utilityUsage} periodLabel={periodLabel} />

            <section className="rounded-2xl bg-[#1e293b] px-4 py-4 shadow-lg sm:rounded-xl sm:px-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 flex-1">
                        <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/20">
                                <ArrowUpRight className="h-5 w-5 text-emerald-400" />
                            </div>
                            <div>
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Total Collected
                                </p>
                                <StatNumber
                                    loading={financialsLoading}
                                    skeletonClassName="bg-emerald-400/30"
                                    className="text-xl font-bold text-emerald-400 tabular-nums"
                                >
                                    {formatMoney(totalIncome)}
                                </StatNumber>
                            </div>
                        </div>
                        <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/20">
                                <TrendingUp className="h-5 w-5 text-blue-400" />
                            </div>
                            <div>
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Rent
                                </p>
                                <StatNumber
                                    loading={financialsLoading}
                                    skeletonClassName="bg-blue-400/30"
                                    className="text-xl font-bold text-blue-400 tabular-nums"
                                >
                                    {formatMoney(rentCollected)}
                                </StatNumber>
                            </div>
                        </div>
                        <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-500/20">
                                <Shield className="h-5 w-5 text-violet-400" />
                            </div>
                            <div>
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Deposit
                                </p>
                                <StatNumber
                                    loading={financialsLoading}
                                    skeletonClassName="bg-violet-400/30"
                                    className="text-xl font-bold text-violet-400 tabular-nums"
                                >
                                    {formatMoney(depositCollected)}
                                </StatNumber>
                            </div>
                        </div>
                        <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-500/20">
                                <ArrowDownRight className="h-5 w-5 text-red-400" />
                            </div>
                            <div>
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Expenses
                                </p>
                                <StatNumber
                                    loading={financialsLoading}
                                    skeletonClassName="bg-red-400/30"
                                    className="text-xl font-bold text-red-400 tabular-nums"
                                >
                                    -{formatMoney(totalExpenses)}
                                </StatNumber>
                            </div>
                        </div>
                    </div>
                    {links.reports ? (
                    <Button
                        variant="outline"
                        className="h-10 w-full shrink-0 border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white sm:h-9 sm:w-auto"
                        asChild
                    >
                        <Link href={links.reports}>
                            <ExternalLink className="h-4 w-4 mr-2" />
                            Full Report
                        </Link>
                    </Button>
                    ) : null}
                </div>
            </section>

            {/* Charts */}
            <section className="grid grid-cols-1 gap-5 xl:grid-cols-3">
                <article className="xl:col-span-2 rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                    <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4">
                        <LineChart className="h-5 w-5 text-blue-600" />
                        <div>
                            <h3 className="text-base font-semibold text-slate-900">
                                Income Overview
                            </h3>
                            <p className="text-xs text-slate-500">
                                Monthly trend · {periodLabel}
                            </p>
                        </div>
                    </div>
                    <div className="p-4 sm:p-5">
                        {financialsLoading ? (
                            <Skeleton className="h-[240px] w-full rounded-lg sm:h-[280px]" />
                        ) : incomeChartData.length > 0 ? (
                            <AreaChartComponent
                                data={incomeChartData}
                                height={240}
                                gradientId="adminIncomeGradient"
                                tooltipLabel="Income"
                                valueFormatter={(v) => formatMoney(v)}
                            />
                        ) : (
                            <div className="flex h-[240px] flex-col items-center justify-center text-sm text-slate-500 sm:h-[280px]">
                                <FolderOpen className="h-10 w-10 text-slate-300 mb-2" />
                                No income data for this period
                            </div>
                        )}
                    </div>
                </article>

                <article className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                    <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4">
                        <PieChart className="h-5 w-5 text-emerald-600" />
                        <div>
                            <h3 className="text-base font-semibold text-slate-900">
                                Occupancy Status
                            </h3>
                            <p className="text-xs text-slate-500">Unit distribution</p>
                        </div>
                    </div>
                    <div className="p-4 sm:p-5">
                        {statsLoading ? (
                            <Skeleton className="h-[240px] w-full rounded-lg sm:h-[280px]" />
                        ) : occupancyPieData.some((d) => d.value > 0) ? (
                            <PieChartComponent
                                variant="donut"
                                data={occupancyPieData}
                                height={240}
                                hideSliceLabels
                                valueFormatter={(v) => `${v} units`}
                            />
                        ) : (
                            <div className="flex h-[240px] flex-col items-center justify-center text-sm text-slate-500 sm:h-[280px]">
                                <FolderOpen className="h-10 w-10 text-slate-300 mb-2" />
                                No units registered yet
                            </div>
                        )}
                    </div>
                </article>
            </section>

            {/* Tables */}
            <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                <article className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                    <PanelHeader
                        title="Pending Maintenance Requests"
                        icon={Wrench}
                        iconColor="text-amber-600"
                        href={links.maintenance}
                    />
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-slate-100 bg-slate-50/80">
                                    <th className="px-5 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Issue
                                    </th>
                                    <th className="px-5 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Unit
                                    </th>
                                    <th className="px-5 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Status
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {pendingMaintenance.length > 0 ? (
                                    pendingMaintenance.map((row) => (
                                        <tr
                                            key={row.id}
                                            className="border-b border-slate-50 hover:bg-slate-50/50 transition-colors"
                                        >
                                            <td className="px-5 py-3">
                                                <Link
                                                    href={links.maintenanceItem(row.id)}
                                                    className="font-medium text-slate-900 hover:text-blue-600"
                                                >
                                                    {row.title}
                                                </Link>
                                            </td>
                                            <td className="px-5 py-3 text-slate-600">
                                                {row.building?.name}
                                                {row.unit?.unitNumber
                                                    ? ` — Suite ${row.unit.unitNumber}`
                                                    : ""}
                                            </td>
                                            <td className="px-5 py-3">
                                                <Badge
                                                    className={cn(
                                                        "font-medium border-0",
                                                        statusClass(row.status)
                                                    )}
                                                >
                                                    {statusLabel(row.status)}
                                                </Badge>
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td
                                            colSpan={3}
                                            className="px-5 py-10 text-center text-slate-500"
                                        >
                                            No pending maintenance requests
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    {links.maintenanceNew ? (
                    <div className="border-t border-slate-100 px-5 py-3">
                        <Link
                            href={links.maintenanceNew}
                            className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700"
                        >
                            <Plus className="h-4 w-4" />
                            Log new request
                        </Link>
                    </div>
                    ) : null}
                </article>

                <article className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                    <PanelHeader
                        title="Recent Expenses"
                        icon={Receipt}
                        iconColor="text-blue-600"
                        href={links.expenses}
                    />
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-slate-100 bg-slate-50/80">
                                    <th className="px-5 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Description
                                    </th>
                                    <th className="px-5 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Date
                                    </th>
                                    <th className="px-5 py-2.5 text-right text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Amount
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {recentExpenses.length > 0 ? (
                                    recentExpenses.map((row) => (
                                        <tr
                                            key={row.id}
                                            className="border-b border-slate-50 hover:bg-slate-50/50 transition-colors"
                                        >
                                            <td className="px-5 py-3">
                                                {links.expenseItem ? (
                                                <Link
                                                    href={links.expenseItem(row.id)}
                                                    className="font-medium text-slate-900 hover:text-blue-600 line-clamp-1"
                                                >
                                                    {row.title}
                                                </Link>
                                                ) : (
                                                <span className="font-medium text-slate-900 line-clamp-1">
                                                    {row.title}
                                                </span>
                                                )}
                                            </td>
                                            <td className="px-5 py-3 text-slate-600 whitespace-nowrap">
                                                {formatDate(row.createdAt)}
                                            </td>
                                            <td className="px-5 py-3 text-right font-semibold text-slate-900 tabular-nums">
                                                {formatMoney(row.amount)}
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={3} className="px-5 py-10">
                                            <div className="flex flex-col items-center justify-center text-slate-500">
                                                <FolderOpen className="h-10 w-10 text-slate-300 mb-2" />
                                                <p className="text-sm">No data available</p>
                                            </div>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    {links.expenseNew ? (
                    <div className="border-t border-slate-100 px-5 py-3">
                        <Link
                            href={links.expenseNew}
                            className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700"
                        >
                            <Plus className="h-4 w-4" />
                            Add Expense
                        </Link>
                    </div>
                    ) : null}
                </article>
            </section>
        </div>
    );
}
