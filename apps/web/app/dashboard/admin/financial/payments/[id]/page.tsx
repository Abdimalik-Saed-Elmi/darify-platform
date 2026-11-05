"use client";

import Link from "@/lib/portal-link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { FinancialPaymentDetail } from "../../_components/types";
import { PaymentDetailView } from "../_components/PaymentDetailView";

export default function PaymentDetailPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const id = params?.id as string;
  const autoPrint = searchParams.get("print") === "1";

  const { data: payment, isLoading, error } = useQuery({
    queryKey: ["financial-payment", id],
    queryFn: async () => {
      const res = await apiFetch<FinancialPaymentDetail>(
        `/api/v1/admin/financial/payments/${id}`,
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to fetch payment");
      }
      if (!res.data) throw new Error("Payment not found");
      return res.data;
    },
    enabled: !!id,
  });

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
        <p className="text-sm text-slate-500">Loading payment...</p>
      </div>
    );
  }

  if (error || !payment) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">Payment not found</h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          {error instanceof Error ? error.message : "This payment does not exist."}
        </p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href="/dashboard/admin/financial/payments">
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
        <PaymentDetailView payment={payment} autoPrint={autoPrint} />
      </div>
    </main>
  );
}
