"use client";

import { sortByUnit } from "@/lib/unit-order";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import { usePortal } from "@/lib/portal";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateOwnerRelatedCaches } from "@/lib/admin-query-invalidation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Dialog,
  DialogContent,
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
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  ArrowLeft,
  Building2,
  Layers,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import {
  OccupancyTypeSelect,
  inferOccupancyType,
  type OccupancyType,
} from "../../_components/occupancy";
import type {
  BuildingOption,
  OwnerDetail,
  OwnerDetailOwnership,
} from "../../_components/types";
import type { UnitRow } from "../../../units/_components/types";

function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(v: string): string {
  const d = new Date(v);
  return d.toISOString();
}

export default function EditOwnerPage() {
  const params = useParams();
  const queryClient = useQueryClient();
  const id = params?.id as string;

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [isActive, setIsActive] = useState(true);
  // An Owner's login (its status included) is changed by an administrator; a manager edits the name and phone.
  const canChangeLogin = usePortal().kind === "admin";
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>(
    {}
  );

  const [addOpen, setAddOpen] = useState(false);
  /** Building filter when adding a new ownership (not stored on the user). */
  const [assignmentBuildingId, setAssignmentBuildingId] = useState("");
  const [addUnitId, setAddUnitId] = useState("");
  const [addStart, setAddStart] = useState(() =>
    toDatetimeLocalValue(new Date().toISOString())
  );
  const [addEnd, setAddEnd] = useState("");
  const [addOwnershipActive, setAddOwnershipActive] = useState(true);
  const [addOccupancyType, setAddOccupancyType] =
    useState<OccupancyType>("VACANT");

  const [editRow, setEditRow] = useState<OwnerDetailOwnership | null>(null);
  const [editStart, setEditStart] = useState("");
  const [editEnd, setEditEnd] = useState("");
  const [editOwnActive, setEditOwnActive] = useState(true);
  const [editOccupancyType, setEditOccupancyType] =
    useState<OccupancyType>("VACANT");

  const [deleteRow, setDeleteRow] = useState<OwnerDetailOwnership | null>(null);

  const { data: buildings } = useQuery({
    queryKey: ["buildings", "options"],
    queryFn: async () => {
      const response = await apiFetch<BuildingOption[]>(
        "/api/v1/admin/buildings"
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to load buildings"
        );
      }
      return response.data || [];
    },
    staleTime: 60 * 1000,
  });

  const {
    data: owner,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["owner", id],
    queryFn: async () => {
      const response = await apiFetch<OwnerDetail>(
        `/api/v1/admin/owners/${id}`
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to fetch owner"
        );
      }
      if (!response.data) throw new Error("Owner not found");
      return response.data;
    },
    enabled: !!id,
  });

  const { data: unitsForAdd } = useQuery({
    queryKey: ["units", "owner-add", assignmentBuildingId],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", "1");
      params.set("limit", "100");
      params.set("buildingId", assignmentBuildingId);
      const response = await apiFetch<UnitRow[]>(
        `/api/v1/admin/units?${params.toString()}`
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to load units"
        );
      }
      return sortByUnit(response.data || [], (u) => u.building?.name, (u) => u.unitNumber);
    },
    enabled: addOpen && !!assignmentBuildingId,
  });

  useEffect(() => {
    if (!owner) return;
    setName(owner.name);
    setPhone(owner.phone ?? "");
    setIsActive(owner.isActive);
  }, [owner]);

  useEffect(() => {
    if (!addOpen || !owner) return;
    setAddUnitId("");
    setAddStart(toDatetimeLocalValue(new Date().toISOString()));
    setAddEnd("");
    setAddOwnershipActive(true);
    const firstBid = owner.ownerships?.[0]?.unit?.buildingId ?? "";
    setAssignmentBuildingId(firstBid);
  }, [addOpen, owner]);

  useEffect(() => {
    if (!editRow) return;
    setEditStart(toDatetimeLocalValue(editRow.startDate));
    setEditEnd(
      editRow.endDate ? toDatetimeLocalValue(editRow.endDate) : "",
    );
    setEditOwnActive(editRow.isActive);
    setEditOccupancyType(
      inferOccupancyType({
        unitStatus: (editRow.unit as { status?: string }).status,
        requested: editRow.occupancyType ?? "VACANT",
      }),
    );
  }, [editRow]);

  useEffect(() => {
    if (!addUnitId || !unitsForAdd) return;
    const unit = unitsForAdd.find((u) => u.id === addUnitId);
    if (!unit) return;
    setAddOccupancyType(inferOccupancyType({ unitStatus: unit.status }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when unit changes
  }, [addUnitId, unitsForAdd]);

  const updateProfileMutation = useMutation({
    mutationFn: async () => {
      const next: Record<string, string> = {};
      if (!name.trim()) next.name = "Name is required";
      setProfileErrors(next);
      if (Object.keys(next).length) throw new Error("Validation failed");

      const body: Record<string, unknown> = {
        name: name.trim(),
        ...(canChangeLogin ? { isActive } : {}),
      };
      const phoneTrim = phone.trim();
      body.phone = phoneTrim === "" ? null : phoneTrim;

      const response = await apiFetch(`/api/v1/admin/owners/${id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to update owner"
        );
      }
      return response;
    },
    onSuccess: async () => {
      adminToast({ title: "Saved", description: "Owner profile updated." });
      await invalidateOwnerRelatedCaches(queryClient);
    },
    onError: (err: Error) => {
      if (err.message === "Validation failed") return;
      adminToast({
        title: "Error",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const addOwnershipMutation = useMutation({
    mutationFn: async () => {
      if (!addUnitId) throw new Error("Select a unit");
      const startIso = fromDatetimeLocalValue(addStart);
      const body: Record<string, unknown> = {
        ownerId: id,
        startDate: startIso,
        isActive: addOwnershipActive,
        occupancyType: addOccupancyType,
      };
      if (addEnd.trim()) {
        body.endDate = fromDatetimeLocalValue(addEnd);
      }
      const response = await apiFetch(
        `/api/v1/admin/units/${addUnitId}/ownerships`,
        { method: "POST", body: JSON.stringify(body) }
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to add ownership"
        );
      }
      return response;
    },
    onSuccess: async () => {
      adminToast({ title: "Assignment added" });
      await invalidateOwnerRelatedCaches(queryClient);
      setAddOpen(false);
    },
    onError: (err: Error) => {
      adminToast({
        title: "Error",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const updateOwnershipMutation = useMutation({
    mutationFn: async () => {
      if (!editRow) return;
      const body: Record<string, unknown> = {};
      if (editStart)
        body.startDate = fromDatetimeLocalValue(editStart);
      if (editEnd.trim()) body.endDate = fromDatetimeLocalValue(editEnd);
      else body.endDate = null;
      body.isActive = editOwnActive;
      body.occupancyType = editOccupancyType;

      const response = await apiFetch(
        `/api/v1/admin/ownerships/${editRow.id}`,
        { method: "PUT", body: JSON.stringify(body) }
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to update ownership"
        );
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Ownership updated" });
      await invalidateOwnerRelatedCaches(queryClient);
      setEditRow(null);
    },
    onError: (err: Error) => {
      adminToast({
        title: "Error",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const deleteOwnershipMutation = useMutation({
    mutationFn: async (ownershipId: string) => {
      const response = await apiFetch(
        `/api/v1/admin/ownerships/${ownershipId}`,
        { method: "DELETE" }
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to remove assignment"
        );
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Assignment removed" });
      await invalidateOwnerRelatedCaches(queryClient);
      setDeleteRow(null);
    },
    onError: (err: Error) => {
      adminToast({
        title: "Error",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  if (!id) {
    return (
      <div className="p-8 text-center text-slate-600">Invalid owner id.</div>
    );
  }

  if (error) {
    return (
      <main className="min-h-screen p-8">
        <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-white p-8 text-rose-700">
          <p className="font-semibold">Could not load owner</p>
          <p className="mt-2 text-sm text-slate-600">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
          <Button asChild className="mt-6">
            <Link href="/dashboard/admin/owners">Back to list</Link>
          </Button>
        </div>
      </main>
    );
  }

  if (isLoading || !owner) {
    return (
      <main className="min-h-screen p-8">
        <div className="mx-auto max-w-3xl animate-pulse space-y-4">
          <div className="h-10 w-48 rounded bg-slate-200" />
          <div className="h-64 rounded-2xl bg-slate-200" />
        </div>
      </main>
    );
  }

  const ownerships = owner.ownerships ?? [];

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" asChild className="gap-2">
            <Link href="/dashboard/admin/owners">
              <ArrowLeft className="h-4 w-4" />
              Back to owners
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild className="gap-2">
            <Link href={`/dashboard/admin/owners/${id}`}>
              Profile & ledger
            </Link>
          </Button>
        </div>

        <Card className="border-slate-200 shadow-lg">
          <CardHeader>
            <CardTitle className="text-2xl">Edit owner</CardTitle>
            <CardDescription>
              {owner.email} · Building context comes from unit ownership records.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="name">Name</Label>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="rounded-xl"
                />
                {profileErrors.name && (
                  <p className="text-xs text-red-600">{profileErrors.name}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="phone">Phone</Label>
                <Input
                  id="phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="rounded-xl"
                />
              </div>
              {canChangeLogin ? (
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-4 sm:col-span-2">
                  <div>
                    <p className="font-medium text-slate-900">Active account</p>
                    <p className="text-xs text-slate-500">
                      Inactive owners cannot sign in.
                    </p>
                  </div>
                  <Switch checked={isActive} onCheckedChange={setIsActive} />
                </div>
              ) : null}
            </div>
            <Button
              type="button"
              disabled={updateProfileMutation.isPending}
              onClick={() => updateProfileMutation.mutate()}
              className="rounded-full"
            >
              {updateProfileMutation.isPending ? "Saving..." : "Save profile"}
            </Button>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-lg">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
            <div>
              <CardTitle className="text-xl">Unit assignments</CardTitle>
              <CardDescription className="mt-1 max-w-xl">
                Ownership links this owner to units. To move an owner to another
                unit, add an assignment here (and adjust or remove older rows as
                needed). Dates use your local timezone for editing.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2 rounded-full"
              onClick={() => setAddOpen(true)}
            >
              <Plus className="h-4 w-4" />
              Add assignment
            </Button>
          </CardHeader>
          <CardContent>
            {ownerships.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-600">
                No unit assignments yet. Add one or create another owner with a
                unit from the list page.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left">
                      <th className="p-3 font-semibold text-slate-700">
                        Unit
                      </th>
                      <th className="p-3 font-semibold text-slate-700">
                        Building
                      </th>
                      <th className="p-3 font-semibold text-slate-700">
                        Period
                      </th>
                      <th className="p-3 font-semibold text-slate-700">
                        Status
                      </th>
                      <th className="w-28 p-3 text-right font-semibold text-slate-700">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ownerships.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-slate-100 last:border-0"
                      >
                        <td className="p-3">
                          <span className="flex items-center gap-2 font-medium text-slate-900">
                            <Layers className="h-4 w-4 text-slate-400" />
                            {row.unit.unitNumber}
                          </span>
                        </td>
                        <td className="p-3">
                          <span className="flex items-center gap-2 text-slate-700">
                            <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
                            {row.unit.building?.name}
                          </span>
                        </td>
                        <td className="p-3 text-slate-600">
                          <div>
                            {new Date(row.startDate).toLocaleString()}
                          </div>
                          {row.endDate && (
                            <div className="text-xs text-slate-500">
                              → {new Date(row.endDate).toLocaleString()}
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${row.isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-700"
                              }`}
                          >
                            {row.isActive ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => setEditRow(row)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-red-600 hover:text-red-700"
                            onClick={() => setDeleteRow(row)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogContent className="max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle>Add unit assignment</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label>Building</Label>
                <SearchableSelect
                  value={assignmentBuildingId}
                  onValueChange={setAssignmentBuildingId}
                  placeholder="Select building"
                  searchPlaceholder="Search buildings…"
                  emptyText="No buildings found."
                  className="rounded-xl"
                  options={(buildings || []).map((b) => ({
                    value: b.id,
                    label: b.name,
                  }))}
                />
                <p className="text-xs text-slate-500">
                  Pick the building whose units you want to assign.
                </p>
              </div>
              {!assignmentBuildingId ? (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Select a building to load units for this assignment.
                </p>
              ) : null}
              <div className="space-y-2">
                <Label>Unit</Label>
                <SearchableSelect
                  value={addUnitId}
                  onValueChange={setAddUnitId}
                  placeholder="Select unit"
                  searchPlaceholder="Search units…"
                  emptyText="No units found."
                  className="rounded-xl"
                  // R9-1 rule 2: a unit with no Building (a Plot) is not offered for assignment.
                  options={(unitsForAdd || [])
                    .filter((u) => u.building)
                    .map((u) => ({
                      value: u.id,
                      label: `${u.unitNumber} · ${u.building.name}`,
                    }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Start</Label>
                <Input
                  type="datetime-local"
                  value={addStart}
                  onChange={(e) => setAddStart(e.target.value)}
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-2">
                <Label>End (optional)</Label>
                <Input
                  type="datetime-local"
                  value={addEnd}
                  onChange={(e) => setAddEnd(e.target.value)}
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-2">
                <Label>Occupancy</Label>
                <OccupancyTypeSelect
                  value={addOccupancyType}
                  onValueChange={setAddOccupancyType}
                  unitStatus={
                    unitsForAdd?.find((u) => u.id === addUnitId)?.status
                  }
                />
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
                <span className="text-sm text-slate-700">Active record</span>
                <Switch
                  checked={addOwnershipActive}
                  onCheckedChange={setAddOwnershipActive}
                />
              </div>
            </div>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={addOwnershipMutation.isPending}
                onClick={() => addOwnershipMutation.mutate()}
              >
                {addOwnershipMutation.isPending ? "Adding..." : "Add"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={!!editRow} onOpenChange={(o) => !o && setEditRow(null)}>
          <DialogContent className="max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle>Edit assignment</DialogTitle>
            </DialogHeader>
            {editRow && (
              <div className="space-y-4 py-2">
                <p className="text-sm text-slate-600">
                  {editRow.unit.unitNumber}
                  {editRow.unit.building ? ` · ${editRow.unit.building.name}` : ""}
                </p>
                <div className="space-y-2">
                  <Label>Start</Label>
                  <Input
                    type="datetime-local"
                    value={editStart}
                    onChange={(e) => setEditStart(e.target.value)}
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-2">
                  <Label>End (optional)</Label>
                  <Input
                    type="datetime-local"
                    value={editEnd}
                    onChange={(e) => setEditEnd(e.target.value)}
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Occupancy</Label>
                  <OccupancyTypeSelect
                    value={editOccupancyType}
                    onValueChange={setEditOccupancyType}
                    unitStatus={editRow.unit.status}
                  />
                </div>
                <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
                  <span className="text-sm text-slate-700">Active</span>
                  <Switch
                    checked={editOwnActive}
                    onCheckedChange={setEditOwnActive}
                  />
                </div>
              </div>
            )}
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditRow(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={updateOwnershipMutation.isPending}
                onClick={() => updateOwnershipMutation.mutate()}
              >
                {updateOwnershipMutation.isPending ? "Saving..." : "Save"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog
          open={!!deleteRow}
          onOpenChange={(o) => !o && setDeleteRow(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove assignment?</AlertDialogTitle>
              <AlertDialogDescription>
                This removes the ownership record for unit{" "}
                <strong>{deleteRow?.unit.unitNumber}</strong>. It does not
                delete the owner account.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="flex gap-3">
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-red-600 hover:bg-red-700"
                onClick={() =>
                  deleteRow && deleteOwnershipMutation.mutate(deleteRow.id)
                }
                disabled={deleteOwnershipMutation.isPending}
              >
                {deleteOwnershipMutation.isPending ? "Removing..." : "Remove"}
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </main>
  );
}
