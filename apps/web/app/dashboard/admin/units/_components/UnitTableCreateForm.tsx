"use client";

import { useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ChevronLeft,
  Layers,
  Plus,
  Trash2,
} from "lucide-react";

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
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateUnitRelatedCaches } from "@/lib/admin-query-invalidation";
import { cn } from "@/lib/utils";

import {
  layoutFieldsFromCatalog,
  type UnitRow,
  type UnitTypeCatalogOption,
} from "./types";
import {
  buildTableBulkApiPayload,
  createEmptyUnitTableRow,
  validateUnitTableForm,
  type UnitTableField,
  type UnitTableRow,
  type UnitTableRowErrors,
} from "./unit-table-utils";

interface BuildingOption {
  id: string;
  name: string;
  floors?: number | null;
}

interface BulkCreateResult {
  created: UnitRow[];
  skipped: { unitNumber: string; reason: string }[];
}

const baseInput =
  "h-9 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900";
const cellInput =
  "h-8 rounded-md border-slate-200 bg-white text-sm shadow-none focus-visible:ring-1 focus-visible:ring-slate-400";
const inputError =
  "border-red-300 bg-red-50/50 focus-visible:ring-red-200 focus-visible:border-red-500";

export function UnitTableCreateForm() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [buildingId, setBuildingId] = useState("");
  const [rows, setRows] = useState<UnitTableRow[]>(() => [createEmptyUnitTableRow()]);
  const [buildingError, setBuildingError] = useState<string | undefined>();
  const [rowErrors, setRowErrors] = useState<Record<string, UnitTableRowErrors>>({});
  const [duplicateError, setDuplicateError] = useState<string | undefined>();
  const [submitted, setSubmitted] = useState(false);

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

  const { data: unitTypes = [] } = useQuery({
    queryKey: ["unit-types", "options"],
    queryFn: async () => {
      const response = await apiFetch<(UnitTypeCatalogOption & { isActive: boolean })[]>(
        "/api/v1/admin/unit-types?limit=100&isActive=true",
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to load unit types",
        );
      }
      return (response.data || []).filter((t) => t.isActive);
    },
    staleTime: 60 * 1000,
  });

  const selectedBuilding = useMemo(
    () => (buildings || []).find((b) => b.id === buildingId),
    [buildings, buildingId],
  );

  const floorsConfigured =
    selectedBuilding?.floors != null && selectedBuilding.floors >= 1;

  const floorOptions = useMemo(() => {
    if (!floorsConfigured) return [];
    return Array.from({ length: selectedBuilding!.floors! }, (_, i) => i + 1);
  }, [floorsConfigured, selectedBuilding]);

  const validRowCount = useMemo(
    () => rows.filter((r) => !rowErrors[r.id] || Object.keys(rowErrors[r.id]).length === 0).length,
    [rows, rowErrors],
  );

  const updateRow = (id: string, field: UnitTableField, value: string) => {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row)),
    );
    if (submitted) {
      setRowErrors((prev) => {
        const next = { ...prev };
        if (next[id]) {
          const fieldErrors = { ...next[id] };
          delete fieldErrors[field];
          if (Object.keys(fieldErrors).length === 0) {
            delete next[id];
          } else {
            next[id] = fieldErrors;
          }
        }
        return next;
      });
      if (field === "unitNumber" && duplicateError) {
        setDuplicateError(undefined);
      }
    }
  };

  const applyCatalogTypeToRow = (rowId: string, typeId: string) => {
    if (!typeId || typeId === "__none__") {
      setRows((prev) =>
        prev.map((row) =>
          row.id === rowId ? { ...row, unitTypeId: "", unitType: "" } : row,
        ),
      );
      return;
    }
    const catalog = unitTypes.find((t) => t.id === typeId);
    if (!catalog) {
      updateRow(rowId, "unitTypeId", typeId);
      return;
    }
    setRows((prev) =>
      prev.map((row) =>
        row.id === rowId
          ? {
              ...row,
              ...layoutFieldsFromCatalog(catalog),
            }
          : row,
      ),
    );
  };

  const addRow = () => {
    setRows((prev) => [...prev, createEmptyUnitTableRow()]);
  };

  const removeRow = (id: string) => {
    setRows((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((r) => r.id !== id);
    });
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      const validation = validateUnitTableForm(
        buildingId,
        rows,
        selectedBuilding?.floors,
      );
      setBuildingError(validation.buildingError);
      setRowErrors(validation.rowErrors);
      setDuplicateError(validation.duplicateUnitNumbers);
      setSubmitted(true);

      if (
        validation.buildingError ||
        validation.duplicateUnitNumbers ||
        Object.keys(validation.rowErrors).length > 0
      ) {
        throw new Error("Validation failed");
      }

      const payload = buildTableBulkApiPayload(rows);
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

  const rowHasErrors = (id: string) =>
    Boolean(rowErrors[id] && Object.keys(rowErrors[id]).length > 0);

  const fieldError = (id: string, field: UnitTableField) => rowErrors[id]?.[field];

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard/admin/units"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50"
              aria-label="Back"
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">Add apartments</h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Enter unit details in the table below — add rows as needed and submit once
              </p>
            </div>
          </div>
          <Link
            href="/dashboard/admin/units/bulk"
            className="hidden text-sm text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline sm:inline"
          >
            Bulk pattern import
          </Link>
        </div>
      </div>

      <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="max-w-md space-y-1.5">
            <Label htmlFor="buildingId" className="text-sm font-medium text-slate-700">
              Building <span className="text-red-500">*</span>
            </Label>
            <SearchableSelect
              id="buildingId"
              value={buildingId}
              onValueChange={(v) => {
                setBuildingId(v);
                setBuildingError(undefined);
              }}
              disabled={loadingBuildings}
              placeholder="Select building"
              searchPlaceholder="Search buildings…"
              emptyText="No buildings found."
              className={cn(baseInput, buildingError && inputError)}
              options={(buildings || []).map((b) => ({
                value: b.id,
                label:
                  b.floors != null ? `${b.name} · ${b.floors} floors` : b.name,
              }))}
            />
            {buildingError && (
              <p className="flex items-center gap-1 text-xs text-red-600">
                <AlertCircle className="h-3 w-3" />
                {buildingError}
              </p>
            )}
            {buildingId && !floorsConfigured && (
              <p className="flex items-center gap-1 text-xs text-amber-700">
                <AlertCircle className="h-3 w-3" />
                Set floor count on the building before adding units.
              </p>
            )}
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Unit entries</h2>
              <p className="text-xs text-slate-500">
                {rows.length} row{rows.length !== 1 ? "s" : ""}
                {submitted && validRowCount < rows.length
                  ? ` · ${validRowCount} valid`
                  : ""}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 border-slate-200"
              onClick={addRow}
              disabled={rows.length >= 100}
            >
              <Plus className="h-4 w-4" />
              Add unit
            </Button>
          </div>

          {duplicateError && (
            <div className="border-b border-red-100 bg-red-50/80 px-5 py-2.5 text-xs text-red-700">
              <span className="flex items-center gap-1.5 font-medium">
                <AlertCircle className="h-3.5 w-3.5" />
                Duplicate unit number: {duplicateError}
              </span>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                  <th className="w-10 px-3 py-3 text-center">#</th>
                  <th className="min-w-[140px] px-3 py-3">
                    Unit number <span className="text-red-500">*</span>
                  </th>
                  <th className="min-w-[100px] px-3 py-3">
                    Floor <span className="text-red-500">*</span>
                  </th>
                  <th className="min-w-[140px] px-3 py-3">Unit Type</th>
                  <th className="min-w-[80px] px-3 py-3">Rooms</th>
                  <th className="min-w-[90px] px-3 py-3">Bathrooms</th>
                  <th className="min-w-[90px] px-3 py-3">Laundry</th>
                  <th className="min-w-[80px] px-3 py-3">Kitchens</th>
                  <th className="min-w-[110px] px-3 py-3">Monthly rent</th>
                  <th className="min-w-[90px] px-3 py-3">Size (m²)</th>
                  <th className="w-12 px-2 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row, index) => (
                  <tr
                    key={row.id}
                    className={cn(
                      "transition-colors hover:bg-slate-50/80",
                      rowHasErrors(row.id) && "bg-red-50/30",
                    )}
                  >
                    <td className="px-3 py-2 text-center tabular-nums text-slate-400">
                      {index + 1}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Input
                        value={row.unitNumber}
                        onChange={(e) => updateRow(row.id, "unitNumber", e.target.value)}
                        placeholder="e.g. Suite 101"
                        className={cn(
                          cellInput,
                          fieldError(row.id, "unitNumber") && inputError,
                        )}
                        aria-invalid={Boolean(fieldError(row.id, "unitNumber"))}
                      />
                      {fieldError(row.id, "unitNumber") && (
                        <p className="mt-0.5 text-[10px] text-red-600">
                          {fieldError(row.id, "unitNumber")}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top">
                      {floorsConfigured ? (
                        <Select
                          value={row.floorNumber || undefined}
                          onValueChange={(v) => updateRow(row.id, "floorNumber", v)}
                          disabled={!buildingId}
                        >
                          <SelectTrigger
                            className={cn(
                              cellInput,
                              fieldError(row.id, "floorNumber") && inputError,
                            )}
                          >
                            <SelectValue placeholder="Floor" />
                          </SelectTrigger>
                          <SelectContent>
                            {floorOptions.map((n) => (
                              <SelectItem key={n} value={String(n)}>
                                {n}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <div className="relative">
                          <Layers className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                          <Input
                            type="number"
                            min={1}
                            value={row.floorNumber}
                            onChange={(e) =>
                              updateRow(row.id, "floorNumber", e.target.value)
                            }
                            placeholder="1"
                            disabled={!buildingId}
                            className={cn(
                              cellInput,
                              "pl-8",
                              fieldError(row.id, "floorNumber") && inputError,
                            )}
                          />
                        </div>
                      )}
                      {fieldError(row.id, "floorNumber") && (
                        <p className="mt-0.5 text-[10px] text-red-600">
                          {fieldError(row.id, "floorNumber")}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Select
                        value={row.unitTypeId || "__none__"}
                        onValueChange={(v) => applyCatalogTypeToRow(row.id, v)}
                      >
                        <SelectTrigger className={cellInput}>
                          <SelectValue placeholder="Unit type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">None</SelectItem>
                          {unitTypes.map((t) => (
                            <SelectItem key={t.id} value={t.id}>
                              {t.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Input
                        type="number"
                        min={0}
                        value={row.rooms}
                        onChange={(e) => updateRow(row.id, "rooms", e.target.value)}
                        placeholder="—"
                        className={cn(
                          cellInput,
                          fieldError(row.id, "rooms") && inputError,
                        )}
                      />
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Input
                        type="number"
                        min={0}
                        value={row.bathrooms}
                        onChange={(e) => updateRow(row.id, "bathrooms", e.target.value)}
                        placeholder="—"
                        className={cn(
                          cellInput,
                          fieldError(row.id, "bathrooms") && inputError,
                        )}
                      />
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Input
                        type="number"
                        min={0}
                        value={row.laundryRooms}
                        onChange={(e) =>
                          updateRow(row.id, "laundryRooms", e.target.value)
                        }
                        placeholder="—"
                        className={cellInput}
                      />
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Input
                        type="number"
                        min={0}
                        value={row.kitchens}
                        onChange={(e) =>
                          updateRow(row.id, "kitchens", e.target.value)
                        }
                        placeholder="—"
                        className={cellInput}
                      />
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Input
                        type="number"
                        min={0}
                        step={0.01}
                        value={row.monthlyRent}
                        onChange={(e) =>
                          updateRow(row.id, "monthlyRent", e.target.value)
                        }
                        placeholder="—"
                        className={cn(
                          cellInput,
                          fieldError(row.id, "monthlyRent") && inputError,
                        )}
                      />
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Input
                        type="number"
                        min={0}
                        value={row.sizeSqft}
                        onChange={(e) => updateRow(row.id, "sizeSqft", e.target.value)}
                        placeholder="—"
                        className={cn(
                          cellInput,
                          fieldError(row.id, "sizeSqft") && inputError,
                        )}
                      />
                    </td>
                    <td className="px-2 py-2 align-top">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-400 hover:text-red-600"
                        onClick={() => removeRow(row.id)}
                        disabled={rows.length <= 1}
                        aria-label="Remove row"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-slate-100 bg-slate-50/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-500">
              Required: unit number and floor. Optional fields can be filled per row.
            </p>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button variant="outline" className="border-slate-200" asChild>
                <Link href="/dashboard/admin/units">Cancel</Link>
              </Button>
              <Button
                className="bg-slate-900 hover:bg-slate-800"
                disabled={
                  createMutation.isPending ||
                  !buildingId ||
                  !floorsConfigured ||
                  rows.length === 0
                }
                onClick={() => createMutation.mutate()}
              >
                {createMutation.isPending
                  ? "Creating..."
                  : `Create ${rows.length} unit${rows.length !== 1 ? "s" : ""}`}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
