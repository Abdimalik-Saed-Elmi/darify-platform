"use client";

// Follows: app/dashboard/admin/inventory/_components/stock-item-api.ts and
// app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api.ts (catalogue rows 34, 35;
// pattern 24: a route-local *-api.ts holds the types, the path builder, the query key and the hook).

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";

/** The Unit Event types the API writes (sukaan-api prisma `UnitEventType`). */
export type UnitHistoryEventType =
  | "OWNERSHIP_BEGAN"
  | "OWNERSHIP_ENDED"
  | "LEASED"
  | "LEASE_TERMINATED"
  | "LEASE_RENEWED"
  | "ROLE_ATTACHED"
  | "ROLE_DETACHED"
  | "CORRECTION"
  | "TITLE_EVIDENCE_RECORDED"
  | "DOUBLE_SALE_HOLD_RAISED"
  | "DOUBLE_SALE_HOLD_RESOLVED";

/** The Module (or core) whose record an event or role is about: a label, not a link. */
export type UnitHistoryModule = "core" | "pm" | "assoc" | "sales" | (string & {});

/** One role period of a Module on the Unit, folded from its role events. Never deleted: a detach sets `effectiveTo`. */
export type UnitHistoryRole = {
  roleKind: string;
  module: UnitHistoryModule;
  ref: string;
  effectiveFrom: string;
  effectiveTo: string | null;
};

export type UnitHistoryOwnership = {
  ownershipId: string;
  personId: string | null;
  ownerId: string | null;
  name: string | null;
  ownerShare: number;
  startDate: string;
  endDate: string | null;
  isActive: boolean;
};

/** One Unit Event as `GET /admin/units/:unitId/history` returns it (`authorisedByPersonId` is not returned: R9-4). */
export type UnitHistoryEvent = {
  id: string;
  occurredOn: string;
  type: UnitHistoryEventType;
  module: UnitHistoryModule;
  sourceKind: string;
  sourceRef: string;
  text: string;
  handover: { saleRef: string; from: string; to: string; transferDate: string } | null;
};

export type UnitHistory = {
  unitId: string;
  roles: UnitHistoryRole[];
  ownerships: UnitHistoryOwnership[];
  leases: unknown[];
  events: UnitHistoryEvent[];
};

export function unitHistoryApiPath(unitId: string): string {
  return `/api/v1/admin/units/${unitId}/history`;
}

export function unitHistoryQueryKey(unitId: string) {
  return ["unit-history", unitId];
}

/** True when the Unit has, or ever had, an Association or Real Estate role (decision 3: the History section shows only then). */
export function hasAssociationOrSaleRole(history: UnitHistory): boolean {
  return history.roles.some((r) => r.module === "assoc" || r.module === "sales");
}

/** The Unit's whole history across the three lines, in one read (Brief 8 I). Administrators only: a manager's page does not ask it. */
export function useUnitHistory(unitId: string, enabled = true) {
  return useQuery({
    queryKey: unitHistoryQueryKey(unitId),
    enabled: enabled && !!unitId,
    queryFn: async () => {
      const res = await apiFetch<UnitHistory>(unitHistoryApiPath(unitId));
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load history");
      }
      return res.data;
    },
  });
}
