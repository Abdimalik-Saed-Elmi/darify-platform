"use client";

// Follows: app/dashboard/admin/financial/invoices/[id]/page.tsx (catalogue row 22): the query and the three states; the view draws the page.

import Link from "@/lib/portal-link";
import { useParams } from "next/navigation";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DealDetailView } from "../_components/DealDetailView";
import { useDeal } from "../_components/deal-api";
import { dealHref } from "../_components/deal-types";

export default function DealDetailPage() {
  const params = useParams();
  const id = params?.id as string;
  const { data: deal, isLoading, error } = useDeal(id);

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
        <p className="text-sm text-slate-500">Loading deal...</p>
      </div>
    );
  }

  if (error || !deal) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">Deal not found</h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">{error instanceof Error ? error.message : "This deal does not exist."}</p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href={dealHref.list}>
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to deals
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <DealDetailView deal={deal} />
      </div>
    </main>
  );
}
