"use client";

import * as React from "react";
import {
  Building2,
  Filter,
  RotateCcw,
  Shield,
  TrendingUp,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";
import type { PeriodMode, RentCollectionFilterState } from "./types";
import { YEAR_OPTIONS } from "./types";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { DateInput } from "@/components/ui/date-input";

export function RentCollectionFilters({
  draft,
  onDraftChange,
  buildings,
  buildingsLoading,
  onApply,
  onReset,
  isLoading,
}: {
  draft: RentCollectionFilterState;
  onDraftChange: (patch: Partial<RentCollectionFilterState>) => void;
  buildings: Array<{ id: string; label: string }>;
  buildingsLoading?: boolean;
  onApply: () => void;
  onReset: () => void;
  isLoading?: boolean;
}) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:rounded-xl">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-slate-500">Period</Label>
          <Tabs
            value={draft.periodMode}
            onValueChange={(v) =>
              onDraftChange({ periodMode: v as PeriodMode })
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

        {draft.periodMode === "month" && (
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-500">Month</Label>
            <MonthPicker
              aria-label="Month"
              value={draft.month}
              onChange={(m) => onDraftChange({ month: m })}
              className="h-10 w-full sm:h-9 sm:w-[180px]"
            />
          </div>
        )}

        {draft.periodMode === "year" && (
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-500">Year</Label>
            <Select
              value={draft.year}
              onValueChange={(v) => onDraftChange({ year: v })}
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

        {draft.periodMode === "custom" && (
          <>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-slate-500">
                Start date
              </Label>
              <DateInput
                value={draft.customFrom}
                onChange={(e) =>
                  onDraftChange({ customFrom: e.target.value })
                }
                className="h-10 w-full sm:h-9 sm:w-[160px]"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-slate-500">
                End date
              </Label>
              <DateInput
                value={draft.customTo}
                onChange={(e) => onDraftChange({ customTo: e.target.value })}
                className="h-10 w-full sm:h-9 sm:w-[160px]"
              />
            </div>
          </>
        )}

        <div className="w-full space-y-1.5 sm:w-auto sm:min-w-[200px]">
          <Label className="text-xs font-medium text-slate-500">Building</Label>
          <SearchableSelect
            value={draft.buildingId || "all"}
            onValueChange={(v) =>
              onDraftChange({ buildingId: v === "all" ? "" : v })
            }
            disabled={buildingsLoading}
            placeholder="All buildings"
            searchPlaceholder="Search buildings…"
            emptyText="No buildings found."
            className="h-10 w-full sm:h-9 sm:min-w-[200px]"
            options={[
              { value: "all", label: "All buildings" },
              ...buildings.map((b) => ({ value: b.id, label: b.label })),
            ]}
          />
        </div>

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          <Button
            size="sm"
            className="h-10 w-full bg-blue-600 hover:bg-blue-700 sm:h-9 sm:w-auto"
            onClick={onApply}
            disabled={isLoading}
          >
            <Filter className="mr-2 size-4" />
            Apply
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-10 w-full sm:h-9 sm:w-auto"
            onClick={onReset}
            disabled={isLoading}
          >
            <RotateCcw className="mr-2 size-4" />
            Reset
          </Button>
        </div>
      </div>
    </section>
  );
}

function ColorStatCard({
  label,
  value,
  sub,
  icon: Icon,
  bg,
}: {
  label: string;
  value: string;
  sub: string;
  icon: React.ElementType;
  bg: string;
}) {
  return (
    <article
      className={cn(
        "relative overflow-hidden rounded-xl p-5 text-white shadow-md transition-transform hover:scale-[1.01]",
        bg,
      )}
    >
      <Icon
        className="pointer-events-none absolute -right-2 -bottom-2 size-24 opacity-15"
        strokeWidth={1.2}
      />
      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/85">
        {label}
      </p>
      <p className="mt-2 text-3xl font-bold tabular-nums tracking-tight sm:text-4xl">
        {value}
      </p>
      <p className="mt-1 text-xs text-white/80">{sub}</p>
    </article>
  );
}

export function RentCollectionHeroStats({
  totalRent,
  totalDeposit,
  totalPaid,
  totalUnpaid,
  periodLabel,
  utilities,
}: {
  totalRent: string;
  totalDeposit: string;
  totalPaid: string;
  totalUnpaid: string;
  periodLabel: string;
  /** Collected Utility Charges (water, electricity, waste), when any. */
  utilities?: { total: string; breakdown: string } | null;
}) {
  return (
    <div
      className={
        utilities
          ? "grid grid-cols-2 gap-3 lg:grid-cols-5"
          : "grid grid-cols-2 gap-3 lg:grid-cols-4"
      }
    >
      <ColorStatCard
        label="Total Rent"
        value={totalRent}
        sub={`Collected · ${periodLabel}`}
        icon={TrendingUp}
        bg="bg-gradient-to-br from-blue-600 to-indigo-700"
      />
      <ColorStatCard
        label="Security Deposit"
        value={totalDeposit}
        sub={`Collected · ${periodLabel}`}
        icon={Shield}
        bg="bg-gradient-to-br from-violet-600 to-purple-700"
      />
      {utilities && (
        <ColorStatCard
          label="Utilities"
          value={utilities.total}
          sub={utilities.breakdown}
          icon={Zap}
          bg="bg-gradient-to-br from-sky-600 to-cyan-700"
        />
      )}
      <ColorStatCard
        label="Collected"
        value={totalPaid}
        sub="Paid to date"
        icon={CurrencyIcon}
        bg="bg-gradient-to-br from-emerald-600 to-teal-700"
      />
      <ColorStatCard
        label="Outstanding"
        value={totalUnpaid}
        sub="Still unpaid"
        icon={Building2}
        bg="bg-gradient-to-br from-amber-500 to-orange-600"
      />
    </div>
  );
}
