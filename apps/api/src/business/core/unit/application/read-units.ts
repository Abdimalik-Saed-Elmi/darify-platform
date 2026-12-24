import { buildingAccessDenied, buildingNotFound, unitNotFound, validationRefused, type Parser } from "../domain/unit";
import { assertBuildingInScope, assertMayUseUnits, isScoped, type UnitActor } from "./unit-access";
import type { CompanyCurrency, QueryFragment, UnitListFilter, UnitPmFacts, UnitRepository, UnitRow } from "./unit-ports";

/**
 * READ A COMPANY'S UNITS - the application services behind the four unit reads (issue #108): GET .../units and
 * GET .../units/:unitId on the three building-unit registrations, and GET /units and GET /units/:unitId on both
 * mounts.
 *
 * Extracted from listUnits, getUnitById (BuildingUnitController.ts), listCompanyUnits and makeGetCompanyUnitById
 * (UnitCompanyController.ts), deleted with their registrations in the same PR, with their order kept (the manager's
 * Building first, then the Building, then the query schema on the building list; the query schema FIRST on the
 * Company's list). Occupancy is Property Management's fact (ADR-005), so it is asked of pm through a port: the
 * occupancy filters, the include it is derived from, and the Units a PM period leaves outside it (Brief 17: out of
 * a manager's lists, and out of every lease-form picker).
 */

export const LIST_BUILDING_UNITS = Symbol("LIST_BUILDING_UNITS");
export const GET_BUILDING_UNIT = Symbol("GET_BUILDING_UNIT");
export const LIST_COMPANY_UNITS = Symbol("LIST_COMPANY_UNITS");
export const GET_COMPANY_UNIT = Symbol("GET_COMPANY_UNIT");

/** The list query both list routes read (unitListQuerySchema / companyUnitListQuerySchema's output). */
export type UnitListQuery = {
  search?: string;
  buildingId?: string;
  floorNumber?: number;
  status?: string;
  occupancy?: string;
  unitType?: string;
  unitTypeId?: string;
  forLeaseAssignment: boolean;
  includeUnitId?: string;
  page?: number;
  limit?: number;
};

/** The where's occupancy part, as both list handlers built it: a lease picker's vacant Units (plus its own), or the filter. */
function occupancyPart(pm: UnitPmFacts, q: UnitListQuery): QueryFragment | undefined {
  const vacantForLease = pm.occupancyWhere("VACANT");
  const filter = q.occupancy ?? q.status;
  if (q.forLeaseAssignment) return q.includeUnitId ? { OR: [vacantForLease, { id: q.includeUnitId }] } : vacantForLease;
  return filter ? pm.occupancyWhere(filter) : undefined;
}

/**
 * Brief 17: the Units to leave out. A manager's lists leave out his Buildings' Units outside Property Management;
 * the lease form's picker leaves out the Company's for an administrator too. The Unit the picker must keep is kept.
 */
async function outsidePm(pm: UnitPmFacts, actor: UnitActor, companyId: string, q: UnitListQuery): Promise<string[]> {
  const ids = isScoped(actor)
    ? await pm.unitIdsOutsidePm(companyId, actor.managerBuildingIds ?? [])
    : q.forLeaseAssignment
      ? await pm.unitIdsOutsidePm(companyId, null)
      : [];
  return ids.filter((id) => id !== q.includeUnitId);
}

export class ListBuildingUnits {
  constructor(
    private readonly units: UnitRepository,
    private readonly pm: UnitPmFacts,
  ) {}

  async execute(input: { actor: UnitActor; companyId: string; buildingId: string; query: unknown; parse: Parser<UnitListQuery> }): Promise<UnitRow[]> {
    const { actor, companyId, buildingId } = input;
    assertMayUseUnits(actor, companyId);
    assertBuildingInScope(actor, buildingId);
    if (!(await this.units.buildingInCompany(buildingId, companyId))) throw buildingNotFound();

    const parsed = input.parse(input.query);
    if (!parsed.ok) throw validationRefused(parsed.fieldErrors);
    const q = parsed.data;
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;

    const filter: UnitListFilter = {
      companyId,
      buildingId,
      occupancy: occupancyPart(this.pm, q),
      unitType: q.unitType,
      unitTypeId: q.unitTypeId,
      search: q.search,
      notIn: await outsidePm(this.pm, actor, companyId, q),
      skip: (page - 1) * limit,
      take: limit,
    };
    const rows = await this.units.listInBuilding(filter);
    return rows.map((u) => this.pm.withDerivedOccupancy(u));
  }
}

