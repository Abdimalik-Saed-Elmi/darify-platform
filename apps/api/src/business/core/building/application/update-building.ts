import {
  BuildingRuleError,
  buildingEditColumns,
  countryAfterEdit,
  HEAD_OFFICE_TAKEN,
  isEmptyEdit,
  type BuildingEdit,
  type BuildingEditColumns,
  type BuildingPinChange,
  type BuildingPinReading,
  type BuildingRecord,
} from "../domain/building";
import {
  assertCompanyWritable,
  assertMayEditBuilding,
  type BuildingActor,
  type BuildingAuditContext,
  type BuildingCompanyWritability,
} from "./building-access";

/**
 * EDIT A BUILDING - the application service behind PUT /buildings/:buildingId (issue #107, B5), on
 * /api/v1/admin/buildings, /api/v1/manager/buildings and the legacy /api/v1/admin/branches alias.
 *
 * Extracted from the Express handler updateBuilding (BuildingController.ts, deleted with its three
 * registrations in the same PR), with its order kept: the live Building is read (404), a second head office
 * refused, a pin checked against the country the Building will have - every refusal before anything is
 * saved - then the columns written, the Address synced from them and the address fields rebuilt (ADR-029,
 * the ADR-018 shim), the pin applied to the Address, THEN the audit row, with no transaction: a failing
 * audit write leaves the Building edited and fails the call, which the write comparator pins (scenario
 * partial-failure-audit-write). Nothing is deleted.
 *
 * Permission and the Company's writability are asked here as well as in the route (building-access.ts);
 * so is the request schema's one rule a caller without it could break - an edit carries at least one field.
 */
export interface BuildingEditRepository {
  /** The Building with this id in this Company that is not soft-deleted, or null. */
  findLive(companyId: string, buildingId: string): Promise<BuildingRecord | null>;
  /** Whether another live Building of the Company is its head office. */
  hasOtherHeadOffice(companyId: string, buildingId: string): Promise<boolean>;
  /** Refuses a pin (PIN_INVALID, PIN_OUT_OF_COUNTRY; 400) against the country given, else the Company's. */
  checkPin(companyId: string, pin: BuildingPinReading, country: string | null | undefined): Promise<void>;
  /** Writes the columns, syncs the Address from them, and returns the row as the frozen response carries it. */
  update(buildingId: string, columns: BuildingEditColumns): Promise<BuildingRecord>;
  /** Sets, replaces or (null) clears the pin on the Building's Address; the reading before and after. */
  applyPin(companyId: string, buildingId: string, pin: BuildingPinReading | null, managerBuildingIds?: string[]): Promise<BuildingPinChange>;
}
export interface BuildingEditAuditTrail {
  buildingUpdated(before: BuildingRecord, after: BuildingRecord, ctx: BuildingAuditContext, change: { updatedFields: string[]; pin: BuildingPinChange | null }): Promise<void>;
}

export const UPDATE_BUILDING = Symbol("UPDATE_BUILDING");

export type UpdateBuildingInput = {
  actor: BuildingActor;
  companyId: string;
  buildingId: string;
  edit: BuildingEdit;
  /** The keys the caller sent (the audit row's updatedFields); the edit's own keys when not given. */
  sentFields?: string[];
  ipAddress?: string;
  userAgent?: string;
};

export class UpdateBuilding {
  constructor(
    private readonly buildings: BuildingEditRepository,
    private readonly audit: BuildingEditAuditTrail,
    private readonly companies: BuildingCompanyWritability,
  ) {}

  /** Returns the edited row as the frozen response carries it. */
  async execute(input: UpdateBuildingInput): Promise<BuildingRecord> {
    const { edit, companyId, buildingId } = input;
    assertMayEditBuilding(input.actor, companyId, buildingId);
    if (isEmptyEdit(edit)) throw new BuildingRuleError("EMPTY_EDIT", "At least one field is required", 400);
    await assertCompanyWritable(this.companies, companyId);

    const before = await this.buildings.findLive(companyId, buildingId);
    if (!before) throw new BuildingRuleError("NOT_FOUND", "not found", 404);
    if (edit.isHeadOffice === true && (await this.buildings.hasOtherHeadOffice(companyId, buildingId))) {
      throw new BuildingRuleError("HEAD_OFFICE_TAKEN", HEAD_OFFICE_TAKEN, 400);
    }
    if (edit.pin) await this.buildings.checkPin(companyId, edit.pin, countryAfterEdit(edit, before.country as string | null | undefined));

    const after = await this.buildings.update(buildingId, buildingEditColumns(edit));
    const pin = edit.pin !== undefined ? await this.buildings.applyPin(companyId, buildingId, edit.pin, input.actor.managerBuildingIds) : null;
    await this.audit.buildingUpdated(
      before,
      after,
      { companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent },
      { updatedFields: input.sentFields ?? Object.keys(edit), pin },
    );
    return after;
  }
}
