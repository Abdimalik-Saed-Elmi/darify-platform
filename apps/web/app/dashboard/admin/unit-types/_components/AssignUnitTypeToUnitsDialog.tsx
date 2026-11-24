"use client";

import { compareUnitNumbers } from "@/lib/unit-order";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Home, Layers, Tag } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatUnitType, type UnitRow } from "@/app/dashboard/admin/units/_components/types";
import { adminToast } from "@/lib/admin-toast";
import { invalidateUnitRelatedCaches } from "@/lib/admin-query-invalidation";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";

import { formatUnitTypeLayout, type UnitTypeRow } from "./types";

const ALL = "all";
const MAX_ASSIGN = 500;

/** True when unitNumber ends with the given digits/suffix (e.g. "01" → 101, 201, 1401). */
export function unitNumberMatchesSuffix(
  unitNumber: string,
  suffix: string,
): boolean {
  const needle = suffix.trim();
  if (!needle) return true;
  return unitNumber.trim().toLowerCase().endsWith(needle.toLowerCase());
}

/** True when the unit already has this catalog type (id or relation). */
export function unitAlreadyHasType(unit: UnitRow, typeId: string): boolean {
  if (!typeId) return false;
  return unit.unitTypeId === typeId || unit.unitTypeCatalog?.id === typeId;
}

type BuildingLite = {
  id: string;
  name: string;
  floors?: number | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-selected from a type row. When null, the user picks a type in the dialog. */
  unitType: UnitTypeRow | null;
  unitTypes: UnitTypeRow[];
};

async function fetchUnitsForAssign(
  buildingId: string,
  floorNumber: string,
): Promise<UnitRow[]> {
  const all: UnitRow[] = [];
  const limit = 100;
  let page = 1;

  while (true) {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    if (buildingId !== ALL) params.set("buildingId", buildingId);
    if (floorNumber !== ALL) params.set("floorNumber", floorNumber);

    const response = await apiFetch<UnitRow[]>(`/api/v1/admin/units?${params}`);
    if (!response.success) {
      throw new Error(formatApiError(response.error) || "Failed to fetch units");
    }
    const batch = response.data ?? [];
    all.push(...batch);
    if (batch.length < limit) break;
    page += 1;
  }

  return all.sort((a, b) => {
    const buildingCmp = (a.building?.name ?? "").localeCompare(b.building?.name ?? "");
    if (buildingCmp !== 0) return buildingCmp;
    if (a.floorNumber !== b.floorNumber) return a.floorNumber - b.floorNumber;
    return compareUnitNumbers(a.unitNumber, b.unitNumber);
  });
}

function currentTypeLabel(unit: UnitRow): string {
  return unit.unitTypeCatalog?.name || formatUnitType(unit.unitType);
}

