"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TenantPageShell } from "../../_components/TenantPageShell";
import { LeaseDetailView } from "../_components/LeaseDetailView";
import type {
  TenantLeaseDetail,
  TenantPaymentRow,
  TenantScheduleRow,
} from "../_components/types";

function LeaseDetailSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-40 rounded-2xl" />
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Skeleton className="h-64 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}

export default function TenantLeaseDetailPage() {
  const params = useParams();
  const leaseId = params?.leaseId as string;

  const { data: lease, isLoading: leaseLoading, error: leaseError } = useQuery({
    queryKey: ["tenant-lease", leaseId],
    queryFn: async () => {
      const res = await apiFetch<TenantLeaseDetail>(`/api/v1/tenant/leases/${leaseId}`);
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Not found");
      }
      return res.data;
    },
    enabled: !!leaseId,
  });

  const { data: schedules = [], isLoading: schedulesLoading } = useQuery({
    queryKey: ["tenant-lease-schedules", leaseId],
    queryFn: async () => {
      const res = await apiFetch<TenantScheduleRow[]>(
        `/api/v1/tenant/leases/${leaseId}/schedules`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Schedules");
      }
      return res.data;
    },
    enabled: !!leaseId,
  });

  const { data: payments = [], isLoading: paymentsLoading } = useQuery({
    queryKey: ["tenant-lease-payments", leaseId],
    queryFn: async () => {
      const res = await apiFetch<TenantPaymentRow[]>(
        `/api/v1/tenant/leases/${leaseId}/payments`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Payments");
      }
      return res.data;
    },
    enabled: !!leaseId,
  });

  if (!leaseId) return null;

  if (leaseLoading) {
    return (
      <TenantPageShell>
        <LeaseDetailSkeleton />
      </TenantPageShell>
    );
  }

  if (leaseError || !lease) {
    return (
      <TenantPageShell maxWidth="max-w-3xl">
        <div className="flex flex-col items-center px-4 py-16 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
            <AlertCircle className="h-6 w-6 text-red-500" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">Lease not found</h2>
          <p className="mt-1 text-sm text-slate-500">
            {leaseError instanceof Error ? leaseError.message : "Unavailable"}
          </p>
          <Button variant="outline" className="mt-5" asChild>
            <Link href="/dashboard/tenant/leases">
              <ChevronLeft className="mr-1.5 h-4 w-4" />
              Back to leases
            </Link>
          </Button>
        </div>
      </TenantPageShell>
    );
  }

  return (
    <TenantPageShell>
      <LeaseDetailView
        lease={lease}
        schedules={schedules}
        payments={payments}
        schedulesLoading={schedulesLoading}
        paymentsLoading={paymentsLoading}
      />
    </TenantPageShell>
  );
}
