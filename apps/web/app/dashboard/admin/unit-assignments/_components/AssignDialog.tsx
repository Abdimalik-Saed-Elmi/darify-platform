"use client";

import { sortByUnit } from "@/lib/unit-order";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DateInput } from "@/components/ui/date-input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { todayLocal, dayToApiInstant } from "@/lib/local-day";
import {
  OccupancyStatusPair,
  OccupancyTypeSelect,
  inferOccupancyType,
  type OccupancyType,
} from "../../owners/_components/occupancy";
import type { AssignmentRow, OwnerOption, UnitOption } from "./types";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When set, dialog is edit mode for this unit (owner/unit prefilled). */
  editing: AssignmentRow | null;
  /** When true and editing is null, unit selector is shown (new assign). */
  mode: "create" | "edit";
};

export function AssignDialog({ open, onOpenChange, editing, mode }: Props) {
  const queryClient = useQueryClient();
  const [unitId, setUnitId] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [occupancyType, setOccupancyType] = useState<OccupancyType>("VACANT");
  const [startDate, setStartDate] = useState(todayLocal());

  const { data: owners = [] } = useQuery({
    queryKey: ["owners", "unit-assignment-dialog"],
    queryFn: async () => {
      const res = await apiFetch<OwnerOption[]>(
        "/api/v1/admin/owners?limit=100",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    enabled: open,
    staleTime: 60_000,
  });

  const { data: units = [], isLoading: unitsLoading } = useQuery({
    queryKey: ["unit-assignments", "dialog-units", mode],
    queryFn: async () => {
      // Load unassigned for create; for edit we only need the selected unit context from `editing`
      const params = new URLSearchParams({
        page: "1",
        limit: "100",
        unassignedOnly: "true",
      });
      const res = await apiFetch<UnitOption[]>(
        `/api/v1/admin/unit-assignments?${params}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return sortByUnit(res.data || [], (u) => u.building?.name, (u) => u.unitNumber);
    },
    enabled: open && mode === "create",
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!open) return;
    setStartDate(todayLocal());
    if (mode === "edit" && editing) {
      setUnitId(editing.id);
      setOwnerId(editing.assignment?.ownerId ?? "");
      setOccupancyType(
        inferOccupancyType({
          unitStatus: editing.status,
          activeLeaseOccupantType: editing.activeLease?.occupantType ?? null,
          requested: editing.assignment?.occupancyType ?? null,
        }),
      );
      return;
    }
    setUnitId("");
    setOwnerId("");
    setOccupancyType("VACANT");
  }, [open, mode, editing]);

  const selectedUnit = useMemo(() => {
    if (mode === "edit" && editing) return editing;
    return units.find((u) => u.id === unitId) ?? null;
  }, [mode, editing, units, unitId]);

  useEffect(() => {
    if (!selectedUnit || !open) return;
    setOccupancyType((prev) =>
      inferOccupancyType({
        unitStatus: selectedUnit.status,
        activeLeaseOccupantType: selectedUnit.activeLease?.occupantType ?? null,
        requested: prev,
      }),
    );
  }, [selectedUnit, open]);

  const ownerOptions = useMemo(
    () =>
      owners.map((o) => ({
        value: o.id,
        label: `${o.name} (${o.email})`,
        keywords: o.email,
      })),
    [owners],
  );

  // R9-1 rule 2: a unit with no Building (a Plot) is not offered for assignment.
  const unitOptions = useMemo(
    () =>
      units
        .filter((u) => u.building)
        .map((u) => ({
          value: u.id,
          label: `${u.building.name} — ${u.unitNumber}`,
          keywords: `${u.unitNumber} ${u.building.name}`,
        })),
    [units],
  );

  /** A start date matters only when this save starts an ownership: a new assignment, or a different owner. */
  const startsOwnership = mode === "create" || ownerId !== (editing?.assignment?.ownerId ?? "");

  const assignMutation = useMutation({
    mutationFn: async (clear?: boolean) => {
      const targetUnitId = mode === "edit" ? editing?.id : unitId;
      if (!targetUnitId) throw new Error("No unit selected");
      const body = clear
        ? { clear: true }
        : { ownerId, occupancyType, ...(startsOwnership ? { startDate: dayToApiInstant(startDate) } : {}) };
      const res = await apiFetch(
        `/api/v1/admin/units/${targetUnitId}/assignment`,
        { method: "PUT", body: JSON.stringify(body) },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
    onSuccess: (_d, clear) => {
      adminToast({
        title: clear ? "Assignment cleared" : "Unit assignment saved",
      });
      queryClient.invalidateQueries({ queryKey: ["unit-assignments"] });
      queryClient.invalidateQueries({ queryKey: ["unit-assignment-detail"] });
      queryClient.invalidateQueries({ queryKey: ["owners"] });
      onOpenChange(false);
    },
    onError: (e: Error) =>
      adminToast({
        title: "Could not save assignment",
        description: e.message,
        variant: "destructive",
      }),
  });

  const title =
    mode === "edit" ? "Edit assignment" : "New unit assignment";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-teal-700" />
            {title}
          </DialogTitle>
        </DialogHeader>

        {selectedUnit && (
          <div className="space-y-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
            <p className="text-sm font-medium text-slate-900">
              {selectedUnit.building ? `${selectedUnit.building.name} — ` : ""}
              {selectedUnit.unitNumber}
            </p>
            <OccupancyStatusPair
              occupancyType={
                mode === "edit" || unitId ? occupancyType : null
              }
              unitStatus={selectedUnit.status}
            />
          </div>
        )}

        <div className="space-y-4 py-1">
          {mode === "create" && (
            <div className="space-y-1.5">
              <Label>Unit</Label>
              <SearchableSelect
                options={unitOptions}
                value={unitId}
                onValueChange={setUnitId}
                placeholder={
                  unitsLoading ? "Loading units…" : "Select unassigned unit…"
                }
                searchPlaceholder="Search units…"
                emptyText="No unassigned units."
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Owner</Label>
            <SearchableSelect
              options={ownerOptions}
              value={ownerId}
              onValueChange={setOwnerId}
              placeholder="Select owner…"
              searchPlaceholder="Search owners…"
              emptyText="No owners found."
            />
          </div>

          {startsOwnership && ownerId ? (
            <div className="space-y-1.5">
              <Label>Ownership start date</Label>
              <DateInput value={startDate} onChange={(e) => setStartDate(e.target.value)} max={todayLocal()} />
              <p className="text-xs text-slate-500">
                The day the owner took the unit. Not in the future. A handover of the unit later cannot be dated before it.
              </p>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label>Occupancy</Label>
            <OccupancyTypeSelect
              value={occupancyType}
              onValueChange={setOccupancyType}
              unitStatus={selectedUnit?.status}
              occupantType={
                selectedUnit ? (selectedUnit.activeLease?.occupantType ?? null) : undefined
              }
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          {mode === "edit" && editing?.assignment && (
            <Button
              type="button"
              variant="outline"
              className="border-red-200 text-red-700"
              disabled={assignMutation.isPending}
              onClick={() => assignMutation.mutate(true)}
            >
              Clear
            </Button>
          )}
          <Button
            type="button"
            className="bg-slate-900 text-white hover:bg-slate-800"
            disabled={
              !ownerId ||
              (startsOwnership && !startDate) ||
              (mode === "create" && !unitId) ||
              assignMutation.isPending
            }
            onClick={() => assignMutation.mutate(false)}
          >
            {assignMutation.isPending && (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            )}
            Save assignment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
