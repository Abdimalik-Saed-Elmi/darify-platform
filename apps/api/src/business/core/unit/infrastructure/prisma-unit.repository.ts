import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { usePostgres } from "@/lib/db-provider";
import { ensureBuildingProperty } from "@/business/core/property/property.service";
import type { BackfillClient } from "@/business/core/property/property-backfill";
import { createRentalProfileForNewUnit, handRentalFieldsToPm, splitRentalFields } from "@/business/core/unit-rental-compat";
import { BUILDING_ADDRESS_ID_SELECT, rebuildBuildingAddressFields } from "@/business/core/address/building-address-compat";
import { signDocumentUrls } from "@/business/core/document/document.service";
import type { CatalogUnitType, UnitScalarCreateData, UnitScalarPatch, UnitTypeAttributes } from "../domain/unit";
import { UNIT_PM_FACTS, type PictureDocument, type UnitListFilter, type UnitPmFacts, type UnitRepository, type UnitRow } from "../application/unit-ports";

/**
 * The Unit rows, through the process's ONE Prisma client (src/lib/prisma.ts): on PostgreSQL it carries the
 * translation shim and the ADR-018 omit, so a row read here is the row the Express handler returned. Infrastructure
 * is the only layer that reaches a Prisma delegate (layer-rule.ts).
 *
 * Each method is an Express handler's own Prisma call, unchanged (BuildingUnitController.ts and
 * UnitCompanyController.ts at the pinned ref) - the same where, the same include IN THE SAME KEY ORDER (it is the
 * order of the answer's keys), the same orderBy - so the same query reaches the same client on MongoDB and on
 * PostgreSQL alike. Property Management's parts of a query (the Lease include occupancy is derived from, the
 * occupancy where, the maintenance count) are pm's fragments (UnitPmFacts), spread in unread: core names no pm model.
 *
 * The rents and serviceChargeOverride - money - are written as given, to the Unit (the ADR-018 mirror) and to pm's
 * RentalProfile through src/business/core/unit-rental-compat.ts, the one place core touches it, IN THE SAME
 * TRANSACTION as the Unit (Phase 0 step 9, ADR-005). No rounding, no conversion (#108).
 *
 * #155: the rows are read and written through the client this repository is bound to - the process's client, or a
 * write's TRANSACTION client (prisma-unit-transactions.ts) - so a Unit write, the lock on its Unit Type and its audit
 * row (#171: on every unit write) are one transaction. Bound to a transaction, the methods that opened their own
 * transaction (createUnit, createUnits, updateUnit) join it instead.
 */
const facilityAndType = {
  facility: { select: { id: true, name: true } },
  unitTypeCatalog: {
    select: { id: true, name: true, rooms: true, bathrooms: true, laundryRooms: true, kitchens: true, unitSizeSm: true, serviceChargeRate: true },
  },
} as const;

type Row = Record<string, unknown>;
const asUnit = (row: unknown) => row as UnitRow;

/** The client a UnitRows is bound to: the process's (which can open a transaction) or a transaction's. */
export type UnitDb = Prisma.TransactionClient & { $transaction?: (work: (tx: Prisma.TransactionClient) => Promise<unknown>) => Promise<unknown> };
/** The PostgreSQL client's raw query (the second generated client, lib/prisma.ts): the MongoDB client's types have none. */
type Sql = { $queryRawUnsafe: <T>(query: string, ...values: unknown[]) => Promise<T> };

export class UnitRows implements UnitRepository {
  constructor(
    private readonly db: UnitDb,
    private readonly pm: UnitPmFacts,
  ) {}

