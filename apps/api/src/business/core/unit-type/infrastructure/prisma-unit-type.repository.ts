import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { usePostgres } from "@/lib/db-provider";
import { unitTypeNameTaken, type NewUnitType, type UnitTypePatch, type UnitTypeRecord } from "../domain/unit-type";
import type { UnitTypeRepository } from "../application/unit-type-ports";

/**
 * The UnitType rows, through the process's ONE Prisma client (src/lib/prisma.ts): on PostgreSQL it carries the
 * translation shim and the ADR-018 omit, so a row read here is the row the Express handler returned.
 * Infrastructure is the only layer that reaches a Prisma delegate (layer-rule.ts).
 *
 * Each method is the Express handler's own Prisma call, unchanged (UnitTypeCompanyController.ts at the pinned
 * ref), so the same query reaches the same client on MongoDB and on PostgreSQL alike. serviceChargeRate - the
 * Management Charge rate, money - is passed through as given: no rounding, no conversion (#105).
 *
 * #146: the rows are read and written through the client this repository is bound to - the process's client, or a
 * write's TRANSACTION client (prisma-unit-type-transactions.ts), so the row and its audit row are one transaction.
 */
export type UnitTypeDb = Pick<Prisma.TransactionClient, "unitType" | "unit">;
const isUniqueConstraintViolation = (e: unknown): boolean =>
  typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2002";

export class UnitTypeRows implements UnitTypeRepository {
  constructor(private readonly db: UnitTypeDb) {}

  /** createCompanyUnitType's and createCompanyUnitTypesBulk's create: every key, in the handlers' order. */
  async create(input: NewUnitType): Promise<UnitTypeRecord> {
    try {
      return (await this.db.unitType.create({
        data: {
          name: input.name,
          rooms: input.rooms,
          bathrooms: input.bathrooms,
          laundryRooms: input.laundryRooms,
          kitchens: input.kitchens,
          unitSizeSm: input.unitSizeSm,
          serviceChargeRate: input.serviceChargeRate,
          isActive: input.isActive,
          companyId: input.companyId,
        },
      })) as UnitTypeRecord;
    } catch (e) {
      // @@unique([companyId, name]) - the Express handlers' 409 and its words, unchanged.
      if (isUniqueConstraintViolation(e)) throw unitTypeNameTaken();
      throw e;
    }
  }

  /** The batch's pre-read: the Company's LIVE names (#146 item 3; Express read every row, deleted ones included). */
  async namesOfCompany(companyId: string): Promise<string[]> {
    const rows = await this.db.unitType.findMany({ where: { companyId, isDeleted: false }, select: { name: true } });
    return rows.map((row) => row.name);
  }

  /** #146 item 1: the live Units (isDeleted false) of the Company on this type - the same "live" as production count 5. */
  async countLiveUnits(companyId: string, unitTypeId: string): Promise<number> {
    return this.db.unit.count({ where: { companyId, unitTypeId, isDeleted: false } });
  }

  /** listCompanyUnitTypes: the Company's live rows, optionally by isActive, searched in the name case-insensitively, by name, paged. */
  async list(query: { companyId: string; isActive?: boolean; search?: string; skip: number; take: number }): Promise<UnitTypeRecord[]> {
    const { companyId, isActive, search, skip, take } = query;
    return (await this.db.unitType.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(isActive !== undefined ? { isActive } : {}),
        ...(search ? { name: { contains: search, mode: "insensitive" } } : {}),
      },
      orderBy: { name: "asc" },
      skip,
      take,
    })) as UnitTypeRecord[];
  }

  /** getCompanyUnitTypeById's, updateCompanyUnitType's and deleteCompanyUnitType's lookup: a live row of the Company. */
  async findLive(companyId: string, unitTypeId: string): Promise<UnitTypeRecord | null> {
    return (await this.db.unitType.findFirst({ where: { id: unitTypeId, companyId, isDeleted: false } })) as UnitTypeRecord | null;
  }

  /** updateCompanyUnitType's write: exactly the keys given, in the handler's order. */
  async update(unitTypeId: string, patch: UnitTypePatch): Promise<UnitTypeRecord> {
    try {
      return (await this.db.unitType.update({
        where: { id: unitTypeId },
        data: {
          ...(patch.name !== undefined && { name: patch.name }),
          ...(patch.rooms !== undefined && { rooms: patch.rooms }),
          ...(patch.bathrooms !== undefined && { bathrooms: patch.bathrooms }),
          ...(patch.laundryRooms !== undefined && { laundryRooms: patch.laundryRooms }),
          ...(patch.kitchens !== undefined && { kitchens: patch.kitchens }),
          ...(patch.unitSizeSm !== undefined && { unitSizeSm: patch.unitSizeSm }),
          ...(patch.serviceChargeRate !== undefined && { serviceChargeRate: patch.serviceChargeRate }),
          ...(patch.isActive !== undefined && { isActive: patch.isActive }),
        },
      })) as UnitTypeRecord;
    } catch (e) {
      if (isUniqueConstraintViolation(e)) throw unitTypeNameTaken();
      throw e;
    }
  }

  /**
   * THE RACE (#155, from the #167 review): inside the delete's transaction, BEFORE the live Units are counted, the
   * type's row is locked FOR UPDATE until the transaction ends. Every unit path that assigns a type locks the same row
   * FOR SHARE in its own transaction (src/business/core/unit/infrastructure/prisma-unit.repository.ts,
   * lockUnitTypeForAssignment), so a Unit cannot be pointed at the type between the count and the soft delete: an
   * assignment that locked first commits before this lock is granted (the count then sees its Unit: 409); one that
   * comes after waits, then finds the type deleted and is refused. On MongoDB (the in-process fake) there is no row
   * lock to take.
   */
  async lockForDelete(unitTypeId: string, companyId: string): Promise<void> {
    if (!usePostgres) return;
    await (this.db as unknown as { $queryRawUnsafe: (q: string, ...v: unknown[]) => Promise<unknown> }).$queryRawUnsafe(
      // Only the Company's own row (#169 review F4): another Company's id locks nothing and meets findLive's 404.
      `SELECT id FROM unit_type WHERE id = $1 AND company_id = $2 FOR UPDATE`,
      unitTypeId,
      companyId,
    );
  }

  /** deleteCompanyUnitType's write: marked deleted and inactive, never removed. */
  async softDelete(unitTypeId: string): Promise<void> {
    await this.db.unitType.update({ where: { id: unitTypeId }, data: { isDeleted: true, isActive: false } });
  }
}

/** The repository on the process's own client, for a caller outside a transaction (the reads, the batch's pre-read). */
@Injectable()
export class PrismaUnitTypeRepository extends UnitTypeRows {
  constructor() {
    super(prisma);
  }
}
