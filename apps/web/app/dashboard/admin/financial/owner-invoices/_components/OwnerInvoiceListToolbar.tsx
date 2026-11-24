"use client";

import * as React from "react";
import { AlertTriangle, CalendarDays, Check, Clock, Search, TrendingUp, UserRound, X } from "lucide-react";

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
import { MonthPicker } from "@/components/ui/month-picker";
import { Separator } from "@/components/ui/separator";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { cn } from "@/lib/utils";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import {
  FacetedFilterTrigger,
  FilterChip,
} from "../../invoices/_components/InvoiceListToolbar";
import { DateInput } from "@/components/ui/date-input";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
].map((label, i) => ({ value: String(i + 1).padStart(2, "0"), label }));

export const OWNER_INVOICE_FILTER_STATUS_OPTIONS = [
  { value: "UNPAID", label: "Unpaid", icon: Clock },
  { value: "OVERDUE", label: "Overdue", icon: AlertTriangle },
  { value: "PARTIALLY_PAID", label: "Partially paid", icon: CurrencyIcon },
  { value: "PAID", label: "Paid", icon: TrendingUp },
] as const;

function CheckBox({ checked }: { checked: boolean }) {
  return (
    <div
      className={cn(
        "mr-2 flex size-4 items-center justify-center rounded-sm border border-primary",
        checked ? "bg-primary text-primary-foreground" : "opacity-50 [&_svg]:invisible",
      )}
    >
      <Check className="size-3.5" />
    </div>
  );
}

export type OwnerInvoiceListToolbarProps = {
  tab: "active" | "cancelled";
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  /** "01".."12" or "_all" */
  billingMonth: string;
  billingYear: string;
  onBillingMonthChange: (month: string) => void;
  onBillingYearChange: (year: string) => void;
  status: string;
  onStatusChange: (status: string) => void;
  ownerId: string;
  onOwnerIdChange: (id: string) => void;
  owners: Array<{ id: string; name: string }>;
  dueDateFrom: string;
  dueDateTo: string;
  onDueDateFromChange: (value: string) => void;
  onDueDateToChange: (value: string) => void;
  onApplyDueThisMonth: () => void;
  onClearAll: () => void;
  yearOptions: Array<{ value: string; label: string }>;
};

/** Search + faceted filters for Owner Invoices — the tenant InvoiceListToolbar pattern. */
export function OwnerInvoiceListToolbar({
  tab,
  searchInput,
  onSearchInputChange,
  billingMonth,
  billingYear,
  onBillingMonthChange,
  onBillingYearChange,
  status,
  onStatusChange,
  ownerId,
  onOwnerIdChange,
  owners,
  dueDateFrom,
  dueDateTo,
  onDueDateFromChange,
  onDueDateToChange,
  onApplyDueThisMonth,
  onClearAll,
  yearOptions,
}: OwnerInvoiceListToolbarProps) {
  const [statusOpen, setStatusOpen] = React.useState(false);
  const [dueOpen, setDueOpen] = React.useState(false);
  const [ownerOpen, setOwnerOpen] = React.useState(false);

  const billingMonthLabel =
    billingMonth !== "_all"
      ? `${MONTHS.find((m) => m.value === billingMonth)?.label ?? billingMonth} ${billingYear}`
      : undefined;
  const statusLabel =
    status !== "_all"
      ? OWNER_INVOICE_FILTER_STATUS_OPTIONS.find((o) => o.value === status)?.label
      : undefined;
  const ownerLabel = ownerId !== "_all" ? owners.find((o) => o.id === ownerId)?.name : undefined;
  const dueDateLabel =
    dueDateFrom && dueDateTo
      ? `${formatOwnerInvoiceDate(dueDateFrom)} – ${formatOwnerInvoiceDate(dueDateTo)}`
      : dueDateFrom
        ? `From ${formatOwnerInvoiceDate(dueDateFrom)}`
        : dueDateTo
          ? `Until ${formatOwnerInvoiceDate(dueDateTo)}`
          : undefined;

  const hasActiveFilters =
    searchInput.trim() !== "" ||
    billingMonth !== "_all" ||
    (tab === "active" && status !== "_all") ||
    ownerId !== "_all" ||
    !!dueDateFrom ||
    !!dueDateTo;

  return (
    <div className="space-y-3 border-b bg-muted/30 px-4 py-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1 lg:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search owner, invoice #, phone..."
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
                      <CheckBox checked={status === "_all"} />
                      All statuses
                    </CommandItem>
                    {OWNER_INVOICE_FILTER_STATUS_OPTIONS.map(({ value, label, icon: Icon }) => (
                      <CommandItem
                        key={value}
                        onSelect={() => {
                          onStatusChange(value);
                          setStatusOpen(false);
                        }}
                      >
                        <CheckBox checked={status === value} />
                        <Icon className="mr-2 size-4 text-muted-foreground" />
                        {label}
                      </CommandItem>
                    ))}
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

          <FacetedFilterTrigger
            title="Owner"
            selectedLabel={ownerLabel}
            selectedCount={ownerId !== "_all" ? 1 : 0}
            open={ownerOpen}
            onOpenChange={setOwnerOpen}
          >
            <Command>
              <CommandInput placeholder="Search owners..." />
              <CommandList>
                <CommandEmpty>No owner found.</CommandEmpty>
                <CommandGroup>
                  <CommandItem
                    onSelect={() => {
                      onOwnerIdChange("_all");
                      setOwnerOpen(false);
                    }}
                  >
                    <CheckBox checked={ownerId === "_all"} />
                    <UserRound className="mr-2 size-4 text-muted-foreground" />
                    All owners
                  </CommandItem>
                  {owners.map((owner) => (
                    <CommandItem
                      key={owner.id}
                      value={`${owner.name} ${owner.id}`}
                      onSelect={() => {
                        onOwnerIdChange(owner.id);
                        setOwnerOpen(false);
                      }}
                    >
                      <CheckBox checked={ownerId === owner.id} />
                      <UserRound className="mr-2 size-4 text-muted-foreground" />
                      {owner.name}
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
          {statusLabel && tab === "active" && (
            <FilterChip label={`Status: ${statusLabel}`} onRemove={() => onStatusChange("_all")} />
          )}
          {ownerLabel && (
            <FilterChip label={`Owner: ${ownerLabel}`} onRemove={() => onOwnerIdChange("_all")} />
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
