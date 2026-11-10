"use client";

// Follows: app/dashboard/admin/units/[id]/page.tsx (catalogue row 20)
import Link from "@/lib/portal-link";
import { useParams } from "next/navigation";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ListingDetailView } from "../_components/ListingDetailView";
import { useListing } from "../_components/listing-api";

export default function ListingDetailsPage() {
  const params = useParams();
  const id = params?.id as string;
  const { data: listing, isLoading, error } = useListing(id);

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
        <p className="text-sm text-slate-500">Loading listing profile...</p>
      </div>
    );
  }

  if (error || !listing) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">Listing not found</h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          {error instanceof Error ? error.message : "This listing does not exist."}
        </p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href="/dashboard/admin/real-estate/listings">
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to listings
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <ListingDetailView listing={listing} />
      </div>
    </main>
  );
}
