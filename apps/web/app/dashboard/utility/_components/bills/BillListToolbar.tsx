"use client";

import * as React from "react";
import { format } from "date-fns";
import {
  CalendarDays,
  Check,
  CirclePlus,
  Droplets,
  Search,
  Trash2,
  X,
  Zap,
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
  UTILITY_TYPE_BADGE,
  type UtilityType,
} from "../types";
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

const TYPE_ICONS: Record<
  UtilityType,
  React.ComponentType<{ className?: string }>
> = {
  ELECTRICITY: Zap,
  WATER: Droplets,
  WASTE: Trash2,
};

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
          className={cn("h-8 border-dashed", hasSelection && "border-solid")}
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
    <Badge variant="secondary" className="h-7 gap-1 rounded-md px-2 font-normal">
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

export type BillListToolbarProps = {
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  billingMonth: string;
  billingYear: string;
  onBillingMonthChange: (month: string) => void;
  onBillingYearChange: (year: string) => void;
  utilityType: string;
  onUtilityTypeChange: (type: string) => void;
  availableTypes: UtilityType[];
  dueDateFrom: string;
  dueDateTo: string;
  onDueDateFromChange: (value: string) => void;
  onDueDateToChange: (value: string) => void;
  onApplyDueThisMonth: () => void;
  onClearAll: () => void;
  yearOptions: Array<{ value: string; label: string }>;
};

export function BillListToolbar({
  searchInput,
  onSearchInputChange,
  billingMonth,
  billingYear,
  onBillingMonthChange,
  onBillingYearChange,
  utilityType,
  onUtilityTypeChange,
  availableTypes,
  dueDateFrom,
  dueDateTo,
  onDueDateFromChange,
  onDueDateToChange,
  onApplyDueThisMonth,
  onClearAll,
  yearOptions,
}: BillListToolbarProps) {
  const [typeOpen, setTypeOpen] = React.useState(false);
  const [dueOpen, setDueOpen] = React.useState(false);

  const billingMonthLabel =
    billingMonth !== "_all"
      ? `${MONTHS.find((m) => m.value === billingMonth)?.label ?? billingMonth} ${billingYear}`
      : undefined;

  const typeLabel =
    utilityType !== "_all"
      ? UTILITY_TYPE_BADGE[utilityType as UtilityType]?.label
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
    utilityType !== "_all" ||
    !!dueDateFrom ||
    !!dueDateTo;

  const typeOptions = (
    availableTypes.length
      ? availableTypes
      : (["ELECTRICITY", "WATER", "WASTE"] as UtilityType[])
  ).map((t) => ({
    value: t,
    label: UTILITY_TYPE_BADGE[t].label,
    Icon: TYPE_ICONS[t],
  }));

  return (
    <div className="space-y-3 border-b bg-muted/30 px-4 py-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1 lg:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search tenant, unit, bill #..."
            value={searchInput}
            onChange={(e) => onSearchInputChange(e.target.value)}
            className="h-9 bg-background pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <MonthPicker
              value={billingMonth !== "_all" ? `${billingYear}-${billingMonth.padStart(2, "0")}` : ""}
              onChange={(m) => {
                onBillingYearChange(m.slice(0, 4));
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

          <FacetedFilterTrigger
            title="Utility type"
            selectedLabel={typeLabel}
            selectedCount={utilityType !== "_all" ? 1 : 0}
            open={typeOpen}
            onOpenChange={setTypeOpen}
          >
            <Command>
              <CommandInput placeholder="Search type..." />
              <CommandList>
                <CommandEmpty>No type found.</CommandEmpty>
                <CommandGroup>
                  <CommandItem
                    onSelect={() => {
                      onUtilityTypeChange("_all");
                      setTypeOpen(false);
                    }}
                  >
                    <div
                      className={cn(
                        "mr-2 flex size-4 items-center justify-center rounded-sm border border-primary",
                        utilityType === "_all"
                          ? "bg-primary text-primary-foreground"
                          : "opacity-50 [&_svg]:invisible",
                      )}
                    >
                      <Check className="size-3.5" />
                    </div>
                    All types
                  </CommandItem>
                  {typeOptions.map(({ value, label, Icon }) => (
                    <CommandItem
                      key={value}
                      onSelect={() => {
                        onUtilityTypeChange(value);
                        setTypeOpen(false);
                      }}
                    >
                      <div
                        className={cn(
                          "mr-2 flex size-4 items-center justify-center rounded-sm border border-primary",
                          utilityType === value
                            ? "bg-primary text-primary-foreground"
                            : "opacity-50 [&_svg]:invisible",
                        )}
                      >
                        <Check className="size-3.5" />
                      </div>
                      <Icon className="mr-2 size-4 text-muted-foreground" />
                      {label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </FacetedFilterTrigger>

          <FacetedFilterTrigger
            title="Due date"
            selectedLabel={dueDateLabel}
            selectedCount={dueDateFrom || dueDateTo ? 1 : 0}
            open={dueOpen}
            onOpenChange={setDueOpen}
          >
            <div className="space-y-3 p-3">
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
          {typeLabel && (
            <FilterChip
              label={`Type: ${typeLabel}`}
              onRemove={() => onUtilityTypeChange("_all")}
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