  /** The work in ONE transaction: a new one on the process's client, or the one this repository is bound to. */
  private atomically<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return typeof this.db.$transaction === "function" ? (this.db.$transaction(work) as Promise<T>) : work(this.db);
  }

  /**
   * THE RACE (#155, from the #167 review). Inside the caller's transaction: the live, ACTIVE Unit Type of the Company
   * with this id, LOCKED FOR SHARE until the transaction ends, and whether there is one. The unit-type delete takes
   * the same row FOR UPDATE before it counts the type's live Units (prisma-unit-type.repository.ts, lockForDelete),
   * so the two serialise: a delete that locked first commits before this read, which then finds the type deleted
   * (PostgreSQL re-reads a locked row's new version at READ COMMITTED) and the assignment is refused; an assignment
   * that locked first commits before the delete counts, which then sees its Unit and answers 409. Several assignments
   * share the lock and never wait on each other. On MongoDB (the in-process fake) there is no row lock: the same
   * read, without it.
   */
  async lockUnitTypeForAssignment(unitTypeId: string, companyId: string): Promise<boolean> {
    if (usePostgres) {
      const rows = await (this.db as unknown as Sql).$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM unit_type WHERE id = $1 AND company_id = $2 AND is_deleted = false AND is_active = true FOR SHARE`,
        unitTypeId,
        companyId,
      );
      return rows.length > 0;
    }
    return (await this.activeUnitType(unitTypeId, companyId)) !== null;
  }

  /** BuildingUnitController's unitFacilityInclude: pm's Lease fragment FIRST, then the facility and the type. */
  private get buildingUnitInclude(): Row {
    return { ...this.pm.occupancyInclude, ...facilityAndType };
  }

  async liveBuilding(companyId: string, buildingId: string): Promise<{ id: string; floors: number | null } | null> {
    return this.db.building.findFirst({ where: { id: buildingId, companyId, isDeleted: false }, select: { id: true, floors: true } });
  }

  async buildingInCompany(buildingId: string, companyId: string): Promise<boolean> {
    const b = await this.db.building.findFirst({ where: { id: buildingId, companyId, isDeleted: false }, select: { id: true } });
    return !!b;
  }

  async facilityInCompany(facilityId: string, companyId: string): Promise<boolean> {
    const row = await this.db.facility.findFirst({ where: { id: facilityId, companyId, isDeleted: false }, select: { id: true } });
    return !!row;
  }

  async activeUnitType(unitTypeId: string, companyId: string): Promise<CatalogUnitType | null> {
    return this.db.unitType.findFirst({
      where: { id: unitTypeId, companyId, isDeleted: false, isActive: true },
      select: { id: true, name: true, rooms: true, bathrooms: true, laundryRooms: true, kitchens: true, unitSizeSm: true, serviceChargeRate: true },
    });
  }

  async activeUnitTypeRow(unitTypeId: string, companyId: string): Promise<(CatalogUnitType & Row) | null> {
    return this.db.unitType.findFirst({ where: { id: unitTypeId, companyId, isDeleted: false, isActive: true } }) as Promise<(CatalogUnitType & Row) | null>;
  }

  async ensureBuildingProperty(buildingId: string): Promise<string | null> {
    return ensureBuildingProperty(this.db as unknown as BackfillClient, buildingId);
  }

  async createUnit(data: UnitScalarCreateData & { facilityId?: string; unitTypeId?: string; companyId: string; buildingId: string; propertyId?: string }): Promise<UnitRow> {
    const include = this.buildingUnitInclude;
    return asUnit(
      await this.atomically(async (tx) => {
        const created = await tx.unit.create({ data, include } as never);
        await createRentalProfileForNewUnit(tx, created as unknown as { id: string; companyId: string }, splitRentalFields(data).rental);
        return created;
      }),
    );
  }

  async createUnits(rows: Array<UnitScalarCreateData & { facilityId?: string; unitTypeId?: string; companyId: string; buildingId: string; propertyId?: string }>): Promise<UnitRow[]> {
    const include = this.buildingUnitInclude;
    return (await this.atomically(async (tx) => {
      const out: unknown[] = [];
      for (const m of rows) {
        const unit = await tx.unit.create({ data: m, include } as never);
        await createRentalProfileForNewUnit(tx, unit as unknown as { id: string; companyId: string }, splitRentalFields(m).rental);
        out.push(unit);
      }
      return out;
    })) as UnitRow[];
  }

  async existingUnitNumbers(buildingId: string, companyId: string, numbers: string[]): Promise<string[]> {
    const rows = await this.db.unit.findMany({ where: { buildingId, companyId, isDeleted: false, unitNumber: { in: numbers } }, select: { unitNumber: true } });
    return rows.map((u) => u.unitNumber);
  }

  async findLiveInBuilding(companyId: string, buildingId: string, unitId: string): Promise<UnitRow | null> {
    return asUnit(await this.db.unit.findFirst({ where: { id: unitId, buildingId, companyId, isDeleted: false } }));
  }

  async findLiveInBuildingWithInclude(companyId: string, buildingId: string, unitId: string): Promise<UnitRow | null> {
    return asUnit(await this.db.unit.findFirst({ where: { id: unitId, buildingId, companyId, isDeleted: false }, include: this.buildingUnitInclude } as never));
  }

  async updateUnit(unitId: string, data: UnitScalarPatch & { facilityId?: string | null; unitTypeId?: string | null }): Promise<UnitRow> {
    const include = this.buildingUnitInclude;
    return asUnit(
      await this.atomically(async (tx) => {
        const row = await tx.unit.update({ where: { id: unitId }, data, include } as never);
        // Only the rental keys go to pm (splitRentalFields): facilityId and unitTypeId are not among them.
        await handRentalFieldsToPm(tx, row as unknown as { id: string; companyId: string }, splitRentalFields(data).rental);
        return row;
      }),
    );
  }

  async liveOwnershipCount(unitId: string): Promise<number> {
    return this.db.ownership.count({ where: { unitId, isDeleted: false } });
  }

  async softDelete(unitId: string): Promise<void> {
    await this.db.unit.update({ where: { id: unitId }, data: { isDeleted: true } });
  }

  /** listUnits: the where in the handler's key order, then the PM clause; by floor then number. */
  async listInBuilding(f: UnitListFilter): Promise<UnitRow[]> {
    return (await this.db.unit.findMany({
      where: this.buildingWhere(f),
      orderBy: [{ floorNumber: "asc" }, { unitNumber: "asc" }],
      skip: f.skip,
      take: f.take,
      include: this.buildingUnitInclude,
    } as never)) as UnitRow[];
  }

  /** listCompanyUnits: the Building's id and name, the facility and type, then pm's Lease fragment; by Building, floor, number. */
  async listInCompany(f: UnitListFilter): Promise<UnitRow[]> {
    return (await this.db.unit.findMany({
      where: this.companyWhere(f),
      include: { building: { select: { id: true, name: true } }, ...facilityAndType, ...this.pm.occupancyInclude },
      orderBy: [{ buildingId: "asc" }, { floorNumber: "asc" }, { unitNumber: "asc" }],
      skip: f.skip,
      take: f.take,
    } as never)) as UnitRow[];
  }

  /** listUnits' where, in its key order: the Building second; then the PM clause when there is one. */
  private buildingWhere(f: UnitListFilter): Row {
    const where: Row = { companyId: f.companyId, buildingId: f.buildingId, isDeleted: false, ...this.filters(f) };
    if (f.notIn.length) where.id = { notIn: f.notIn };
    return where;
  }

  /** listCompanyUnits' where, in its key order: the floor; the Building last (applyManagerBuildingId); then the PM clause. */
  private companyWhere(f: UnitListFilter): Row {
    const where: Row = { companyId: f.companyId, isDeleted: false, ...(f.floorNumber ? { floorNumber: f.floorNumber } : {}), ...this.filters(f) };
    if (f.buildingId !== undefined) where.buildingId = f.buildingId;
    if (f.notIn.length) where.id = { notIn: f.notIn };
    return where;
  }

  /** The filters both lists share: the occupancy part (pm's fragment), the type by name and by id, the number searched. */
  private filters(f: UnitListFilter): Row {
    return {
      ...(f.occupancy ?? {}),
      ...(f.unitType ? { unitType: f.unitType } : {}),
      ...(f.unitTypeId ? { unitTypeId: f.unitTypeId } : {}),
      ...(f.search ? { unitNumber: { contains: f.search, mode: "insensitive" } } : {}),
    };
  }

  async buildingOfLiveUnit(unitId: string): Promise<{ buildingId: string | null } | null> {
    return this.db.unit.findFirst({ where: { id: unitId, isDeleted: false }, select: { buildingId: true } });
  }

  async findCompanyUnitDetail(companyId: string, unitId: string, managerBuildingIds?: string[]): Promise<UnitRow | null> {
    const managed = managerBuildingIds && (await this.pm.unitDocumentIdsInBuildings(companyId, unitId, managerBuildingIds));
    const unit = (await this.db.unit.findFirst({
      where: { id: unitId, companyId, isDeleted: false },
      include: {
        building: { select: { id: true, name: true, address: true, city: true, country: true, floors: true, ...BUILDING_ADDRESS_ID_SELECT } },
        ...facilityAndType,
        documents: {
          where: { isDeleted: false, ...(managed && { id: { in: managed } }) },
          orderBy: { uploadedAt: "desc" as const },
          select: { id: true, name: true, fileName: true, type: true, url: true, fileSize: true, fileType: true, uploadedAt: true, visibility: true },
        },
        _count: { select: { ownerships: { where: { isDeleted: false } }, ...this.pm.maintenanceCountSelect } },
      },
    } as never)) as (UnitRow & { building?: object | null }) | null;
    if (!unit) return null;
    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(this.db as never, [unit.building]);
    return unit;
  }

  async signedDocuments(documents: unknown): Promise<unknown[]> {
    return signDocumentUrls(documents as Array<{ url: string; visibility?: string | null }>, { keepVisibility: false });
  }

  async liveUnitsAmong(companyId: string, unitIds: string[]): Promise<Array<{ id: string; unitNumber: string; buildingId: string | null }>> {
    return this.db.unit.findMany({ where: { id: { in: unitIds }, companyId, isDeleted: false }, select: { id: true, unitNumber: true, buildingId: true } });
  }

  async assignUnitType(companyId: string, unitIds: string[], unitTypeId: string, attrs: UnitTypeAttributes): Promise<number> {
    const result = await this.db.unit.updateMany({ where: { id: { in: unitIds }, companyId, isDeleted: false }, data: { unitTypeId, ...attrs } });
    return result.count;
  }

  async findLiveInCompany(companyId: string, unitId: string, withBuildingName: boolean): Promise<UnitRow | null> {
    return asUnit(
      await this.db.unit.findFirst({
        where: { id: unitId, companyId, isDeleted: false },
        ...(withBuildingName ? { include: { building: { select: { name: true } } } } : {}),
      }),
    );
  }

  async recordPictureDocument(d: PictureDocument): Promise<{ id: string; url: string; name: string }> {
    const data = {
      name: d.name,
      fileName: d.fileName,
      description: d.description,
      type: d.type,
      url: d.url,
      fileSize: d.fileSize,
      fileType: d.fileType,
      status: "APPROVED" as const,
      isRequired: false,
      uploadedById: d.uploadedById,
      companyId: d.companyId,
      buildingId: d.buildingId,
      unitId: d.unitId,
    };
    // The cover's Document was created with no select (uploadUnitImage); a gallery picture's with { id, url, name }.
    if (d.type === "UNIT_COVER") {
      const row = await this.db.document.create({ data });
      return { id: row.id, url: row.url, name: row.name };
    }
    return this.db.document.create({ data, select: { id: true, url: true, name: true } });
  }

  async setCoverUrl(unitId: string, url: string): Promise<void> {
    await this.db.unit.update({ where: { id: unitId }, data: { imageUrl: url } });
  }
}

/** The repository on the process's own client, for a caller outside a transaction. */
@Injectable()
export class PrismaUnitRepository extends UnitRows {
  constructor(@Inject(UNIT_PM_FACTS) pm: UnitPmFacts) {
    super(prisma as unknown as UnitDb, pm);
  }
}
