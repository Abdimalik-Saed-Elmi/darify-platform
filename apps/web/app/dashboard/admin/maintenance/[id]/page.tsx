"use client";

import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Pencil } from "lucide-react";
import Link from "@/lib/portal-link";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { MaintenanceCostSection } from "../_components/MaintenanceCostSection";

type MaintenanceDetail = {
  id: string;
  title: string;
  description?: string | null;
  status: string;
  priority: string;
  reportedAt: string;
  scheduledAt?: string | null;
  completedAt?: string | null;
  building?: { id: string; name: string };
  unit?: { id: string; unitNumber: string; floorNumber?: number | null } | null;
  reportedBy?: { name: string; email: string };
  assignedTo?: { name: string; email: string } | null;
};

export default function MaintenanceRequestDetailPage() {
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["maintenance-request", id],
    enabled: !!id,
    queryFn: async () => {
      const res = await apiFetch<MaintenanceDetail>(
        `/api/v1/admin/maintenance-requests/${id}`,
      );
      if (!res.success || !res.data) {
        throw new Error(
          formatApiError(res.error) || "Failed to load maintenance request",
        );
      }
      return res.data;
    },
  });

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Button variant="ghost" asChild className="-ml-2 w-fit gap-2">
            <Link href="/dashboard/admin/maintenance">
              <ArrowLeft className="h-4 w-4" />
              Back to maintenance
            </Link>
          </Button>
          {data ? (
            <Button asChild size="sm" variant="outline" className="border-slate-200">
              <Link href={`/dashboard/admin/maintenance/${data.id}/edit`}>
                <Pencil className="mr-1.5 h-3.5 w-3.5" />
                Edit
              </Link>
            </Button>
          ) : null}
        </div>

        {isLoading ? (
          <Skeleton className="h-64 w-full rounded-xl" />
        ) : isError ? (
          <p className="text-sm text-red-600">
            {(error as Error).message || "Maintenance request not found"}
          </p>
        ) : data ? (
          <>
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 bg-linear-to-r from-slate-50 to-white px-5 py-4">
                <h1 className="text-xl font-bold tracking-tight text-slate-900">
                  {data.title}
                </h1>
                <p className="mt-0.5 text-sm text-slate-500">
                  {data.building?.name}
                  {data.unit ? ` · Unit ${data.unit.unitNumber}` : ""}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-slate-700">
                    {data.status.replace("_", " ")}
                  </span>
                  <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800">
                    {data.priority}
                  </span>
                </div>
              </div>
              <div className="grid gap-4 px-5 py-4 text-sm text-slate-700 sm:grid-cols-2">
                {data.description ? (
                  <div className="sm:col-span-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Description
                    </p>
                    <p className="mt-1 whitespace-pre-wrap">{data.description}</p>
                  </div>
                ) : null}
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Dates
                  </p>
                  <p className="mt-1">
                    Reported {new Date(data.reportedAt).toLocaleString()}
                  </p>
                  {data.scheduledAt ? (
                    <p>Scheduled {new Date(data.scheduledAt).toLocaleString()}</p>
                  ) : null}
                  {data.completedAt ? (
                    <p>Completed {new Date(data.completedAt).toLocaleString()}</p>
                  ) : null}
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    People
                  </p>
                  <p className="mt-1">Reported by {data.reportedBy?.name ?? "—"}</p>
                  <p>Assigned to {data.assignedTo?.name ?? "—"}</p>
                </div>
              </div>
            </section>

            <MaintenanceCostSection maintenanceRequestId={data.id} />
          </>
        ) : null}
      </div>
    </main>
  );
}
