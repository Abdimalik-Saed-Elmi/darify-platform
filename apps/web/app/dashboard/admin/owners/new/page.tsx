"use client";

import { sortByUnit } from "@/lib/unit-order";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateOwnerRelatedCaches } from "@/lib/admin-query-invalidation";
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
import { SearchableSelect } from "@/components/ui/searchable-select";
import { DateInput } from "@/components/ui/date-input";
import { todayLocal, dayToApiInstant } from "@/lib/local-day";
import { ArrowLeft, UserPlus } from "lucide-react";
import Link from "@/lib/portal-link";
import type { BuildingOption } from "../_components/types";
import type { UnitRow } from "../../units/_components/types";
import { PASSWORD_MIN, PASSWORD_TOO_SHORT } from "@/lib/password-rules";

type FormState = {
  name: string;
  email: string;
  password: string;
  phone: string;
  /** Only used to filter units when assigning a unit at creation time */
  assignmentBuildingId: string;
  unitId: string;
  /** The day the ownership starts ("YYYY-MM-DD"), used only when a unit is assigned now */
  startDate: string;
};

const initialForm: FormState = {
  name: "",
  email: "",
  password: "",
  phone: "",
  assignmentBuildingId: "",
  unitId: "_none",
  startDate: todayLocal(),
};

