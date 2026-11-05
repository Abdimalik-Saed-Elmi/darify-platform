"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { sortByUnit } from "@/lib/unit-order";
import { companyHeaders, type OccupiedUnit } from "./bill-form-utils";

export const OCCUPIED_UNITS_QUERY_KEY = "utility-occupied-units";

export function filterOccupiedUnits(
  units: OccupiedUnit[],
  query: string,
): OccupiedUnit[] {
  const q = query.trim().toLowerCase();
  if (!q) return units;

  return units.filter((unit) => {
    const haystack = [
      unit.unitNumber,
      unit.building.name,
      unit.tenant?.displayName ?? "",
      unit.tenant?.contactPhone ?? "",
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(q);
  });
}

export function useOccupiedUnits(
  companyId: string,
  options?: { scope?: "all-assigned" },
) {
  const scope = options?.scope;
  return useQuery({
    queryKey: [OCCUPIED_UNITS_QUERY_KEY, companyId, scope ?? "default"],
    enabled: !!companyId,
    queryFn: async () => {
      const qs = scope === "all-assigned" ? "?scope=all-assigned" : "";
      const res = await apiFetch<OccupiedUnit[]>(
        `/api/v1/utility/occupied-units${qs}`,
        { headers: companyHeaders(companyId) },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error));
      }
      return sortByUnit(
        res.data,
        (u) => u.building?.name,
        (u) => u.unitNumber,
      );
    },
    staleTime: 5 * 60_000,
  });
}
