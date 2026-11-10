"use client";

// Follows: app/dashboard/admin/financial/payments/[id]/page.tsx (catalogue rows 11 and 12)
// The page owns the query and the three states; ?print=1 prints the receipt on load.

import Link from "@/lib/portal-link";
import { useParams, useSearchParams } from "next/navigation";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { LevyPaymentDetailView } from "../../_components/LevyPaymentDetailView";
import { levyHref, useLevyPayments } from "../../_components/levy-api";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { LevyReceiptPrintable } from "@/lib/association-levy-documents";
import { levyKeys } from "../../_components/levy-types";
import { levyPaths } from "../../_components/levy-api";

export default function LevyPaymentDetailPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const id = params?.id as string;
  const paymentId = params?.paymentId as string;
  const autoPrint = searchParams.get("print") === "1";

  const payments = useLevyPayments(id);
  const receipt = useQuery({
    queryKey: levyKeys.receipt(id, paymentId),
    enabled: !!paymentId,
    queryFn: async () => {
      const res = await apiFetch<LevyReceiptPrintable>(levyPaths.receipt(id, paymentId));
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch receipt");
      if (!res.data) throw new Error("Receipt not found");
      return res.data;
    },
  });

  if (payments.isLoading || receipt.isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
        <p className="text-sm text-slate-500">Loading payment...</p>
      </div>
    );
  }

  const notFound = !!receipt.error || !payments.data?.some((p) => p.id === paymentId);
  if (notFound) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">Payment not found</h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          {receipt.error instanceof Error ? receipt.error.message : "This payment does not exist."}
        </p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href={levyHref.payments(id)}>
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to payments
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-7xl print:max-w-none">
        <LevyPaymentDetailView associationId={id} paymentId={paymentId} autoPrint={autoPrint} />
      </div>
    </main>
  );
}
