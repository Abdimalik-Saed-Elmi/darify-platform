"use client";

import Link from "next/link";
import {
  Zap,
  Droplets,
  Trash2,
  FileText,
  Clock3,
  CheckCircle2,
  Settings,
  Plus,
  Filter,
  RotateCcw,
  AlertTriangle,
  FolderOpen,
  Building2,
  Home,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MonthPicker } from "@/components/ui/month-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useInBrowser } from "@/hooks/use-in-browser";
import { cn } from "@/lib/utils";
import { setActiveUtilityCompanyId } from "@/lib/utility-active-company";
import {
  BILL_STATUS_BADGE,
  UTILITY_TYPE_BADGE,
  formatMoney,
  type UtilityBillStatus,
  type UtilityType,
} from "./types";
import {
  UtilityUsageSection,
  formatQuantity,
  type UtilityUsage,
} from "@/components/utility/UtilityUsageSection";
import { DateInput } from "@/components/ui/date-input";

export type PeriodMode = "all" | "month" | "year" | "custom";

export type DashboardPeriodFilters = {
  periodMode: PeriodMode;
  month: string;
  year: string;
  customFrom: string;
  customTo: string;
};

export type DashboardCompanyCard = {
  company: {
    id: string;
    name: string;
    type: UtilityType;
    ratePerUnit: number | null;
    fixedAmount?: number | null;
    unitLabel: string;
    parentCompany?: { id: string; name: string } | null;
  };
  stats: {
    customerCount: number;
    totalBills: number;
    draft: number;
    sent: number;
    paid: number;
    outstandingAmount: number;
  };
  /** KW / m³ / waste collections, billed and collected in the period. */
  usage?: UtilityUsage;
};

type RecentBill = {
  id: string;
  billNumber: string;
  totalAmount: number;
  status: string;
  issueDate: string;
  utilityCustomer: { houseNo: string; customerName: string };
  unit?: { unitNumber: string; building: { name: string } } | null;
  utilityCompany?: { id: string; name: string; type: UtilityType };
};

type Props = {
  userName: string;
  now: Date;
  filters: DashboardPeriodFilters;
  onFiltersChange: (patch: Partial<DashboardPeriodFilters>) => void;
  periodLabel: string;
  onApplyFilter: () => void;
  onResetFilter: () => void;
  companies: DashboardCompanyCard[];
  aggregate: {
    totalBills: number;
    outstandingAmount: number;
    sent: number;
    paid: number;
    draft: number;
    occupiedUnits: number;
    usage: UtilityUsage[];
  };
  recentBills: RecentBill[];
  formatDate: (iso: string) => string;
  isFetching?: boolean;
};

const YEAR_OPTIONS = (() => {
  const current = new Date().getFullYear();
  return Array.from({ length: 12 }, (_, i) => String(current - 10 + i));
})();

const TYPE_ICON: Record<UtilityType, React.ElementType> = {
  ELECTRICITY: Zap,
  WATER: Droplets,
  WASTE: Trash2,
};

/*
 * The service's colour, by name. The owner, 17 November 2026: "orange, blue, green carry meaning here
 * - they identify a service, which is the one job colour is allowed to do alone - so they stay and
 * become tokens. An unnamed colour is one the next person guesses at."
 *
 * The values live in globals.css as `--service-*-from` / `--service-*-to` and are unchanged; what is
 * new is that a reader of this file is told WHICH SERVICE the colour means, not which Tailwind shade
 * it happens to be.
 */
const TYPE_GRADIENT: Record<UtilityType, string> = {
  ELECTRICITY: "service-electricity",
  WATER: "service-water",
  WASTE: "service-waste",
};

function FinanceCard({
  label,
  value,
  sub,
  icon: Icon,
  iconBg,
  iconColor,
}: {
  label: string;
  value: string | number;
  sub: string;
  icon: React.ElementType;
  iconBg: string;
  iconColor: string;
}) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {label}
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums sm:text-3xl">
            {value}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">{sub}</p>
        </div>
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
            iconBg,
          )}
        >
          <Icon className={cn("h-5 w-5", iconColor)} />
        </div>
      </div>
    </article>
  );
}

