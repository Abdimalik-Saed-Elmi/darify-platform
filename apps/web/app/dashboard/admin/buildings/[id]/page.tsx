"use client";

import Link from "@/lib/portal-link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { BuildingDetailView } from "../_components/BuildingDetailView";
import type { BuildingDetail } from "../_components/types";

export default function BuildingDetailsPage() {
  const params = useParams();
  const id = params?.id as string;

  const { data: building, isLoading, error } = useQuery({
    queryKey: ["building", id],
    queryFn: async () => {
      const response = await apiFetch<BuildingDetail>(
        `/api/v1/admin/buildings/${id}`,
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to fetch building",
        );
      }
      if (!response.data) throw new Error("Building not found");
      return response.data;
    },
    enabled: !!id,
  });

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
        <p className="text-sm text-slate-500">Loading building profile...</p>
      </div>
    );
  }

  if (error || !building) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">
          Building not found
        </h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          {error instanceof Error ? error.message : "This building does not exist."}
        </p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href="/dashboard/admin/buildings">
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to buildings
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <BuildingDetailView building={building} />
      </div>
    </main>
  );
}