export function AssignUnitTypeToUnitsDialog({
  open,
  onOpenChange,
  unitType,
  unitTypes,
}: Props) {
  const queryClient = useQueryClient();
  const [buildingId, setBuildingId] = useState(ALL);
  const [floorNumber, setFloorNumber] = useState(ALL);
  const [pattern, setPattern] = useState("");
  const [pickedTypeId, setPickedTypeId] = useState("");
  const [selection, setSelection] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    setBuildingId(ALL);
    setFloorNumber(ALL);
    setPattern("");
    setSelection({});
    setPickedTypeId(unitType?.id ?? "");
  }, [open, unitType?.id]);

  const { data: buildings = [], isLoading: loadingBuildings } = useQuery({
    queryKey: ["buildings", "options"],
    queryFn: async () => {
      const response = await apiFetch<BuildingLite[]>("/api/v1/admin/buildings");
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to load buildings",
        );
      }
      return (response.data ?? []).slice().sort((a, b) => a.name.localeCompare(b.name));
    },
    enabled: open,
    staleTime: 60 * 1000,
  });

  const {
    data: units = [],
    isLoading: loadingUnits,
    error: unitsError,
  } = useQuery({
    queryKey: ["units", "bulk-assign", buildingId, floorNumber],
    queryFn: () => fetchUnitsForAssign(buildingId, floorNumber),
    enabled: open,
    staleTime: 30 * 1000,
  });

  const selectedBuilding = buildings.find((b) => b.id === buildingId);
  const floorOptions = useMemo(() => {
    if (buildingId === ALL) {
      return [...new Set(units.map((u) => u.floorNumber))].sort((a, b) => a - b);
    }
    const fromBuilding =
      selectedBuilding?.floors && selectedBuilding.floors > 0
        ? Array.from({ length: selectedBuilding.floors }, (_, i) => i + 1)
        : [];
    const fromUnits = units.map((u) => u.floorNumber);
    return [...new Set([...fromBuilding, ...fromUnits])].sort((a, b) => a - b);
  }, [buildingId, selectedBuilding, units]);

  const { data: fetchedTypes } = useQuery({
    queryKey: ["unit-types", "options"],
    queryFn: async () => {
      const response = await apiFetch<UnitTypeRow[]>(
        "/api/v1/admin/unit-types?limit=100&isActive=true",
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to load unit types",
        );
      }
      return (response.data ?? []).filter((t) => t.isActive);
    },
    enabled: open && !unitType,
    staleTime: 60 * 1000,
  });

  const typeOptions = useMemo(() => {
    const catalog = (fetchedTypes ?? unitTypes).filter((t) => t.isActive);
    if (!unitType || catalog.some((t) => t.id === unitType.id)) return catalog;
    return [unitType, ...catalog];
  }, [fetchedTypes, unitTypes, unitType]);

  const effectiveTypeId = unitType?.id ?? pickedTypeId;
  const effectiveType =
    unitType ?? typeOptions.find((t) => t.id === effectiveTypeId) ?? null;

  const suffixMatchedUnits = useMemo(
    () => units.filter((u) => unitNumberMatchesSuffix(u.unitNumber, pattern)),
    [units, pattern],
  );

  const matchingUnits = useMemo(() => {
    if (!effectiveTypeId) return suffixMatchedUnits;
    return suffixMatchedUnits.filter(
      (u) => !unitAlreadyHasType(u, effectiveTypeId),
    );
  }, [suffixMatchedUnits, effectiveTypeId]);

  const allMatchingAlreadyAssigned =
    Boolean(effectiveTypeId) &&
    suffixMatchedUnits.length > 0 &&
    matchingUnits.length === 0;

  const selectedIds = useMemo(
    () => Object.keys(selection).filter((id) => selection[id]),
    [selection],
  );
  const selectedCount = selectedIds.length;

  const allMatchingSelected =
    matchingUnits.length > 0 && matchingUnits.every((u) => selection[u.id]);
  const someMatchingSelected = matchingUnits.some((u) => selection[u.id]);

  useEffect(() => {
    setSelection((prev) => {
      const allowed = new Set(matchingUnits.map((u) => u.id));
      let changed = false;
      const next: Record<string, boolean> = {};
      for (const [id, on] of Object.entries(prev)) {
        if (on && allowed.has(id)) next[id] = true;
        else if (on) changed = true;
      }
      return changed ? next : prev;
    });
  }, [matchingUnits]);

  const selectAllMatching = () => {
    const next: Record<string, boolean> = {};
    const capped = matchingUnits.slice(0, MAX_ASSIGN);
    for (const unit of capped) next[unit.id] = true;
    setSelection(next);
    if (matchingUnits.length > MAX_ASSIGN) {
      adminToast({
        title: "Selection capped",
        description: `You can assign at most ${MAX_ASSIGN} units at once. The first ${MAX_ASSIGN} matching units were selected.`,
      });
    }
  };

  const toggleUnit = (id: string, checked: boolean) => {
    setSelection((prev) => {
      if (!checked) {
        const next = { ...prev };
        delete next[id];
        return next;
      }
      if (Object.keys(prev).filter((key) => prev[key]).length >= MAX_ASSIGN) {
        adminToast({
          title: "Selection capped",
          description: `You can assign at most ${MAX_ASSIGN} units at once.`,
        });
        return prev;
      }
      return { ...prev, [id]: true };
    });
  };

  const toggleAllMatching = (checked: boolean) => {
    if (!checked) {
      setSelection({});
      return;
    }
    selectAllMatching();
  };

  const assignMutation = useMutation({
    mutationFn: async () => {
      if (!effectiveTypeId) throw new Error("Choose a unit type");
      if (selectedIds.length === 0) throw new Error("Select at least one unit");
      const response = await apiFetch<{
        updatedCount: number;
        unitTypeName: string;
      }>("/api/v1/admin/units/bulk-assign-type", {
        method: "POST",
        body: JSON.stringify({
          unitIds: selectedIds,
          unitTypeId: effectiveTypeId,
        }),
      });
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to assign unit type",
        );
      }
      return response.data!;
    },
    onSuccess: async (data) => {
      adminToast({
        title: "Unit type assigned",
        description: `${data.unitTypeName} applied to ${data.updatedCount} unit(s).`,
      });
      setSelection({});
      onOpenChange(false);
      await invalidateUnitRelatedCaches(queryClient);
    },
    onError: (err: Error) => {
      adminToast({
        title: "Assign failed",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const handleBuildingChange = (value: string) => {
    setBuildingId(value);
    setFloorNumber(ALL);
    setSelection({});
  };

  const handleFloorChange = (value: string) => {
    setFloorNumber(value);
    setSelection({});
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="border-b border-slate-200 px-6 py-5">
          <DialogTitle className="flex items-center gap-2">
            <Tag className="h-4 w-4 text-slate-500" />
            Assign type to units
          </DialogTitle>
          <DialogDescription>
            Apply layout defaults (rooms, baths, laundry, kitchens, size) to
            selected apartments. Use a number suffix such as{" "}
            <span className="font-medium text-slate-700">01</span> to match 101,
            201, 301 … 1401.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3">
            {unitType ? (
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Unit type
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {unitType.name}
                </p>
                <p className="text-xs text-slate-500">
                  {formatUnitTypeLayout(unitType)}
                  {unitType.unitSizeSm != null
                    ? ` · ${unitType.unitSizeSm} m²`
                    : ""}
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label>Unit type</Label>
                <Select
                  value={pickedTypeId || undefined}
                  onValueChange={(value) => {
                    setPickedTypeId(value);
                    setSelection({});
                  }}
                >
                  <SelectTrigger className="bg-white">
                    <SelectValue placeholder="Choose a type" />
                  </SelectTrigger>
                  <SelectContent>
                    {typeOptions.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Building</Label>
              <Select
                value={buildingId}
                onValueChange={handleBuildingChange}
                disabled={loadingBuildings}
              >
                <SelectTrigger className="bg-white">
                  <SelectValue placeholder="All buildings" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All buildings</SelectItem>
                  {buildings.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Floor</Label>
              <Select value={floorNumber} onValueChange={handleFloorChange}>
                <SelectTrigger className="bg-white">
                  <SelectValue placeholder="All floors" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All floors</SelectItem>
                  {floorOptions.map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      Floor {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="assign-unit-suffix">Unit number ends with</Label>
              <Input
                id="assign-unit-suffix"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                placeholder="e.g. 01"
                className="bg-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              {pattern.trim() ? (
                <>
                  Pattern{" "}
                  <span className="font-medium text-slate-700">
                    *{pattern.trim()}
                  </span>{" "}
                  matches {matchingUnits.length} of {units.length} units
                  {buildingId !== ALL || floorNumber !== ALL
                    ? " in this filter"
                    : ""}
                  .
                </>
              ) : effectiveTypeId ? (
                <>
                  {matchingUnits.length} unit
                  {matchingUnits.length === 1 ? "" : "s"} available to assign.
                  Units that already have this type are hidden.
                </>
              ) : (
                <>
                  {units.length} unit{units.length === 1 ? "" : "s"} loaded.
                  Enter a suffix to narrow the list, then select all matching.
                </>
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={selectAllMatching}
                disabled={matchingUnits.length === 0}
              >
                Select all matching ({matchingUnits.length})
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelection({})}
                disabled={selectedCount === 0}
              >
                Clear
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200">
            {unitsError ? (
              <p className="px-4 py-8 text-center text-sm text-red-600">
                {(unitsError as Error).message}
              </p>
            ) : loadingUnits ? (
              <div className="animate-pulse space-y-2 p-4">
                <div className="h-9 rounded bg-slate-100" />
                <div className="h-9 rounded bg-slate-100" />
                <div className="h-9 rounded bg-slate-100" />
              </div>
            ) : matchingUnits.length === 0 ? (
              <div className="flex flex-col items-center px-4 py-10 text-center">
                <Home className="mb-2 h-5 w-5 text-slate-400" />
                {allMatchingAlreadyAssigned ? (
                  <>
                    <p className="text-sm font-medium text-slate-800">
                      All matching units already have this type
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {effectiveType
                        ? `${effectiveType.name} is already assigned to every unit in this filter.`
                        : "Every unit in this filter already has this type."}{" "}
                      Try another building, floor, or number suffix.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-medium text-slate-800">
                      No units match
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Try another building, floor, or number suffix.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="max-h-[min(42vh,420px)] overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr className="border-b border-slate-200 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="w-10 px-3 py-2.5">
                        <Checkbox
                          checked={
                            allMatchingSelected
                              ? true
                              : someMatchingSelected
                                ? "indeterminate"
                                : false
                          }
                          onCheckedChange={(checked) =>
                            toggleAllMatching(checked === true)
                          }
                          aria-label="Select all matching units"
                        />
                      </th>
                      <th className="px-3 py-2.5">Unit</th>
                      <th className="px-3 py-2.5">Location</th>
                      <th className="px-3 py-2.5">Current type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matchingUnits.map((unit) => (
                      <tr
                        key={unit.id}
                        className="border-b border-slate-100 last:border-0 hover:bg-slate-50/80"
                      >
                        <td className="px-3 py-2.5">
                          <Checkbox
                            checked={!!selection[unit.id]}
                            onCheckedChange={(checked) =>
                              toggleUnit(unit.id, checked === true)
                            }
                            aria-label={`Select unit ${unit.unitNumber}`}
                          />
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900">
                          {unit.unitNumber}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {unit.building ? (
                            <>
                              {unit.building.name}
                              <span className="text-slate-400"> · </span>
                            </>
                          ) : null}
                          Floor {unit.floorNumber}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {currentTypeLabel(unit)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 border-t border-slate-200 px-6 py-4 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={assignMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="bg-slate-900 hover:bg-slate-800"
            disabled={
              !effectiveTypeId ||
              selectedCount === 0 ||
              assignMutation.isPending
            }
            onClick={() => assignMutation.mutate()}
          >
            <Layers className="mr-1.5 h-4 w-4" />
            {assignMutation.isPending
              ? "Applying…"
              : effectiveType
                ? `Apply ${effectiveType.name} (${selectedCount})`
                : `Apply to selected (${selectedCount})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
