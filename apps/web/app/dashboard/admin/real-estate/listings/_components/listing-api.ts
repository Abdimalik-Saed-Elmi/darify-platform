// Follows: app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api.ts (catalogue rows 19-21)
// The listing reads. The list loads every page of 100 and pages client-side, as invoices/_components/List.tsx:178-200 does.
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { InventoryItemPeriod, ListingRow } from "./types";

export const LISTINGS_KEY = ["listings"] as const;

export async function fetchAllListings(): Promise<ListingRow[]> {
  const all: ListingRow[] = [];
  const limit = 100;
  let page = 1;
  while (true) {
    const res = await apiFetch<ListingRow[]>(`/api/v1/admin/sales/listings?page=${page}&limit=${limit}`);
    if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch listings");
    const batch = res.data ?? [];
    all.push(...batch);
    if (batch.length < limit) break;
    page += 1;
  }
  return all;
}

export function useListings() {
  return useQuery({ queryKey: LISTINGS_KEY, staleTime: 60 * 1000, queryFn: fetchAllListings });
}

export function useListing(id: string) {
  return useQuery({
    queryKey: ["listing", id],
    enabled: !!id,
    queryFn: async () => {
      const res = await apiFetch<ListingRow>(`/api/v1/admin/sales/listings/${id}`);
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch listing");
      if (!res.data) throw new Error("Listing not found");
      return res.data;
    },
  });
}

/** Whether the unit is in sales inventory now (step one of listing a unit). */
export function useUnitInventory(unitId: string) {
  return useQuery({
    queryKey: ["sales-inventory", unitId],
    enabled: !!unitId,
    queryFn: async () => {
      const res = await apiFetch<InventoryItemPeriod[]>(`/api/v1/admin/sales/units/${unitId}/inventory-items`);
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to read sales inventory");
      return (res.data ?? []).some((p) => !p.effectiveTo);
    },
  });
}
