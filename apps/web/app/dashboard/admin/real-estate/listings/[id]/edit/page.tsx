"use client";

// Follows: app/dashboard/admin/financial/expenses/[id]/edit/page.tsx (catalogue row 21)
import { useParams } from "next/navigation";
import { AlertTriangle, Loader2 } from "lucide-react";
import Link from "@/lib/portal-link";
import { Button } from "@/components/ui/button";
import { FinancialFormShell } from "@/app/dashboard/admin/financial/_components/FinancialFormShell";
import { ListingForm } from "../../_components/ListingForm";
import { useListing } from "../../_components/listing-api";

export default function EditListingPage() {
  const params = useParams();
  const listingId = params.id as string;
  const { data: listing, isLoading, error } = useListing(listingId);

  if (isLoading) {
    return (
      <FinancialFormShell backHref="/dashboard/admin/real-estate/listings" title="Edit Listing" subtitle="Loading listing details…">
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
        </div>
      </FinancialFormShell>
    );
  }

  if (error || !listing) {
    return (
      <FinancialFormShell backHref="/dashboard/admin/real-estate/listings" title="Listing not found" subtitle="This listing may have been removed.">
        <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50 px-6 py-12 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
            <AlertTriangle className="h-6 w-6 text-red-500" />
          </div>
          <p className="text-sm text-red-700">{error instanceof Error ? error.message : "Listing not found"}</p>
          <Button asChild variant="outline" className="mt-4">
            <Link href="/dashboard/admin/real-estate/listings">Back to listings</Link>
          </Button>
        </div>
      </FinancialFormShell>
    );
  }

  return <ListingForm initialData={listing} />;
}
