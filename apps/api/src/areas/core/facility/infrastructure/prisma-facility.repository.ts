import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import { FacilityRuleError, type FacilityRecord, type NewFacility } from "../domain/facility";
import type { FacilityRepository } from "../application/create-facility";
import type { FacilityEditor, FacilityPatch } from "../application/edit-facility";
import type { FacilityReader } from "../application/read-facilities";

/**
 * The Facility rows, through the process's ONE Prisma client (src/lib/prisma.ts): on PostgreSQL it
 * carries the translation shim and the ADR-018 omit, so a row read here is the row the Express handler
 * returned. Infrastructure is the only layer that reaches a Prisma delegate (layer-rule.ts).
 */
const isUniqueConstraintViolation = (e: unknown): boolean =>
  typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2002";

@Injectable()
export class PrismaFacilityRepository implements FacilityRepository, FacilityReader, FacilityEditor {
  async create(input: NewFacility): Promise<FacilityRecord> {
    try {
      return (await prisma.facility.create({
        data: { name: input.name, description: input.description, companyId: input.companyId },
      })) as FacilityRecord;
    } catch (e) {
      // @@unique([companyId, name]) - the Express handler's 409 and its words, unchanged.
      if (isUniqueConstraintViolation(e)) {
        throw new FacilityRuleError("DUPLICATE_NAME", "A facility with this name already exists for your company.", 409);
      }
      throw e;
    }
  }

  /**
   * #104: the Express handler's array transaction, unchanged - one prisma.facility.create per item, in order,
   * inside prisma.$transaction, so the rows are written together or not at all, on both databases.
   */
  async createMany(inputs: NewFacility[]): Promise<FacilityRecord[]> {
    try {
      return (await prisma.$transaction(
        inputs.map((input) => prisma.facility.create({ data: { name: input.name, description: input.description, companyId: input.companyId } })),
      )) as FacilityRecord[];
    } catch (e) {
      // @@unique([companyId, name]), against a stored row or another item of the batch - the Express 409 and its words.
      if (isUniqueConstraintViolation(e)) {
        throw new FacilityRuleError("DUPLICATE_NAME", "One or more facility names already exist for your company. Remove duplicates and try again.", 409);
      }
      throw e;
    }
  }

  /*
   * #104: the reads and the edits, each the Express handler's own Prisma call unchanged (FacilityCompanyController.ts
   * at the pinned ref), so the same query reaches the same client - on MongoDB and on PostgreSQL alike.
   */

  /** listCompanyFacilities: the Company's live rows, searched in name and description case-insensitively, by name, paged. */
  async list(query: { companyId: string; search?: string; skip: number; take: number }): Promise<FacilityRecord[]> {
    const { companyId, search, skip, take } = query;
    return (await prisma.facility.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { description: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: { name: "asc" },
      skip,
      take,
    })) as FacilityRecord[];
  }

  /** getCompanyFacilityById's, updateCompanyFacility's and deleteCompanyFacility's lookup: a live row of the Company. */
  async findLive(companyId: string, facilityId: string): Promise<FacilityRecord | null> {
    return (await prisma.facility.findFirst({ where: { id: facilityId, companyId, isDeleted: false } })) as FacilityRecord | null;
  }

  /** updateCompanyFacility's write: exactly the keys given, in the handler's order (name, description, isActive). */
  async update(facilityId: string, patch: FacilityPatch): Promise<FacilityRecord> {
    try {
      return (await prisma.facility.update({
        where: { id: facilityId },
        data: {
          ...(patch.name !== undefined && { name: patch.name }),
          ...(patch.description !== undefined && { description: patch.description }),
          ...(patch.isActive !== undefined && { isActive: patch.isActive }),
        },
      })) as FacilityRecord;
    } catch (e) {
      // @@unique([companyId, name]) - the Express handler's 409 and its words, unchanged.
      if (isUniqueConstraintViolation(e)) {
        throw new FacilityRuleError("DUPLICATE_NAME", "A facility with this name already exists for your company.", 409);
      }
      throw e;
    }
  }

  /** deleteCompanyFacility's write: the row is marked deleted, never removed. */
  async softDelete(facilityId: string): Promise<void> {
    await prisma.facility.update({ where: { id: facilityId }, data: { isDeleted: true } });
  }
}
