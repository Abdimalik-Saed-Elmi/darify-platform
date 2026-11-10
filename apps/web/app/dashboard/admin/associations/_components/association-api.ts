// Follows: app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api.ts (catalogue rows 1-3, 38)
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { AssociationDetail, AssociationRow } from "./types";

export const ASSOCIATIONS_KEY = ["associations"] as const;

export function useAssociations() {
  return useQuery({
    queryKey: ASSOCIATIONS_KEY,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const res = await apiFetch<AssociationRow[]>("/api/v1/admin/associations");
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch associations");
      return res.data ?? [];
    },
  });
}

export function useAssociation(id: string) {
  return useQuery({
    queryKey: ["association", id],
    enabled: !!id,
    queryFn: async () => {
      const res = await apiFetch<AssociationDetail>(`/api/v1/admin/associations/${id}`);
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch association");
      if (!res.data) throw new Error("Association not found");
      return res.data;
    },
  });
}
