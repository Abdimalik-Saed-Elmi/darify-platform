"use client";

import { useParams } from "next/navigation";
import { useRouter } from "@/lib/portal-nav";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { BuildingFormWizard } from "../../_components/BuildingFormWizard";
import type { Building } from "../../_components/types";

export default function EditBuildingPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;

  const { data: building, isLoading, error } = useQuery({
    queryKey: ["building", id],
    queryFn: async () => {
      const response = await apiFetch<Building>(`/api/v1/admin/buildings/${id}`);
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
      <div className="min-h-screen bg-slate-50 p-8">
        <div className="mx-auto max-w-6xl space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-[520px] animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      </div>
    );
  }

  if (error || !building) {
    return (
      <div className="min-h-screen bg-slate-50 p-8">
        <div className="mx-auto max-w-2xl">
          <Button
            variant="outline"
            onClick={() => router.push("/dashboard/admin/buildings")}
            className="mb-6"
          >
            <ChevronLeft className="mr-2 h-4 w-4" />
            Back
          </Button>
          <div className="rounded-lg border border-red-200 bg-red-50 p-8">
            <div className="flex gap-3">
              <AlertCircle className="h-6 w-6 shrink-0 text-red-600" />
              <div>
                <h2 className="font-semibold text-red-900">
                  Failed to load building
                </h2>
                <p className="mt-1 text-sm text-red-700">
                  {error instanceof Error ? error.message : "Something went wrong"}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const gallery =
    building.documents?.filter(
      (d) => d.type === "BUILDING_GALLERY" || d.type === "OTHER",
    ) ?? [];

  return (
    <BuildingFormWizard
      mode="edit"
      building={building}
      existingGallery={gallery}
    />
  );
}
