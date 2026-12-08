import type { PmDoorActor, PmOwnerChoice } from "../domain/pm-building-door";

/**
 * THE APPLICATION SERVICES OF PROPERTY MANAGEMENT'S BUILDING DOOR ON NESTJS (issue #110): the two no-money routes
 * of /pm/buildings/:buildingId - the periods read, and the owner change. The other four (attach, units, end,
 * start) move billed Units and stay on Express until Phase 3 (RUN.md section 4, 8 Dec).
 *
 * The rules are pm's services', reached through one port the module binds to its infrastructure; these services
 * add nothing to them, so a job or an import that calls the pm service is held to exactly what the route is.
 */
export interface PmBuildingDoorStore {
  /** readPmBuildingPeriods: every period of the Building in Property Management, closed ones included. */
  readPeriods(companyId: string, buildingId: string): Promise<unknown[]>;
  /**
   * The owner change as POST .../attachment/owner made it: the owner resolved BEFORE the transaction (it may
   * record the Company's own Person), the period closed and opened in ONE transaction, the audit row after it.
   * Throws PmBuildingDoorRefusal for a rule's refusal; anything else is thrown on.
   */
  changeOwner(input: { companyId: string; buildingId: string; effectiveFrom: Date; choice: PmOwnerChoice; actor: PmDoorActor }): Promise<unknown>;
}

export const PM_BUILDING_DOOR_STORE = Symbol("PM_BUILDING_DOOR_STORE");
export const READ_PM_BUILDING_PERIODS = Symbol("READ_PM_BUILDING_PERIODS");
export const CHANGE_PM_BUILDING_OWNER = Symbol("CHANGE_PM_BUILDING_OWNER");

export class ReadPmBuildingPeriods {
  constructor(private readonly store: PmBuildingDoorStore) {}
  execute(input: { companyId: string; buildingId: string }): Promise<unknown[]> {
    return this.store.readPeriods(input.companyId, input.buildingId);
  }
}

export class ChangePmBuildingOwner {
  constructor(private readonly store: PmBuildingDoorStore) {}
  execute(input: { companyId: string; buildingId: string; effectiveFrom: Date; choice: PmOwnerChoice; actor: PmDoorActor }): Promise<unknown> {
    return this.store.changeOwner(input);
  }
}
