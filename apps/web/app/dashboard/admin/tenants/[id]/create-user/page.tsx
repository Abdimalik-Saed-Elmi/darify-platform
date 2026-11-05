"use client";

import Link from "@/lib/portal-link";
import { useParams } from "next/navigation";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, KeyRound, Shield } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import {
  invalidateCompanyUserCaches,
  invalidateTenantRelatedCaches,
} from "@/lib/admin-query-invalidation";
import {
  tenantDisplayEmail,
  tenantDisplayName,
} from "@/lib/tenant-display";
import {
  TenantCreateUserForm,
  type TenantCreateUserValues,
} from "../../_components/TenantCreateUserForm";
import type { TenantDetailData } from "../../_components/types";

function tenantInitials(tenant: TenantDetailData): string {
  const name = tenantDisplayName(tenant);
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || "TN";
}

export default function TenantCreateUserPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = params?.id as string;

  const { data: tenant, isLoading, error } = useQuery({
    queryKey: ["tenant", id],
    queryFn: async () => {
      const response = await apiFetch<TenantDetailData>(
        `/api/v1/admin/tenants/${id}`,
      );
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to fetch tenant");
      }
      if (!response.data) throw new Error("Tenant not found");
      return response.data;
    },
    enabled: !!id,
  });

  const createMutation = useMutation({
    mutationFn: async (values: TenantCreateUserValues) => {
      const res = await apiFetch(`/api/v1/admin/tenants/${id}/create-user`, {
        method: "POST",
        body: JSON.stringify({
          name: values.name,
          email: values.email,
          password: values.password,
          ...(values.phone ? { phone: values.phone } : {}),
        }),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to create portal user");
      }
      return res.data;
    },
    onSuccess: async () => {
      await Promise.all([
        invalidateTenantRelatedCaches(queryClient),
        invalidateCompanyUserCaches(queryClient),
      ]);
      adminToast({
        title: "Portal user created",
        description: "The tenant can now sign in with their new credentials.",
      });
      router.push(`/dashboard/admin/tenants/${id}`);
    },
    onError: (e: Error) =>
      adminToast({
        title: "Could not create user",
        description: e.message,
        variant: "destructive",
      }),
  });

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-violet-200 border-t-violet-600" />
        <p className="text-sm text-slate-500">Loading tenant…</p>
      </div>
    );
  }

  if (error || !tenant) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">Tenant not found</h2>
        <Button variant="outline" className="mt-5" asChild>
          <Link href="/dashboard/admin/tenants">
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Back to tenants
          </Link>
        </Button>
      </div>
    );
  }

  if (tenant.user) {
    return (
      <main className="min-h-screen bg-slate-50 p-4 md:p-8">
        <div className="mx-auto max-w-lg space-y-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100">
            <Shield className="h-7 w-7 text-emerald-600" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Portal already active</h1>
            <p className="mt-2 text-sm text-slate-600">
              {tenant.user.name} is already linked to this tenant profile.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <Button asChild>
              <Link href={`/dashboard/admin/users/${tenant.user.id}/edit`}>
                Manage user
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/dashboard/admin/tenants/${id}`}>Back to tenant</Link>
            </Button>
          </div>
        </div>
      </main>
    );
  }

  const displayName = tenantDisplayName(tenant);
  const displayEmail = tenantDisplayEmail(tenant);

  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{
        background:
          "radial-gradient(ellipse 120% 80% at 10% 0%, #ede9fe 0%, #e0e7ff 28%, #f0f9ff 58%, #f8fafc 100%)",
      }}
    >
      <div className="mx-auto max-w-3xl space-y-6">
        <Button variant="ghost" size="sm" asChild className="-ml-2 gap-2 text-slate-600">
          <Link href={`/dashboard/admin/tenants/${id}`}>
            <ArrowLeft className="h-4 w-4" />
            Back to tenant
          </Link>
        </Button>

        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-lg shadow-violet-500/5">
          <div className="relative overflow-hidden border-b border-violet-100 bg-gradient-to-br from-violet-600 via-indigo-600 to-blue-600 px-6 py-8 md:px-10">
            <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
            <div className="pointer-events-none absolute -bottom-8 left-1/3 h-28 w-28 rounded-full bg-cyan-400/20 blur-2xl" />
            <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/20 text-xl font-bold text-white shadow-lg backdrop-blur-sm">
                {tenantInitials(tenant)}
              </div>
              <div className="min-w-0 text-white">
                <p className="text-xs font-semibold uppercase tracking-widest text-violet-200">
                  Tenant portal setup
                </p>
                <h1 className="mt-1 text-2xl font-bold md:text-3xl">{displayName}</h1>
                <p className="mt-1 text-sm text-violet-100">
                  {displayEmail !== "—" ? displayEmail : "Create login credentials"}
                </p>
              </div>
              <div className="sm:ml-auto">
                <div className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/15 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm">
                  <KeyRound className="h-3.5 w-3.5" />
                  Secure tenant access
                </div>
              </div>
            </div>
          </div>

          <div className="px-6 py-8 md:px-10">
            <TenantCreateUserForm
              tenant={tenant}
              submitting={createMutation.isPending}
              onSubmit={(values) => createMutation.mutate(values)}
              onCancel={() => router.push(`/dashboard/admin/tenants/${id}`)}
            />
          </div>
        </div>
      </div>
    </main>
  );
}
