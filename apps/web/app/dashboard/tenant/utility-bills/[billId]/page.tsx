"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BillReceiptView } from "@/app/dashboard/utility/_components/BillReceiptView";
import type { UtilityBill } from "@/app/dashboard/utility/_components/types";
import { TenantPageShell } from "../../_components/TenantPageShell";

export default function TenantUtilityBillDetailPage() {
  const { billId } = useParams<{ billId: string }>();

  const { data: bill, isLoading, isError, error } = useQuery({
    queryKey: ["tenant-utility-bill", billId],
    queryFn: async () => {
      const res = await apiFetch<UtilityBill>(`/api/v1/tenant/utility-bills/${billId}`);
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
    enabled: !!billId,
  });

  if (isLoading) {
    return (
      <TenantPageShell maxWidth="max-w-5xl">
        <div className="space-y-6">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-96 w-full rounded-2xl" />
        </div>
      </TenantPageShell>
    );
  }

  if (isError || !bill) {
    return (
      <TenantPageShell maxWidth="max-w-3xl">
        <div className="flex flex-col items-center px-4 py-16 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
            <AlertCircle className="h-6 w-6 text-red-500" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">Bill not found</h2>
          <p className="mt-1 text-sm text-slate-500">
            {(error as Error)?.message ?? "This bill is unavailable."}
          </p>
          <Button variant="outline" className="mt-5" asChild>
            <Link href="/dashboard/tenant/utility-bills">
              <ChevronLeft className="mr-1.5 h-4 w-4" />
              Back to bills
            </Link>
          </Button>
        </div>
      </TenantPageShell>
    );
  }

  return (
    <TenantPageShell maxWidth="max-w-5xl">
      <div className="space-y-6 pb-10">
        <nav className="text-sm text-slate-500">
          <Link href="/dashboard/tenant" className="hover:text-slate-900">
            Home
          </Link>
          <span className="mx-2 text-slate-300">/</span>
          <Link href="/dashboard/tenant/utility-bills" className="hover:text-slate-900">
            Service bills
          </Link>
          <span className="mx-2 text-slate-300">/</span>
          <span className="font-medium text-slate-900">#{bill.billNumber}</span>
        </nav>
        <BillReceiptView bill={bill} />
      </div>
    </TenantPageShell>
  );
}