function rateConfigured(card: DashboardCompanyCard) {
  const { company } = card;
  if (company.type === "WASTE") {
    return company.fixedAmount != null && company.fixedAmount > 0;
  }
  return company.ratePerUnit != null && company.ratePerUnit > 0;
}

export function UtilityDashboardView({
  userName,
  now,
  filters,
  onFiltersChange,
  periodLabel,
  onApplyFilter,
  onResetFilter,
  companies,
  aggregate,
  recentBills,
  formatDate,
  isFetching,
}: Props) {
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
  const firstName = userName.split(/\s+/)[0] || "User";
  const unconfigured = companies.filter((c) => !rateConfigured(c));
  const multi = companies.length > 1;

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1400px] space-y-4 pb-8 sm:space-y-5">
      {/* Header */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-gradient-to-br from-slate-900 via-slate-800 to-teal-900 px-4 py-5 shadow-sm sm:rounded-xl sm:px-6 sm:py-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-200/80">
              Service provider portal
            </p>
            <h1 className="mt-1 text-xl font-bold text-white sm:text-2xl">
              Welcome back, {firstName}
            </h1>
            <p className="mt-1 text-sm text-slate-300">
              {multi
                ? `Managing ${companies.length} service providers`
                : companies[0]
                  ? companies[0].company.name
                  : "Service billing portal"}
            </p>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl bg-white/10 px-4 py-3 ring-1 ring-white/15 sm:block sm:shrink-0 sm:bg-transparent sm:p-0 sm:ring-0 sm:text-right">
            <div className="min-w-0 sm:hidden">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-teal-200/70">
                Today
              </p>
              <p className="truncate text-xs text-slate-200">{drawn(dateShort)}</p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-bold tabular-nums tracking-tight text-teal-200 sm:text-3xl">
                {drawn(timeStr)}
              </p>
              <p className="mt-0.5 hidden text-sm text-slate-300 sm:block">
                {drawn(dateStr)}
              </p>
            </div>
          </div>
        </div>
      </section>

      {unconfigured.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              {unconfigured.length === 1
                ? `${unconfigured[0].company.name} needs billing configuration`
                : `${unconfigured.length} companies need billing configuration`}
            </p>
            <p className="mt-0.5 text-amber-800">
              Set rates or fixed fees in Settings before creating bills.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="shrink-0 border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
            asChild
          >
            <Link href="/dashboard/utility/settings">Configure</Link>
          </Button>
        </div>
      )}

      {/* Filter + Quick actions */}
      <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:rounded-xl">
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
                <TabsTrigger value="all" className="px-3 text-xs">
                  All time
                </TabsTrigger>
                <TabsTrigger value="month" className="px-3 text-xs">
                  Month
                </TabsTrigger>
                <TabsTrigger value="year" className="px-3 text-xs">
                  Year
                </TabsTrigger>
                <TabsTrigger value="custom" className="px-3 text-xs">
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

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
            <Button
              size="sm"
              className="h-10 w-full bg-teal-700 hover:bg-teal-800 sm:h-9 sm:w-auto"
              onClick={onApplyFilter}
              disabled={isFetching}
            >
              <Filter className="mr-1.5 h-4 w-4" />
              Apply
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-10 w-full sm:h-9 sm:w-auto"
              onClick={onResetFilter}
            >
              <RotateCcw className="mr-1.5 h-4 w-4" />
              Reset
            </Button>
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Showing bill stats for{" "}
          <span className="font-medium text-slate-700">{periodLabel}</span>
          {" · "}Occupied units are current (not filtered by period)
        </p>

        <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-4 sm:flex sm:flex-wrap">
          {[
            {
              href: "/dashboard/utility/bills/new",
              label: "New bill",
              Icon: Plus,
            },
            {
              href: "/dashboard/utility/settings",
              label: "Settings",
              Icon: Settings,
            },
            {
              href: "/dashboard/utility/bills",
              label: "View all bills",
              Icon: FileText,
            },
          ].map(({ href, label, Icon }) => (
            <Link
              key={href}
              href={href}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 text-sm font-medium text-slate-700 transition hover:border-teal-200 hover:bg-white hover:text-teal-800 hover:shadow-sm sm:justify-start sm:rounded-lg sm:px-3.5 sm:py-2"
            >
              <Icon className="h-4 w-4 shrink-0 text-slate-500" />
              <span className="truncate">{label}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Your utilities — cards, not tabs */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
            Your services
          </h2>
          <span className="text-xs text-slate-400">
            {companies.length} compan{companies.length === 1 ? "y" : "ies"}
          </span>
        </div>

        {companies.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center">
            <Building2 className="mb-3 h-10 w-10 text-slate-300" />
            <p className="text-sm font-medium text-slate-800">
              No service providers assigned
            </p>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Ask your property admin to assign you to a service provider.
            </p>
          </div>
        ) : (
          <div
            className={cn(
              "grid gap-4",
              companies.length === 1
                ? "grid-cols-1"
                : "grid-cols-1 md:grid-cols-2 xl:grid-cols-3",
            )}
          >
            {companies.map((card) => {
              const TypeIcon = TYPE_ICON[card.company.type];
              const typeBadge = UTILITY_TYPE_BADGE[card.company.type];
              const configured = rateConfigured(card);
              const isWaste = card.company.type === "WASTE";
              return (
                <article
                  key={card.company.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
                    <div
                      className={cn(
                        "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm",
                        TYPE_GRADIENT[card.company.type],
                      )}
                    >
                      <TypeIcon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate font-semibold text-slate-900">
                          {card.company.name}
                        </h3>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            typeBadge.tone,
                          )}
                        >
                          {typeBadge.label}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {configured
                          ? isWaste
                            ? `Fixed fee ${formatMoney(card.company.fixedAmount ?? 0)}`
                            : `Rate ${formatMoney(card.company.ratePerUnit ?? 0)} / ${card.company.unitLabel}`
                          : "Rate not configured"}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 px-5 py-4 text-sm">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Bills
                      </p>
                      <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                        {card.stats.totalBills}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Outstanding
                      </p>
                      <p className="mt-0.5 text-lg font-bold tabular-nums text-amber-700">
                        {formatMoney(card.stats.outstandingAmount)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Unpaid
                      </p>
                      <p className="mt-0.5 font-semibold tabular-nums text-slate-800">
                        {card.stats.sent}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Paid
                      </p>
                      <p className="mt-0.5 font-semibold tabular-nums text-emerald-700">
                        {card.stats.paid}
                      </p>
                    </div>
                  </div>

                  {card.usage && (
                    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-sm">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          {/* The period, on the tile's face. These figures DO follow the Period tabs -
                              providerUsage takes the same filter as everything else on the page - but
                              the tile did not say so, and the owner's rule is "not silence". */}
                          {isWaste ? "Collections" : "Usage"} · {periodLabel}
                        </p>
                        <p className="mt-0.5 font-semibold tabular-nums text-slate-900">
                          {formatQuantity(card.usage)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Collected
                        </p>
                        <p className="mt-0.5 font-semibold tabular-nums text-emerald-700">
                          {formatMoney(card.usage.collected)}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="mt-auto flex gap-2 border-t border-slate-100 px-5 py-3">
                    <Link
                      href={`/dashboard/utility/bills/new?type=${card.company.type}&companyId=${card.company.id}`}
                      onClick={() => setActiveUtilityCompanyId(card.company.id)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Bill
                    </Link>
                    <Link
                      href="/dashboard/utility/settings"
                      onClick={() => setActiveUtilityCompanyId(card.company.id)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      Settings
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Aggregate stats */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <FinanceCard
          label="Occupied units"
          value={aggregate.occupiedUnits}
          sub={
            multi
              ? "Current · assigned buildings"
              : "Current · ready for billing"
          }
          icon={Home}
          iconBg="bg-slate-100"
          iconColor="text-slate-700"
        />
        <FinanceCard
          label="Total bills"
          value={aggregate.totalBills}
          sub={periodLabel}
          icon={FileText}
          iconBg="bg-teal-50"
          iconColor="text-teal-700"
        />
        <FinanceCard
          label="Outstanding"
          value={formatMoney(aggregate.outstandingAmount)}
          sub={`Unpaid · ${periodLabel}`}
          icon={Clock3}
          iconBg="bg-amber-50"
          iconColor="text-amber-600"
        />
        <FinanceCard
          label="Unpaid"
          value={aggregate.sent}
          sub={`Awaiting payment · ${periodLabel}`}
          icon={Clock3}
          iconBg="bg-sky-50"
          iconColor="text-sky-600"
        />
        <FinanceCard
          label="Paid"
          value={aggregate.paid}
          sub={`Collected · ${periodLabel}`}
          icon={CheckCircle2}
          iconBg="bg-emerald-50"
          iconColor="text-emerald-600"
        />
      </section>

      <UtilityUsageSection usage={aggregate.usage} periodLabel={periodLabel} />

      {/* Recent bills */}
      <section>
        <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div className="flex items-center gap-2.5">
              <FileText className="h-5 w-5 text-teal-700" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Recent bills
                </h3>
                <p className="text-xs text-slate-500">{periodLabel}</p>
              </div>
            </div>
            <Link
              href="/dashboard/utility/bills"
              className="shrink-0 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline sm:text-sm"
            >
              View all →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/80">
                  <th className="px-5 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Bill
                  </th>
                  <th className="px-5 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Type
                  </th>
                  <th className="px-5 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Unit
                  </th>
                  <th className="px-5 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Date
                  </th>
                  <th className="px-5 py-2.5 text-right text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Amount
                  </th>
                  <th className="px-5 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {recentBills.length > 0 ? (
                  recentBills.map((bill) => {
                    const badge =
                      BILL_STATUS_BADGE[bill.status as UtilityBillStatus];
                    const typeBadge = bill.utilityCompany
                      ? UTILITY_TYPE_BADGE[bill.utilityCompany.type]
                      : null;
                    return (
                      <tr
                        key={bill.id}
                        className="border-b border-slate-50 transition-colors hover:bg-slate-50/50"
                      >
                        <td className="px-5 py-3">
                          <Link
                            href={`/dashboard/utility/bills/${bill.id}`}
                            className="font-medium text-slate-900 hover:text-teal-700"
                          >
                            #{bill.billNumber}
                          </Link>
                          <p className="text-xs text-slate-500">
                            {bill.utilityCustomer.customerName}
                          </p>
                        </td>
                        <td className="px-5 py-3">
                          {typeBadge ? (
                            <span
                              className={cn(
                                "inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                typeBadge.tone,
                              )}
                            >
                              {typeBadge.label}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-slate-600">
                          {bill.unit
                            ? `${bill.unit.building?.name ?? ""} — ${bill.unit.unitNumber}`
                            : `House ${bill.utilityCustomer.houseNo}`}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-slate-600">
                          {formatDate(bill.issueDate)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums text-slate-900">
                          {formatMoney(bill.totalAmount)}
                        </td>
                        <td className="px-5 py-3">
                          <Badge
                            className={cn(
                              "border-0 font-medium",
                              badge?.tone ?? "bg-slate-100 text-slate-700",
                            )}
                          >
                            {badge?.label ?? bill.status}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6} className="px-5 py-10">
                      <div className="flex flex-col items-center justify-center text-slate-500">
                        <FolderOpen className="mb-2 h-10 w-10 text-slate-300" />
                        <p className="text-sm">No bills for this period</p>
                        <Link
                          href="/dashboard/utility/bills/new"
                          className="mt-2 text-sm font-medium text-teal-700 hover:text-teal-800"
                        >
                          Create your first bill
                        </Link>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-5 py-3">
            <Link
              href="/dashboard/utility/bills/new"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:text-teal-800"
            >
              <Plus className="h-4 w-4" />
              New bill
            </Link>
          </div>
        </article>
      </section>
    </div>
  );
}
