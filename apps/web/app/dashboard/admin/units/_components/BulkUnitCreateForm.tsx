"use client";

import { useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Building2,
  ChevronLeft,
  Layers,
  ListOrdered,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateUnitRelatedCaches } from "@/lib/admin-query-invalidation";
import { cn } from "@/lib/utils";

import type { UnitRow } from "./types";
import { OCCUPANCY_LABELS } from "@/lib/occupancy";
import { UnitQuickSetupFields } from "@/app/dashboard/admin/_components/UnitQuickSetupFields";
import {
  parseTotalUnits,
  syncUnitsPerFloorToTotal,
  type UnitNumberingScheme,
  type UnitPrefixOption,
} from "@/lib/unit-numbering";

import {
  buildBulkApiPayload,
  buildPerFloorBulkApiPayload,
  buildPreviewRows,
  expandSequencePattern,
  generatePerFloorUnitRows,
  parseCustomUnitList,
  validateBulkForm,
  validatePerFloorBulkForm,
  type BulkNamingMode,
  type SequencePattern,
} from "./bulk-unit-utils";
import { formatMoney } from "@/lib/money";

interface BuildingOption {
  id: string;
  name: string;
  floors?: number | null;
  totalUnits?: number | null;
}

interface BulkCreateResult {
  created: UnitRow[];
  skipped: { unitNumber: string; reason: string }[];
}

const baseInput =
  "h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900";
const inputError =
  "border-red-300 focus-visible:ring-red-200 focus-visible:border-red-500";

const INITIAL_PATTERN: SequencePattern = {
  prefix: "Suite",
  startNumber: "1",
  count: "10",
  padLength: "3",
};

