import type { SalesDoorUser } from "../domain/sales-building-door";

/**
 * THE APPLICATION SERVICES OF SALES' BUILDING DOOR ON NESTJS (issue #110): the four no-money routes of
 * /sales/buildings/:buildingId - the periods read, the end of the period, and the building-level title chain and its
 * evidence. Attach and PATCH write costMinor and askingPriceMinor and stay on Express until Phase 3 (RUN.md section 4).
 *
 * The rules are sales' services', reached through one port the module binds to its infrastructure.
 */
export interface SalesBuildingDoorStore {
  /** assertBuilding, then readSalesBuildingPeriods. */
  readPeriods(companyId: string, buildingId: string): Promise<unknown[]>;
  /** endSalesBuilding in one transaction, then its audit row. */
  end(input: { companyId: string; buildingId: string; effectiveTo: Date; user: SalesDoorUser }): Promise<unknown>;
  /** The Company's own Person recorded first when an owner is "the Company", then createTitleChainsForBuilding in one transaction. */
  createTitleChains(input: { companyId: string; buildingId: string; chain: Record<string, unknown>; links: unknown[]; user: SalesDoorUser }): Promise<unknown>;
  /** addEvidenceForBuilding in one transaction. */
  addTitleEvidence(input: { companyId: string; buildingId: string; evidence: Record<string, unknown>; user: SalesDoorUser }): Promise<unknown>;
}

export const SALES_BUILDING_DOOR_STORE = Symbol("SALES_BUILDING_DOOR_STORE");
export const READ_SALES_BUILDING_PERIODS = Symbol("READ_SALES_BUILDING_PERIODS");
export const END_SALES_BUILDING = Symbol("END_SALES_BUILDING");
export const CREATE_BUILDING_TITLE_CHAINS = Symbol("CREATE_BUILDING_TITLE_CHAINS");
export const ADD_BUILDING_TITLE_EVIDENCE = Symbol("ADD_BUILDING_TITLE_EVIDENCE");

export class ReadSalesBuildingPeriods {
  constructor(private readonly store: SalesBuildingDoorStore) {}
  execute(input: { companyId: string; buildingId: string }): Promise<unknown[]> {
    return this.store.readPeriods(input.companyId, input.buildingId);
  }
}

export class EndSalesBuilding {
  constructor(private readonly store: SalesBuildingDoorStore) {}
  execute(input: { companyId: string; buildingId: string; effectiveTo: Date; user: SalesDoorUser }): Promise<unknown> {
    return this.store.end(input);
  }
}

export class CreateBuildingTitleChains {
  constructor(private readonly store: SalesBuildingDoorStore) {}
  execute(input: { companyId: string; buildingId: string; chain: Record<string, unknown>; links: unknown[]; user: SalesDoorUser }): Promise<unknown> {
    return this.store.createTitleChains(input);
  }
}

export class AddBuildingTitleEvidence {
  constructor(private readonly store: SalesBuildingDoorStore) {}
  execute(input: { companyId: string; buildingId: string; evidence: Record<string, unknown>; user: SalesDoorUser }): Promise<unknown> {
    return this.store.addTitleEvidence(input);
  }
}
