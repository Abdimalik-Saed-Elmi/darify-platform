import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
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
 */
const isUniqueConstraintViolation = (e: unknown): boolean =>
  typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2002";

@Injectable()
export class PrismaUnitTypeRepository implements UnitTypeRepository {
  /** createCompanyUnitType's and createCompanyUnitTypesBulk's create: every key, in the handlers' order. */
  async create(input: NewUnitType): Promise<UnitTypeRecord> {
    try {
      return (await prisma.unitType.create({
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

  /** createCompanyUnitTypesBulk's pre-read: EVERY row of the Company - no isDeleted filter, as the handler read it. */
  async namesOfCompany(companyId: string): Promise<string[]> {
    const rows = await prisma.unitType.findMany({ where: { companyId }, select: { name: true } });
    return rows.map((row) => row.name);
  }

  /** listCompanyUnitTypes: the Company's live rows, optionally by isActive, searched in the name case-insensitively, by name, paged. */
  async list(query: { companyId: string; isActive?: boolean; search?: string; skip: number; take: number }): Promise<UnitTypeRecord[]> {
    const { companyId, isActive, search, skip, take } = query;
    return (await prisma.unitType.findMany({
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
    return (await prisma.unitType.findFirst({ where: { id: unitTypeId, companyId, isDeleted: false } })) as UnitTypeRecord | null;
  }

  /** updateCompanyUnitType's write: exactly the keys given, in the handler's order. */
  async update(unitTypeId: string, patch: UnitTypePatch): Promise<UnitTypeRecord> {
    try {
      return (await prisma.unitType.update({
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

  /** deleteCompanyUnitType's write: marked deleted and inactive, never removed. */
  async softDelete(unitTypeId: string): Promise<void> {
    await prisma.unitType.update({ where: { id: unitTypeId }, data: { isDeleted: true, isActive: false } });
  }
}
