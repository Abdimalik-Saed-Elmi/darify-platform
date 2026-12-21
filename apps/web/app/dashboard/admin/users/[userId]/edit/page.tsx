"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useRouter } from "@/lib/portal-nav";
import Link from "@/lib/portal-link";
import { AlertCircle, ChevronLeft } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { adminToast } from "@/lib/admin-toast";
import { invalidateCompanyUserCaches } from "@/lib/admin-query-invalidation";
import type { Building } from "../../../buildings/_components/types";
import type { TenantRow } from "../../../tenants/_components/types";
import type { CompanyUserRow } from "../../types";
import { UserFormPage } from "../../_components/UserFormPage";
import { UserFormSkeleton } from "../../_components/UserFormSkeleton";
import type { UserFormValues } from "../../_components/UserForm";
import { PASSWORD_MIN } from "@/lib/password-rules";

export default function EditAdminUserPage() {
  const router = useRouter();
  const params = useParams();
  const userId = params.userId as string;
  const queryClient = useQueryClient();

  const { data: user, isLoading: userLoading, error: userError } = useQuery({
    queryKey: ["admin-company-user", userId],
    queryFn: async () => {
      const res = await apiFetch<CompanyUserRow>(`/api/v1/admin/users/${userId}`);
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "User not found");
      }
      return res.data;
    },
    enabled: !!userId,
  });

  const { data: buildings = [], isLoading: buildingsLoading } = useQuery({
    queryKey: ["buildings"],
    queryFn: async () => {
      const res = await apiFetch<Building[]>("/api/v1/admin/buildings");
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load buildings");
      }
      return res.data.filter((b) => b.isActive);
    },
  });

  const { data: tenants = [], isLoading: tenantsLoading } = useQuery({
    queryKey: ["tenants", "picker"],
    queryFn: async () => {
      const params = new URLSearchParams({ page: "1", limit: "500" });
      const res = await apiFetch<TenantRow[]>(
        `/api/v1/admin/tenants?${params}`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load tenants");
      }
      return res.data;
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (values: UserFormValues) => {
      const body: Record<string, unknown> = {
        name: values.name,
        email: values.email,
        role: values.role,
        phone: values.phone || null,
        isActive: values.isActive,
        twoFactorEnabled: values.twoFactorEnabled,
      };
      if (values.role === "MANAGER") {
        body.assignments = values.assignments;
      }
      if (values.role === "TENANT") {
        body.tenantId = values.tenantId;
      }
      if (values.password.length >= PASSWORD_MIN) {
        body.password = values.password;
      }
      const res = await apiFetch(`/api/v1/admin/users/${userId}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Update failed");
      }
    },
    onSuccess: async () => {
      await invalidateCompanyUserCaches(queryClient);
      adminToast({ title: "User updated" });
      router.push(`/dashboard/admin/users/${userId}`);
    },
    onError: (e: Error) =>
      adminToast({
        title: "Update failed",
        description: e.message,
        variant: "destructive",
      }),
  });

  if (userLoading || buildingsLoading || tenantsLoading) {
    return <UserFormSkeleton />;
  }

  if (userError) {
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <div className="mx-auto max-w-lg rounded-xl border border-rose-200 bg-white p-6">
          <div className="flex gap-2 text-rose-700">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <p>{userError instanceof Error ? userError.message : "Error"}</p>
          </div>
          <Button asChild className="mt-4" variant="outline">
            <Link href="/dashboard/admin/users">
              <ChevronLeft className="mr-2 h-4 w-4" />
              Back
            </Link>
          </Button>
        </div>
      </main>
    );
  }

  return (
    <UserFormPage
      mode="edit"
      title="Edit user"
      description="Update profile, role, building or tenant assignments, or set a new password."
      buildings={buildings}
      tenants={tenants}
      initialUser={user}
      submitting={updateMutation.isPending}
      onSubmit={(v) => updateMutation.mutate(v)}
      onCancel={() => router.push(`/dashboard/admin/users/${userId}`)}
    />
  );
}
