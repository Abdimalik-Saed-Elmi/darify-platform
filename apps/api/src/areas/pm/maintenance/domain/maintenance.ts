/**
 * PROPERTY MANAGEMENT'S MAINTENANCE REQUESTS (issue #163, P2-13): the rules that need no database.
 *
 * The routes moved from Express unchanged in behaviour (Phase 2 preserves Express behaviour). The one rule the
 * handlers held without reading anything is the manager's scope - utils/manager-scope.ts denyIfManagerBuildingDenied
 * and managerBuildingIdFilter - which reads only the scope requireManagerScope left on the request. utils/manager-scope
 * imports the Prisma client for its other helpers, so a presentation file may not import it (ADR-057); the two rules
 * are written here once more, branch for branch, and ../maintenance-scope.test.ts holds them to the originals.
 */

/** Who is asking: the user exactly as authenticate left them on the request (each field as it was, absent included). */
export type MaintenanceActor = { id?: string; email?: string; role?: string; name?: string };

/** The 403 denyIfManagerBuildingDenied answered, key for key. */
export const BUILDING_ACCESS_DENIED_BODY = {
  success: false,
  error: "Building not in your assignments",
  code: "BUILDING_ACCESS_DENIED",
} as const;

/**
 * denyIfManagerBuildingDenied's decision. `scope` is req.managerScope.buildingIds: undefined for an administrator
 * (no scope, never denied); for a manager, a Building outside it - or none at all - is denied.
 */
export function managerDenied(scope: readonly string[] | undefined, buildingId: string | null | undefined): boolean {
  if (!scope) return false;
  return !buildingId || !scope.includes(buildingId);
}

/**
 * managerBuildingIdFilter's answer: the `buildingId` a list query filters on, or `denied` when the Building asked for
 * is outside the manager's scope. An administrator gets the Building asked for, or no filter.
 */
export function managerBuildingFilter(
  scope: readonly string[] | undefined,
  requestedBuildingId?: string | null,
): { denied: true } | { value?: string | { in: string[] } } {
  if (!scope) return requestedBuildingId ? { value: requestedBuildingId } : {};
  if (requestedBuildingId) {
    if (!scope.includes(requestedBuildingId)) return { denied: true };
    return { value: requestedBuildingId };
  }
  return { value: scope.length === 1 ? scope[0] : { in: [...scope] } };
}
