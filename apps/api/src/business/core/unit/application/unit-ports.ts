import type { CatalogUnitType, UnitScalarCreateData, UnitScalarPatch, UnitTypeAttributes, UploadedPicture } from "../domain/unit";
import type { AuditContext } from "./unit-access";

/**
 * THE PORTS THE UNIT SERVICES NAME (issue #108). Core's own are implemented in ../infrastructure and bound in
 * ../unit.module.ts. Three are NOT core's to answer and are handed in by the composition root
 * (src/routes/nest/ported-routes.ts), because core reads only kernel (src/architecture/areas.ts):
 *   - UnitPmFacts   Property Management's facts about a Unit: its Occupancy (ADR-005: "No module other than pm may
 *                   ask core whether a Unit is occupied" - so core asks pm), the Units outside a PM period
 *                   (Brief 17), its open maintenance, and the Lease detail the Unit page shows;
 *   - UnitPlanLimits the subscription's unit limit (billing);
 *   - CompanyCurrency the Company's currency (platform; kernel split K-C6, as the Express route composed it).
 * The pm and platform facts reach the repository as OPAQUE query fragments: core never names a pm model.
 */

/** A Unit row as the Prisma client returned it (the include decides the keys). Opaque to the services. */
export type UnitRow = Record<string, unknown> & { id: string; unitNumber: string; buildingId: string | null };

/** A Prisma where/include fragment pm hands core, spread into core's query unread. */
export type QueryFragment = Record<string, unknown>;

/** The filter of a Unit list, as the list handlers built it, before it becomes a query. */
export type UnitListFilter = {
  companyId: string;
  /** One Building (the building-scoped list), a set (a manager's), or none (the Company's). */
  buildingId?: string | { in: string[] };
  floorNumber?: number;
  /** pm's occupancy where (occupancyUnitWhere), or the vacant-for-lease OR with includeUnitId. */
  occupancy?: QueryFragment;
  unitType?: string;
  unitTypeId?: string;
  search?: string;
  /** The Units outside Property Management to leave out (Brief 17); empty = no clause. */
  notIn: string[];
  skip: number;
  take: number;
};

