"use client";

import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Loader2 } from "lucide-react";
import Link from "@/lib/portal-link";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { FinancialFormShell } from "../../../_components/FinancialFormShell";
import type { InvoiceRow } from "../../../_components/types";
import { EditInvoiceForm } from "../../_components/EditInvoiceForm";

type InvoiceDetail = InvoiceRow & {
  allowWaafiPay?: boolean;
  payments?: Array<{ id: string; amount: number }>;
};

export default function EditInvoicePage() {
  const params = useParams();
  const invoiceId = params.id as string;

  const { data: invoice, isLoading, error } = useQuery({
    queryKey: ["financial-invoice", invoiceId],
    queryFn: async () => {
      const res = await apiFetch<InvoiceDetail>(
        `/api/v1/admin/financial/invoices/${invoiceId}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      if (!res.data) throw new Error("Invoice not found");
      return res.data;
    },
    enabled: !!invoiceId,
  });

  if (isLoading) {
    return (
      <FinancialFormShell
        backHref="/dashboard/admin/financial/invoices"
        title="Edit Invoice"
        subtitle="Loading invoice details…"
      >
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
        </div>
      </FinancialFormShell>
    );
  }

  if (error || !invoice) {
    return (
      <FinancialFormShell
        backHref="/dashboard/admin/financial/invoices"
        title="Invoice not found"
        subtitle="This invoice may have been removed."
      >
        <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50 px-6 py-12 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
            <AlertTriangle className="h-6 w-6 text-red-500" />
          </div>
          <p className="text-sm text-red-700">
            {error instanceof Error ? error.message : "Invoice not found"}
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link href="/dashboard/admin/financial/invoices">
              Back to invoices
            </Link>
          </Button>
        </div>
      </FinancialFormShell>
    );
  }

  return <EditInvoiceForm invoice={invoice} />;
}
