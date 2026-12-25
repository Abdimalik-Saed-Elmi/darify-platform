"use client";

import { sortByUnit } from "@/lib/unit-order";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import { apiFetch } from "@/lib/api-client";
import { usePortal } from "@/lib/portal";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateMaintenanceRelatedCaches } from "@/lib/admin-query-invalidation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ArrowLeft } from "lucide-react";
import type {
  MaintenancePriority,
  MaintenanceRow,
  MaintenanceStatus,
  MaintenanceUserRef,
} from "../../_components/types";
import {
  PRIORITIES,
  PRIORITY_LABELS,
  STATUSES,
  STATUS_LABELS,
} from "../../_components/types";
import type { UnitRow } from "../../../units/_components/types";

function toDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function EditMaintenancePage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = params?.id as string;

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<MaintenanceStatus>("OPEN");
  const [priority, setPriority] = useState<MaintenancePriority>("MEDIUM");
  const [unitId, setUnitId] = useState("_none");
  const [assigneeId, setAssigneeId] = useState("_unassigned");
  const [scheduledAt, setScheduledAt] = useState("");
  const [completedAt, setCompletedAt] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deleteOpen, setDeleteOpen] = useState(false);

  const { data: reqRow, isLoading, error } = useQuery({
    queryKey: ["maintenance-request", id],
    queryFn: async () => {
      const res = await apiFetch<MaintenanceRow>(
        `/api/v1/admin/maintenance-requests/${id}`
      );
      if (!res.success) {
        throw new Error(
          formatApiError(res.error) || "Failed to load request"
        );
      }
      if (!res.data) throw new Error("Not found");
      return res.data;
    },
    enabled: !!id,
  });

  const buildingId = reqRow?.building.id ?? "";
  const isManager = usePortal().kind === "manager";

  const { data: units } = useQuery({
    queryKey: ["units", "maintenance-edit", buildingId],
    queryFn: async () => {
      const p = new URLSearchParams();
      p.set("page", "1");
      p.set("limit", "100");
      p.set("buildingId", buildingId);
      const res = await apiFetch<UnitRow[]>(
        `/api/v1/admin/units?${p.toString()}`
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load units");
      }
      return sortByUnit(res.data || [], (u) => u.building?.name, (u) => u.unitNumber);
    },
    enabled: !!buildingId,
  });

  const { data: branchUsers } = useQuery({
    queryKey: ["branch-users", buildingId, isManager],
    queryFn: async () => {
      if (isManager) {
        // A manager has no /branches address: the same people are the staff of the Building he already reads.
        const res = await apiFetch<{ staffAssignments: Array<{ user: MaintenanceUserRef }> }>(
          `/api/v1/admin/buildings/${buildingId}`,
        );
        if (!res.success) {
          throw new Error(formatApiError(res.error) || "Failed to load staff");
        }
        const staff = (res.data?.staffAssignments ?? []).map((a) => a.user);
        return [...new Map(staff.map((u) => [u.id, u])).values()];
      }
      const res = await apiFetch<{
        branch: { id: string; name: string };
        users: MaintenanceUserRef[];
      }>(`/api/v1/admin/branches/${buildingId}/users`);
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load staff");
      }
      return res.data?.users ?? [];
    },
    enabled: !!buildingId,
  });

  useEffect(() => {
    if (!reqRow) return;
    setTitle(reqRow.title);
    setDescription(reqRow.description ?? "");
    setStatus(reqRow.status);
    setPriority(reqRow.priority);
    setUnitId(reqRow.unitId ?? "_none");
    setAssigneeId(reqRow.assignedToId ?? "_unassigned");
    setScheduledAt(
      reqRow.scheduledAt ? toDatetimeLocal(reqRow.scheduledAt) : ""
    );
    setCompletedAt(
      reqRow.completedAt ? toDatetimeLocal(reqRow.completedAt) : ""
    );
  }, [reqRow]);

  const updateMutation = useMutation({
    mutationFn: async () => {
      const next: Record<string, string> = {};
      if (!title.trim()) next.title = "Title is required";
      setErrors(next);
      if (Object.keys(next).length) throw new Error("Validation failed");

      const body: Record<string, unknown> = {
        title: title.trim(),
        description: description.trim() === "" ? null : description.trim(),
        status,
        priority,
        unitId: unitId === "_none" ? null : unitId,
        assignedToId:
          assigneeId === "_unassigned" ? null : assigneeId,
        scheduledAt: scheduledAt.trim()
          ? new Date(scheduledAt).toISOString()
          : null,
        completedAt: completedAt.trim()
          ? new Date(completedAt).toISOString()
          : null,
      };

      const res = await apiFetch(`/api/v1/admin/maintenance-requests/${id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      if (!res.success) {
        throw new Error(
          formatApiError(res.error) || "Failed to update request"
        );
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Saved" });
      await invalidateMaintenanceRelatedCaches(queryClient);
    },
    onError: (e: Error) => {
      if (e.message === "Validation failed") return;
      adminToast({
        title: "Error",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/maintenance-requests/${id}`, {
        method: "DELETE",
      });
      if (!res.success) {
        throw new Error(
          formatApiError(res.error) || "Failed to delete request"
        );
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Deleted" });
      await invalidateMaintenanceRelatedCaches(queryClient);
      router.push("/dashboard/admin/maintenance");
    },
    onError: (e: Error) => {
      adminToast({
        title: "Error",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  if (!id) {
    return (
      <div className="p-8 text-center text-slate-600">Invalid id.</div>
    );
  }

  if (error) {
    return (
      <main className="min-h-screen p-8">
        <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-white p-8">
          <p className="font-semibold text-rose-800">Could not load request</p>
          <p className="mt-2 text-sm text-slate-600">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
          <Button asChild className="mt-6">
            <Link href="/dashboard/admin/maintenance">Back</Link>
          </Button>
        </div>
      </main>
    );
  }

  if (isLoading || !reqRow) {
    return (
      <main className="min-h-screen p-8">
        <div className="mx-auto max-w-2xl animate-pulse space-y-4">
          <div className="h-10 w-48 rounded bg-slate-200" />
          <div className="h-96 rounded-2xl bg-slate-200" />
        </div>
      </main>
    );
  }

  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{
        background:
          "radial-gradient(circle at 15% 10%, #dbeafe 0%, #f8fafc 28%, #fefce8 100%)",
      }}
    >
      <div className="mx-auto max-w-2xl space-y-6">
        <Button variant="ghost" size="sm" asChild className="gap-2">
          <Link href="/dashboard/admin/maintenance">
            <ArrowLeft className="h-4 w-4" />
            Back
          </Link>
        </Button>

        <Card className="border-slate-200 shadow-lg">
          <CardHeader>
            <CardTitle className="text-2xl">Edit request</CardTitle>
            <CardDescription>
              {reqRow.building.name}
              {reqRow.reportedBy ? (
                <>
                  {" "}
                  · Reported by {reqRow.reportedBy.name}
                </>
              ) : null}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="title">Title</Label>
              <Input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="rounded-xl"
              />
              {errors.title && (
                <p className="text-xs text-red-600">{errors.title}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="min-h-[100px] rounded-xl"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Status</Label>
                <Select
                  value={status}
                  onValueChange={(v) =>
                    setStatus(v as MaintenanceStatus)
                  }
                >
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {STATUS_LABELS[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Priority</Label>
                <Select
                  value={priority}
                  onValueChange={(v) =>
                    setPriority(v as MaintenancePriority)
                  }
                >
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {PRIORITY_LABELS[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Unit</Label>
              <SearchableSelect
                value={unitId}
                onValueChange={setUnitId}
                placeholder="Whole building"
                searchPlaceholder="Search units…"
                emptyText="No units found."
                className="rounded-xl"
                options={[
                  { value: "_none", label: "Whole building" },
                  ...(units || []).map((u) => ({
                    value: u.id,
                    label: u.unitNumber,
                  })),
                ]}
              />
            </div>
            <div className="space-y-2">
              <Label>Assigned to</Label>
              <SearchableSelect
                value={assigneeId}
                onValueChange={setAssigneeId}
                placeholder="Unassigned"
                searchPlaceholder="Search staff…"
                emptyText="No staff found."
                className="rounded-xl"
                options={[
                  { value: "_unassigned", label: "Unassigned" },
                  ...(branchUsers || []).map((u) => ({
                    value: u.id,
                    label: u.name,
                  })),
                ]}
              />
              <p className="text-xs text-slate-500">
                Staff list is scoped to this building (branch users).
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="scheduledAt">Scheduled</Label>
                <Input
                  id="scheduledAt"
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="completedAt">Completed</Label>
                <Input
                  id="completedAt"
                  type="datetime-local"
                  value={completedAt}
                  onChange={(e) => setCompletedAt(e.target.value)}
                  className="rounded-xl"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <Button
                type="button"
                disabled={updateMutation.isPending}
                onClick={() => updateMutation.mutate()}
                className="rounded-full"
              >
                {updateMutation.isPending ? "Saving..." : "Save changes"}
              </Button>
              <Button
                type="button"
                variant="destructive"
                className="rounded-full"
                onClick={() => setDeleteOpen(true)}
              >
                Delete request
              </Button>
            </div>
          </CardContent>
        </Card>

        <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this request?</AlertDialogTitle>
              <AlertDialogDescription>
                This removes the maintenance record for{" "}
                <strong>{reqRow.title}</strong>.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="flex gap-3">
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-red-600 hover:bg-red-700"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate()}
              >
                {deleteMutation.isPending ? "Deleting..." : "Delete"}
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </main>
  );
}