export class GetBuildingUnit {
  constructor(
    private readonly units: UnitRepository,
    private readonly pm: UnitPmFacts,
  ) {}

  async execute(input: { actor: UnitActor; companyId: string; buildingId: string; unitId: string }): Promise<UnitRow> {
    const { actor, companyId, buildingId, unitId } = input;
    assertMayUseUnits(actor, companyId);
    assertBuildingInScope(actor, buildingId);
    if (!(await this.units.buildingInCompany(buildingId, companyId))) throw buildingNotFound();
    const unit = await this.units.findLiveInBuildingWithInclude(companyId, buildingId, unitId);
    if (!unit) throw unitNotFound();
    return this.pm.withDerivedOccupancy(unit);
  }
}

export class ListCompanyUnits {
  constructor(
    private readonly units: UnitRepository,
    private readonly pm: UnitPmFacts,
  ) {}

  async execute(input: { actor: UnitActor; companyId: string; query: unknown; parse: Parser<UnitListQuery> }): Promise<UnitRow[]> {
    const { actor, companyId } = input;
    assertMayUseUnits(actor, companyId);

    const parsed = input.parse(input.query);
    if (!parsed.ok) throw validationRefused(parsed.fieldErrors);
    const q = parsed.data;
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;

    if (q.buildingId && !(await this.units.buildingInCompany(q.buildingId, companyId))) throw buildingNotFound();

    // applyManagerBuildingId: a manager's list is his Buildings' (or the one asked for, if it is his).
    let buildingId: UnitListFilter["buildingId"] = q.buildingId || undefined;
    if (isScoped(actor)) {
      const ids = actor.managerBuildingIds ?? [];
      if (q.buildingId) {
        if (!ids.includes(q.buildingId)) throw buildingAccessDenied();
      } else {
        buildingId = ids.length === 1 ? ids[0] : { in: ids };
      }
    }

    const filter: UnitListFilter = {
      companyId,
      buildingId,
      floorNumber: q.floorNumber || undefined,
      occupancy: occupancyPart(this.pm, q),
      unitType: q.unitType,
      unitTypeId: q.unitTypeId,
      search: q.search,
      notIn: await outsidePm(this.pm, actor, companyId, q),
      skip: (page - 1) * limit,
      take: limit,
    };
    const rows = await this.units.listInCompany(filter);
    return rows.map((u) => this.pm.withDerivedOccupancy(u));
  }
}

export class GetCompanyUnit {
  constructor(
    private readonly units: UnitRepository,
    private readonly pm: UnitPmFacts,
    private readonly companyCurrency: CompanyCurrency,
  ) {}

  /** The Unit page: the Unit, its signed documents, and its Lease half - in the keys getCompanyUnitById answered. */
  async execute(input: { actor: UnitActor; companyId: string; unitId: string }): Promise<Record<string, unknown>> {
    const { actor, companyId, unitId } = input;
    assertMayUseUnits(actor, companyId);
    // denyIfManagerUnitDenied: the Unit's Building, read with no Company filter, BEFORE the Company's Unit is read.
    if (isScoped(actor)) assertBuildingInScope(actor, (await this.units.buildingOfLiveUnit(unitId))?.buildingId);

    const unit = await this.units.findCompanyUnitDetail(companyId, unitId, isScoped(actor) ? (actor.managerBuildingIds ?? []) : undefined);
    if (!unit) throw unitNotFound();
    assertBuildingInScope(actor, unit.buildingId);

    const [detail, companyCurrencyCode] = await Promise.all([this.pm.leaseDetail(unit.id, companyId), this.companyCurrency(companyId)]);
    return {
      ...unit,
      documents: await this.units.signedDocuments(unit.documents),
      status: detail.status,
      occupancy: detail.occupancy,
      currency: detail.leaseCurrency || companyCurrencyCode || "USD",
      currentLease: detail.currentLease,
      currentTenant: detail.currentTenant,
      occupancyTenants: detail.occupancyTenants,
      outstandingBalance: detail.outstandingBalance,
      rentOutstanding: detail.rentOutstanding,
      depositOutstanding: detail.depositOutstanding,
    };
  }
}
