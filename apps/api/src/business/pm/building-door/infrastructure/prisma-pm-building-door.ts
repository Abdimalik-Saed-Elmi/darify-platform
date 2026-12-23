import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import { createAuditLog } from "@/lib/audit-log-writer";
import { BuildingNotFoundError, BuildingRoleRuleError } from "@/business/core/building-role.service";
import { UnitNotFoundError, UnitRoleRuleError } from "@/business/core/unit-role.service";
import { BuildingOwnerForbiddenError, BuildingOwnerRuleError } from "@/business/core/building-owner";
import { resolveBuildingOwner } from "@/business/core/building-owner.service";
import { changePmBuildingOwner, PmBuildingAttachmentError, readPmBuildingPeriods } from "@/business/pm/building-attachment.service";
import { PmBuildingDoorRefusal, type PmDoorActor, type PmOwnerChoice } from "../domain/pm-building-door";
import type { PmBuildingDoorStore } from "../application/pm-building-door";

/** A bulk action over a Building's Units writes a row and a Unit Event per Unit: Prisma's 5 s default is too short. */
const TX = { maxWait: 10_000, timeout: 30_000 };

/**
 * PROPERTY MANAGEMENT'S BUILDING DOOR, ON PRISMA (issue #110): exactly what building-attachment.controller.ts did
 * for GET .../attachments and POST .../attachment/owner between its zod parse and its answer, moved here whole -
 * the same service calls, in the same order, the same transaction options, the same audit row - and its refusals
 * translated into PmBuildingDoorRefusal with the bodies its `fail` answered (key for key, in order).
 */
@Injectable()
export class PrismaPmBuildingDoor implements PmBuildingDoorStore {
  async readPeriods(companyId: string, buildingId: string): Promise<unknown[]> {
    try {
      return await readPmBuildingPeriods(prisma, companyId, buildingId);
    } catch (e) {
      throw refusalOf(e);
    }
  }

  async changeOwner(input: { companyId: string; buildingId: string; effectiveFrom: Date; choice: PmOwnerChoice; actor: PmDoorActor }): Promise<unknown> {
    const { companyId, buildingId, actor } = input;
    // Who is asking, in the shape the core owner rules take (the controller's actorOf).
    const ruleActor = { userId: actor.id ?? "", role: actor.role ?? "", companyId, name: actor.name ?? null };
    try {
      // The owner BEFORE the transaction: "This company owns it" may have to CREATE the Company's own Person, which
      // must not happen inside a transaction (person.service.ts, ensureCompanySelfPerson). The Company's name is read
      // here because core may not read platform's Company (ADR-019).
      const company = await prisma.company.findFirst({ where: { id: companyId }, select: { name: true } });
      const { owner } = await resolveBuildingOwner(prisma, {
        companyId,
        buildingId,
        kind: "PM_BUILDING_ATTACHMENT",
        actor: ruleActor,
        choice: { ownerPersonId: input.choice.ownerPersonId ?? null, companyOwnsIt: input.choice.companyOwnsIt === true },
        companyName: company?.name ?? null,
      });
      const result = await prisma.$transaction(
        (tx) => changePmBuildingOwner(tx, { companyId, buildingId, ownerPersonId: owner.ownerPersonId, effectiveFrom: input.effectiveFrom, actor: ruleActor }),
        TX,
      );
      await createAuditLog({
        action: "UPDATE",
        entityType: "PM_BUILDING_ATTACHMENT",
        entityId: result.opened.id,
        newData: { closed: result.closed, opened: result.opened, ownerName: owner.name },
        description: `Building's owner in Property Management changed to ${owner.name ?? "the person on record"} from ${result.opened.effectiveFrom.toISOString().slice(0, 10)}`,
        userId: actor.id,
        userEmail: actor.email,
        userRole: actor.role,
        userName: actor.name as string | undefined,
        companyId,
      });
      return result;
    } catch (e) {
      if (isWriteConflict(e)) {
        throw new PmBuildingDoorRefusal(409, {
          success: false,
          error: "Someone else changed this building's owner at the same moment. Nothing was changed. Reload and try again.",
          code: "CONCURRENT_CHANGE",
        });
      }
      throw refusalOf(e);
    }
  }
}

/** A write conflict with another transaction (Prisma P2034, MongoDB's WriteConflict). */
const isWriteConflict = (e: unknown): boolean => {
  if (!e || typeof e !== "object") return false;
  const err = e as { code?: unknown; message?: unknown };
  return err.code === "P2034" || (typeof err.message === "string" && /write conflict|WriteConflict|TransientTransactionError/i.test(err.message));
};

/**
 * building-attachment.controller.ts `fail`, every branch but the last: a rule's refusal as the body it answered.
 * Anything else is returned as it was thrown, for the presentation layer's 500.
 */
function refusalOf(e: unknown): unknown {
  if (e instanceof BuildingNotFoundError) return new PmBuildingDoorRefusal(404, { success: false, error: e.message, code: "BUILDING_NOT_FOUND" });
  if (e instanceof BuildingOwnerForbiddenError) return new PmBuildingDoorRefusal(e.statusCode, { success: false, error: e.message, code: e.code });
  if (e instanceof BuildingOwnerRuleError) return new PmBuildingDoorRefusal(e.statusCode, { success: false, error: e.message, code: e.code, details: e.details });
  if (e instanceof UnitNotFoundError) return new PmBuildingDoorRefusal(404, { success: false, error: e.message, code: "UNIT_NOT_FOUND" });
  if (e instanceof PmBuildingAttachmentError) return new PmBuildingDoorRefusal(e.statusCode, { success: false, error: e.message, code: e.code, details: e.details });
  if (e instanceof BuildingRoleRuleError || e instanceof UnitRoleRuleError) return new PmBuildingDoorRefusal(409, { success: false, error: e.message, code: e.code });
  // A rule of the books read on the way (an unconverted Books Start Date): the user's to fix, with its own sentence.
  const status = (e as { statusCode?: unknown } | null)?.statusCode;
  if (e instanceof Error && typeof status === "number" && status >= 400 && status < 500) return new PmBuildingDoorRefusal(status, { success: false, error: e.message, code: "PM_RULE_REFUSED" });
  return e;
}
