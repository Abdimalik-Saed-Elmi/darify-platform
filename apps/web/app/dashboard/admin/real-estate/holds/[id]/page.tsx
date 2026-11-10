"use client";

// Follows: app/dashboard/admin/units/[id]/page.tsx (catalogue row 31: "frame it as a detail page"). The page owns the query and the three states.

import Link from "@/lib/portal-link";
import { useParams } from "next/navigation";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { HoldDetailView } from "../_components/HoldDetailView";
import { holdHref, useHold } from "../_components/hold-api";

export default function HoldDetailPage() {
  const params = useParams();
  const id = params?.id as string;
  const { data: hold, isLoading, error } = useHold(id);

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
        <p className="text-sm text-slate-500">Loading hold...</p>
      </div>
    );
  }

  if (error || !hold) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">Hold not found</h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">{error instanceof Error ? error.message : "This hold does not exist."}</p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href={holdHref.list}>
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to holds
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <HoldDetailView hold={hold} />
      </div>
    </main>
  );
}
