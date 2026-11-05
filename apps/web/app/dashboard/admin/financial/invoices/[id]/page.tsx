"use client";

import Link from "@/lib/portal-link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { InvoiceDetailView } from "../_components/InvoiceDetailView";
import type { InvoiceRow } from "../../_components/types";

type InvoiceDetail = InvoiceRow & {
  payments?: Array<{
    id: string;
    amount: number;
    receiptNumber: string;
    paidAt: string;
    paymentMethod: { name: string };
    account: { name: string };
  }>;
};

export default function InvoiceDetailPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const id = params?.id as string;
  const autoPrint = searchParams.get("print") === "1";

  const { data: invoice, isLoading, error } = useQuery({
    queryKey: ["financial-invoice", id],
    queryFn: async () => {
      const res = await apiFetch<InvoiceDetail>(
        `/api/v1/admin/financial/invoices/${id}`,
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to fetch invoice");
      }
      if (!res.data) throw new Error("Invoice not found");
      return res.data;
    },
    enabled: !!id,
  });

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
        <p className="text-sm text-slate-500">Loading invoice...</p>
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">Invoice not found</h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          {error instanceof Error ? error.message : "This invoice does not exist."}
        </p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href="/dashboard/admin/financial/invoices">
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to invoices
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-7xl print:max-w-none">
        <InvoiceDetailView invoice={invoice} autoPrint={autoPrint} />
      </div>
    </main>
  );
}
