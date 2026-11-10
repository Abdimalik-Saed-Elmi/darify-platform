// Follows: app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api.ts (route-local data hooks, pattern 24)
// The reads every payments / arrears / statement / reconciliation screen shares. Nothing here computes money.
"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  levyKeys,
  type AssociationRead,
  type LevyPaymentRow,
  type LevyRow,
} from "./levy-types";

const enc = encodeURIComponent;

/** Paths. The paths are not one family: levies are under /assoc/associations, payments and the rest under /associations. */
export const levyPaths = {
  association: (id: string) => `/api/v1/admin/associations/${enc(id)}`,
  payments: (id: string) => `/api/v1/admin/associations/${enc(id)}/levy-payments`,
  payment: (id: string, paymentId: string) => `/api/v1/admin/associations/${enc(id)}/levy-payments/${enc(paymentId)}`,
  receipt: (id: string, paymentId: string) => `/api/v1/admin/associations/${enc(id)}/levy-payments/${enc(paymentId)}/receipt`,
  levies: (id: string) => `/api/v1/admin/assoc/associations/${enc(id)}/levies`,
  arrears: (id: string, asOf?: string) => `/api/v1/admin/associations/${enc(id)}/arrears${asOf ? `?asOf=${enc(asOf)}` : ""}`,
  statement: (id: string, from: string, to: string) =>
    `/api/v1/admin/associations/${enc(id)}/statement?${new URLSearchParams({ from, to })}`,
  reconciliations: (id: string) => `/api/v1/admin/associations/${enc(id)}/reconciliations`,
  unresolved: (id: string) => `/api/v1/admin/associations/${enc(id)}/reconciliations/unresolved`,
};

export const ASSOCIATIONS_HREF = "/dashboard/admin/associations";
export const levyHref = {
  association: (id: string) => `${ASSOCIATIONS_HREF}/${id}`,
  payments: (id: string) => `${ASSOCIATIONS_HREF}/payments?association=${id}`,
  recordPayment: (id: string) => `${ASSOCIATIONS_HREF}/${id}/levy-payments/record`,
  payment: (id: string, paymentId: string) => `${ASSOCIATIONS_HREF}/${id}/levy-payments/${paymentId}`,
  arrears: (id: string) => `${ASSOCIATIONS_HREF}/arrears?association=${id}`,
  statement: (id: string) => `${ASSOCIATIONS_HREF}/statements?association=${id}`,
  reconciliation: (id: string) => `${ASSOCIATIONS_HREF}/reconciliation?association=${id}`,
  levies: (id: string) => `${ASSOCIATIONS_HREF}/${id}/levies`,
  /** The existing admin report (Brief 8 E); it takes its ids typed by hand. */
  ownerStatementReport: "/dashboard/admin/reports/association-owner-statement",
};

export function useAssociation(id: string) {
  return useQuery({
    queryKey: levyKeys.association(id),
    enabled: !!id,
    queryFn: async () => {
      const res = await apiFetch<AssociationRead>(levyPaths.association(id));
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch association");
      if (!res.data) throw new Error("Association not found");
      return res.data;
    },
  });
}

/** Every payment of the association, cancelled ones included (the API's default). */
export function useLevyPayments(id: string) {
  return useQuery({
    queryKey: levyKeys.payments(id),
    enabled: !!id,
    queryFn: async () => {
      const res = await apiFetch<LevyPaymentRow[]>(levyPaths.payments(id));
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
  });
}

export function useLevies(id: string) {
  return useQuery({
    queryKey: levyKeys.levies(id),
    enabled: !!id,
    queryFn: async () => {
      const res = await apiFetch<LevyRow[]>(levyPaths.levies(id));
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
  });
}

/** Company users, to turn a recorder's id into a name (round-9 R9-4 default). */
export function useCompanyUserNames() {
  return useQuery({
    queryKey: ["admin-company-users"],
    queryFn: async () => {
      const res = await apiFetch<{ id: string; name?: string | null; firstName?: string | null; lastName?: string | null; email?: string | null }[]>(
        "/api/v1/admin/users",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
    staleTime: 60_000,
  });
}

/** Owners of the association by Person id, as the association read names them (R9-2: no persons endpoint). */
export function ownerNameMap(association: AssociationRead | undefined, extra: { personId: string; name: string }[] = []) {
  const m = new Map<string, string>();
  for (const e of extra) if (e.name) m.set(e.personId, e.name);
  for (const u of association?.units ?? []) for (const o of u.owners) if (o.personId && o.name) m.set(o.personId, o.name);
  return m;
}

export function useOwnerOptions(association: AssociationRead | undefined) {
  return useMemo(() => {
    const m = ownerNameMap(association);
    return [...m].map(([personId, name]) => ({ personId, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [association]);
}

/** Payment methods by id (the same read and key as PaymentMethodSelect), to name a payment's method. */
export function usePaymentMethodNames() {
  return useQuery({
    queryKey: ["financial-payment-methods"],
    queryFn: async () => {
      const res = await apiFetch<{ id: string; name: string; isActive?: boolean }[]>("/api/v1/admin/financial/payment-methods");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
    staleTime: 60_000,
  });
}
