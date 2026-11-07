/**
 * Layer 4 of the four permission layers (Brief 9 E; contract amendment 1, "Layer 4 (record scope)"):
 * tenant entitlement -> user module access -> role -> RECORD SCOPE. Layers 1 to 3 are SW's
 * (src/middlewares/module-switch.ts and its access layer). Layer 4 is a check in each Module's own
 * service; this is sales'. Platform supplies only the refusal type and its code, and imports no
 * Module.
 *
 * Sales' record scope: a user acts on a sales record (a Deal, a Listing, a title chain, a hold)
 * only when the record's Unit is in their scope.
 * - A Company admin (and a global admin acting in a Company) is scoped to the whole Company.
 * - Any other user is scoped to the Buildings they are assigned to (StaffAssignment, hydrated onto
 *   the request by `authenticate` as `buildingIds`). A Unit in no Building (a plot) is outside every
 *   Building scope: it fails closed.
 * Another Company's record is never in scope; the services already answer it as "not found",
 * which says nothing about whether it exists, and that is kept.
 *
 * Today /admin/sales is mounted behind the ADMIN role (src/routes/admin/index.ts), so every caller
 * is Company-wide and nothing a user sees changes. The layer is in the service so that opening a
 * sales screen to a manager cannot widen what they reach.
 */
import type { Prisma } from "@prisma/client";
import { ForbiddenError } from "@/utils/errors";

type Db = Prisma.TransactionClient;

// ----- STUB: SW's layer-4 refusal (brief 9 SW) -----
// SW's tip (spike/b9-sw-module-switch) had no refusal type for layer 4 when this was written. At
// integration, replace this block with an import of SW's type and code, and delete it. The class
// keeps the shape a refusal needs: an HTTP status (403), a stable code, and the layer it comes from.
export const RECORD_SCOPE_REFUSAL_CODE = "ACCESS_RECORD_SCOPE";
export class RecordScopeRefused extends ForbiddenError {
  readonly code = RECORD_SCOPE_REFUSAL_CODE;
  readonly layer = 4 as const;
}
// ----- END STUB -----

/** Whose records a caller may act on: the whole Company (buildingIds null), or these Buildings only. */
export type SalesRecordScope = { companyId: string; buildingIds: string[] | null };

const COMPANY_WIDE_ROLES = new Set(["ADMIN", "GLOBAL_ADMIN"]);

/** The record scope of a signed-in user acting in a Company. */
export function salesRecordScope(user: { role?: string | null; buildingIds?: string[] | null } | null | undefined, companyId: string): SalesRecordScope {
  if (user?.role && COMPANY_WIDE_ROLES.has(user.role)) return { companyId, buildingIds: null };
  return { companyId, buildingIds: [...new Set(user?.buildingIds ?? [])] };
}

/** Refuses (layer 4) a sales record whose Unit is outside the caller's scope. */
export async function assertSalesRecordInScope(db: Db, scope: SalesRecordScope, record: { unitId: string; what: string }): Promise<void> {
  if (scope.buildingIds === null) return;
  const unit = await db.unit.findFirst({ where: { id: record.unitId, companyId: scope.companyId }, select: { id: true, buildingId: true } });
  if (!unit || !unit.buildingId || !scope.buildingIds.includes(unit.buildingId)) {
    throw new RecordScopeRefused(`You are not assigned to the building of ${record.what}`);
  }
}
