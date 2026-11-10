"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2 } from "lucide-react";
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

type UnitDetailResponse = {
  ownership: {
    id: string;
    startDate: string;
    endDate: string | null;
    isActive: boolean;
  };
  unit: {
    id: string;
    unitNumber: string;
    floorNumber: number;
    unitType: string;
    status: string;
    sizeSqm?: number | null;
    building: {
      id: string;
      name: string;
      address?: string | null;
      city?: string | null;
      country?: string | null;
      phone?: string | null;
      email?: string | null;
      floors?: number | null;
      buildingKind: string;
    };
  };
};

export default function PropertyOwnerUnitDetailPage() {
  const params = useParams();
  const unitId = typeof params.unitId === "string" ? params.unitId : "";

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["property-owner-unit", unitId],
    enabled: !!unitId,
    queryFn: async () => {
      const res = await apiFetch<UnitDetailResponse>(
        `/api/v1/property-owner/units/${unitId}`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load unit");
      }
      return res.data;
    },
  });

  if (!unitId) {
    return (
      <div className="p-8">
        <p className="text-slate-600">Invalid unit.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 md:p-8">
      <Button variant="ghost" asChild className="-ml-2 w-fit gap-2">
        <Link href="/dashboard/property_owner/my-unit">
          <ArrowLeft className="h-4 w-4" />
          Back to my units
        </Link>
      </Button>

      {isLoading ? (
        <Skeleton className="h-72 max-w-2xl rounded-xl" />
      ) : isError ? (
        <p className="text-red-600">
          {(error as Error).message || "Unit not found"}
        </p>
      ) : data ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-2xl">
                {data.unit.unitNumber}
              </CardTitle>
              <CardDescription className="capitalize">
                {data.unit.unitType.replace("_", " ").toLowerCase()} · Floor{" "}
                {data.unit.floorNumber}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-700">
              <p className="capitalize">
                <span className="font-semibold text-slate-900">Occupancy: </span>
                {data.unit.status.toLowerCase().replace("_", " ")}
              </p>
              {data.unit.sizeSqm != null ? (
                <p>
                  <span className="font-semibold text-slate-900">Size: </span>
                  {data.unit.sizeSqm} m²
                </p>
              ) : null}
              <div className="border-t border-slate-100 pt-3">
                <p className="font-semibold text-slate-900">Ownership</p>
                <p>
                  Since {new Date(data.ownership.startDate).toLocaleDateString()}
                  {data.ownership.endDate
                    ? ` · Ends ${new Date(data.ownership.endDate).toLocaleDateString()}`
                    : ""}
                </p>
                <p>
                  {data.ownership.isActive ? (
                    <span className="text-emerald-700">Active</span>
                  ) : (
                    <span className="text-slate-600">Inactive</span>
                  )}
                </p>
              </div>
            </CardContent>
          </Card>

          {data.unit.building ? (
          <Card className="border-slate-200">
            <CardHeader>
              <div className="flex items-start gap-3">
                <span className="rounded-lg bg-slate-100 p-2 text-slate-700">
                  <Building2 className="h-5 w-5" />
                </span>
                <div>
                  <CardTitle className="text-xl">{data.unit.building.name}</CardTitle>
                  <CardDescription className="capitalize">
                    {data.unit.building.buildingKind
                      .replace("_", " ")
                      .toLowerCase()}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-700">
              <p>
                {[data.unit.building.address, data.unit.building.city, data.unit.building.country]
                  .filter(Boolean)
                  .join(", ") || "No address on file"}
              </p>
              {data.unit.building.floors != null ? (
                <p>Floors: {data.unit.building.floors}</p>
              ) : null}
              {data.unit.building.phone ? (
                <p>Phone: {data.unit.building.phone}</p>
              ) : null}
              {data.unit.building.email ? (
                <p>Email: {data.unit.building.email}</p>
              ) : null}
            </CardContent>
          </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
