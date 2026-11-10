// Follows: app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api.ts (route-local data hooks, pattern 24)
"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { titleKeys, type Completeness, type TitleChainView } from "./title-types";

const enc = encodeURIComponent;

export const titlePaths = {
  unitChain: (unitId: string) => `/api/v1/admin/sales/title/units/${enc(unitId)}/chain`,
  chain: (chainId: string) => `/api/v1/admin/sales/title/chains/${enc(chainId)}`,
  links: (chainId: string) => `/api/v1/admin/sales/title/chains/${enc(chainId)}/links`,
  evidence: (chainId: string) => `/api/v1/admin/sales/title/chains/${enc(chainId)}/evidence`,
};

export const TITLES_HREF = "/dashboard/admin/real-estate/titles";
export const titleHref = { list: TITLES_HREF, unit: (unitId: string) => `${TITLES_HREF}/${unitId}` };

/** The unit's chain. A unit with no chain answers 404 "This Unit has no title chain" and the empty score; that is data, not a failure. */
export type ChainRead = { chain: TitleChainView | null; emptyScore: Completeness | null };

export function useUnitChain(unitId: string) {
  return useQuery({
    queryKey: titleKeys.chain(unitId),
    enabled: !!unitId,
    // R9-14: a signed link lives 300 s and the cache 60 s, so refetch when the page is opened.
    staleTime: 0,
    queryFn: async (): Promise<ChainRead> => {
      const res = await apiFetch<TitleChainView & { completeness: Completeness }>(titlePaths.unitChain(unitId));
      if (res.success && res.data) return { chain: res.data, emptyScore: null };
      if (res.status === 404 && /no title chain/i.test(String(res.error))) {
        return { chain: null, emptyScore: (res.data as unknown as { completeness?: Completeness } | undefined)?.completeness ?? null };
      }
      throw new Error(formatApiError(res.error) || "Failed to fetch the title chain");
    },
  });
}
