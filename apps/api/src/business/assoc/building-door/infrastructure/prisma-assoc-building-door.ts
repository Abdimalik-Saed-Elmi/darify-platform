import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import { AppError } from "@/utils/errors";
import { AuditAction, AuditLogger, EntityType } from "@/lib/audit-logger";
import { BuildingNotFoundError } from "@/business/core/building-role.service";
import { BuildingRoleRuleError, openPeriod } from "@/business/core/building-roles";
import { BuildingOwnerForbiddenError, BuildingOwnerRuleError } from "@/business/core/building-owner";
import {
  BuildingAttachmentError,
  changeCommittee,
  changeSharedParts,
  listAssocBuildingAttachmentPeriods,
  readAssocBuildingPeriods,
  updateAssocBuildingAttachment,
} from "@/business/assoc/building-attachment.service";
import { AssocBuildingDoorRefusal, type AssocAuditRequest } from "../domain/assoc-building-door";
import type { AssocBuildingDoorStore, AssocDoorWrite } from "../application/assoc-building-door";

type Fields = Parameters<typeof updateAssocBuildingAttachment>[1];
type SharedParts = Parameters<typeof changeSharedParts>[1];
type Committee = Parameters<typeof changeCommittee>[1];

/**
 * THE ASSOCIATION'S BUILDING DOOR, ON PRISMA (issue #110): exactly what BuildingAttachmentController.ts did for the
 * four no-money routes between its zod parse and its answer, moved here whole - the same service calls in the same
 * transactions, the period read back after them, the same AuditLogger row - and its refusals translated into
 * AssocBuildingDoorRefusal with the bodies its `fail` answered.
 */
@Injectable()
export class PrismaAssocBuildingDoor implements AssocBuildingDoorStore {
  async readPeriods(companyId: string, buildingId: string): Promise<unknown[]> {
    try {
      return await readAssocBuildingPeriods(prisma, companyId, buildingId);
    } catch (e) {
      throw refusalOf(e);
    }
  }

  async amend(input: AssocDoorWrite<Record<string, unknown>>): Promise<unknown> {
    const { companyId, buildingId } = input;
    try {
      // Ledger review F3: the row is amended in place, so the row as it was is read in the same transaction and
      // kept in the audit row as the before-image.
      const { before, row } = await prisma.$transaction(async (tx) => {
        const before = openPeriod(await listAssocBuildingAttachmentPeriods(tx, companyId, buildingId));
        return { before, row: await updateAssocBuildingAttachment(tx, { ...(input.fields as Omit<Fields, "companyId" | "buildingId">), companyId, buildingId }) };
      });
      const data = await periodById(companyId, buildingId, row.id);
      await audit(input.audit, companyId, AuditAction.UPDATE, row.id, input.rawBody, "Amended the building's association attachment", before ?? undefined);
      return data;
    } catch (e) {
      throw refusalOf(e);
    }
  }

  async changeSharedParts(input: AssocDoorWrite<{ add?: unknown[]; end?: unknown[] }>): Promise<unknown> {
    const { companyId, buildingId } = input;
    try {
      const row = await prisma.$transaction((tx) => changeSharedParts(tx, { ...(input.fields as Pick<SharedParts, "add" | "end">), companyId, buildingId, byUserId: input.byUserId }));
      const data = await periodById(companyId, buildingId, row.id);
      await audit(input.audit, companyId, AuditAction.UPDATE, row.id, { sharedParts: input.rawBody }, "Changed the shared parts of the building's association attachment");
      return data;
    } catch (e) {
      throw refusalOf(e);
    }
  }

  async changeCommittee(input: AssocDoorWrite<{ add?: unknown[]; end?: unknown[] }>): Promise<unknown> {
    const { companyId, buildingId } = input;
    try {
      const row = await prisma.$transaction((tx) => changeCommittee(tx, { ...(input.fields as Pick<Committee, "add" | "end">), companyId, buildingId, byUserId: input.byUserId }));
      const data = await periodById(companyId, buildingId, row.id);
      await audit(input.audit, companyId, AuditAction.UPDATE, row.id, { committee: input.rawBody }, "Changed the committee of the building's association attachment");
      return data;
    } catch (e) {
      throw refusalOf(e);
    }
  }
}

const periodById = async (companyId: string, buildingId: string, id: string) => (await readAssocBuildingPeriods(prisma, companyId, buildingId)).find((p) => p.id === id) ?? null;

/** `oldData` is the before-image of a row amended in place (ledger review F3); left out where a write only adds. */
const audit = (req: AssocAuditRequest, companyId: string, action: AuditAction, entityId: string, newData: unknown, description: string, oldData?: unknown) =>
  new AuditLogger(req as never).log({ action, entityType: EntityType.ASSOC_BUILDING_ATTACHMENT, entityId, ...(oldData === undefined ? {} : { oldData }), newData, description, metadata: { companyId } });

const defaultCode = (status: number) => (status === 404 ? "NOT_FOUND" : status === 409 ? "CONFLICT" : status === 403 ? "FORBIDDEN" : "VALIDATION_FAILED");

/** BuildingAttachmentController.ts `fail`, every branch but the last. Anything else is returned as thrown, for the 500. */
function refusalOf(error: unknown): unknown {
  if (error instanceof BuildingAttachmentError) {
    return new AssocBuildingDoorRefusal(error.statusCode, { success: false, error: error.message, code: error.code, ...(error.details !== undefined ? { details: error.details } : {}) });
  }
  if (error instanceof BuildingRoleRuleError) return new AssocBuildingDoorRefusal(409, { success: false, error: error.message, code: error.code });
  if (error instanceof BuildingOwnerRuleError) return new AssocBuildingDoorRefusal(error.statusCode, { success: false, error: error.message, code: error.code, details: error.details });
  if (error instanceof BuildingOwnerForbiddenError) return new AssocBuildingDoorRefusal(error.statusCode, { success: false, error: error.message, code: error.code });
  if (error instanceof BuildingNotFoundError) return new AssocBuildingDoorRefusal(404, { success: false, error: error.message, code: "BUILDING_NOT_FOUND" });
  if (error instanceof AppError) {
    // changeMembership's own refusals (quotas, forward-only, unit already in an Association) keep their sentence.
    const code = /^Participation Quotas refused/.test(error.message) ? "QUOTAS_REFUSED" : defaultCode(error.statusCode);
    return new AssocBuildingDoorRefusal(error.statusCode, { success: false, error: error.message, code });
  }
  return error;
}
