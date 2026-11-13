"use client";

// Follows: app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api.ts (route-local data hooks, pattern 24)
// Reads for the deal screens. A deal returns ids only (R9-2), so unit, listing, user and party names are resolved here from
// existing endpoints; a party that no endpoint names stays unresolved and the screen says so (never an id as a display).

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { dealKeys, type DealRow, type DealView, type ListingRead, type UnitRead } from "./deal-types";

const enc = encodeURIComponent;
const API = "/api/v1/admin";

export const dealPaths = {
  deals: `${API}/sales/deals`,
  deal: (id: string) => `${API}/sales/deals/${enc(id)}`,
  reserve: (id: string) => `${API}/sales/deals/${enc(id)}/reserve`,
  withdraw: (id: string) => `${API}/sales/deals/${enc(id)}/withdraw`,
  fallThrough: (id: string) => `${API}/sales/deals/${enc(id)}/fall-through`,
  forfeit: (id: string) => `${API}/sales/deals/${enc(id)}/forfeit`,
  startClosing: (id: string) => `${API}/sales/deals/${enc(id)}/start-closing`,
  close: (id: string) => `${API}/sales/deals/${enc(id)}/close`,
  depositCorrection: (id: string) => `${API}/sales/deals/${enc(id)}/deposit-correction`,
  handover: (unitId: string) => `${API}/units/${enc(unitId)}/handover`,
  listings: `${API}/sales/listings?state=LISTED&limit=100`,
  listing: (id: string) => `${API}/sales/listings/${enc(id)}`,
  unit: (id: string) => `${API}/units/${enc(id)}`,
  unitHistory: (id: string) => `${API}/units/${enc(id)}/history`,
  associations: `${API}/associations`,
  association: (id: string) => `${API}/associations/${enc(id)}`,
  users: `${API}/users`,
  dealRecord: (id: string) => `${API}/sales/title/deals/${enc(id)}/double-sale`,
};

export function useDeals() {
  return useQuery({
    queryKey: dealKeys.list,
    queryFn: async () => {
      const res = await apiFetch<DealRow[]>(dealPaths.deals);
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to load deals");
      return res.data ?? [];
    },
    staleTime: 30_000,
  });
}

export function useDeal(id: string) {
  return useQuery({
    queryKey: dealKeys.one(id),
    enabled: !!id,
    queryFn: async () => {
      const res = await apiFetch<DealView>(dealPaths.deal(id));
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch deal");
      if (!res.data) throw new Error("Deal not found");
      return res.data;
    },
  });
}

