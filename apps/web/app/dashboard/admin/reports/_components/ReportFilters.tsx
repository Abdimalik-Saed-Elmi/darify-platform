"use client";

import { Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { DateInput } from "@/components/ui/date-input";

export type FilterOption = { id: string; label: string };

export function ReportFilters({
  dateFrom,
  dateTo,
  onDateFromChange,
  onDateToChange,
  buildingId,
  buildings,
  onBuildingChange,
  tenantId,
  tenants,
  onTenantChange,
  accountId,
  accounts,
  onAccountChange,
  categoryId,
  categories,
  onCategoryChange,
  period,
  periods,
  onPeriodChange,
  onApply,
  isLoading,
}: {
  dateFrom?: string;
  dateTo?: string;
  onDateFromChange?: (v: string) => void;
  onDateToChange?: (v: string) => void;
  buildingId?: string;
  buildings?: FilterOption[];
  onBuildingChange?: (v: string) => void;
  tenantId?: string;
  tenants?: FilterOption[];
  onTenantChange?: (v: string) => void;
  accountId?: string;
  accounts?: FilterOption[];
  onAccountChange?: (v: string) => void;
  categoryId?: string;
  categories?: FilterOption[];
  onCategoryChange?: (v: string) => void;
  period?: string;
  periods?: Array<{ value: string; label: string }>;
  onPeriodChange?: (v: string) => void;
  onApply: () => void;
  isLoading?: boolean;
}) {
  return (
    <div className="print:hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 bg-linear-to-r from-slate-50 to-white px-4 py-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Filters
        </p>
      </div>
      <div className="grid gap-4 p-4 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
        {periods && onPeriodChange ? (
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-500">Period</Label>
            <Select value={period} onValueChange={onPeriodChange}>
              <SelectTrigger className="h-10">
                <SelectValue placeholder="Select period" />
              </SelectTrigger>
              <SelectContent>
                {periods.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        {onDateFromChange ? (
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-500">From</Label>
            <DateInput
              value={dateFrom ?? ""}
              onChange={(e) => onDateFromChange(e.target.value)}
              className="h-10"
            />
          </div>
        ) : null}

        {onDateToChange ? (
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-500">To</Label>
            <DateInput
              value={dateTo ?? ""}
              onChange={(e) => onDateToChange(e.target.value)}
              className="h-10"
            />
          </div>
        ) : null}

        {buildings && onBuildingChange ? (
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-500">Building</Label>
            <SearchableSelect
              value={buildingId || "_all"}
              onValueChange={onBuildingChange}
              placeholder="All buildings"
              searchPlaceholder="Search buildings…"
              emptyText="No buildings found."
              className="h-10"
              options={[
                { value: "_all", label: "All buildings" },
                ...buildings.map((b) => ({
                  value: b.id,
                  label: b.label,
                })),
              ]}
            />
          </div>
        ) : null}

        {tenants && onTenantChange ? (
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-500">Tenant</Label>
            <SearchableSelect
              value={tenantId || ""}
              onValueChange={onTenantChange}
              placeholder="Select tenant"
              searchPlaceholder="Search tenants…"
              emptyText="No tenants found."
              className="h-10"
              options={tenants.map((t) => ({
                value: t.id,
                label: t.label,
              }))}
            />
          </div>
        ) : null}

        {accounts && onAccountChange ? (
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-500">Cash &amp; Bank Account</Label>
            <SearchableSelect
              value={accountId || ""}
              onValueChange={onAccountChange}
              // Backlog 11: the placeholder repeated the Label above it and was clipped by 48px
              // in this column, so the one thing it had to say could not be read. The Label still
              // says "Cash & Bank Account"; nothing is lost.
              placeholder="Select account"
              searchPlaceholder="Search Cash & Bank…"
              emptyText="No Cash & Bank Accounts found."
              className="h-10"
              options={accounts.map((a) => ({
                value: a.id,
                label: a.label,
              }))}
            />
          </div>
        ) : null}

        {categories && onCategoryChange ? (
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-500">Category</Label>
            <SearchableSelect
              value={categoryId || "_all"}
              onValueChange={onCategoryChange}
              placeholder="All categories"
              searchPlaceholder="Search categories…"
              emptyText="No categories found."
              className="h-10"
              options={[
                { value: "_all", label: "All categories" },
                ...categories.map((c) => ({
                  value: c.id,
                  label: c.label,
                })),
              ]}
            />
          </div>
        ) : null}

        <div className="flex items-end">
          <Button
            type="button"
            className="h-10 w-full bg-slate-900 text-white hover:bg-slate-800"
            onClick={onApply}
            disabled={isLoading}
          >
            <Filter className="mr-2 h-4 w-4" />
            Filter
          </Button>
        </div>
      </div>
    </div>
  );
}
