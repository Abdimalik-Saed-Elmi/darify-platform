"use client";

import {
    UtilityUsageSection,
    type UtilityUsage,
} from "@/components/utility/UtilityUsageSection";
import Link from "next/link";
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
  FolderOpen,
  ArrowUpRight,
  ChevronRight,
  Shield,
  Zap,
  Sparkles,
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
import { formatMoney } from "../reports/_components/types";
import { cn } from "@/lib/utils";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { DateInput } from "@/components/ui/date-input";
import { useInBrowser } from "@/hooks/use-in-browser";
import { DashboardHero } from "./DashboardHero";
import { DashboardStatCard } from "./DashboardStatCard";
import { DashboardMoneyCard } from "./DashboardMoneyCard";
import { CollectedChart, UnitsDonut } from "./DashboardCharts";
import {
    DashboardBuildings,
    type BuildingOverviewRow,
    type BuildingProfile,
} from "./DashboardBuildings";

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
    /**
     * Backlog 12, the design the owner approved on 15 November 2026. "manager" drops Net income and
     * its Profitable / Review-needed badge (a manager has no books, no profit and loss and no
     * balance sheet, so they cannot audit it), drops Recent expenses (the manager page can only ever
     * feed it an empty list), and leads with the two things that need doing today - Outstanding and
     * Pending maintenance - instead of the company's money row. The admin's dashboard is untouched.
     */
    variant?: "admin" | "manager";
    /** The hero's heading when it is not the company: the buildings a manager manages. */
    heroHeading?: string;
    companyLogo?: string | null;
    userName: string;
    now: Date;
    filters: DashboardFilterState;
    onFiltersChange: (patch: Partial<DashboardFilterState>) => void;
    buildings: BuildingOption[];
    buildingsLoading?: boolean;
    /** `buildingsOverview` from GET /api/v1/admin/dashboard: unit and occupied counts per building. */
    buildingsOverview?: BuildingOverviewRow[];
    /** Address, cover photo and active flag per building, from the buildings read the page already makes. */
    buildingProfiles?: BuildingProfile[];
    /**
     * Unused since the donut moved to counts (occupied, vacant, the rest). Kept optional because the
     * building manager dashboard shares this view and still passes it.
     */
    occupancyPieData?: Array<{ name: string; value: number; color: string }>;
    periodLabel: string;
    onApplyFilter: () => void;
    onResetFilter: () => void;
    totalUnits: number;
    occupiedUnits: number;
    vacantUnits: number;
    totalTenants: number;
    /** Registered buildings in scope (counts.buildings); the Total units context line. */
    totalBuildings?: number;
    /**
     * Superseded: the view now derives occupancy over managed units (occupied / (occupied + vacant)) from
     * occupiedUnits and vacantUnits. Still passed by both pages; ignored.
     */
    occupancyRate?: number;
    totalIncome: number;
    rentCollected?: number;
    depositCollected?: number;
    /** Utility Charge portions of Payments collected in the period. */
    utilityCollected?: { water: number; electricity: number; waste: number };
    pendingRent: number;
    /** Still supplied: netIncome is income minus this. No card shows it any more. */
    totalExpenses?: number;
    netIncome: number;
    incomeChartData: Array<{ name: string; value: number }>;
    pendingMaintenance: Array<{
        id: string;
        title: string;
        status: MaintenanceStatus;
        building: { name: string };
        unit: { unitNumber: string } | null;
    }>;
    /** Optional since backlog 12: the manager's dashboard does not render this card at all. */
    recentExpenses?: Array<{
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

const LIST_CARD = "overflow-hidden rounded-[10px] border border-[color:var(--line)] bg-white";

/**
 * THE FIRST RUN (phase 6, the owner, 15 November 2026): *"Deployment is not 'the software is on a
 * server'; it is 'a company can start using it'."*
 *
 * A company that has just been created has no building, no unit and nobody but its administrator.
 * Every screen it opens is an empty table, and nothing on any of them says which empty table to fill
 * first. This card does, and it disappears the moment the three are done - it is not a tour that has
 * to be dismissed, it is the state of the company, read from the counts the dashboard already has.
 */
function FirstRunCard({ buildings, units }: { buildings: number; units: number }) {
    const steps = [
        {
            done: buildings > 0,
            title: "Add your first building",
            why: "Everything else hangs off a building: units, tenants, rent and repairs.",
            href: "/dashboard/admin/buildings/new",
            action: "Add a building",
        },
        {
            done: units > 0,
            title: "Add your first unit",
            why: "A unit is what a tenant rents and what an invoice is raised against.",
            href: "/dashboard/admin/units/new",
            action: "Add a unit",
        },
    ];
    const nextStep = steps.find((s) => !s.done);
    if (!nextStep) return null;
    const doneCount = steps.filter((s) => s.done).length;

    return (
        <section className="overflow-hidden rounded-[10px] border border-[color:var(--company-secondary)] bg-[#FFFDF7]">
            <div className="flex items-center gap-[9px] border-b border-[color:var(--line-soft)] px-3.5 py-3">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[color:var(--warn-bg)] text-[color:var(--warn)]">
                    <Sparkles className="h-3.5 w-3.5" />
                </div>
                <h3 className="text-[14.5px] leading-tight font-bold text-[color:var(--ink)]">Start here</h3>
                <span className="ml-auto text-xs font-[650] text-[color:var(--ink-3)]">
                    {doneCount} of {steps.length} done
                </span>
            </div>
            <ol className="divide-y divide-[color:var(--line-soft)]">
                {steps.map((step) => (
                    <li key={step.title} className="flex items-center gap-3 px-3.5 py-3">
                        <span
                            className={cn(
                                "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold",
                                step.done
                                    ? "border-transparent bg-[color:var(--good)] text-white"
                                    : "border-[color:var(--line)] bg-white text-[color:var(--ink-3)]",
                            )}
                        >
                            {step.done ? "✓" : ""}
                        </span>
                        <div className="min-w-0 flex-1">
                            <p
                                className={cn(
                                    "truncate text-[13px] font-semibold",
                                    step.done ? "text-[color:var(--ink-3)] line-through" : "text-[color:var(--ink)]",
                                )}
                            >
                                {step.title}
                            </p>
                            {!step.done ? <p className="text-[11px] text-[color:var(--ink-3)]">{step.why}</p> : null}
                        </div>
                        {!step.done ? (
                            <Link
                                href={step.href}
                                className="shrink-0 rounded-lg bg-[color:var(--company-primary)] px-2.5 py-1.5 text-xs font-[650] text-white hover:opacity-90"
                            >
                                {step.action}
                            </Link>
                        ) : null}
                    </li>
                ))}
            </ol>
        </section>
    );
}

function ListHeader({
    title,
    icon: Icon,
    chip,
    href,
}: {
    title: string;
    icon: React.ElementType;
    chip: string;
    href?: string | null;
}) {
    return (
        <div className="flex items-center gap-[9px] border-b border-[color:var(--line-soft)] px-3.5 py-3">
            <div className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg", chip)}>
                <Icon className="h-3.5 w-3.5" />
            </div>
            <h3 className="text-[14.5px] leading-tight font-bold text-[color:var(--ink)]">{title}</h3>
            {href ? (
                <Link
                    href={href}
                    className="ml-auto flex shrink-0 items-center gap-[5px] text-xs font-[650] text-[color:var(--company-primary-text)] hover:underline"
                >
                    View all
                    <ChevronRight className="h-3 w-3" strokeWidth={2.5} />
                </Link>
            ) : null}
        </div>
    );
}

export function AdminDashboardView({
    utilityUsage = [],
    variant = "admin",
    heroHeading,
    companyName,
    companyLogo,
    userName,
    now,
    filters,
    onFiltersChange,
    buildings,
    buildingsLoading,
    buildingsOverview,
    buildingProfiles = [],
    periodLabel,
    onApplyFilter,
    onResetFilter,
    totalUnits,
    occupiedUnits,
    vacantUnits,
    totalTenants,
    totalBuildings,
    occupancyRate,
    totalIncome,
    rentCollected = totalIncome,
    depositCollected = 0,
    utilityCollected,
    pendingRent,
    netIncome,
    incomeChartData,
    pendingMaintenance,
    recentExpenses = [],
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
    const inBrowser = useInBrowser();
    // Until the browser draws it, the clock's place is kept empty.
    const drawn = (text: string) => (inBrowser ? text : "\u00a0");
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
    // The "Profitable" badge this fed is gone: see the Net income card below. Kept out rather than
    // left unused, so nothing reaches for it again.
    // Occupancy is measured over the units the company manages (occupied plus available), the same set the
    // building cards count, so a building card that reads 4 of 4 and this card cannot disagree.
    const managedUnits = occupiedUnits + vacantUnits;
    const managedOccupancyRate = managedUnits > 0 ? (occupiedUnits / managedUnits) * 100 : 0;
    const isManager = variant === "manager";

    // Backlog 12: the manager's dashboard shows this card at the TOP, beside Outstanding, and
    // the admin's shows it below the charts. One piece of markup, rendered in one place or the
    // other - never both.
    const maintenanceCard = (
            <article className={LIST_CARD}>
                <ListHeader
                    title="Pending maintenance"
                    icon={Wrench}
                    chip="bg-[color:var(--warn-bg)] text-[color:var(--warn)]"
                    href={links.maintenance}
                />
                {pendingMaintenance.length > 0 ? (
                    <ul>
                        {pendingMaintenance.map((row) => (
                            <li
                                key={row.id}
                                className="flex items-center gap-3 border-b border-[color:var(--line-soft)] px-3.5 py-2.5 last:border-b-0"
                            >
                                <div className="min-w-0 flex-1">
                                    <Link
                                        href={links.maintenanceItem(row.id)}
                                        className="block truncate text-[13px] font-semibold text-[color:var(--ink)] hover:text-[color:var(--company-primary-text)]"
                                    >
                                        {row.title}
                                    </Link>
                                    <p className="truncate text-[11px] text-[color:var(--ink-3)]">
                                        {row.building?.name}
                                        {row.unit?.unitNumber ? ` — Suite ${row.unit.unitNumber}` : ""}
                                    </p>
                                </div>
                                <Badge className={cn("shrink-0 border-0 font-medium", statusClass(row.status))}>
                                    {statusLabel(row.status)}
                                </Badge>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="px-3.5 py-8 text-center text-sm text-slate-500">
                        No pending maintenance requests
                    </p>
                )}
                {links.maintenanceNew ? (
                    <div className="border-t border-[color:var(--line-soft)] px-3.5 py-2.5">
                        <Link
                            href={links.maintenanceNew}
                            className="inline-flex items-center gap-1.5 text-xs font-[650] text-[color:var(--company-primary-text)] hover:underline"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            Log new request
                        </Link>
                    </div>
                ) : null}
            </article>
    );

    return (
        <div className="mx-auto w-full min-w-0 max-w-[1400px] space-y-4 pb-8 sm:space-y-5">
            <DashboardHero
                companyName={companyName}
                heading={heroHeading}
                companyLogo={companyLogo}
                firstName={firstName}
                timeStr={drawn(timeStr)}
                dateStr={drawn(dateStr)}
                dateShort={drawn(dateShort)}
            />

            {/* Filter + Quick actions. Two rows on purpose at every width: filters, then the quick actions under a
                hairline, so the bar never wraps by accident and leaves a gap. */}
            <section className="flex flex-col gap-3 rounded-[10px] border border-[color:var(--line)] bg-white px-3 py-2.5">
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
                    <div className="space-y-1.5">
                        <Label className="text-[10px] font-bold tracking-[0.12em] text-[color:var(--ink-3)] uppercase">Period</Label>
                        <Tabs
                            value={filters.periodMode}
                            onValueChange={(v) =>
                                onFiltersChange({ periodMode: v as PeriodMode })
                            }
                        >
                            <TabsList className="h-9 rounded-lg bg-[#F2F5F8]">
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
                            <Label className="text-[10px] font-bold tracking-[0.12em] text-[color:var(--ink-3)] uppercase">Month</Label>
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
                            <Label className="text-[10px] font-bold tracking-[0.12em] text-[color:var(--ink-3)] uppercase">Year</Label>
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
                                <Label className="text-[10px] font-bold tracking-[0.12em] text-[color:var(--ink-3)] uppercase">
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
                                <Label className="text-[10px] font-bold tracking-[0.12em] text-[color:var(--ink-3)] uppercase">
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
                        <Label className="text-[10px] font-bold tracking-[0.12em] text-[color:var(--ink-3)] uppercase">Building</Label>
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
                            className="h-10 w-full bg-[var(--company-primary)] shadow-[0_1px_2px_color-mix(in_srgb,var(--company-primary)_28%,transparent)] hover:bg-[var(--company-primary-lift)] sm:h-9 sm:w-auto"
                            onClick={onApplyFilter}
                        >
                            <Filter className="h-4 w-4 mr-1.5" />
                            Apply
                        </Button>
                        <Button
                            size="sm"
                            variant="ghost"
                            className="h-10 w-full text-[color:var(--ink-3)] sm:h-9 sm:w-auto"
                            onClick={onResetFilter}
                        >
                            <RotateCcw className="h-4 w-4 mr-1.5" />
                            Reset
                        </Button>
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-2 border-t border-[color:var(--line-soft)] pt-3 sm:flex sm:flex-wrap">
                        {(links.quickActions ?? DEFAULT_QUICK_ACTIONS).map(({ href, label, Icon }) => (
                            <Link
                                key={href}
                                href={href}
                                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[color:var(--line)] bg-white px-3 py-2 text-[11.5px] font-semibold text-[color:var(--ink-2)] transition hover:border-[color:var(--company-primary-text)] hover:text-[color:var(--company-primary-text)] sm:justify-start sm:py-1.5"
                            >
                                <Icon className="h-3.5 w-3.5 shrink-0 text-[color:var(--ink-3)]" />
                                <span className="truncate">{label}</span>
                            </Link>
                        ))}
                </div>
            </section>

            {/* Phase 6: the first run. Nothing is shown once the three are done, and never to a
                manager - a manager cannot create a building or invite anybody. */}
            {!isManager ? (
                <FirstRunCard buildings={totalBuildings ?? 0} units={totalUnits} />
            ) : null}

            {/* Backlog 12, approved by the owner on 15 November 2026: "A manager's day is units,
                tenants, rent owed and repairs", so their dashboard leads with Outstanding and Pending
                maintenance - "the two things that need doing today" - and the admin's order is
                unchanged. Outstanding is NOT repeated in the money row below for a manager. */}
            {isManager ? (
                <section className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                    <DashboardMoneyCard
                        label="Outstanding"
                        value={formatMoney(pendingRent)}
                        footer={`Unpaid in ${periodLabel}`}
                        icon={Clock3}
                        tone="amber"
                        loading={financialsLoading}
                    />
                    {maintenanceCard}
                </section>
            ) : null}

            {/* Property stats */}
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <DashboardStatCard
                        label="Total units"
                        value={totalUnits}
                        context={
                            totalBuildings === undefined ? (
                                "All units"
                            ) : (
                                <>
                                    across{" "}
                                    <b className="font-[650] text-[color:var(--ink-2)]">
                                        {totalBuildings} {totalBuildings === 1 ? "building" : "buildings"}
                                    </b>
                                </>
                            )
                        }
                        icon={Building2}
                        tone="brand"
                        loading={statsLoading}
                    />
                    <DashboardStatCard
                        label="Occupied"
                        value={occupiedUnits}
                        context={
                            statsLoading ? (
                                "Loading occupancy…"
                            ) : (
                                <>
                                    <b className="font-[650] text-[color:var(--ink-2)]">
                                        {managedOccupancyRate.toFixed(0)}%
                                    </b>{" "}
                                    of {managedUnits} managed
                                </>
                            )
                        }
                        icon={Home}
                        tone="good"
                        loading={statsLoading}
                        ringPercent={managedOccupancyRate}
                    />
                    <DashboardStatCard
                        label="Vacant"
                        value={vacantUnits}
                        context={vacantUnits > 0 ? "available for rent" : "none available for rent"}
                        icon={DoorOpen}
                        tone="grey"
                        loading={statsLoading}
                    />
                    <DashboardStatCard
                        label="Tenants"
                        value={totalTenants}
                        context="active tenants"
                        icon={Users}
                        tone="amber"
                        loading={statsLoading}
                    />
            </section>

            {/* Money cards. Only Total collected has a real twelve-month series (incomeLast12Months),
                so only it draws a sparkline; Rent and Deposit have no series and show none. */}
            <section className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${isManager && utilityTotal > 0 ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
                    <DashboardMoneyCard
                        label="Total collected"
                        value={formatMoney(totalIncome)}
                        footer={`All income in ${periodLabel}`}
                        icon={ArrowUpRight}
                        tone="good"
                        loading={financialsLoading}
                        series={incomeChartData.map((d) => d.value)}
                    />
                    <DashboardMoneyCard
                        label="Rent collected"
                        value={formatMoney(rentCollected)}
                        footer={`Rent portion · ${periodLabel}`}
                        icon={TrendingUp}
                        tone="brand"
                        loading={financialsLoading}
                    />
                    <DashboardMoneyCard
                        label="Security deposit"
                        value={formatMoney(depositCollected)}
                        footer={`Deposit portion · ${periodLabel}`}
                        icon={Shield}
                        tone="grey"
                        loading={financialsLoading}
                    />
                    {isManager && utilityTotal > 0 ? (
                        <DashboardMoneyCard
                            label="Services Collected"
                            value={formatMoney(utilityTotal)}
                            footer={utilityParts.join(" · ")}
                            icon={Zap}
                            tone="brand"
                            loading={financialsLoading}
                        />
                    ) : null}
            </section>
            {/* The second line of the money row. Outstanding and Net Income moved here from the old
                finance row; Services Collected keeps them company when there is any.

                The owner, 15 November 2026, 11:10 s4: "The blank third slot when Services Collected
                is hidden: fix it. A money row with a hole in it looks like a figure failed to load."
                So the second line is its own grid and takes the width it has cards for — three
                across when the services figure is there, two across when it is not. */}
            {isManager ? null : (
            <section className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${utilityTotal > 0 ? "xl:grid-cols-3" : "xl:grid-cols-2"}`}>
                    <DashboardMoneyCard
                        label="Outstanding"
                        value={formatMoney(pendingRent)}
                        footer={`Unpaid in ${periodLabel}`}
                        icon={Clock3}
                        tone="amber"
                        loading={financialsLoading}
                    />
                    {/*
                      * THE BADGE IS GONE (the owner, 16 November 2026, 18:45).
                      *
                      * It read "Profitable" or "Review needed" from `netIncome`, and `netIncome` is
                      * `totalIncome - periodSpend` where `totalIncome` is everything COLLECTED -
                      * including the security deposit, which is money the company must give back. A
                      * deposit is a liability; the books know it; Profit & Loss would contradict this
                      * badge. His words: "A 'Profitable' badge computed from somebody's deposit is the
                      * worst kind of wrong number because it is flattering."
                      *
                      * The badge is a CLAIM, and the claim was wrong, so it comes off now. The
                      * arithmetic beneath it is a money change and is next after the charge path, with
                      * a reviewer who did not write it: deposits leave income everywhere, while
                      * collected cash may still count them because the money did arrive.
                      *
                      * The figure keeps its own footer saying what it is made of, so nobody reads it
                      * as profit in the meantime.
                      */}
                    <DashboardMoneyCard
                        label="Net income"
                        value={formatMoney(netIncome)}
                        footer={<span>{`${periodLabel}: everything collected, less expenses — not profit`}</span>}
                        icon={CurrencyIcon}
                        tone="good"
                        loading={financialsLoading}
                    />
                    {utilityTotal > 0 && (
                        <DashboardMoneyCard
                            label="Services Collected"
                            value={formatMoney(utilityTotal)}
                            footer={utilityParts.join(" · ")}
                            icon={Zap}
                            tone="brand"
                            loading={financialsLoading}
                        />
                    )}
            </section>
            )}
            {/* Only pages that supply buildingsOverview show the cards (the building manager dashboard shares this view). */}
            {buildingsOverview !== undefined ? (
                <DashboardBuildings
                    overview={buildingsOverview}
                    profiles={buildingProfiles}
                    loading={statsLoading || Boolean(buildingsLoading)}
                />
            ) : null}

            {/* The two charts sit below the buildings: the buildings are what the eye lands on. */}
            <section className="grid grid-cols-1 gap-3 xl:grid-cols-[1.85fr_1fr]">
                <CollectedChart
                    data={incomeChartData}
                    periodLabel={periodLabel}
                    loading={financialsLoading}
                    formatValue={formatMoney}
                />
                <UnitsDonut
                    totalUnits={totalUnits}
                    occupiedUnits={occupiedUnits}
                    vacantUnits={vacantUnits}
                    loading={statsLoading}
                />
            </section>

            <UtilityUsageSection usage={utilityUsage} periodLabel={periodLabel} />

            {/* Pending maintenance and recent expenses, as cards in the v2 language, below the charts.
                Not for a manager: their maintenance card is at the top of the page, and Recent
                expenses is dropped (backlog 12) rather than left showing its empty state for ever. */}
            {isManager ? null : (
            <section className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                {maintenanceCard}

                <article className={LIST_CARD}>
                    <ListHeader
                        title="Recent expenses"
                        icon={Receipt}
                        chip="bg-[var(--company-primary-tint)] text-[color:var(--company-primary-text)]"
                        href={links.expenses}
                    />
                    {recentExpenses.length > 0 ? (
                        <ul>
                            {recentExpenses.map((row) => (
                                <li
                                    key={row.id}
                                    className="flex items-center gap-3 border-b border-[color:var(--line-soft)] px-3.5 py-2.5 last:border-b-0"
                                >
                                    <div className="min-w-0 flex-1">
                                        {links.expenseItem ? (
                                            <Link
                                                href={links.expenseItem(row.id)}
                                                className="block truncate text-[13px] font-semibold text-[color:var(--ink)] hover:text-[color:var(--company-primary-text)]"
                                            >
                                                {row.title}
                                            </Link>
                                        ) : (
                                            <span className="block truncate text-[13px] font-semibold text-[color:var(--ink)]">
                                                {row.title}
                                            </span>
                                        )}
                                        <p className="text-[11px] text-[color:var(--ink-3)]">{formatDate(row.createdAt)}</p>
                                    </div>
                                    <span className="shrink-0 text-[13px] font-bold text-[color:var(--ink)] tabular-nums">
                                        {formatMoney(row.amount)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <div className="flex flex-col items-center justify-center px-3.5 py-8 text-slate-500">
                            <FolderOpen className="mb-2 h-10 w-10 text-slate-300" />
                            <p className="text-sm">No data available</p>
                        </div>
                    )}
                    {links.expenseNew ? (
                        <div className="border-t border-[color:var(--line-soft)] px-3.5 py-2.5">
                            <Link
                                href={links.expenseNew}
                                className="inline-flex items-center gap-1.5 text-xs font-[650] text-[color:var(--company-primary-text)] hover:underline"
                            >
                                <Plus className="h-3.5 w-3.5" />
                                Add Expense
                            </Link>
                        </div>
                    ) : null}
                </article>
            </section>
            )}
        </div>
    );
}
