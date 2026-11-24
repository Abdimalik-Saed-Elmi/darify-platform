"use client";

import { useQuery } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  OWNER_INVOICE_API,
  OWNER_PORTAL_API,
  ownerInvoiceKeys,
  type OwnerInvoiceDetail,
  type OwnerInvoiceRow,
} from "@/lib/owner-invoices";

/** Staff screens and the Owner portal cache the same invoice under different keys. */
export function ownerInvoiceDetailKey(id: string, readOnly = false) {
  return [...ownerInvoiceKeys.detail(id), readOnly ? "portal" : "staff"] as const;
}

export async function fetchOwnerInvoiceDetail(
  id: string,
  readOnly = false,
): Promise<OwnerInvoiceDetail> {
  const path = readOnly ? OWNER_PORTAL_API.invoice(id) : OWNER_INVOICE_API.detail(id);
  const res = await apiFetch<OwnerInvoiceDetail>(path);
  if (!res.success || !res.data) {
    throw new Error(formatApiError(res.error) || "Owner invoice not found");
  }
  return res.data;
}

/** One Owner Invoice with lines, summary and payments (needed for PDFs and dialogs). */
export function useOwnerInvoiceDetail(id: string | null | undefined, readOnly = false) {
  return useQuery({
    queryKey: ownerInvoiceDetailKey(id ?? "", readOnly),
    enabled: Boolean(id),
    queryFn: () => fetchOwnerInvoiceDetail(id as string, readOnly),
    staleTime: 15 * 1000,
  });
}

/** PDF branding endpoint for staff (default) or the Owner portal. */
export function ownerPdfContextEndpoint(readOnly = false): string | undefined {
  return readOnly ? OWNER_PORTAL_API.pdfContext : undefined;
}

const FETCH_PAGE_SIZE = 100;

/**
 * Every Owner Invoice matching `params` (the API caps a page at 100), for
 * screens that filter, count and paginate on the client like tenant Invoices.
 */
export async function fetchAllOwnerInvoices(
  params: Record<string, string | undefined>,
  endpoint: string = OWNER_INVOICE_API.list,
): Promise<OwnerInvoiceRow[]> {
  const base = new URLSearchParams({ limit: String(FETCH_PAGE_SIZE) });
  for (const [k, v] of Object.entries(params)) if (v) base.set(k, v);

  const page = async (n: number) => {
    const qs = new URLSearchParams(base);
    qs.set("page", String(n));
    const res = await apiFetch<OwnerInvoiceRow[]>(`${endpoint}?${qs}`);
    if (!res.success) throw new Error(formatApiError(res.error) || "Failed to load owner invoices");
    return res;
  };

  const first = await page(1);
  const rows = [...(first.data ?? [])];
  const totalPages = first.pagination?.totalPages ?? 1;
  if (totalPages > 1) {
    const rest = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, i) => page(i + 2)),
    );
    for (const r of rest) rows.push(...(r.data ?? []));
  }
  return rows;
}
