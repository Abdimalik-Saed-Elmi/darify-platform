/**
 * Layer 4 of the four permission layers for Property Management records (brief 14 D), by pattern
 * of sales' record scope (src/areas/sales/record-scope.ts), not by import: a check in pm's own
 * service, so that a job, an export or a bulk import that never passes a route is refused the same
 * way a request is. Platform supplies only the refusal type and its code (RECORD_NOT_IN_SCOPE, 404).
 *
 * pm's record scope: a user acts on a pm record (a Reservation) only when the record's Unit is in
 * their scope.
 * - A Company admin (and a global admin acting in a Company) is scoped to the whole Company.
 * - Any other user is scoped to the Buildings they are assigned to (StaffAssignment, hydrated onto
 *   the request by `authenticate` as `buildingIds`). A Unit in no Building (a plot) is outside every
 *   Building scope: it fails closed.
 * Another Company's record is never in scope; the services already answer it as "not found".
 *
 * Layers 1 to 3 for pm: pm has no module switch (ADR-027: every Company is entitled, and only the
 * whole-Company read-only lock applies, `requireWritableCompany` on the admin router), and the ADMIN
 * role is required by the admin router. This file is layer 4 only.
 */
import type { Prisma } from "@prisma/client";
import { RecordNotInScope } from "@/areas/platform/access/access-refusal";

type Db = Prisma.TransactionClient;

/** The Module named in pm's layer-4 refusals. */
const PM_MODULE = "pm";

/** Whose records a caller may act on: the whole Company (buildingIds null), or these Buildings only. */
export type PmRecordScope = { companyId: string; buildingIds: string[] | null };

const COMPANY_WIDE_ROLES = new Set(["ADMIN", "GLOBAL_ADMIN"]);

/** The record scope of a signed-in user acting in a Company. */
export function pmRecordScope(user: { role?: string | null; buildingIds?: string[] | null } | null | undefined, companyId: string): PmRecordScope {
  if (user?.role && COMPANY_WIDE_ROLES.has(user.role)) return { companyId, buildingIds: null };
  return { companyId, buildingIds: [...new Set(user?.buildingIds ?? [])] };
}

/** Refuses (layer 4) a pm record whose Unit is outside the caller's scope. */
export async function assertPmRecordInScope(db: Db, scope: PmRecordScope, record: { unitId: string; what: string }): Promise<void> {
  if (scope.buildingIds === null) return;
  const unit = await db.unit.findFirst({ where: { id: record.unitId, companyId: scope.companyId }, select: { id: true, buildingId: true } });
  // The refusal carries no detail about the record (`record.what` stays in the caller for its logs).
  if (!unit || !unit.buildingId || !scope.buildingIds.includes(unit.buildingId)) throw new RecordNotInScope(PM_MODULE);
}
