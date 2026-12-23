import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import { AppError } from "@/utils/errors";
import { createAuditLog } from "@/lib/audit-log-writer";
import { UnitNotFoundError, UnitRoleRuleError } from "@/business/core/unit-role.service";
import { assertBuilding, BuildingNotFoundError } from "@/business/core/building-role.service";
import { BuildingRoleRuleError } from "@/business/core/building-roles";
import { BuildingOwnerForbiddenError, BuildingOwnerRuleError } from "@/business/core/building-owner";
import { findPersonIdByLogin } from "@/business/core/person.service";
import { DocumentNotPrivate } from "@/business/core/document/document.service";
import { AccessRefused, accessRefusalBody } from "@/platform/access/access-refusal";
import { endSalesBuilding, readSalesBuildingPeriods, SalesBuildingRuleError } from "@/business/sales/building-attachment.service";
import { InventoryItemRuleError } from "@/business/sales/inventory-item.service";
import { ListingRuleError } from "@/business/sales/listing-rules";
import { addEvidenceForBuilding, createTitleChainsForBuilding } from "@/business/sales/building-title-chain.service";
import { companySelfOwner, createTitleChain, isCompanySelfRef } from "@/business/sales/title/title-chain.service";
import { DoubleSaleBlocked } from "@/business/sales/double-sale";
import { salesRecordScope } from "@/business/sales/record-scope";
import { SalesBuildingDoorRefusal, type SalesDoorUser } from "../domain/sales-building-door";
import type { SalesBuildingDoorStore } from "../application/sales-building-door";

/** The bulk building calls touch every Unit of a Building in one transaction: more time than the 5 s default. */
const BULK_TX = { maxWait: 10_000, timeout: 60_000 };

type Db = Parameters<typeof createTitleChain>[0];
const db = prisma as unknown as Db;
type ChainArgs = Parameters<typeof createTitleChainsForBuilding>[1];
type EvidenceArgs = Parameters<typeof addEvidenceForBuilding>[1];

/**
 * SALES' BUILDING DOOR, ON PRISMA (issue #110): exactly what sales.controller.ts (the periods read and the end) and
 * TitleController.ts (the building-level title chain and its evidence) did between their zod parse and their answer,
 * moved here whole - the same service calls in the same transactions with the same options, the same audit row on
 * the end and none on the title chain (as on Express: what happened is written to each Unit's history) - and their
 * refusals translated into SalesBuildingDoorRefusal with the bodies each handler's `fail` answered.
 */
@Injectable()
export class PrismaSalesBuildingDoor implements SalesBuildingDoorStore {
  async readPeriods(companyId: string, buildingId: string): Promise<unknown[]> {
    try {
      await assertBuilding(prisma, companyId, buildingId);
      return await readSalesBuildingPeriods(prisma, companyId, buildingId);
    } catch (e) {
      throw attachmentRefusalOf(e);
    }
  }

  async end(input: { companyId: string; buildingId: string; effectiveTo: Date; user: SalesDoorUser }): Promise<unknown> {
    const { companyId, buildingId, user } = input;
    try {
      const result = await prisma.$transaction((tx) => endSalesBuilding(tx, { companyId, buildingId, effectiveTo: input.effectiveTo, byUserId: user.id }), BULK_TX);
      await createAuditLog({
        action: "UPDATE",
        entityType: "SALES_BUILDING_ATTACHMENT",
        entityId: result.attachment.id,
        newData: { ...result.attachment, detachedUnitIds: result.detachedUnitIds },
        description: "Building taken out of sales",
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        userName: user.name as string | undefined,
        companyId,
      });
      return result;
    } catch (e) {
      throw attachmentRefusalOf(e);
    }
  }

  async createTitleChains(input: { companyId: string; buildingId: string; chain: Record<string, unknown>; links: unknown[]; user: SalesDoorUser }): Promise<unknown> {
    const { companyId, buildingId, user } = input;
    const links = input.links as ChainArgs["links"];
    try {
      const who = await actor(user);
      // brief 16 P3-A: as in addLink, the Company's own Person is recorded before the transaction.
      if (links.some((l) => isCompanySelfRef(l.owner))) await companySelfOwner(db, companyId);
      return await prisma.$transaction(
        (tx) =>
          createTitleChainsForBuilding(tx as unknown as Db, {
            companyId,
            buildingId,
            chain: input.chain as ChainArgs["chain"],
            links,
            byUserId: who.userId,
            byPersonId: who.personId,
            scope: salesRecordScope(user, companyId),
          }),
        BULK_TX,
      );
    } catch (e) {
      throw titleRefusalOf(e);
    }
  }