export function BulkUnitCreateForm() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [mode, setMode] = useState<BulkNamingMode>("sequence");
  const [buildingId, setBuildingId] = useState("");
  const [pattern, setPattern] = useState<SequencePattern>(INITIAL_PATTERN);
  const [customInput, setCustomInput] = useState("Suite 001-010");
  const [defaults, setDefaults] = useState({
    floorNumber: "1",
    unitType: "",
    rooms: "",
    bathrooms: "",
    sizeSqft: "",
    monthlyRent: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [perFloorConfig, setPerFloorConfig] = useState({
    unitPrefixOption: "UNIT" as UnitPrefixOption,
    unitPrefix: "",
    numberingScheme: "sequential" as UnitNumberingScheme,
    startNumber: "1",
    padLength: "0",
    unitsPerFloor: [] as string[],
  });

  const { data: buildings, isLoading: loadingBuildings } = useQuery({
    queryKey: ["buildings", "options"],
    queryFn: async () => {
      const response = await apiFetch<BuildingOption[]>("/api/v1/admin/buildings");
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to load buildings");
      }
      return response.data || [];
    },
    staleTime: 60 * 1000,
  });

  const selectedBuilding = useMemo(
    () => (buildings || []).find((b) => b.id === buildingId),
    [buildings, buildingId],
  );

  const floorsConfigured =
    selectedBuilding?.floors != null && selectedBuilding.floors >= 1;
  const buildingFloors = selectedBuilding?.floors ?? 0;
  const buildingTotalUnits = parseTotalUnits(selectedBuilding?.totalUnits);

  const unitNumbers = useMemo(() => {
    if (mode === "per_floor") return [];
    if (mode === "sequence") return expandSequencePattern(pattern);
    return parseCustomUnitList(customInput);
  }, [mode, pattern, customInput]);

  const perFloorUnitsPerFloor = useMemo(() => {
    if (!floorsConfigured) return perFloorConfig.unitsPerFloor;
    return buildingTotalUnits > 0
      ? syncUnitsPerFloorToTotal(
          perFloorConfig.unitsPerFloor,
          buildingFloors,
          buildingTotalUnits,
        )
      : syncUnitsPerFloorToTotal(perFloorConfig.unitsPerFloor, buildingFloors, 0);
  }, [
    floorsConfigured,
    buildingFloors,
    buildingTotalUnits,
    perFloorConfig.unitsPerFloor,
  ]);

  const previewRows = useMemo(() => {
    if (mode === "per_floor" && floorsConfigured) {
      return generatePerFloorUnitRows(
        buildingFloors,
        { ...perFloorConfig, unitsPerFloor: perFloorUnitsPerFloor },
        defaults,
        buildingTotalUnits > 0 ? buildingTotalUnits : null,
      );
    }
    return buildPreviewRows(unitNumbers, defaults);
  }, [
    mode,
    floorsConfigured,
    buildingFloors,
    perFloorConfig,
    perFloorUnitsPerFloor,
    buildingTotalUnits,
    unitNumbers,
    defaults,
  ]);

  const createMutation = useMutation({
    mutationFn: async () => {
      const validationErrors =
        mode === "per_floor"
          ? validatePerFloorBulkForm(
              buildingId,
              previewRows,
              selectedBuilding?.floors,
              {
                totalUnits: buildingTotalUnits > 0 ? buildingTotalUnits : null,
                unitsPerFloor: perFloorUnitsPerFloor,
              },
            )
          : validateBulkForm(
              buildingId,
              unitNumbers,
              defaults,
              selectedBuilding?.floors,
            );
      setErrors(validationErrors);
      if (Object.keys(validationErrors).length > 0) {
        throw new Error("Validation failed");
      }

      const payload =
        mode === "per_floor"
          ? buildPerFloorBulkApiPayload(previewRows, defaults)
          : buildBulkApiPayload(unitNumbers, defaults, mode, pattern);
      const response = await apiFetch<BulkCreateResult>(
        `/api/v1/admin/buildings/${buildingId}/units/bulk`,
        { method: "POST", body: JSON.stringify(payload) },
      );

      if (!response.success || !response.data) {
        throw new Error(formatApiError(response.error) || "Failed to create units");
      }

      return response.data;
    },
    onSuccess: async (data) => {
      await invalidateUnitRelatedCaches(queryClient);
      if (data.created.length > 0) {
        adminToast({
          title:
            data.created.length === 1
              ? "Apartment created"
              : `${data.created.length} apartments created`,
          description:
            data.skipped.length > 0
              ? `${data.skipped.length} skipped (already exist)`
              : undefined,
        });
      } else {
        adminToast({
          title: "No new apartments added",
          description:
            data.skipped.length > 0
              ? `${data.skipped.length} unit numbers already exist in this building`
              : undefined,
        });
      }
      router.push("/dashboard/admin/units");
    },
    onError: (err: Error) => {
      if (err.message === "Validation failed") return;
      adminToast({
        title: "Could not create units",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard/admin/units"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50"
              aria-label="Back"
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                Create units (group)
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Add many apartments at once with a naming pattern or custom list
              </p>
            </div>
          </div>
          <Link
            href="/dashboard/admin/units/new"
            className="hidden text-sm text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline sm:inline"
          >
            Table entry instead
          </Link>
        </div>
      </div>

      <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        <div className="rounded-lg border border-slate-200 bg-white p-6 md:p-8">
          <div className="mb-6 flex items-start gap-3 rounded-lg border border-blue-100 bg-blue-50/60 p-4">
            <Layers className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
            <div className="text-sm text-slate-700">
              <p className="font-medium text-slate-900">Bulk creation</p>
              <p className="mt-1 text-slate-600">
                Example: prefix <strong>Suite</strong>, start <strong>1</strong>, count{" "}
                <strong>30</strong> → Suite 001 through Suite 030. Existing unit numbers
                are skipped automatically.
              </p>
            </div>
          </div>

          <div className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="buildingId" className="text-sm font-medium text-slate-700">
                Building <span className="text-red-500">*</span>
              </Label>
              <SearchableSelect
                id="buildingId"
                value={buildingId}
                onValueChange={(v) => {
                  setBuildingId(v);
                  if (errors.buildingId) {
                    setErrors((e) => {
                      const next = { ...e };
                      delete next.buildingId;
                      return next;
                    });
                  }
                }}
                disabled={loadingBuildings}
                placeholder="Select building"
                searchPlaceholder="Search buildings…"
                emptyText="No buildings found."
                className={cn(baseInput, errors.buildingId && inputError)}
                options={(buildings || []).map((b) => ({
                  value: b.id,
                  label:
                    b.floors != null ? `${b.name} · ${b.floors} floors` : b.name,
                }))}
              />
              {errors.buildingId && (
                <p className="flex items-center gap-1 text-xs text-red-600">
                  <AlertCircle className="h-3 w-3" />
                  {errors.buildingId}
                </p>
              )}
              {buildingId && !floorsConfigured && (
                <p className="flex items-center gap-1 text-xs text-amber-700">
                  <AlertCircle className="h-3 w-3" />
                  Set floor count on the building before adding units.
                </p>
              )}
            </div>

            <Tabs
              value={mode}
              onValueChange={(v) => setMode(v as BulkNamingMode)}
              className="w-full"
            >
              <TabsList className="grid w-full max-w-xl grid-cols-3 bg-slate-100">
                <TabsTrigger value="sequence" className="gap-2">
                  <ListOrdered className="h-4 w-4" />
                  Sequential
                </TabsTrigger>
                <TabsTrigger value="per_floor" className="gap-2">
                  <Layers className="h-4 w-4" />
                  Per floor
                </TabsTrigger>
                <TabsTrigger value="custom" className="gap-2">
                  <Building2 className="h-4 w-4" />
                  Custom list
                </TabsTrigger>
              </TabsList>

              <TabsContent value="sequence" className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="prefix">Prefix</Label>
                    <Input
                      id="prefix"
                      value={pattern.prefix}
                      onChange={(e) =>
                        setPattern((p) => ({ ...p, prefix: e.target.value }))
                      }
                      placeholder="Suite"
                      className={baseInput}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="startNumber">Start number</Label>
                    <Input
                      id="startNumber"
                      type="number"
                      min={0}
                      value={pattern.startNumber}
                      onChange={(e) =>
                        setPattern((p) => ({ ...p, startNumber: e.target.value }))
                      }
                      className={baseInput}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="count">Count (max 100)</Label>
                    <Input
                      id="count"
                      type="number"
                      min={1}
                      max={100}
                      value={pattern.count}
                      onChange={(e) =>
                        setPattern((p) => ({ ...p, count: e.target.value }))
                      }
                      className={baseInput}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="padLength">Zero padding</Label>
                    <Input
                      id="padLength"
                      type="number"
                      min={0}
                      max={6}
                      value={pattern.padLength}
                      onChange={(e) =>
                        setPattern((p) => ({ ...p, padLength: e.target.value }))
                      }
                      className={baseInput}
                    />
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="per_floor" className="mt-5 space-y-4">
                {!floorsConfigured ? (
                  <p className="text-sm text-amber-700">
                    Select a building with floors configured to use per-floor Quick
                    Setup.
                  </p>
                ) : (
                  <UnitQuickSetupFields
                    floors={buildingFloors}
                    totalUnits={
                      buildingTotalUnits > 0 ? buildingTotalUnits : undefined
                    }
                    values={{
                      ...perFloorConfig,
                      unitsPerFloor: perFloorUnitsPerFloor,
                      defaultSizeSqft: defaults.sizeSqft,
                      defaultMonthlyRent: defaults.monthlyRent,
                    }}
                    onChange={(key, value) => {
                      if (key === "defaultSizeSqft") {
                        setDefaults((d) => ({
                          ...d,
                          sizeSqft: value as string,
                        }));
                        return;
                      }
                      if (key === "defaultMonthlyRent") {
                        setDefaults((d) => ({
                          ...d,
                          monthlyRent: value as string,
                        }));
                        return;
                      }
                      setPerFloorConfig((c) => ({ ...c, [key]: value }));
                    }}
                    errors={errors}
                    showPreview={false}
                  />
                )}
              </TabsContent>

              <TabsContent value="custom" className="mt-5 space-y-2">
                <Label htmlFor="customInput">Unit numbers</Label>
                <textarea
                  id="customInput"
                  rows={4}
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="Suite 001, Suite 002, Suite 003&#10;or Suite 001-030 for a range"
                  className={cn(
                    baseInput,
                    "min-h-[100px] w-full resize-y rounded-md px-3 py-2 text-sm",
                    errors.unitNumbers && inputError,
                  )}
                />
                <p className="text-xs text-slate-500">
                  Comma or newline separated. Ranges like <code>Suite 001-010</code>{" "}
                  are supported.
                </p>
              </TabsContent>
            </Tabs>

            {(errors.unitNumbers || errors.unitsPerFloor) && (
              <p className="flex items-center gap-1 text-xs text-red-600">
                <AlertCircle className="h-3 w-3" />
                {errors.unitNumbers || errors.unitsPerFloor}
              </p>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-6 md:p-8">
          <h2 className="mb-1 text-base font-semibold text-slate-900">
            Default values
          </h2>
          <p className="mb-5 text-sm text-slate-500">
            Applied to every unit in this batch
          </p>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {mode !== "per_floor" && (
            <div className="space-y-1.5">
              <Label htmlFor="floorNumber">
                Floor <span className="text-red-500">*</span>
              </Label>
              {floorsConfigured ? (
                <Select
                  value={defaults.floorNumber || undefined}
                  onValueChange={(v) =>
                    setDefaults((d) => ({ ...d, floorNumber: v }))
                  }
                >
                  <SelectTrigger
                    id="floorNumber"
                    className={cn(baseInput, errors.floorNumber && inputError)}
                  >
                    <SelectValue placeholder="Select floor" />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: selectedBuilding!.floors! }, (_, i) => i + 1).map(
                      (n) => (
                        <SelectItem key={n} value={String(n)}>
                          Floor {n}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              ) : (
                <div className="relative">
                  <Layers className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    id="floorNumber"
                    type="number"
                    min={1}
                    value={defaults.floorNumber}
                    onChange={(e) =>
                      setDefaults((d) => ({ ...d, floorNumber: e.target.value }))
                    }
                    className={cn(baseInput, "pl-9", errors.floorNumber && inputError)}
                    disabled={!buildingId}
                  />
                </div>
              )}
              {errors.floorNumber && (
                <p className="text-xs text-red-600">{errors.floorNumber}</p>
              )}
            </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="unitType">Type</Label>
              <Input
                id="unitType"
                value={defaults.unitType}
                onChange={(e) =>
                  setDefaults((d) => ({ ...d, unitType: e.target.value }))
                }
                placeholder="e.g. Studio, 2 BR, Shop"
                className={baseInput}
              />
            </div>

            {mode !== "per_floor" && (
            <div className="space-y-1.5">
              <Label htmlFor="monthlyRent">Monthly rent</Label>
              <Input
                id="monthlyRent"
                type="number"
                min={0}
                step={0.01}
                value={defaults.monthlyRent}
                onChange={(e) =>
                  setDefaults((d) => ({ ...d, monthlyRent: e.target.value }))
                }
                placeholder="Optional"
                className={baseInput}
              />
            </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="rooms">Rooms</Label>
              <Input
                id="rooms"
                type="number"
                min={0}
                value={defaults.rooms}
                onChange={(e) =>
                  setDefaults((d) => ({ ...d, rooms: e.target.value }))
                }
                placeholder="Optional"
                className={baseInput}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bathrooms">Bathrooms</Label>
              <Input
                id="bathrooms"
                type="number"
                min={0}
                value={defaults.bathrooms}
                onChange={(e) =>
                  setDefaults((d) => ({ ...d, bathrooms: e.target.value }))
                }
                placeholder="Optional"
                className={baseInput}
              />
            </div>

            {mode !== "per_floor" && (
            <div className="space-y-1.5">
              <Label htmlFor="sizeSqft">Size (m²)</Label>
              <Input
                id="sizeSqft"
                type="number"
                min={0}
                value={defaults.sizeSqft}
                onChange={(e) =>
                  setDefaults((d) => ({ ...d, sizeSqft: e.target.value }))
                }
                placeholder="Optional"
                className={baseInput}
              />
            </div>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Preview</h2>
              <p className="text-xs text-slate-500">
                {previewRows.length} unit{previewRows.length !== 1 ? "s" : ""} will be
                submitted
              </p>
            </div>
            <Badge variant="outline">{previewRows.length} units</Badge>
          </div>

          {previewRows.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">
              Configure naming above to see a preview
            </p>
          ) : (
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">#</th>
                    <th className="px-5 py-3">Unit number</th>
                    <th className="px-5 py-3">Floor</th>
                    <th className="px-5 py-3">Occupancy</th>
                    <th className="hidden px-5 py-3 sm:table-cell">Rent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewRows.map((row, idx) => (
                    <tr key={row.unitNumber} className="hover:bg-slate-50/80">
                      <td className="px-5 py-2.5 tabular-nums text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="px-5 py-2.5 font-medium text-slate-900">
                        {row.unitNumber}
                      </td>
                      <td className="px-5 py-2.5 text-slate-600">{row.floorNumber}</td>
                      <td className="px-5 py-2.5">
                        <Badge variant="secondary" className="font-normal">
                          {OCCUPANCY_LABELS.VACANT}
                        </Badge>
                      </td>
                      <td className="hidden px-5 py-2.5 text-slate-600 sm:table-cell">
                        {row.monthlyRent != null ? formatMoney(row.monthlyRent) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-col-reverse gap-3 border-t border-slate-100 px-5 py-4 sm:flex-row sm:justify-end">
            <Button variant="outline" className="border-slate-200" asChild>
              <Link href="/dashboard/admin/units">Cancel</Link>
            </Button>
            <Button
              className="bg-slate-900 hover:bg-slate-800"
              disabled={
                createMutation.isPending ||
                previewRows.length === 0 ||
                !buildingId ||
                !floorsConfigured
              }
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending
                ? "Creating..."
                : `Create ${previewRows.length} unit${previewRows.length !== 1 ? "s" : ""}`}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
