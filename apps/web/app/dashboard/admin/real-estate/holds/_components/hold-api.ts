// Follows: app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api.ts (route-local data hooks, pattern 24)
"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { holdKeys, type HoldRow } from "./hold-types";

const enc = encodeURIComponent;
const BASE = "/api/v1/admin/sales/title/holds";

export const holdPaths = {
  list: BASE,
  one: (id: string) => `${BASE}/${enc(id)}`,
  print: (id: string) => `${BASE}/${enc(id)}/print?format=json`,
  resolve: (id: string) => `${BASE}/${enc(id)}/resolve`,
};

export const HOLDS_HREF = "/dashboard/admin/real-estate/holds";
export const holdHref = { list: HOLDS_HREF, one: (id: string) => `${HOLDS_HREF}/${id}` };

export function useHolds() {
  return useQuery({
    queryKey: holdKeys.list,
    queryFn: async () => {
      const res = await apiFetch<HoldRow[]>(holdPaths.list);
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch holds");
      return res.data ?? [];
    },
  });
}

export function useHold(id: string) {
  return useQuery({
    queryKey: holdKeys.one(id),
    enabled: !!id,
    queryFn: async () => {
      const res = await apiFetch<HoldRow>(holdPaths.one(id));
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch hold");
      if (!res.data) throw new Error("Hold not found");
      return res.data;
    },
  });
}
