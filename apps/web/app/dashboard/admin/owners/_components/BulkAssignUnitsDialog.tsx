"use client";

import { sortByUnit } from "@/lib/unit-order";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Building2, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DateInput } from "@/components/ui/date-input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { todayLocal, dayToApiInstant } from "@/lib/local-day";
import { cn } from "@/lib/utils";
import {
  bulkAssignSummary,
  bulkAssignUnitsToOwner,
  invalidateAfterBulkAssign,
  type BulkAssignConflict,
} from "./bulk-assign";

type BuildingOption = { id: string; name: string };

type BuildingUnit = {
  id: string;
  unitNumber: string;
  floorNumber: number;
  unitType?: string | null;
  building: { id: string; name: string };
  assignment: {
    ownerId: string;
    owner: { id: string; name: string; email: string };
  } | null;
};

const PAGE_LIMIT = 200;

/** Every Unit in a building, with its current Owner (all pages). */
async function fetchBuildingUnits(buildingId: string): Promise<BuildingUnit[]> {
  const all: BuildingUnit[] = [];
  for (let page = 1; ; page++) {
    const params = new URLSearchParams({
      buildingId,
      page: String(page),
      limit: String(PAGE_LIMIT),
    });
    const res = await apiFetch<BuildingUnit[]>(
      `/api/v1/admin/unit-assignments?${params}`,
    );
    if (!res.success) throw new Error(formatApiError(res.error));
    all.push(...(res.data || []));
    const totalPages = res.pagination?.totalPages ?? 1;
    if (page >= totalPages) break;
  }
  // R9-1 rule 2: a unit with no Building (a Plot) is not offered for assignment.
  return sortByUnit(all.filter((u) => u.building), (u) => u.building?.name, (u) => u.unitNumber);
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ownerId: string;
  ownerName?: string;
};

/**
 * Owner profile → "Assign units": pick a building, tick many Units, assign
 * them all to this Owner in one call. Units owned by someone else start
 * unticked; ticking one asks to confirm the reassign.
 */
