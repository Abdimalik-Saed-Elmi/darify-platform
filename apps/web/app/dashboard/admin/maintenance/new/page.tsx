"use client";

import { sortByUnit } from "@/lib/unit-order";
import { useEffect, useState } from "react";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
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
import { ArrowLeft, ClipboardPlus } from "lucide-react";
import Link from "@/lib/portal-link";
import type { BuildingOption, MaintenancePriority, MaintenanceRow } from "../_components/types";
import { PRIORITIES, PRIORITY_LABELS } from "../_components/types";
import type { UnitRow } from "../../units/_components/types";

type FormState = {
  buildingId: string;
  unitId: string;
  title: string;
  description: string;
  priority: MaintenancePriority;
  scheduledAt: string;
};

const initial: FormState = {
  buildingId: "",
  unitId: "_none",
  title: "",
  description: "",
  priority: "MEDIUM",
  scheduledAt: "",
};

export default function NewMaintenancePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const { data: buildings } = useQuery({
    queryKey: ["buildings", "options"],
    queryFn: async () => {
      const res = await apiFetch<BuildingOption[]>(
        "/api/v1/admin/buildings"
      );
      if (!res.success) {
        throw new Error(
          formatApiError(res.error) || "Failed to load buildings"
        );
      }
      return res.data || [];
    },
    staleTime: 60 * 1000,
  });

  const { data: units } = useQuery({
    queryKey: ["units", "maintenance-new", form.buildingId],
    queryFn: async () => {
      const p = new URLSearchParams();
      p.set("page", "1");
      p.set("limit", "100");
      p.set("buildingId", form.buildingId);
      const res = await apiFetch<UnitRow[]>(
        `/api/v1/admin/units?${p.toString()}`
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load units");
      }
      return sortByUnit(res.data || [], (u) => u.building?.name, (u) => u.unitNumber);
    },
    enabled: !!form.buildingId,
  });

  useEffect(() => {
    setForm((f) => ({ ...f, unitId: "_none" }));
  }, [form.buildingId]);

  const createMutation = useMutation({
    mutationFn: async () => {
      const next: Record<string, string> = {};
      if (!form.buildingId) next.buildingId = "Select a building";
      if (!form.title.trim()) next.title = "Title is required";
      setErrors(next);
      if (Object.keys(next).length) throw new Error("Validation failed");

      const body: Record<string, unknown> = {
        buildingId: form.buildingId,
        title: form.title.trim(),
        priority: form.priority,
      };
      const desc = form.description.trim();
      if (desc) body.description = desc;
      if (form.unitId && form.unitId !== "_none") body.unitId = form.unitId;
      if (form.scheduledAt.trim()) {
        body.scheduledAt = new Date(form.scheduledAt).toISOString();
      }

      const res = await apiFetch<MaintenanceRow>(
        "/api/v1/admin/maintenance-requests",
        { method: "POST", body: JSON.stringify(body) }
      );
      if (!res.success) {
        throw new Error(
          formatApiError(res.error) || "Failed to create request"
        );
      }
      return res;
    },
    onSuccess: async () => {
      adminToast({
        title: "Request created",
        description: "The maintenance request has been logged.",
      });
      await invalidateMaintenanceRelatedCaches(queryClient);
      router.push("/dashboard/admin/maintenance");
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
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-blue-100 p-3">
                <ClipboardPlus className="h-6 w-6 text-blue-700" />
              </div>
              <div>
                <CardTitle className="text-2xl">New maintenance request</CardTitle>
                <CardDescription>
                  Report an issue for a building; optionally narrow it to a
                  unit.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4">
              <div className="space-y-2">
                <Label>Building</Label>
                <SearchableSelect
                  value={form.buildingId}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, buildingId: v }))
                  }
                  placeholder="Select building"
                  searchPlaceholder="Search buildings…"
                  emptyText="No buildings found."
                  className="rounded-xl"
                  options={(buildings || []).map((b) => ({
                    value: b.id,
                    label: b.name,
                  }))}
                />
                {errors.buildingId && (
                  <p className="text-xs text-red-600">{errors.buildingId}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label>Unit (optional)</Label>
                <SearchableSelect
                  value={form.unitId}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, unitId: v }))
                  }
                  disabled={!form.buildingId}
                  placeholder={
                    form.buildingId
                      ? "Whole building"
                      : "Select building first"
                  }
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
                <Label htmlFor="title">Title</Label>
                <Input
                  id="title"
                  value={form.title}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, title: e.target.value }))
                  }
                  placeholder="Short summary of the issue"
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
                  value={form.description}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, description: e.target.value }))
                  }
                  className="min-h-[100px] rounded-xl"
                  placeholder="Details, location, access notes..."
                />
              </div>
              <div className="space-y-2">
                <Label>Priority</Label>
                <Select
                  value={form.priority}
                  onValueChange={(v) =>
                    setForm((f) => ({
                      ...f,
                      priority: v as MaintenancePriority,
                    }))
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
              <div className="space-y-2">
                <Label htmlFor="scheduledAt">Scheduled time (optional)</Label>
                <Input
                  id="scheduledAt"
                  type="datetime-local"
                  value={form.scheduledAt}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, scheduledAt: e.target.value }))
                  }
                  className="rounded-xl"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                disabled={createMutation.isPending}
                onClick={() => createMutation.mutate()}
                className="rounded-full px-8"
              >
                {createMutation.isPending ? "Submitting..." : "Submit request"}
              </Button>
              <Button variant="outline" asChild>
                <Link href="/dashboard/admin/maintenance">Cancel</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
