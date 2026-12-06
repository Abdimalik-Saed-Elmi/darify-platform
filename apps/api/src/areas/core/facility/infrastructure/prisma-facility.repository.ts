import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import { FacilityRuleError, type FacilityRecord, type NewFacility } from "../domain/facility";
import type { FacilityRepository } from "../application/create-facility";

/**
 * The Facility rows, through the process's ONE Prisma client (src/lib/prisma.ts): on PostgreSQL it
 * carries the translation shim and the ADR-018 omit, so a row read here is the row the Express handler
 * returned. Infrastructure is the only layer that reaches a Prisma delegate (layer-rule.ts).
 */
const isUniqueConstraintViolation = (e: unknown): boolean =>
  typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2002";

@Injectable()
export class PrismaFacilityRepository implements FacilityRepository {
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
}
