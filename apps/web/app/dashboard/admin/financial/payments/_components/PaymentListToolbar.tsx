"use client";

import * as React from "react";
import { format } from "date-fns";
import {
  Building2,
  CalendarDays,
  Check,
  CirclePlus,
  CreditCard,
  Search,
  TrendingUp,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { MonthPicker } from "@/components/ui/month-picker";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import type { FinancialPaymentRow } from "../../_components/types";
import { PAYMENT_STATUS_LABELS } from "../../_components/types";
import { DateInput } from "@/components/ui/date-input";

const MONTHS = [
  { value: "1", label: "January" },
  { value: "2", label: "February" },
  { value: "3", label: "March" },
  { value: "4", label: "April" },
  { value: "5", label: "May" },
  { value: "6", label: "June" },
  { value: "7", label: "July" },
  { value: "8", label: "August" },
  { value: "9", label: "September" },
  { value: "10", label: "October" },
  { value: "11", label: "November" },
  { value: "12", label: "December" },
];

const STATUS_OPTIONS = Object.keys(
  PAYMENT_STATUS_LABELS,
) as FinancialPaymentRow["status"][];

/** Payments cancelled by a Reversal are listed only under this filter. */
const CANCELLED_OPTION = { value: "CANCELLED", label: "Cancelled" };

const EXTENDED_STATUS_OPTIONS: Array<{
  value: string;
  label: string;
}> = [
  { value: "PAID_OR_PARTIAL", label: "Paid or partial" },
  ...STATUS_OPTIONS.map((key) => ({
    value: key,
    label: PAYMENT_STATUS_LABELS[key],
  })),
  CANCELLED_OPTION,
];

type FacetedFilterTriggerProps = {
  title: string;
  selectedLabel?: string;
  selectedCount?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
};

function FacetedFilterTrigger({
  title,
  selectedLabel,
  selectedCount = 0,
  open,
  onOpenChange,
  children,
}: FacetedFilterTriggerProps) {
  const hasSelection = selectedCount > 0 || !!selectedLabel;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "h-8 border-dashed",
            hasSelection && "border-solid",
          )}
        >
          <CirclePlus className="size-4" />
          {title}
          {hasSelection && (
            <>
              <Separator orientation="vertical" className="mx-1 h-4" />
              <Badge
                variant="secondary"
                className="rounded-sm px-1.5 font-normal lg:hidden"
              >
                {selectedCount || 1}
              </Badge>
              {selectedLabel && (
                <span className="hidden max-w-32 truncate font-normal lg:inline">
                  {selectedLabel}
                </span>
              )}
            </>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-60 p-0" align="start">
        {children}
      </PopoverContent>
    </Popover>
  );
}

function FilterChip({
  label,
  onRemove,
}: {
  label: string;
  onRemove: () => void;
}) {
  return (
    <Badge
      variant="secondary"
      className="h-7 gap-1 rounded-md px-2 font-normal"
    >
      {label}
      <button
        type="button"
        onClick={onRemove}
        className="rounded-sm p-0.5 hover:bg-muted-foreground/20"
        aria-label={`Remove ${label} filter`}
      >
        <X className="size-3" />
      </button>
    </Badge>
  );
}

export type PaymentListToolbarProps = {
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  status: string;
  onStatusChange: (status: string) => void;
  /** When true, status filter includes "Paid or partial" group. */
  includePaidOrPartial?: boolean;
  buildingId: string;
  onBuildingIdChange: (id: string) => void;
  buildings: Array<{ id: string; name: string }>;
  dateFrom: string;
  dateTo: string;
  onDateFromChange: (value: string) => void;
  onDateToChange: (value: string) => void;
  onApplyPaidThisMonth: () => void;
  onClearAll: () => void;
  /** Billing month (1–12) or `_all`. */
  billingMonth?: string;
  billingYear?: string;
  onBillingMonthChange?: (month: string) => void;
  onBillingYearChange?: (year: string) => void;
  yearOptions?: Array<{ value: string; label: string }>;
};

