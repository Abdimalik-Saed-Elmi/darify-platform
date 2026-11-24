"use client";

import * as React from "react";
import { format } from "date-fns";
import {
  Building2,
  CalendarDays,
  Check,
  CirclePlus,
  Clock,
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
import {
  INVOICE_FILTER_STATUS_OPTIONS,
  invoiceFilterStatusLabel,
} from "../../_components/types";
import { CurrencyIcon } from "@/components/ui/currency-icon";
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

const STATUS_ICONS: Record<
  (typeof INVOICE_FILTER_STATUS_OPTIONS)[number]["value"],
  React.ComponentType<{ className?: string }>
> = {
  UNPAID: Clock,
  PARTIALLY_PAID: CurrencyIcon,
  PAID: TrendingUp,
  PAID_OR_PARTIAL: TrendingUp,
};

type FacetedFilterTriggerProps = {
  title: string;
  selectedLabel?: string;
  selectedCount?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
};

export function FacetedFilterTrigger({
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

export function FilterChip({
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

export type InvoiceListToolbarProps = {
  tab: "active" | "cancelled";
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  billingMonth: string;
  billingYear: string;
  onBillingMonthChange: (month: string) => void;
  onBillingYearChange: (year: string) => void;
  status: string;
  onStatusChange: (status: string) => void;
  buildingId: string;
  onBuildingIdChange: (id: string) => void;
  buildings: Array<{ id: string; name: string }>;
  dueDateFrom: string;
  dueDateTo: string;
  onDueDateFromChange: (value: string) => void;
  onDueDateToChange: (value: string) => void;
  onApplyDueThisMonth: () => void;
  onClearAll: () => void;
  yearOptions: Array<{ value: string; label: string }>;
};

export function InvoiceListToolbar({
  tab,
  searchInput,
  onSearchInputChange,
  billingMonth,
  billingYear,
  onBillingMonthChange,
  onBillingYearChange,
  status,
  onStatusChange,
  buildingId,
  onBuildingIdChange,
  buildings,
  dueDateFrom,
  dueDateTo,
  onDueDateFromChange,
  onDueDateToChange,
  onApplyDueThisMonth,
  onClearAll,
  yearOptions,
}: InvoiceListToolbarProps) {
  const [statusOpen, setStatusOpen] = React.useState(false);
  const [dueOpen, setDueOpen] = React.useState(false);
  const [buildingOpen, setBuildingOpen] = React.useState(false);

  const billingMonthLabel =
    billingMonth !== "_all"
      ? `${MONTHS.find((m) => m.value === billingMonth)?.label ?? billingMonth} ${billingYear}`
      : undefined;

  const statusLabel =
    status !== "_all" ? invoiceFilterStatusLabel(status) : undefined;

  const buildingLabel =
    buildingId !== "_all"
      ? buildings.find((b) => b.id === buildingId)?.name
      : undefined;

  const dueDateLabel = React.useMemo(() => {
    if (dueDateFrom && dueDateTo) {
      return `${format(new Date(dueDateFrom), "MMM d")} – ${format(new Date(dueDateTo), "MMM d, yyyy")}`;
    }
    if (dueDateFrom) {
      return `From ${format(new Date(dueDateFrom), "MMM d, yyyy")}`;
    }
    if (dueDateTo) {
      return `Until ${format(new Date(dueDateTo), "MMM d, yyyy")}`;
    }
    return undefined;
  }, [dueDateFrom, dueDateTo]);

  const hasActiveFilters =
    searchInput.trim() !== "" ||
    billingMonth !== "_all" ||
    (tab === "active" && status !== "_all") ||
    buildingId !== "_all" ||
    !!dueDateFrom ||
    !!dueDateTo;

  return (
    <div className="space-y-3 border-b bg-muted/30 px-4 py-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1 lg:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search tenant, unit, invoice #..."
            value={searchInput}
            onChange={(e) => onSearchInputChange(e.target.value)}
            className="h-9 bg-background pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <MonthPicker
              value={billingMonth !== "_all" ? `${billingYear}-${billingMonth}` : ""}
              onChange={(m) => {
                onBillingYearChange(m.slice(0, 4));
                onBillingMonthChange(m.slice(5, 7));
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

          {tab === "active" && (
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
                    {INVOICE_FILTER_STATUS_OPTIONS.map(({ value, label }) => {
                      const Icon = STATUS_ICONS[value];
                      return (
                        <CommandItem
                          key={value}
                          onSelect={() => {
                            onStatusChange(value);
                            setStatusOpen(false);
                          }}
                        >
                          <div
                            className={cn(
                              "mr-2 flex size-4 items-center justify-center rounded-sm border border-primary",
                              status === value
                                ? "bg-primary text-primary-foreground"
                                : "opacity-50 [&_svg]:invisible",
                            )}
                          >
                            <Check className="size-3.5" />
                          </div>
                          <Icon className="mr-2 size-4 text-muted-foreground" />
                          {label}
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                </CommandList>
              </Command>
            </FacetedFilterTrigger>
          )}

          <FacetedFilterTrigger
            title="Due date"
            selectedLabel={dueDateLabel}
            selectedCount={dueDateFrom || dueDateTo ? 1 : 0}
            open={dueOpen}
            onOpenChange={setDueOpen}
          >
            <div className="p-3 space-y-3">
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">From</Label>
                <DateInput
                  value={dueDateFrom}
                  onChange={(e) => onDueDateFromChange(e.target.value)}
                  className="h-8"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">To</Label>
                <DateInput
                  value={dueDateTo}
                  onChange={(e) => onDueDateToChange(e.target.value)}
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
                    onApplyDueThisMonth();
                    setDueOpen(false);
                  }}
                >
                  <CalendarDays className="mr-2 size-4 text-muted-foreground" />
                  Due this month
                </Button>
                {(dueDateFrom || dueDateTo) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 justify-start px-2 font-normal text-muted-foreground"
                    onClick={() => {
                      onDueDateFromChange("");
                      onDueDateToChange("");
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
          {billingMonthLabel && (
            <FilterChip
              label={`Billing: ${billingMonthLabel}`}
              onRemove={() => onBillingMonthChange("_all")}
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
          {dueDateLabel && (
            <FilterChip
              label={`Due: ${dueDateLabel}`}
              onRemove={() => {
                onDueDateFromChange("");
                onDueDateToChange("");
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
