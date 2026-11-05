"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { CompanyPdfContext, DEFAULT_PDF_CONTEXT } from "./types";
import { safeImageSrc } from "@/lib/decode-html-entities";
import { withImageCacheBust } from "@/lib/image-cache-bust";

export const UTILITY_PDF_CONTEXT_QUERY_KEY = ["utility-pdf-context"] as const;

async function fetchUtilityPdfContext(): Promise<CompanyPdfContext> {
  const res = await apiFetch<CompanyPdfContext>(
    "/api/v1/utility/settings/pdf/context",
  );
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
 * PDF branding context for utility bills (parent company via utility portal).
 */
export function useUtilityPdfContext(): {
  context: CompanyPdfContext;
  isLoading: boolean;
} {
  const { data, isLoading, dataUpdatedAt } = useQuery({
    queryKey: UTILITY_PDF_CONTEXT_QUERY_KEY,
    queryFn: fetchUtilityPdfContext,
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
