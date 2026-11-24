"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { UtilityCompanyDetailView } from "../_components/UtilityCompanyDetailView";
import type { UtilityCompanyDetail } from "../_components/types";

export default function UtilityCompanyDetailsPage() {
  const params = useParams();
  const id = params?.id as string;

  const { data: company, isLoading, error } = useQuery({
    queryKey: ["utility-company", id],
    queryFn: async () => {
      const response = await apiFetch<UtilityCompanyDetail>(
        `/api/v1/admin/utility-companies/${id}`,
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to fetch service provider",
        );
      }
      if (!response.data) throw new Error("Service provider not found");
      return response.data;
    },
    enabled: !!id,
  });

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
        <p className="text-sm text-slate-500">Loading company profile...</p>
      </div>
    );
  }

  if (error || !company) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">
          Service provider not found
        </h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          {error instanceof Error ? error.message : "This company does not exist."}
        </p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href="/dashboard/admin/utilities">
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to service providers
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <UtilityCompanyDetailView company={company} />
      </div>
    </main>
  );
}
