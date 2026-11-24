"use client";

import type { QueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";

/** A Unit that already has another active Owner (409 from the bulk endpoint). */
export type BulkAssignConflict = {
  unitId: string;
  unitNumber: string;
  building: { id: string; name: string };
  ownershipId: string;
  currentOwner: { id: string; name: string; email: string };
};

export type BulkAssignResult = {
  created: number;
  reassigned: number;
  skipped: number;
};

export type BulkAssignOutcome =
  | { kind: "done"; result: BulkAssignResult }
  | { kind: "conflicts"; conflicts: BulkAssignConflict[] };

/**
 * POST /owners/:ownerId/ownerships/bulk. Returns `conflicts` (nothing created)
 * when some Units have another Owner and `confirmReassign` is false.
 */
export async function bulkAssignUnitsToOwner(
  ownerId: string,
  body: { unitIds: string[]; startDate?: string; confirmReassign?: boolean },
): Promise<BulkAssignOutcome> {
  const res = await apiFetch<BulkAssignResult>(
    `/api/v1/admin/owners/${ownerId}/ownerships/bulk`,
    { method: "POST", body: JSON.stringify(body) },
  );
  if (res.status === 409 && res.code === "UNITS_ALREADY_OWNED") {
    return {
      kind: "conflicts",
      conflicts: (res.details?.conflicts ?? []) as BulkAssignConflict[],
    };
  }
  if (!res.success || !res.data) throw new Error(formatApiError(res.error));
  return { kind: "done", result: res.data };
}

export function bulkAssignSummary(r: BulkAssignResult): string {
  const parts = [`${r.created} unit${r.created === 1 ? "" : "s"} assigned`];
  if (r.reassigned) parts.push(`${r.reassigned} reassigned`);
  if (r.skipped) parts.push(`${r.skipped} already owned`);
  return parts.join(" · ");
}

export function invalidateAfterBulkAssign(
  queryClient: QueryClient,
  ownerId: string,
) {
  queryClient.invalidateQueries({ queryKey: ["unit-assignments"] });
  queryClient.invalidateQueries({ queryKey: ["unit-assignment-detail"] });
  queryClient.invalidateQueries({ queryKey: ["owners"] });
  queryClient.invalidateQueries({ queryKey: ["owner-ledger", ownerId] });
}
