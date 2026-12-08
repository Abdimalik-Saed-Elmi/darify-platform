import type { AssocAuditRequest } from "../domain/assoc-building-door";

/**
 * THE APPLICATION SERVICES OF THE ASSOCIATION'S BUILDING DOOR ON NESTJS (issue #110): the four no-money routes of
 * /associations/buildings/:buildingId - the periods read, the PATCH of the attachment's governance fields (bylaws,
 * voting rule, quorum, founding date), and the shared parts and committee changes. Attach and end write the
 * Participation Quota schedule that levies are apportioned by, and stay on Express until Phase 3 (RUN.md section 4).
 *
 * The rules are the association services', reached through one port the module binds to its infrastructure.
 */
export type AssocDoorWrite<F> = {
  companyId: string;
  buildingId: string;
  /** The parsed body. */
  fields: F;
  /** The body as it arrived (after the legacy app's sanitiser): what the audit row carries as newData. */
  rawBody: unknown;
  /** The acting user's id, or null: who added or ended a row. */
  byUserId: string | null;
  audit: AssocAuditRequest;
};

export interface AssocBuildingDoorStore {
  readPeriods(companyId: string, buildingId: string): Promise<unknown[]>;
  /** The open period amended in place, its before-image read in the same transaction; answers the period as read after. */
  amend(input: AssocDoorWrite<Record<string, unknown>>): Promise<unknown>;
  /** Shared parts added to and ended on the open period; answers the period as read after. */
  changeSharedParts(input: AssocDoorWrite<{ add?: unknown[]; end?: unknown[] }>): Promise<unknown>;
  /** Committee terms added to and ended on the open period; answers the period as read after. */
  changeCommittee(input: AssocDoorWrite<{ add?: unknown[]; end?: unknown[] }>): Promise<unknown>;
}

export const ASSOC_BUILDING_DOOR_STORE = Symbol("ASSOC_BUILDING_DOOR_STORE");
export const READ_ASSOC_BUILDING_PERIODS = Symbol("READ_ASSOC_BUILDING_PERIODS");
export const AMEND_ASSOC_BUILDING_ATTACHMENT = Symbol("AMEND_ASSOC_BUILDING_ATTACHMENT");
export const CHANGE_ASSOC_SHARED_PARTS = Symbol("CHANGE_ASSOC_SHARED_PARTS");
export const CHANGE_ASSOC_COMMITTEE = Symbol("CHANGE_ASSOC_COMMITTEE");

export class ReadAssocBuildingPeriods {
  constructor(private readonly store: AssocBuildingDoorStore) {}
  execute(input: { companyId: string; buildingId: string }): Promise<unknown[]> {
    return this.store.readPeriods(input.companyId, input.buildingId);
  }
}

export class AmendAssocBuildingAttachment {
  constructor(private readonly store: AssocBuildingDoorStore) {}
  execute(input: AssocDoorWrite<Record<string, unknown>>): Promise<unknown> {
    return this.store.amend(input);
  }
}

export class ChangeAssocSharedParts {
  constructor(private readonly store: AssocBuildingDoorStore) {}
  execute(input: AssocDoorWrite<{ add?: unknown[]; end?: unknown[] }>): Promise<unknown> {
    return this.store.changeSharedParts(input);
  }
}

export class ChangeAssocCommittee {
  constructor(private readonly store: AssocBuildingDoorStore) {}
  execute(input: AssocDoorWrite<{ add?: unknown[]; end?: unknown[] }>): Promise<unknown> {
    return this.store.changeCommittee(input);
  }
}
