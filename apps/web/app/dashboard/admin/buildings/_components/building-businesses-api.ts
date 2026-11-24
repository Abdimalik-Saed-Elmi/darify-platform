"use client";

// Follows: app/dashboard/admin/units/_components/unit-history-api.ts and
// app/dashboard/admin/associations/_components/association-api.ts (catalogue rows 34, 35; pattern 24).

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { BuildingBusinessesResponse } from "./building-businesses-types";

export function buildingBusinessesApiPath(buildingId: string): string {
  return `/api/v1/admin/buildings/${buildingId}/businesses`;
}

export function buildingBusinessesQueryKey(buildingId: string) {
  return ["building-businesses", buildingId];
}

/** The building's whole history across the three businesses, in one read (Brief 16 item 6). */
export function useBuildingBusinesses(buildingId: string) {
  return useQuery({
    queryKey: buildingBusinessesQueryKey(buildingId),
    enabled: !!buildingId,
    retry: false,
    queryFn: async () => {
      const res = await apiFetch<BuildingBusinessesResponse>(buildingBusinessesApiPath(buildingId));
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load businesses");
      }
      return res.data;
    },
  });
}
