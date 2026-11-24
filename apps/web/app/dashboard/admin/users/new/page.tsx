"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@/lib/portal-nav";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateCompanyUserCaches } from "@/lib/admin-query-invalidation";
import type { Building } from "../../buildings/_components/types";
import type { TenantRow } from "../../tenants/_components/types";
import { UserFormPage } from "../_components/UserFormPage";
import { UserFormSkeleton } from "../_components/UserFormSkeleton";
import type { UserFormValues } from "../_components/UserForm";

export default function NewAdminUserPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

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

  const createMutation = useMutation({
    mutationFn: async (values: UserFormValues) => {
      const res = await apiFetch("/api/v1/admin/users", {
        method: "POST",
        body: JSON.stringify({
          name: values.name,
          email: values.email,
          password: values.password,
          role: values.role,
          ...(values.role === "MANAGER"
            ? { assignments: values.assignments }
            : {}),
          ...(values.role === "TENANT" ? { tenantId: values.tenantId } : {}),
          phone: values.phone || undefined,
        }),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Create failed");
      }
      return res.data;
    },
    onSuccess: async () => {
      await invalidateCompanyUserCaches(queryClient);
      adminToast({ title: "User created" });
      router.push("/dashboard/admin/users");
    },
    onError: (e: Error) =>
      adminToast({
        title: "Create failed",
        description: e.message,
        variant: "destructive",
      }),
  });

  if (buildingsLoading || tenantsLoading) {
    return <UserFormSkeleton />;
  }

  return (
    <UserFormPage
      mode="create"
      title="Add user"
      description="Create a company account. Managers need building assignments; tenant users must link to a tenant profile."
      buildings={buildings}
      tenants={tenants}
      submitting={createMutation.isPending}
      onSubmit={(v) => createMutation.mutate(v)}
      onCancel={() => router.push("/dashboard/admin/users")}
    />
  );
}