export function BulkAssignUnitsDialog({
  open,
  onOpenChange,
  ownerId,
  ownerName,
}: Props) {
  const queryClient = useQueryClient();
  const [buildingId, setBuildingId] = useState("");
  const [floor, setFloor] = useState("_all");
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState(todayLocal());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** Units owned by another Owner that the user confirmed to take over. */
  const [reassignIds, setReassignIds] = useState<Set<string>>(new Set());
  const [confirmUnit, setConfirmUnit] = useState<BuildingUnit | null>(null);
  const [serverConflicts, setServerConflicts] = useState<
    BulkAssignConflict[] | null
  >(null);

  useEffect(() => {
    if (!open) return;
    setBuildingId("");
    setFloor("_all");
    setSearch("");
    setStartDate(todayLocal());
    setSelected(new Set());
    setReassignIds(new Set());
    setConfirmUnit(null);
    setServerConflicts(null);
  }, [open]);

  const { data: buildings = [] } = useQuery({
    queryKey: ["buildings", "bulk-assign-units"],
    queryFn: async () => {
      const res = await apiFetch<BuildingOption[]>(
        "/api/v1/admin/buildings?limit=100",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    enabled: open,
    staleTime: 60_000,
  });

  const {
    data: units = [],
    isLoading: unitsLoading,
    error: unitsError,
  } = useQuery({
    queryKey: ["unit-assignments", "bulk-assign-building", buildingId],
    queryFn: () => fetchBuildingUnits(buildingId),
    enabled: open && !!buildingId,
    staleTime: 15_000,
  });

  const floors = useMemo(
    () =>
      Array.from(new Set(units.map((u) => u.floorNumber))).sort(
        (a, b) => a - b,
      ),
    [units],
  );

  const visibleUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return units.filter((u) => {
      if (floor !== "_all" && String(u.floorNumber) !== floor) return false;
      if (!q) return true;
      return (
        u.unitNumber.toLowerCase().includes(q) ||
        (u.unitType ?? "").toLowerCase().includes(q) ||
        (u.assignment?.owner.name ?? "").toLowerCase().includes(q)
      );
    });
  }, [units, floor, search]);

  /** Unassigned Units of the chosen building — ignores floor and search. */
  const unassignedInBuilding = useMemo(
    () => units.filter((u) => !u.assignment),
    [units],
  );

  const ownedByOther = (u: BuildingUnit) =>
    !!u.assignment && u.assignment.ownerId !== ownerId;
  const ownedByThis = (u: BuildingUnit) => u.assignment?.ownerId === ownerId;

  const setChecked = (u: BuildingUnit, checked: boolean) => {
    if (checked && ownedByOther(u) && !reassignIds.has(u.id)) {
      setConfirmUnit(u);
      return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(u.id);
      else next.delete(u.id);
      return next;
    });
  };

  const selectAllUnassigned = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const u of unassignedInBuilding) next.add(u.id);
      return next;
    });
  };

  const assignMutation = useMutation({
    mutationFn: (confirmReassign: boolean) =>
      bulkAssignUnitsToOwner(ownerId, {
        unitIds: Array.from(selected),
        startDate: dayToApiInstant(startDate),
        confirmReassign,
      }),
    onSuccess: (outcome) => {
      if (outcome.kind === "conflicts") {
        setServerConflicts(outcome.conflicts);
        return;
      }
      adminToast({
        title: "Units assigned",
        description: bulkAssignSummary(outcome.result),
      });
      invalidateAfterBulkAssign(queryClient, ownerId);
      setServerConflicts(null);
      onOpenChange(false);
    },
    onError: (e: Error) =>
      adminToast({
        title: "Could not assign units",
        description: e.message,
        variant: "destructive",
      }),
  });

  const selectedCount = selected.size;
  const confirmedReassign = Array.from(selected).some((id) =>
    reassignIds.has(id),
  );

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-teal-700" />
              Assign units{ownerName ? ` to ${ownerName}` : ""}
            </DialogTitle>
            <DialogDescription>
              Choose a building, tick the units, and assign them in one go.
              Occupancy follows each unit&apos;s active lease.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Building</Label>
              <SearchableSelect
                value={buildingId}
                onValueChange={(v) => {
                  setBuildingId(v);
                  setFloor("_all");
                }}
                placeholder="Select building…"
                searchPlaceholder="Search buildings…"
                emptyText="No buildings found."
                options={buildings.map((b) => ({ value: b.id, label: b.name }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Floor</Label>
              <SearchableSelect
                value={floor}
                onValueChange={setFloor}
                disabled={!buildingId}
                placeholder="All floors"
                searchPlaceholder="Search floors…"
                options={[
                  { value: "_all", label: "All floors" },
                  ...floors.map((f) => ({
                    value: String(f),
                    label: `Floor ${f}`,
                  })),
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Search</Label>
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Unit, type, owner…"
                disabled={!buildingId}
              />
            </div>
          </div>

          <div className="space-y-1.5 sm:max-w-xs">
            <Label>Ownership start date</Label>
            <DateInput
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              max={todayLocal()}
            />
            <p className="text-xs text-slate-500">
              The day the owner took the units. Not in the future. A handover
              of a unit later cannot be dated before it.
            </p>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
              <span className="text-xs text-slate-500">
                {selectedCount} selected
                {buildingId && ` · ${unassignedInBuilding.length} unassigned in this building`}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 border-slate-200 text-xs"
                  disabled={!buildingId || unassignedInBuilding.length === 0}
                  onClick={selectAllUnassigned}
                >
                  Select all unassigned in this building
                </Button>
                {selectedCount > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    onClick={() => setSelected(new Set())}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </div>

            <div className="max-h-[45vh] overflow-y-auto">
              {!buildingId ? (
                <p className="px-3 py-10 text-center text-sm text-slate-500">
                  Select a building to list its units.
                </p>
              ) : unitsLoading ? (
                <div className="flex items-center justify-center py-10 text-sm text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Loading units…
                </div>
              ) : unitsError ? (
                <p className="px-3 py-10 text-center text-sm text-red-600">
                  {(unitsError as Error).message}
                </p>
              ) : visibleUnits.length === 0 ? (
                <p className="px-3 py-10 text-center text-sm text-slate-500">
                  No units match.
                </p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-white text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr className="border-b border-slate-100">
                      <th className="w-8 px-3 py-2" />
                      <th className="px-3 py-2">Unit</th>
                      <th className="px-3 py-2">Unit type</th>
                      <th className="px-3 py-2">Current owner</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleUnits.map((u) => {
                      const mine = ownedByThis(u);
                      const other = ownedByOther(u);
                      const checked = mine || selected.has(u.id);
                      return (
                        <tr
                          key={u.id}
                          className={cn(
                            "border-b border-slate-50 last:border-0",
                            mine && "bg-slate-50/60 text-slate-400",
                          )}
                        >
                          <td className="px-3 py-2">
                            <Checkbox
                              checked={checked}
                              disabled={mine}
                              onCheckedChange={(v) => setChecked(u, !!v)}
                              aria-label={`Select unit ${u.unitNumber}`}
                            />
                          </td>
                          <td className="px-3 py-2">
                            <span className="font-medium text-slate-900">
                              {u.unitNumber}
                            </span>
                            <span className="ml-1.5 text-xs text-slate-400">
                              Floor {u.floorNumber}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {u.unitType || "—"}
                          </td>
                          <td className="px-3 py-2">
                            {mine ? (
                              <span className="text-xs">Already this owner&apos;s</span>
                            ) : other ? (
                              <span className="text-amber-700">
                                {u.assignment!.owner.name}
                              </span>
                            ) : (
                              <span className="text-slate-400">Unassigned</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-slate-900 text-white hover:bg-slate-800"
              disabled={selectedCount === 0 || !startDate || assignMutation.isPending}
              onClick={() => assignMutation.mutate(confirmedReassign)}
            >
              {assignMutation.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Assign {selectedCount || ""} unit{selectedCount === 1 ? "" : "s"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Ticking a Unit that another Owner holds. */}
      <AlertDialog
        open={!!confirmUnit}
        onOpenChange={(o) => {
          if (!o) setConfirmUnit(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reassign unit {confirmUnit?.unitNumber}?</AlertDialogTitle>
            <AlertDialogDescription>
              It is owned by {confirmUnit?.assignment?.owner.name}. Assigning it
              to {ownerName ?? "this owner"} ends their ownership.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep current owner</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!confirmUnit) return;
                const id = confirmUnit.id;
                setReassignIds((prev) => new Set(prev).add(id));
                setSelected((prev) => new Set(prev).add(id));
                setConfirmUnit(null);
              }}
            >
              Reassign
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <BulkAssignConflictsDialog
        conflicts={serverConflicts}
        ownerName={ownerName}
        pending={assignMutation.isPending}
        onCancel={() => setServerConflicts(null)}
        onConfirm={() => assignMutation.mutate(true)}
      />
    </>
  );
}

/** 409 from the bulk endpoint: list the Units and their current Owners. */
export function BulkAssignConflictsDialog({
  conflicts,
  ownerName,
  pending,
  onCancel,
  onConfirm,
}: {
  conflicts: BulkAssignConflict[] | null;
  ownerName?: string;
  pending?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog
      open={!!conflicts}
      onOpenChange={(o) => {
        if (!o) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            {conflicts?.length ?? 0} unit
            {conflicts?.length === 1 ? " has" : "s have"} another owner
          </AlertDialogTitle>
          <AlertDialogDescription>
            Nothing was assigned yet. Reassigning ends the current owner&apos;s
            ownership of these units and gives them to{" "}
            {ownerName ?? "the selected owner"}.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 text-sm">
          {conflicts?.map((c) => (
            <li
              key={c.unitId}
              className="flex items-center justify-between gap-3 px-3 py-2"
            >
              <span className="font-medium text-slate-900">
                {c.building ? `${c.building.name} — ` : ""}
                {c.unitNumber}
              </span>
              <span className="truncate text-slate-500">
                {c.currentOwner.name}
              </span>
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            className="bg-amber-600 text-white hover:bg-amber-700"
            disabled={pending}
            onClick={onConfirm}
          >
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Reassign and assign
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
