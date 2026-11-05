"use client";

import Link from "@/lib/portal-link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { TenantDetailView } from "../_components/TenantDetailView";
import type { TenantDetailData } from "../_components/types";

export default function TenantDetailsPage() {
  const params = useParams();
  const id = params?.id as string;

  const { data: tenant, isLoading, error } = useQuery({
    queryKey: ["manager", "tenant", id],
    queryFn: async () => {
      const response = await apiFetch<TenantDetailData>(
        `/api/v1/manager/tenants/${id}`,
      );
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to fetch tenant");
      }
      if (!response.data) throw new Error("Tenant not found");
      return response.data;
    },
    enabled: !!id,
  });

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
        <p className="text-sm text-slate-500">Loading tenant profile...</p>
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
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          {error instanceof Error ? error.message : "This tenant does not exist."}
        </p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href="/dashboard/building_manager/tenants">
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to tenants
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <TenantDetailView tenant={tenant} />
      </div>
    </main>
  );
}
