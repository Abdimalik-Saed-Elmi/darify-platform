"use client";

import * as React from "react";
import {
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import {
  INVOICE_FILTER_STATUS_OPTIONS,
  invoiceFilterStatusLabel,
} from "@/app/dashboard/admin/financial/_components/types";
import { CurrencyIcon } from "@/components/ui/currency-icon";

const STATUS_ICONS: Record<
  (typeof INVOICE_FILTER_STATUS_OPTIONS)[number]["value"],
  React.ComponentType<{ className?: string }>
> = {
  UNPAID: Clock,
  PARTIALLY_PAID: CurrencyIcon,
  PAID: TrendingUp,
  PAID_OR_PARTIAL: TrendingUp,
};

function FacetedFilterTrigger({
  title,
  selectedLabel,
  selectedCount = 0,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  selectedLabel?: string;
  selectedCount?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}) {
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

export type RentCollectionToolbarProps = {
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  status: string;
  onStatusChange: (status: string) => void;
  onClearAll: () => void;
};

export function RentCollectionToolbar({
  searchInput,
  onSearchInputChange,
  status,
  onStatusChange,
  onClearAll,
}: RentCollectionToolbarProps) {
  const [statusOpen, setStatusOpen] = React.useState(false);

  const statusLabel =
    status !== "_all" ? invoiceFilterStatusLabel(status) : undefined;

  const hasActiveFilters = searchInput.trim() !== "" || status !== "_all";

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
                  {INVOICE_FILTER_STATUS_OPTIONS.map(
                    ({ value, label }) => {
                      const Icon = STATUS_ICONS[value] ?? Clock;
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
                    },
                  )}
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
        </div>
      )}
    </div>
  );
}