export default function NewOwnerPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>(initialForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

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

  const unitsQueryKey = useMemo(
    () => ["units", "owner-form", form.assignmentBuildingId] as const,
    [form.assignmentBuildingId]
  );

  const { data: unitsData } = useQuery({
    queryKey: unitsQueryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", "1");
      params.set("limit", "100");
      params.set("buildingId", form.assignmentBuildingId);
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
    enabled: !!form.assignmentBuildingId,
    staleTime: 30 * 1000,
  });

  useEffect(() => {
    setForm((f) => ({ ...f, unitId: "_none" }));
  }, [form.assignmentBuildingId]);

  const createMutation = useMutation({
    mutationFn: async () => {
      const next: Record<string, string> = {};
      if (!form.name.trim()) next.name = "Name is required";
      if (!form.email.trim()) next.email = "Email is required";
      if (!form.password || form.password.length < PASSWORD_MIN) {
        next.password = PASSWORD_TOO_SHORT;
      }
      if (
        form.unitId &&
        form.unitId !== "_none" &&
        !form.assignmentBuildingId
      ) {
        next.assignmentBuildingId = "Select a building to pick a unit";
      }
      if (form.unitId && form.unitId !== "_none" && !form.startDate) {
        next.startDate = "Start date is required";
      }
      setErrors(next);
      if (Object.keys(next).length) throw new Error("Validation failed");

      const phoneClean = form.phone.trim();

      if (form.unitId && form.unitId !== "_none") {
        const body = {
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          ...(phoneClean ? { phone: phoneClean } : {}),
          startDate: dayToApiInstant(form.startDate),
          isActive: true,
        };
        const response = await apiFetch(
          `/api/v1/admin/units/${form.unitId}/owners/bootstrap`,
          { method: "POST", body: JSON.stringify(body) }
        );
        if (!response.success) {
          throw new Error(
            formatApiError(response.error) || "Failed to create owner"
          );
        }
        return response;
      }

      const body = {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        ...(phoneClean ? { phone: phoneClean } : {}),
      };
      const response = await apiFetch("/api/v1/admin/owners", {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to create owner"
        );
      }
      return response;
    },
    onSuccess: async () => {
      adminToast({
        title: "Owner created",
        description:
          form.unitId !== "_none"
            ? "Owner account and first unit assignment are ready."
            : "Owner account created. You can add unit assignments when editing.",
      });
      await invalidateOwnerRelatedCaches(queryClient);
      router.push("/dashboard/admin/owners");
    },
    onError: (error: Error) => {
      if (error.message === "Validation failed") return;
      adminToast({
        title: "Error",
        description: error.message || "Could not create owner",
        variant: "destructive",
      });
    },
  });

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <Button variant="ghost" size="sm" asChild className="gap-2">
          <Link href="/dashboard/admin/owners">
            <ArrowLeft className="h-4 w-4" />
            Back to owners
          </Link>
        </Button>

        <Card className="border-slate-200 shadow-lg">
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-blue-100 p-3">
                <UserPlus className="h-6 w-6 text-blue-700" />
              </div>
              <div>
                <CardTitle className="text-2xl">New property owner</CardTitle>
                <CardDescription>
                  Create an account with role PROPERTY_OWNER. Optionally link a
                  unit immediately (same as bootstrap on the server).
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="name">Full name</Label>
                <Input
                  id="name"
                  value={form.name}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, name: e.target.value }))
                  }
                  placeholder="Legal name"
                  className="rounded-xl"
                />
                {errors.name && (
                  <p className="text-xs text-red-600">{errors.name}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, email: e.target.value }))
                  }
                  placeholder="owner@example.com"
                  className="rounded-xl"
                />
                {errors.email && (
                  <p className="text-xs text-red-600">{errors.email}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, password: e.target.value }))
                  }
                  placeholder={`Min. ${PASSWORD_MIN} characters`}
                  className="rounded-xl"
                />
                {errors.password && (
                  <p className="text-xs text-red-600">{errors.password}</p>
                )}
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="phone">Phone (optional)</Label>
                <Input
                  id="phone"
                  type="tel"
                  value={form.phone}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, phone: e.target.value }))
                  }
                  placeholder="+252 ..."
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Building (only if assigning a unit now)</Label>
                <SearchableSelect
                  value={form.assignmentBuildingId}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, assignmentBuildingId: v }))
                  }
                  placeholder="Optional — select to filter units"
                  searchPlaceholder="Search buildings…"
                  emptyText="No buildings found."
                  className="rounded-xl"
                  options={(buildings || []).map((b) => ({
                    value: b.id,
                    label: b.name,
                  }))}
                />
                {errors.assignmentBuildingId && (
                  <p className="text-xs text-red-600">
                    {errors.assignmentBuildingId}
                  </p>
                )}
                <p className="text-xs text-slate-500">
                  Owners are not tied to a profile building; location comes from
                  unit ownership. Use this dropdown only to narrow the unit list.
                </p>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Assign unit now (optional)</Label>
                <SearchableSelect
                  value={form.unitId}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, unitId: v }))
                  }
                  disabled={!form.assignmentBuildingId}
                  placeholder={
                    form.assignmentBuildingId
                      ? "No unit yet — add later on edit"
                      : "Select a building above to choose a unit"
                  }
                  searchPlaceholder="Search units…"
                  emptyText="No units found."
                  className="rounded-xl"
                  options={[
                    { value: "_none", label: "Skip — create owner only" },
                    // R9-1 rule 2: a unit with no Building (a Plot) is not offered for assignment.
                    ...(unitsData || [])
                      .filter((u) => u.building)
                      .map((u) => ({
                        value: u.id,
                        label: `${u.unitNumber} · ${u.building.name}`,
                      })),
                  ]}
                />
                <p className="text-xs text-slate-500">
                  If you pick a unit, we create the owner and first ownership in
                  one step, starting on the date below.
                </p>
              </div>
              {form.unitId && form.unitId !== "_none" ? (
                <div className="space-y-2 sm:col-span-2">
                  <Label>Ownership start date</Label>
                  <DateInput
                    value={form.startDate}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, startDate: e.target.value }))
                    }
                    max={todayLocal()}
                  />
                  {errors.startDate && (
                    <p className="text-xs text-red-600">{errors.startDate}</p>
                  )}
                  <p className="text-xs text-slate-500">
                    The day this owner took the unit. Not in the future. A
                    handover of the unit later cannot be dated before it.
                  </p>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <Button
                type="button"
                className="rounded-full px-8"
                disabled={createMutation.isPending}
                onClick={() => createMutation.mutate()}
              >
                {createMutation.isPending ? "Creating..." : "Create owner"}
              </Button>
              <Button type="button" variant="outline" asChild>
                <Link href="/dashboard/admin/owners">Cancel</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
