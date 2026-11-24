"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { BillDetailView } from "@/app/dashboard/utility/_components/BillDetailView";
import type { UtilityBill } from "@/app/dashboard/utility/_components/types";

export default function UtilityBillDetailPage() {
  const { billId } = useParams<{ billId: string }>();
  const searchParams = useSearchParams();
  const autoPrint = searchParams.get("print") === "1";

  const { data: bill, isLoading, isError, error } = useQuery({
    queryKey: ["utility-bill", billId],
    queryFn: async () => {
      const res = await apiFetch<UtilityBill>(`/api/v1/utility/bills/${billId}`);
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
    enabled: !!billId,
  });

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
        <p className="text-sm text-slate-500">Loading bill…</p>
      </div>
    );
  }

  if (isError || !bill) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">Bill not found</h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          {(error as Error)?.message ?? "This bill does not exist."}
        </p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href="/dashboard/utility/bills">
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to bills
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-7xl print:max-w-none">
        <BillDetailView bill={bill} autoPrint={autoPrint} />
      </div>
    </main>
  );
}
