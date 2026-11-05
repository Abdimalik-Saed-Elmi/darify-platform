"use client";

import { useParams } from "next/navigation";
import { useRouter } from "@/lib/portal-nav";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { LeaseForm } from "../../_components/LeaseForm";
import type { LeaseDetailResponse } from "../../_components/types";

export default function EditLeasePage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;

  const { data, isLoading, error } = useQuery({
    queryKey: ["lease", id],
    queryFn: async () => {
      const response = await apiFetch<LeaseDetailResponse>(
        `/api/v1/admin/leases/${id}`,
      );
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to fetch lease");
      }
      if (!response.data?.lease) throw new Error("Lease not found");
      return response.data;
    },
    enabled: !!id,
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 p-8">
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-[520px] animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      </div>
    );
  }

  if (error || !data?.lease) {
    return (
      <div className="min-h-screen bg-slate-50 p-8">
        <div className="mx-auto max-w-2xl">
          <Button
            variant="outline"
            onClick={() => router.push("/dashboard/admin/leases")}
            className="mb-6"
          >
            <ChevronLeft className="mr-2 h-4 w-4" />
            Back
          </Button>
          <div className="rounded-lg border border-red-200 bg-red-50 p-8">
            <div className="flex gap-3">
              <AlertCircle className="h-6 w-6 shrink-0 text-red-600" />
              <div>
                <h2 className="font-semibold text-red-900">Failed to load lease</h2>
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

  return <LeaseForm mode="edit" lease={data.lease} documents={data.documents} />;
}
