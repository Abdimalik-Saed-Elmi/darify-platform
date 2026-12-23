import { BuildingHasDependenciesError, BuildingRuleError, hasDependencies, type BuildingDependencies, type BuildingRecord } from "../domain/building";
import {
  assertCompanyWritable,
  assertMayEditBuilding,
  type BuildingActor,
  type BuildingAuditContext,
  type BuildingCompanyWritability,
} from "./building-access";

/**
 * DELETE A BUILDING - the application service behind DELETE /buildings/:buildingId (issue #107, B6), on
 * /api/v1/admin/buildings, /api/v1/manager/buildings and the legacy /api/v1/admin/branches alias.
 *
 * Extracted from the Express handler deleteBuilding (BuildingController.ts, deleted with its three
 * registrations in the same PR), with its order kept: the live Building is read, what stands on it counted
 * (a refusal while anything does), the Building soft-deleted and its Property and Address flagged with it
 * (ADR-030), THEN the audit row is written, with no transaction - a failing audit write leaves the Building
 * deleted and fails the call, which the write comparator pins (scenario partial-failure-audit-write).
 * Nothing is hard-deleted.
 *
 * Permission and the Company's writability are asked here as well as in the route (building-access.ts).
 */
export interface BuildingDeletionRepository {
  /** The Building with this id in this Company that is not soft-deleted, or null. */
  findLive(companyId: string, buildingId: string): Promise<BuildingRecord | null>;
  /** Live units on the Building (core's own model). */
  countLiveUnits(buildingId: string): Promise<number>;
  /** Sets isDeleted, and flags the Building's Property and Address deleted with it. */
  softDelete(buildingId: string): Promise<void>;
}
/**
 * What Property Management still has on the Building: active staff assignments and live maintenance
 * requests. They are pm's models, which core may not read, so pm implements this port
 * (src/business/pm/building-dependents.ts) and the composition root passes it in.
 */
export interface BuildingPmDependents {
  count(buildingId: string): Promise<{ staffAssignments: number; maintenanceRequests: number }>;
}
export interface BuildingDeletionAuditTrail {
  buildingDeleted(before: BuildingRecord, ctx: BuildingAuditContext): Promise<void>;
}

export const DELETE_BUILDING = Symbol("DELETE_BUILDING");

export type DeleteBuildingInput = {
  actor: BuildingActor;
  companyId: string;
  buildingId: string;
  ipAddress?: string;
  userAgent?: string;
};

export class DeleteBuilding {
  constructor(
    private readonly buildings: BuildingDeletionRepository,
    private readonly audit: BuildingDeletionAuditTrail,
    private readonly companies: BuildingCompanyWritability,
    private readonly pm: BuildingPmDependents,
  ) {}

  /** Returns the row as it was before the delete (the audit image). */
  async execute(input: DeleteBuildingInput): Promise<BuildingRecord> {
    assertMayEditBuilding(input.actor, input.companyId, input.buildingId);
    await assertCompanyWritable(this.companies, input.companyId);
    const before = await this.buildings.findLive(input.companyId, input.buildingId);
    if (!before) throw new BuildingRuleError("NOT_FOUND", "not found", 404);
    const [units, pm] = await Promise.all([this.buildings.countLiveUnits(input.buildingId), this.pm.count(input.buildingId)]);
    const dependencies: BuildingDependencies = { staffAssignments: pm.staffAssignments, units, maintenanceRequests: pm.maintenanceRequests };
    if (hasDependencies(dependencies)) throw new BuildingHasDependenciesError(dependencies);
    await this.buildings.softDelete(input.buildingId);
    await this.audit.buildingDeleted(before, { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent });
    return before;
  }
}
