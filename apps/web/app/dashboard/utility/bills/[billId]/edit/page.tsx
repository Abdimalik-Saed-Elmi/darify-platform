"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Skeleton } from "@/components/ui/skeleton";
import { BillEditForm } from "@/app/dashboard/utility/_components/bills/BillEditForm";
import type { UtilityBill } from "@/app/dashboard/utility/_components/types";

export default function UtilityBillEditPage() {
  const { billId } = useParams<{ billId: string }>();
  const { data: bill, isLoading, isError, error } = useQuery({
    queryKey: ["utility-bill", billId],
    queryFn: async () => {
      const res = await apiFetch<UtilityBill>(`/api/v1/utility/bills/${billId}`);
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <div className="border-b border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-6 py-4">
            <Skeleton className="h-8 w-48" />
          </div>
        </div>
        <div className="mx-auto max-w-6xl px-6 py-8">
          <Skeleton className="h-96 w-full rounded-lg" />
        </div>
      </div>
    );
  }

  if (isError || !bill) {
    return (
      <div className="min-h-screen bg-slate-50 p-6">
        <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {(error as Error)?.message ?? "Bill not found"}
        </p>
      </div>
    );
  }

  if (bill.status === "CANCELLED") {
    return (
      <div className="min-h-screen bg-slate-50 p-6">
        <div className="mx-auto max-w-lg rounded-xl border border-amber-200 bg-amber-50 p-6 text-center">
          <p className="font-medium text-amber-900">This bill can no longer be edited</p>
          <p className="mt-2 text-sm text-amber-800">
            Bill #{bill.billNumber} is cancelled.
          </p>
          <Link
            href={`/dashboard/utility/bills/${bill.id}`}
            className="mt-4 inline-flex items-center text-sm font-medium text-amber-900 underline"
          >
            <ChevronLeft className="mr-1 h-4 w-4" />
            Back to bill
          </Link>
        </div>
      </div>
    );
  }

  return <BillEditForm bill={bill} />;
}
