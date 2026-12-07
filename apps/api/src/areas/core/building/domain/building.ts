/**
 * THE BUILDING, AS THE DOMAIN SEES IT (issue #107, P2-09: the building edits move to NestJS).
 *
 * A Building is a structure on a Property (CONTEXT.md); it is part of the shared core. This file is the
 * domain layer of src/areas/core/building: it imports nothing - no NestJS, no Prisma, no Express, nothing
 * HTTP (ADR-057's dependency rule, src/architecture/layer-rule.ts).
 */

/**
 * A stored Building row as the Prisma client returns it. Its columns are the schema's and its omissions
 * the client's (the ADR-018 omit, the PostgreSQL translation omit), so it is carried as the record it is:
 * the frozen responses and the audit images are exactly what the Express handler wrote.
 */
export type BuildingRecord = Record<string, unknown> & { id: string; name: string; isActive: boolean };

export type BuildingRuleCode = "NOT_PERMITTED" | "BUILDING_ACCESS_DENIED" | "COMPANY_READ_ONLY" | "NOT_FOUND" | "HAS_DEPENDENCIES";

/** A refusal by rule, with the HTTP status a caller that speaks HTTP answers it with. */
export class BuildingRuleError extends Error {
  constructor(
    readonly code: BuildingRuleCode,
    message: string,
    readonly statusCode = 400,
    readonly reason?: string,
  ) {
    super(message);
    this.name = "BuildingRuleError";
  }
}

/** The words of the manager-scope refusal, as denyIfManagerBuildingDenied (src/utils/manager-scope.ts) answers it. */
export const BUILDING_ACCESS_DENIED = "Building not in your assignments";

/** Toggling flips the status, and nothing else: an inactive Building becomes active and an active one inactive. */
export function toggledStatus(isActive: boolean): boolean {
  return !isActive;
}

/** What still stands on a Building: the live rows that keep it from being deleted (#107, B6). */
export type BuildingDependencies = { staffAssignments: number; units: number; maintenanceRequests: number };

/** A Building may be deleted only when nothing stands on it: no active staff assignment, no live unit, no live maintenance request. */
export function hasDependencies(d: BuildingDependencies): boolean {
  return d.staffAssignments > 0 || d.units > 0 || d.maintenanceRequests > 0;
}

/** The refusal of a delete while something stands on the Building, carrying the counts the answer names. */
export class BuildingHasDependenciesError extends BuildingRuleError {
  constructor(readonly dependencies: BuildingDependencies) {
    super("HAS_DEPENDENCIES", "remove dependencies first", 400);
    this.name = "BuildingHasDependenciesError";
  }
}