export interface UnitRepository {
  /** A live Building of the Company: its id and floor count (createUnit / createUnitsBulk / updateUnit's read). */
  liveBuilding(companyId: string, buildingId: string): Promise<{ id: string; floors: number | null } | null>;
  /** assertBuildingInCompany (src/utils/building-access.ts): a live Building of the Company with this id exists. */
  buildingInCompany(buildingId: string, companyId: string): Promise<boolean>;
  /** assertFacilityInCompany: a live (not deleted) Facility of the Company. */
  facilityInCompany(facilityId: string, companyId: string): Promise<boolean>;
  /** assertUnitTypeInCompany: a live, ACTIVE Unit Type of the Company. */
  activeUnitType(unitTypeId: string, companyId: string): Promise<CatalogUnitType | null>;
  /**
   * #155 (the race the #167 review found): INSIDE a write's transaction, locks the live, ACTIVE Unit Type of the
   * Company with this id against its delete until the transaction ends, and answers whether there still is one. Every
   * path that points a Unit at a type calls it in the transaction that writes the Unit.
   */
  lockUnitTypeForAssignment(unitTypeId: string, companyId: string): Promise<boolean>;
  /** bulkAssignUnitType's lookup: the whole live, active Unit Type row of the Company. */
  activeUnitTypeRow(unitTypeId: string, companyId: string): Promise<(CatalogUnitType & Record<string, unknown>) | null>;
  /** Phase 0 step 3 (ADR-006): the Building's Property, created on the first unit write to a Building without one. */
  ensureBuildingProperty(buildingId: string): Promise<string | null>;
  /**
   * One Unit and its pm RentalProfile, in ONE transaction (Phase 0 step 9, ADR-005: the Unit's rent columns are the
   * ADR-018 mirror). Returns the Unit with the module's include. A unit number taken throws the client's P2002.
   */
  createUnit(data: UnitScalarCreateData & { facilityId?: string; unitTypeId?: string; companyId: string; buildingId: string; propertyId?: string }): Promise<UnitRow>;
  /** createUnitsBulk's transaction: each Unit then its RentalProfile, in order; all or nothing. */
  createUnits(rows: Array<UnitScalarCreateData & { facilityId?: string; unitTypeId?: string; companyId: string; buildingId: string; propertyId?: string }>): Promise<UnitRow[]>;
  /** The live Units of the Building with these numbers (the bulk create's existing-number check). */
  existingUnitNumbers(buildingId: string, companyId: string, numbers: string[]): Promise<string[]>;
  /** The live Unit of the Building and Company - the whole row, no include (the audit row's oldData). */
  findLiveInBuilding(companyId: string, buildingId: string, unitId: string): Promise<UnitRow | null>;
  /** The same, with the module's include (getUnitById). */
  findLiveInBuildingWithInclude(companyId: string, buildingId: string, unitId: string): Promise<UnitRow | null>;
  /** The update and the changed rental values handed to pm, in ONE transaction; the Unit with the include. */
  updateUnit(unitId: string, data: UnitScalarPatch & { facilityId?: string | null; unitTypeId?: string | null }): Promise<UnitRow>;
  /** Live Ownerships of the Unit (deleteUnit's dependency count). Ownership is core. */
  liveOwnershipCount(unitId: string): Promise<number>;
  /** Marks the Unit deleted. Nothing is removed. */
  softDelete(unitId: string): Promise<void>;
  /** A Building's Units (listUnits): ordered by floor then number, paged, with the include. */
  listInBuilding(filter: UnitListFilter): Promise<UnitRow[]>;
  /** The Company's Units (listCompanyUnits): with the Building's id and name, ordered by Building, floor, number. */
  listInCompany(filter: UnitListFilter): Promise<UnitRow[]>;
  /** denyIfManagerUnitDenied's read: ANY live Unit with this id (no Company filter, as the guard read it) - its Building. */
  buildingOfLiveUnit(unitId: string): Promise<{ buildingId: string | null } | null>;
  /** getCompanyUnitById's read: the live Unit of the Company with its Building (address rebuilt), facility, type, documents and counts.
   *  With a manager's Buildings, only the documents he is given (pm's unitDocumentIdsInBuildings). */
  findCompanyUnitDetail(companyId: string, unitId: string, managerBuildingIds?: string[]): Promise<UnitRow | null>;
  /** The Unit's documents with private URLs signed and visibility dropped (brief 9 AC). */
  signedDocuments(documents: unknown): Promise<unknown[]>;
  /** The live Units of the Company among these ids (bulkAssignUnitType). */
  liveUnitsAmong(companyId: string, unitIds: string[]): Promise<Array<{ id: string; unitNumber: string; buildingId: string | null }>>;
  /** bulkAssignUnitType's updateMany: the type and its attributes onto every live Unit of the Company among these ids. */
  assignUnitType(companyId: string, unitIds: string[], unitTypeId: string, attrs: UnitTypeAttributes): Promise<number>;
  /** The live Unit of the Company (the upload handlers' read); with the Building's name when asked. */
  findLiveInCompany(companyId: string, unitId: string, withBuildingName: boolean): Promise<UnitRow | null>;
  /** The uploaded picture's Document row (UNIT_COVER or UNIT_GALLERY). */
  recordPictureDocument(input: PictureDocument): Promise<{ id: string; url: string; name: string }>;
  /** The Unit's cover picture URL. */
  setCoverUrl(unitId: string, url: string): Promise<void>;
}

export type PictureDocument = {
  type: "UNIT_COVER" | "UNIT_GALLERY";
  name: string;
  description: string;
  fileName: string;
  url: string;
  fileSize: number;
  fileType: string;
  uploadedById: string;
  companyId: string;
  buildingId: string | null;
  unitId: string;
};

export interface UnitAuditTrail {
  unitCreated(unit: UnitRow, buildingId: string, ctx: AuditContext): Promise<void>;
  unitsBulkCreated(created: UnitRow[], skipped: Array<{ unitNumber: string; reason: string }>, buildingId: string, ctx: AuditContext): Promise<void>;
  unitUpdated(before: UnitRow, after: UnitRow, unitId: string, buildingId: string, ctx: AuditContext): Promise<void>;
  unitDeleted(before: UnitRow, unitId: string, buildingId: string, ctx: AuditContext): Promise<void>;
  unitTypeBulkAssigned(unitType: { id: string; name: string }, unitIds: string[], updatedCount: number, attrs: UnitTypeAttributes, ctx: AuditContext): Promise<void>;
}

