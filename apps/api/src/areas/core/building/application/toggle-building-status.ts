import { BuildingRuleError, toggledStatus, type BuildingRecord } from "../domain/building";
import {
  assertCompanyWritable,
  assertMayEditBuilding,
  type BuildingActor,
  type BuildingAuditContext,
  type BuildingCompanyWritability,
} from "./building-access";

/**
 * TOGGLE A BUILDING'S STATUS - the application service behind PATCH .../toggle-status (issue #107, B4),
 * on /api/v1/admin/buildings, /api/v1/manager/buildings and the legacy /api/v1/admin/branches alias.
 *
 * Extracted from the Express handler toggleBuildingStatus (BuildingController.ts, deleted with its three
 * registrations in the same PR), with its order kept: the live Building is read, its isActive flipped,
 * THEN the audit row is written, with no transaction - a failing audit write leaves the Building toggled
 * and fails the call, which the write comparator pins (scenario partial-failure-audit-write).
 *
 * Permission and the Company's writability are asked here as well as in the route (building-access.ts).
 */
export interface BuildingStatusRepository {
  /** The Building with this id in this Company that is not soft-deleted, or null. */
  findLive(companyId: string, buildingId: string): Promise<BuildingRecord | null>;
  /** Sets isActive and returns the row as the frozen response carries it (address fields rebuilt, ADR-018). */
  setActive(buildingId: string, isActive: boolean): Promise<BuildingRecord>;
}
export interface BuildingStatusAuditTrail {
  buildingStatusToggled(before: BuildingRecord, after: BuildingRecord, ctx: BuildingAuditContext): Promise<void>;
}

export const TOGGLE_BUILDING_STATUS = Symbol("TOGGLE_BUILDING_STATUS");

export type ToggleBuildingStatusInput = {
  actor: BuildingActor;
  companyId: string;
  buildingId: string;
  ipAddress?: string;
  userAgent?: string;
};

export class ToggleBuildingStatus {
  constructor(
    private readonly buildings: BuildingStatusRepository,
    private readonly audit: BuildingStatusAuditTrail,
    private readonly companies: BuildingCompanyWritability,
  ) {}

  async execute(input: ToggleBuildingStatusInput): Promise<BuildingRecord> {
    assertMayEditBuilding(input.actor, input.companyId, input.buildingId);
    await assertCompanyWritable(this.companies, input.companyId);
    const before = await this.buildings.findLive(input.companyId, input.buildingId);
    if (!before) throw new BuildingRuleError("NOT_FOUND", "not found", 404);
    const after = await this.buildings.setActive(input.buildingId, toggledStatus(before.isActive));
    await this.audit.buildingStatusToggled(before, after, { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent });
    return after;
  }
}