  async addTitleEvidence(input: { companyId: string; buildingId: string; evidence: Record<string, unknown>; user: SalesDoorUser }): Promise<unknown> {
    const { companyId, buildingId, user } = input;
    try {
      const who = await actor(user);
      return await prisma.$transaction(
        (tx) =>
          addEvidenceForBuilding(tx as unknown as Db, {
            companyId,
            buildingId,
            evidence: input.evidence as EvidenceArgs["evidence"],
            byUserId: who.userId,
            byPersonId: who.personId,
            scope: salesRecordScope(user, companyId),
          }),
        BULK_TX,
      );
    } catch (e) {
      throw titleRefusalOf(e);
    }
  }
}

/** TitleController.ts `actor`: the signed-in user, and their Person found from their own login. */
const actor = async (user: SalesDoorUser) => {
  const userId = user.id ?? null;
  return { userId, personId: userId ? await findPersonIdByLogin(db, userId) : null };
};

/** sales.controller.ts `ruleStatus`. */
const ruleStatus = (e: unknown): number | null => {
  if (e instanceof UnitNotFoundError || e instanceof BuildingNotFoundError) return 404;
  // The seller's own refusals keep their sentence and their code (403 for the actor, 409 for the rule).
  if (e instanceof BuildingOwnerForbiddenError || e instanceof BuildingOwnerRuleError) return e.statusCode;
  if (e instanceof UnitRoleRuleError || e instanceof InventoryItemRuleError || e instanceof BuildingRoleRuleError || e instanceof SalesBuildingRuleError) return 409;
  if (e instanceof ListingRuleError) return e.code === "BAD_PRICE" || e.code === "BAD_INITIAL_STATE" ? 400 : 409;
  return null;
};

/** sales.controller.ts `fail`, every branch but the last. Anything else is returned as thrown, for the 500. */
function attachmentRefusalOf(e: unknown): unknown {
  const status = ruleStatus(e);
  if (!status) return e;
  const code = (e as { code?: string }).code ?? (e instanceof BuildingNotFoundError ? "BUILDING_NOT_FOUND" : "UNIT_NOT_FOUND");
  const details = (e as { details?: unknown }).details;
  return new SalesBuildingDoorRefusal(status, { success: false, error: (e as Error).message, code, ...(details === undefined ? {} : { details }) });
}

/** TitleController.ts `fail`, every branch but the last. Anything else is returned as thrown, for the 500. */
function titleRefusalOf(error: unknown): unknown {
  // brief 16 SA: the building-level calls name a Building.
  if (error instanceof BuildingNotFoundError) return new SalesBuildingDoorRefusal(404, { success: false, error: error.message, code: "BUILDING_NOT_FOUND" });
  if (error instanceof DoubleSaleBlocked) return new SalesBuildingDoorRefusal(409, { success: false, code: error.code, error: error.message, data: { hold: error.hold, holds: error.holds } });
  if (error instanceof DocumentNotPrivate) return new SalesBuildingDoorRefusal(error.statusCode, { success: false, code: error.code, error: error.message });
  // brief 9 integration: layer 4 is SW's refusal (RECORD_NOT_IN_SCOPE, 404), answered in SW's one shape.
  if (error instanceof AccessRefused) return new SalesBuildingDoorRefusal(error.statusCode, accessRefusalBody(error) as unknown as Record<string, unknown>);
  // brief 9 SA: a refusal with a stable code (layer 4, self-clearance) carries it.
  if (error instanceof AppError) {
    return new SalesBuildingDoorRefusal(error.statusCode, { success: false, error: error.message, ...((error as { code?: unknown }).code ? { code: (error as { code?: unknown }).code } : {}) });
  }
  return error;
}
