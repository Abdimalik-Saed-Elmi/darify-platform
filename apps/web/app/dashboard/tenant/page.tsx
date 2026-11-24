"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertCircle, KeyRound } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { TenantPageShell } from "./_components/TenantPageShell";
import {
  TenantDashboardView,
  type TenantDashboardData,
} from "./_components/TenantDashboardView";
import { TenantDashboardSkeleton } from "./_components/TenantDashboardSkeleton";

export default function TenantDashboardPage() {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["tenant-dashboard"],
    queryFn: async () => {
      const res = await apiFetch<TenantDashboardData>("/api/v1/tenant/dashboard");
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load dashboard");
      }
      return res.data;
    },
  });

  if (isLoading) {
    return (
      <TenantPageShell>
        <TenantDashboardSkeleton />
      </TenantPageShell>
    );
  }

  if (isError || !data) {
    return (
      <TenantPageShell maxWidth="max-w-3xl">
        <div className="rounded-xl border border-red-200 bg-white p-8 shadow-sm">
          <div className="flex gap-3 text-red-700">
            <AlertCircle className="h-6 w-6 shrink-0" />
            <div>
              <h1 className="text-lg font-semibold">Dashboard unavailable</h1>
              <p className="mt-1 text-sm text-slate-600">
                {(error as Error)?.message ?? "Try signing in again."}
              </p>
            </div>
          </div>
        </div>
      </TenantPageShell>
    );
  }

  if (!data.hasProfile || !data.tenant) {
    return (
      <TenantPageShell maxWidth="max-w-3xl">
        <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center shadow-sm">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-100">
            <KeyRound className="h-7 w-7 text-violet-600" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">Profile not linked</h1>
          <p className="mt-2 max-w-md text-sm text-slate-600">
            Your login is not linked to a tenant profile yet. Ask your property
            manager to connect your account to your lease record.
          </p>
        </div>
      </TenantPageShell>
    );
  }

  return (
    <TenantPageShell>
      <TenantDashboardView data={data} />
    </TenantPageShell>
  );
}
