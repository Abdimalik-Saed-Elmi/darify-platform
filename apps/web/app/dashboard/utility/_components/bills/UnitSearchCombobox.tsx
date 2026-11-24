"use client";

import { useEffect, useMemo, useState } from "react";
import { Building2, Check, ChevronsUpDown, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { baseInput } from "../Field";
import { formatUnitLabel, type OccupiedUnit } from "./bill-form-utils";
import { filterOccupiedUnits, useOccupiedUnits } from "./useOccupiedUnits";

type Props = {
  companyId: string;
  value: string;
  selectedUnit: OccupiedUnit | null;
  onSelect: (unit: OccupiedUnit) => void;
  onClear?: () => void;
  disabled?: boolean;
  /** Unit IDs already chosen in other bulk rows — hidden from this combobox. */
  excludedUnitIds?: string[];
  placeholder?: string;
  className?: string;
  id?: string;
  /** When set, load occupied units across all assigned utility companies. */
  scope?: "all-assigned";
};

export function UnitSearchCombobox({
  companyId,
  value,
  selectedUnit,
  onSelect,
  onClear,
  disabled,
  excludedUnitIds = [],
  placeholder = "Search unit, building, or tenant…",
  className,
  id,
  scope,
}: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);

  const { data: allUnits = [], isLoading, isError } = useOccupiedUnits(
    companyId,
    scope ? { scope } : undefined,
  );

  const excludedSet = useMemo(
    () => new Set(excludedUnitIds),
    [excludedUnitIds],
  );

  const filteredUnits = useMemo(() => {
    const matched = filterOccupiedUnits(allUnits, search);
    return matched.filter((unit) => !excludedSet.has(unit.id));
  }, [allUnits, search, excludedSet]);

  const hiddenCount = useMemo(() => {
    if (!search.trim()) return excludedSet.size;
    return filterOccupiedUnits(allUnits, search).filter((u) =>
      excludedSet.has(u.id),
    ).length;
  }, [allUnits, search, excludedSet]);

  const triggerLabel = useMemo(() => {
    if (selectedUnit) return formatUnitLabel(selectedUnit);
    return placeholder;
  }, [placeholder, selectedUnit]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled || !companyId}
          className={cn(
            "h-9 w-full justify-between px-3 font-normal text-slate-900 hover:bg-white",
            !selectedUnit && "text-slate-400",
            baseInput,
            className,
          )}
        >
          <span className="truncate text-left text-sm">{triggerLabel}</span>
          <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-(--radix-popover-trigger-width) border-slate-200 bg-white p-0 text-slate-900 shadow-md"
        align="start"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Unit number, building, or tenant…"
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            {isLoading ? (
              <div className="px-3 py-6 text-center text-sm text-slate-500">
                Loading units…
              </div>
            ) : isError ? (
              <div className="px-3 py-6 text-center text-sm text-red-600">
                Failed to load units
              </div>
            ) : filteredUnits.length === 0 ? (
              <CommandEmpty>
                {hiddenCount > 0 && !search.trim()
                  ? "All available units are already in this batch."
                  : hiddenCount > 0
                    ? "No more units match — others are already selected."
                    : "No occupied units found."}
              </CommandEmpty>
            ) : (
              <CommandGroup>
                {filteredUnits.map((unit) => (
                  <CommandItem
                    key={unit.id}
                    value={unit.id}
                    onSelect={() => {
                      onSelect(unit);
                      setOpen(false);
                    }}
                    className="flex items-start gap-2 py-2.5"
                  >
                    <Check
                      className={cn(
                        "mt-0.5 h-4 w-4 shrink-0",
                        value === unit.id ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="truncate font-medium text-slate-900">
                          {unit.unitNumber}
                        </span>
                        <span className="text-xs text-slate-400">
                          Fl. {unit.floorNumber}
                        </span>
                      </div>
                      <p className="truncate text-xs text-slate-500">
                        {unit.building.name}
                      </p>
                      {unit.tenant?.displayName && (
                        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-600">
                          <User className="h-3 w-3 shrink-0" />
                          {unit.tenant.displayName}
                        </p>
                      )}
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {value && onClear ? (
              <div className="border-t border-slate-100 p-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-center text-slate-500"
                  onClick={() => {
                    onClear();
                    setOpen(false);
                  }}
                >
                  Clear selection
                </Button>
              </div>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
