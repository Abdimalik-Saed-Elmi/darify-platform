"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Building2, ArrowRight } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatApiError } from "@/lib/format-api-error";

type OwnershipRow = {
  id: string;
  startDate: string;
  endDate: string | null;
  isActive: boolean;
  unit: {
    id: string;
    unitNumber: string;
    floorNumber: number;
    unitType: string;
    status: string;
    sizeSqm?: number | null;
    building?: {
      id: string;
      name: string;
      address?: string | null;
      city?: string | null;
      country?: string | null;
      buildingKind: string;
    } | null;
  } | null;
};

export default function PropertyOwnerMyUnitPage() {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["property-owner-units"],
    queryFn: async () => {
      const res = await apiFetch<OwnershipRow[]>("/api/v1/property-owner/units");
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load units");
      }
      return res.data;
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4 p-4 md:p-8">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-8">
        <p className="text-red-600">
          {(error as Error).message || "Could not load your units"}
        </p>
      </div>
    );
  }

  const rows = data ?? [];

  return (
    <div className="space-y-6 p-4 md:p-8">
      <div>
        <p className="text-sm font-medium text-slate-500">My unit</p>
        <h1 className="text-2xl font-black text-slate-900">Your apartments</h1>
        <p className="mt-1 text-sm text-slate-600">
          Units linked to your ownership records.
        </p>
      </div>

      {rows.length === 0 ? (
        <Card className="border-dashed border-slate-200">
          <CardHeader>
            <CardTitle>No units yet</CardTitle>
            <CardDescription>
              Contact your property administrator to assign your ownership.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {rows.map((o) =>
            o.unit ? (
              <Card key={o.id} className="border-slate-200 shadow-sm">
                <CardHeader>
                  <div className="flex items-start gap-3">
                    <span className="rounded-xl bg-blue-100 p-3 text-blue-700">
                      <Building2 className="h-6 w-6" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <CardTitle className="text-xl">
                        {o.unit.unitNumber}
                      </CardTitle>
                      <CardDescription className="line-clamp-2">
                        {o.unit.building?.name ?? "Building"}
                        {o.unit.building?.city
                          ? ` · ${o.unit.building.city}`
                          : ""}
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm text-slate-700">
                  <p>
                    <span className="font-medium text-slate-900">Floor:</span>{" "}
                    {o.unit.floorNumber}
                  </p>
                  <p className="capitalize">
                    <span className="font-medium text-slate-900">Type:</span>{" "}
                    {o.unit.unitType.replace("_", " ").toLowerCase()}
                  </p>
                  <p className="capitalize">
                    <span className="font-medium text-slate-900">Status:</span>{" "}
                    {o.unit.status.toLowerCase().replace("_", " ")}
                  </p>
                  <p>
                    <span className="font-medium text-slate-900">Ownership:</span>{" "}
                    {new Date(o.startDate).toLocaleDateString()}
                    {o.endDate
                      ? ` – ${new Date(o.endDate).toLocaleDateString()}`
                      : ""}
                  </p>
                  <Link
                    href={`/dashboard/property_owner/my-unit/${o.unit.id}`}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline"
                  >
                    Full details
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </CardContent>
              </Card>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}
