"use client";

import Link from "@/lib/portal-link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { UserDetailView } from "../_components/UserDetailView";
import type { CompanyUserRow } from "../types";

function UserDetailSkeleton() {
  return (
    <div className="space-y-6 pb-10">
      <Skeleton className="h-4 w-40" />
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <Skeleton className="h-1.5 w-full" />
        <div className="flex gap-4 p-8">
          <Skeleton className="h-16 w-16 rounded-xl" />
          <div className="flex-1 space-y-3">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-4 w-72" />
          </div>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
    </div>
  );
}

export default function UserDetailsPage() {
  const params = useParams();
  const userId = params?.userId as string;

  const { data: user, isLoading, error } = useQuery({
    queryKey: ["admin-company-user", userId],
    queryFn: async () => {
      const response = await apiFetch<CompanyUserRow>(
        `/api/v1/admin/users/${userId}`,
      );
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to fetch user");
      }
      if (!response.data) throw new Error("User not found");
      return response.data;
    },
    enabled: !!userId,
  });

  if (isLoading) {
    return (
      <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
        <div className="mx-auto max-w-7xl">
          <UserDetailSkeleton />
        </div>
      </main>
    );
  }

  if (error || !user) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">User not found</h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          {error instanceof Error ? error.message : "This user does not exist."}
        </p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href="/dashboard/admin/users">
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to users
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <UserDetailView user={user} />
      </div>
    </main>
  );
}