/** The open listings an offer can be made on. */
export function useOpenListings() {
  return useQuery({
    queryKey: ["sales-listings", "listed"],
    queryFn: async () => {
      const res = await apiFetch<ListingRead[]>(dealPaths.listings);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
  });
}

export function useListing(id: string | undefined) {
  return useQuery({
    queryKey: ["sales-listing", id],
    enabled: !!id,
    queryFn: async () => {
      const res = await apiFetch<ListingRead>(dealPaths.listing(id!));
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? null;
    },
  });
}

/** Unit number and building for each distinct unit id. A plot has no building (ADR-028). */
export function useUnitLabels(unitIds: string[]) {
  const key = [...new Set(unitIds)].sort();
  return useQuery({
    queryKey: ["deal-unit-labels", key],
    enabled: key.length > 0,
    queryFn: async () => {
      const out: Record<string, UnitRead> = {};
      await Promise.all(
        key.map(async (id) => {
          const res = await apiFetch<UnitRead>(dealPaths.unit(id));
          if (res.success && res.data) out[id] = res.data;
        }),
      );
      return out;
    },
    staleTime: 60_000,
  });
}

export const unitLabel = (u: UnitRead | undefined) => (u ? [u.building?.name, u.unitNumber].filter(Boolean).join(" · ") : "");

/** Company users, to turn a user id into a name (round-9 R9-4 default). */
export function useCompanyUserNames() {
  return useQuery({
    queryKey: ["admin-company-users"],
    queryFn: async () => {
      const res = await apiFetch<{ id: string; name?: string | null; firstName?: string | null; lastName?: string | null; email?: string | null }[]>(dealPaths.users);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
    staleTime: 60_000,
  });
}

export function userName(users: { id: string; name?: string | null; firstName?: string | null; lastName?: string | null; email?: string | null }[] | undefined, id: string | null | undefined) {
  if (!id) return "";
  const u = users?.find((x) => x.id === id);
  if (!u) return "";
  return u.name || [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || "";
}

type PersonName = { personId: string; name: string; /** Owns the unit now (history row active, not ended); set by useUnitOwners only. */ current?: boolean };

/** Every association owner by Person id: the only Person names an endpoint gives away from a unit (R9-2). */
export function useAssociationOwners() {
  return useQuery({
    queryKey: ["deal-association-owners"],
    queryFn: async (): Promise<PersonName[]> => {
      const list = await apiFetch<{ id: string }[]>(dealPaths.associations);
      if (!list.success) return [];
      const out: PersonName[] = [];
      await Promise.all(
        (list.data ?? []).map(async (a) => {
          const r = await apiFetch<{ units?: { owners?: { personId: string | null; name: string | null }[] }[] }>(dealPaths.association(a.id));
          if (!r.success) return;
          for (const u of r.data?.units ?? []) for (const o of u.owners ?? []) if (o.personId && o.name) out.push({ personId: o.personId, name: o.name });
        }),
      );
      return out;
    },
    staleTime: 60_000,
  });
}

/** Current and past owners of one unit, by Person id, from its history. */
export function useUnitOwners(unitIds: string[]) {
  const key = [...new Set(unitIds)].sort();
  return useQuery({
    queryKey: ["deal-unit-owners", key],
    enabled: key.length > 0,
    queryFn: async (): Promise<PersonName[]> => {
      const out: PersonName[] = [];
      await Promise.all(
        key.map(async (id) => {
          const r = await apiFetch<{ ownerships?: { personId: string | null; name: string | null; isActive?: boolean; endDate?: string | null }[] }>(dealPaths.unitHistory(id));
          if (!r.success) return;
          for (const o of r.data?.ownerships ?? []) if (o.personId && o.name) out.push({ personId: o.personId, name: o.name, current: o.isActive !== false && !o.endDate });
        }),
      );
      return out;
    },
    staleTime: 30_000,
  });
}

/** personId -> name from the association owners and the deals' units' owners. A person no endpoint names is absent. */
export function usePartyNames(unitIds: string[]) {
  const assoc = useAssociationOwners();
  const units = useUnitOwners(unitIds);
  const names = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of [...(assoc.data ?? []), ...(units.data ?? [])]) m.set(p.personId, p.name);
    return m;
  }, [assoc.data, units.data]);
  return { names, isLoading: assoc.isLoading || units.isLoading, assocOwners: assoc.data ?? [], unitOwners: units.data ?? [] };
}

export type HandoverMark = { saleRef: string; from: string; to: string; transferDate: string };

/** The handover recorded for this sale on the unit's history, if any (the history event carries `handover.saleRef`). */
export function useDealHandover(unitId: string | undefined, dealId: string) {
  return useQuery({
    queryKey: ["unit-history", unitId],
    enabled: !!unitId,
    queryFn: async (): Promise<HandoverMark | null> => {
      const r = await apiFetch<{ events?: { handover: HandoverMark | null }[] }>(dealPaths.unitHistory(unitId!));
      if (!r.success) throw new Error(formatApiError(r.error));
      return (r.data?.events ?? []).map((e) => e.handover).find((h) => h && h.saleRef === dealId) ?? null;
    },
  });
}

export type DealParties = { buyer: string; seller: string; unitNumber: string };

/**
 * The buyer, seller and unit number of each deal, from the existing double-sale preview (GET /sales/title/deals/:id/double-sale),
 * whose `record.thisSale` names both Persons by id even when neither is yet an owner. A read only: nothing is held or raised.
 */
export function useDealParties(dealIds: string[]) {
  const key = [...new Set(dealIds)].sort();
  return useQuery({
    queryKey: ["deal-parties", key],
    enabled: key.length > 0,
    queryFn: async () => {
      const out: Record<string, DealParties> = {};
      await Promise.all(
        key.map(async (id) => {
          const r = await apiFetch<{ record?: { thisSale?: { unitNumber: string | null; buyer?: { name: string | null }; seller?: { name: string | null } | null } } }>(dealPaths.dealRecord(id));
          const t = r.success ? r.data?.record?.thisSale : undefined;
          if (t) out[id] = { buyer: t.buyer?.name ?? "", seller: t.seller?.name ?? "", unitNumber: t.unitNumber ?? "" };
        }),
      );
      return out;
    },
    staleTime: 60_000,
  });
}
