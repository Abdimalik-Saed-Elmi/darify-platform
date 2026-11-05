"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatApiError } from "@/lib/format-api-error";
import { MaintenanceCostSection } from "@/app/dashboard/admin/maintenance/_components/MaintenanceCostSection";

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
  unit?: {
    id: string;
    unitNumber: string;
    floorNumber: number;
  } | null;
  reportedBy?: { name: string; email: string };
  assignedTo?: { name: string; email: string } | null;
};

export default function BuildingManagerMaintenanceDetailPage() {
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["manager-maintenance", id],
    enabled: !!id,
    queryFn: async () => {
      const res = await apiFetch<MaintenanceDetail>(
        `/api/v1/manager/maintenance-requests/${id}`,
      );
      if (!res.success || !res.data) {
        throw new Error(
          formatApiError(res.error) || "Failed to load maintenance",
        );
      }
      return res.data;
    },
  });

  if (!id) {
    return (
      <div className="p-8">
        <p className="text-slate-600">Invalid request.</p>
      </div>
    );
  }

  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{
        background:
          "radial-gradient(circle at 15% 10%, #dbeafe 0%, #f8fafc 28%, #fefce8 100%)",
      }}
    >
    <div className="mx-auto max-w-7xl space-y-6">
      <Button variant="ghost" asChild className="-ml-2 w-fit gap-2">
        <Link href="/dashboard/building_manager/maintenance">
          <ArrowLeft className="h-4 w-4" />
          Back to list
        </Link>
      </Button>

      {isLoading ? (
        <Skeleton className="h-64 w-full max-w-2xl rounded-xl" />
      ) : isError ? (
        <p className="text-red-600">
          {(error as Error).message || "Request not found"}
        </p>
      ) : data ? (
        <Card className="max-w-2xl border-slate-200">
          <CardHeader>
            <CardTitle className="text-2xl">{data.title}</CardTitle>
            <CardDescription>
              {data.building?.name}
              {data.unit
                ? ` · ${data.unit.unitNumber} (floor ${data.unit.floorNumber})`
                : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-slate-700">
            <div className="flex flex-wrap gap-3">
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-slate-700">
                {data.status.replace("_", " ")}
              </span>
              <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800">
                {data.priority}
              </span>
            </div>
            {data.description ? (
              <div>
                <p className="font-semibold text-slate-900">Description</p>
                <p className="mt-1 whitespace-pre-wrap">{data.description}</p>
              </div>
            ) : null}
            <div className="grid gap-2 border-t border-slate-100 pt-4">
              <p>
                <span className="font-semibold">Reported: </span>
                {new Date(data.reportedAt).toLocaleString()}
              </p>
              {data.scheduledAt ? (
                <p>
                  <span className="font-semibold">Scheduled: </span>
                  {new Date(data.scheduledAt).toLocaleString()}
                </p>
              ) : null}
              {data.completedAt ? (
                <p>
                  <span className="font-semibold">Completed: </span>
                  {new Date(data.completedAt).toLocaleString()}
                </p>
              ) : null}
            </div>
            <div className="border-t border-slate-100 pt-4">
              <p className="font-semibold text-slate-900">People</p>
              <p className="mt-1">
                Reported by {data.reportedBy?.name ?? "—"} (
                {data.reportedBy?.email})
              </p>
              <p>
                Assigned to{" "}
                {data.assignedTo
                  ? `${data.assignedTo.name} (${data.assignedTo.email})`
                  : "—"}
              </p>
            </div>
          </CardContent>
        </Card>
      ) : null}
      {data ? (
        <div className="max-w-2xl">
          <MaintenanceCostSection maintenanceRequestId={data.id} />
        </div>
      ) : null}
    </div>
    </main>
  );
}
