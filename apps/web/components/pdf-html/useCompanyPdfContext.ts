"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { CompanyPdfContext, DEFAULT_PDF_CONTEXT } from "./types";
import { safeImageSrc } from "@/lib/decode-html-entities";
import { withImageCacheBust } from "@/lib/image-cache-bust";

export const COMPANY_PDF_CONTEXT_QUERY_KEY = ["company-pdf-context"] as const;

export const DEFAULT_PDF_CONTEXT_ENDPOINT = "/api/v1/admin/settings/pdf/context";

async function fetchCompanyPdfContext(
  endpoint: string = DEFAULT_PDF_CONTEXT_ENDPOINT,
): Promise<CompanyPdfContext> {
  const res = await apiFetch<CompanyPdfContext>(endpoint);
  if (!res.success || !res.data) {
    return DEFAULT_PDF_CONTEXT;
  }
  const logoUrl = safeImageSrc(res.data.logoUrl) || null;
  return {
    ...DEFAULT_PDF_CONTEXT,
    ...res.data,
    logoUrl,
    subtitle: res.data.subtitle ?? null,
    show: {
      ...DEFAULT_PDF_CONTEXT.show,
      ...res.data.show,
    },
    logoWidth: res.data.logoWidth ?? DEFAULT_PDF_CONTEXT.logoWidth,
    logoHeight: res.data.logoHeight ?? DEFAULT_PDF_CONTEXT.logoHeight,
  };
}

/**
 * Read-only hook returning the effective PDF branding/contact context
 * for the current company. Always returns a populated context (default
 * fallback) so PDF templates can render unconditionally.
 */
export function useCompanyPdfContext(endpoint?: string): {
  context: CompanyPdfContext;
  isLoading: boolean;
} {
  const { data, isLoading, dataUpdatedAt } = useQuery({
    // Other endpoints (e.g. the Owner portal) get their own cache entry.
    queryKey:
      !endpoint || endpoint === DEFAULT_PDF_CONTEXT_ENDPOINT
        ? COMPANY_PDF_CONTEXT_QUERY_KEY
        : [...COMPANY_PDF_CONTEXT_QUERY_KEY, endpoint],
    queryFn: () => fetchCompanyPdfContext(endpoint),
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  const context = useMemo(() => {
    const base = data ?? DEFAULT_PDF_CONTEXT;
    return {
      ...base,
      logoUrl: withImageCacheBust(base.logoUrl, dataUpdatedAt) || null,
    };
  }, [data, dataUpdatedAt]);

  return {
    context,
    isLoading,
  };
}