export function PaymentListToolbar({
  searchInput,
  onSearchInputChange,
  status,
  onStatusChange,
  includePaidOrPartial = false,
  buildingId,
  onBuildingIdChange,
  buildings,
  dateFrom,
  dateTo,
  onDateFromChange,
  onDateToChange,
  onApplyPaidThisMonth,
  onClearAll,
  billingMonth = "_all",
  billingYear,
  onBillingMonthChange,
  onBillingYearChange,
  yearOptions = [],
}: PaymentListToolbarProps) {
  const [statusOpen, setStatusOpen] = React.useState(false);
  const [dateOpen, setDateOpen] = React.useState(false);
  const [buildingOpen, setBuildingOpen] = React.useState(false);

  const showBillingMonth = typeof onBillingMonthChange === "function";

  const statusLabel =
    status !== "_all"
      ? status === "PAID_OR_PARTIAL"
        ? "Paid or partial"
        : status === "CANCELLED"
          ? CANCELLED_OPTION.label
          : PAYMENT_STATUS_LABELS[status as FinancialPaymentRow["status"]]
      : undefined;

  const billingMonthLabel =
    showBillingMonth && billingMonth !== "_all"
      ? `${MONTHS.find((m) => m.value === billingMonth)?.label ?? billingMonth}${
          billingYear ? ` ${billingYear}` : ""
        }`
      : undefined;

  const buildingLabel =
    buildingId !== "_all"
      ? buildings.find((b) => b.id === buildingId)?.name
      : undefined;

  const dateLabel = React.useMemo(() => {
    if (dateFrom && dateTo) {
      return `${format(new Date(dateFrom), "MMM d")} – ${format(new Date(dateTo), "MMM d, yyyy")}`;
    }
    if (dateFrom) {
      return `From ${format(new Date(dateFrom), "MMM d, yyyy")}`;
    }
    if (dateTo) {
      return `Until ${format(new Date(dateTo), "MMM d, yyyy")}`;
    }
    return undefined;
  }, [dateFrom, dateTo]);

  const hasActiveFilters =
    searchInput.trim() !== "" ||
    status !== "_all" ||
    buildingId !== "_all" ||
    (!!dateFrom || !!dateTo) ||
    (showBillingMonth && billingMonth !== "_all");

  const statusChoices = includePaidOrPartial
    ? EXTENDED_STATUS_OPTIONS
    : [
        ...STATUS_OPTIONS.map((key) => ({
          value: key,
          label: PAYMENT_STATUS_LABELS[key],
        })),
        CANCELLED_OPTION,
      ];

  return (
    <div className="space-y-3 border-b bg-muted/30 px-4 py-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1 lg:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search tenant, unit, receipt #..."
            value={searchInput}
            onChange={(e) => onSearchInputChange(e.target.value)}
            className="h-9 bg-background pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <FacetedFilterTrigger
            title="Status"
            selectedLabel={statusLabel}
            selectedCount={status !== "_all" ? 1 : 0}
            open={statusOpen}
            onOpenChange={setStatusOpen}
          >
            <Command>
              <CommandInput placeholder="Search status..." />
              <CommandList>
                <CommandEmpty>No status found.</CommandEmpty>
                <CommandGroup>
                  <CommandItem
                    onSelect={() => {
                      onStatusChange("_all");
                      setStatusOpen(false);
                    }}
                  >
                    <div
                      className={cn(
                        "mr-2 flex size-4 items-center justify-center rounded-sm border border-primary",
                        status === "_all"
                          ? "bg-primary text-primary-foreground"
                          : "opacity-50 [&_svg]:invisible",
                      )}
                    >
                      <Check className="size-3.5" />
                    </div>
                    All statuses
                  </CommandItem>
                  {statusChoices.map((opt) => (
                    <CommandItem
                      key={opt.value}
                      onSelect={() => {
                        onStatusChange(opt.value);
                        setStatusOpen(false);
                      }}
                    >
                      <div
                        className={cn(
                          "mr-2 flex size-4 items-center justify-center rounded-sm border border-primary",
                          status === opt.value
                            ? "bg-primary text-primary-foreground"
                            : "opacity-50 [&_svg]:invisible",
                        )}
                      >
                        <Check className="size-3.5" />
                      </div>
                      {opt.value === "PAID_OR_PARTIAL" ? (
                        <TrendingUp className="mr-2 size-4 text-muted-foreground" />
                      ) : (
                        <CreditCard className="mr-2 size-4 text-muted-foreground" />
                      )}
                      {opt.label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </FacetedFilterTrigger>

          {showBillingMonth && onBillingMonthChange && (
            <div className="flex items-center gap-1">
              <MonthPicker
                value={billingMonth !== "_all" ? `${(billingYear || String(new Date().getFullYear()))}-${billingMonth.padStart(2, "0")}` : ""}
                onChange={(m) => {
                  onBillingYearChange?.(m.slice(0, 4));
                  onBillingMonthChange(String(Number(m.slice(5, 7))));
                }}
                min={yearOptions.length ? `${yearOptions[0].value}-01` : undefined}
                max={yearOptions.length ? `${yearOptions[yearOptions.length - 1].value}-12` : undefined}
                placeholder="All months"
                aria-label="Billing month"
                className="w-[180px] border-dashed"
              />
              {billingMonth !== "_all" && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 text-muted-foreground"
                  aria-label="All months"
                  title="All months"
                  onClick={() => onBillingMonthChange("_all")}
                >
                  <X className="size-4" />
                </Button>
              )}
            </div>
          )}

          <FacetedFilterTrigger
            title="Payment date"
            selectedLabel={dateLabel}
            selectedCount={dateFrom || dateTo ? 1 : 0}
            open={dateOpen}
            onOpenChange={setDateOpen}
          >
            <div className="space-y-3 p-3">
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">From</Label>
                <DateInput
                  value={dateFrom}
                  onChange={(e) => onDateFromChange(e.target.value)}
                  className="h-8"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">To</Label>
                <DateInput
                  value={dateTo}
                  onChange={(e) => onDateToChange(e.target.value)}
                  className="h-8"
                />
              </div>
              <Separator />
              <div className="flex flex-col gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 justify-start px-2 font-normal"
                  onClick={() => {
                    onApplyPaidThisMonth();
                    setDateOpen(false);
                  }}
                >
                  <CalendarDays className="mr-2 size-4 text-muted-foreground" />
                  Paid this month
                </Button>
                {(dateFrom || dateTo) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 justify-start px-2 font-normal text-muted-foreground"
                    onClick={() => {
                      onDateFromChange("");
                      onDateToChange("");
                    }}
                  >
                    Clear date range
                  </Button>
                )}
              </div>
            </div>
          </FacetedFilterTrigger>

          <FacetedFilterTrigger
            title="Building"
            selectedLabel={buildingLabel}
            selectedCount={buildingId !== "_all" ? 1 : 0}
            open={buildingOpen}
            onOpenChange={setBuildingOpen}
          >
            <Command>
              <CommandInput placeholder="Search buildings..." />
              <CommandList>
                <CommandEmpty>No building found.</CommandEmpty>
                <CommandGroup>
                  <CommandItem
                    onSelect={() => {
                      onBuildingIdChange("_all");
                      setBuildingOpen(false);
                    }}
                  >
                    <div
                      className={cn(
                        "mr-2 flex size-4 items-center justify-center rounded-sm border border-primary",
                        buildingId === "_all"
                          ? "bg-primary text-primary-foreground"
                          : "opacity-50 [&_svg]:invisible",
                      )}
                    >
                      <Check className="size-3.5" />
                    </div>
                    <Building2 className="mr-2 size-4 text-muted-foreground" />
                    All buildings
                  </CommandItem>
                  {buildings.map((building) => (
                    <CommandItem
                      key={building.id}
                      onSelect={() => {
                        onBuildingIdChange(building.id);
                        setBuildingOpen(false);
                      }}
                    >
                      <div
                        className={cn(
                          "mr-2 flex size-4 items-center justify-center rounded-sm border border-primary",
                          buildingId === building.id
                            ? "bg-primary text-primary-foreground"
                            : "opacity-50 [&_svg]:invisible",
                        )}
                      >
                        <Check className="size-3.5" />
                      </div>
                      <Building2 className="mr-2 size-4 text-muted-foreground" />
                      {building.name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </FacetedFilterTrigger>

          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 lg:px-3"
              onClick={onClearAll}
            >
              Clear filters
              <X className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      {hasActiveFilters && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Active filters:</span>
          {searchInput.trim() && (
            <FilterChip
              label={`Search: "${searchInput.trim()}"`}
              onRemove={() => onSearchInputChange("")}
            />
          )}
          {statusLabel && (
            <FilterChip
              label={`Status: ${statusLabel}`}
              onRemove={() => onStatusChange("_all")}
            />
          )}
          {buildingLabel && (
            <FilterChip
              label={`Building: ${buildingLabel}`}
              onRemove={() => onBuildingIdChange("_all")}
            />
          )}
          {billingMonthLabel && onBillingMonthChange && (
            <FilterChip
              label={`Billing: ${billingMonthLabel}`}
              onRemove={() => onBillingMonthChange("_all")}
            />
          )}
          {dateLabel && (
            <FilterChip
              label={`Date: ${dateLabel}`}
              onRemove={() => {
                onDateFromChange("");
                onDateToChange("");
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