/**
 * ONE TRANSACTION FOR A UNIT WRITE (#155; RUN.md backlog row 16 extended to the Unit, and the race of the #167 review).
 * `run` hands the work a repository and an audit trail bound to ONE database transaction: what it writes commits
 * together or not at all. Every unit write - create, bulk create, PUT, bulk-assign and delete - writes its audit row in
 * it (#155, #171: no Unit is made, changed, re-typed or removed without its audit row); every path that points a Unit
 * at a type locks the type in it (lockUnitTypeForAssignment).
 */
export interface UnitTransactions {
  run<T>(work: (tx: { units: UnitRepository; audit: UnitAuditTrail }) => Promise<T>): Promise<T>;
}

/** Property Management's facts about Units (bound by the composition root to src/business/pm/unit-facts.ts). */
export interface UnitPmFacts {
  /** OCCUPANCY_LEASE_SELECT: the include fragment occupancy is derived from. */
  readonly occupancyInclude: QueryFragment;
  /** occupancyUnitWhere(filter): VACANT, OCCUPIED, RENTED or OWNER_OCCUPIED. */
  occupancyWhere(filter: string): QueryFragment;
  /** withDerivedOccupancy: the Unit with `occupancy` and its `status` cache derived from its active Lease. */
  withDerivedOccupancy(unit: UnitRow): UnitRow;
  /** managerUnitIdsOutsidePm / leaseUnitIdsOutsidePm: the Units with no PM role in force in a Building that has a PM period. */
  unitIdsOutsidePm(companyId: string, buildingIds: readonly string[] | null): Promise<string[]>;
  /** documentIdsInBuildings: the Unit's live documents a manager of these Buildings is given (a document may name a Lease). */
  unitDocumentIdsInBuildings(companyId: string, unitId: string, buildingIds: string[]): Promise<string[]>;
  /** The `_count` select fragment of the Unit's live maintenance requests (pm's model). */
  readonly maintenanceCountSelect: QueryFragment;
  /** Live maintenance requests on the Unit (deleteUnit's dependency count). */
  liveMaintenanceCount(unitId: string): Promise<number>;
  /** The Unit page's Lease half: its latest Leases (8), the active one, its tenants and its outstanding balance. */
  leaseDetail(unitId: string, companyId: string): Promise<UnitLeaseDetail>;
}

/** What getCompanyUnitById added to the Unit from its Leases, in the keys it answered. */
export type UnitLeaseDetail = {
  status: string;
  occupancy: string;
  /** The current Lease's currency, when it has one (the answer falls back to the Company's, then USD). */
  leaseCurrency: string | null;
  currentLease: unknown;
  currentTenant: unknown;
  occupancyTenants: unknown[];
  outstandingBalance: number;
  rentOutstanding: number;
  depositOutstanding: number;
};

export type PlanLimitRefusal = { message: string; code: string; limit: number; current: number; planName: string | null; requested: number };
/** The subscription's unit limit (billing): null when `requested` more Units fit; otherwise the refusal. */
export interface UnitPlanLimits {
  refusal(companyId: string, requested: number): Promise<PlanLimitRefusal | null>;
}

/** The Company's currency (platform), as makeGetCompanyUnitById was composed with it. */
export type CompanyCurrency = (companyId: string) => Promise<string | undefined>;

/** Object storage for a Unit's pictures (kernel's storage client). */
export interface UnitPictureStore {
  store(file: UploadedPicture, companyId: string, category: "LOGO" | "OTHER", meta: { name: string; description: string; uploadedBy: string }): Promise<{ ok: true; fileUrl: string } | { ok: false; error?: string }>;
  /** The link a browser can load: with no object store the stored link is fallback://, answered as a data URL (brief 17). */
  browserUrl(fileUrl: string, file: UploadedPicture): string;
}

export const UNIT_REPOSITORY = Symbol("UNIT_REPOSITORY");
export const UNIT_TRANSACTIONS = Symbol("UNIT_TRANSACTIONS");
export const UNIT_PM_FACTS = Symbol("UNIT_PM_FACTS");
export const UNIT_PLAN_LIMITS = Symbol("UNIT_PLAN_LIMITS");
export const UNIT_COMPANY_CURRENCY = Symbol("UNIT_COMPANY_CURRENCY");
export const UNIT_PICTURE_STORE = Symbol("UNIT_PICTURE_STORE");
