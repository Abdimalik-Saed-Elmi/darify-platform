import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import { AppError } from "@/utils/errors";
import { createAuditLog } from "@/lib/audit-log-writer";
import { uploadFile } from "@/lib/digitalocean-spaces";
import { UnitNotFoundError, UnitRoleRuleError } from "@/business/core/unit-role.service";
import { BuildingNotFoundError } from "@/business/core/building-role.service";
import { BuildingRoleRuleError } from "@/business/core/building-roles";
import { BuildingOwnerForbiddenError, BuildingOwnerRuleError } from "@/business/core/building-owner";
import { findPersonIdByLogin } from "@/business/core/person.service";
import { assertCompanyDocumentPrivate, DOCUMENT_PRIVATE, DocumentNotPrivate, recordDocument } from "@/business/core/document/document.service";
import { AccessRefused, accessRefusalBody } from "@/platform/access/access-refusal";
import { SalesBuildingRuleError } from "@/business/sales/building-attachment.service";
import { attachInventoryItem, detachInventoryItem, InventoryItemRuleError, listInventoryItemPeriods } from "@/business/sales/inventory-item.service";
import { ListingRuleError } from "@/business/sales/listing-rules";
import {
  addTitleEvidence,
  addTitleLink,
  companySelfOwner,
  createTitleChain,
  isCompanySelfRef,
  loadTitleChainView,
  titleChainCompleteness,
  updateTitleChainLocation,
} from "@/business/sales/title/title-chain.service";
import { COMPLETENESS_WEIGHTS } from "@/business/sales/title/title-completeness";
import { MATCH_THRESHOLDS } from "@/business/sales/title/title-match-rules";
import { DoubleSaleBlocked } from "@/business/sales/double-sale";
import { salesRecordScope } from "@/business/sales/record-scope";
import { SalesTitleRefusal, type SalesTitleUser, type UploadedEvidenceFile } from "../domain/sales-title";
import type { SalesTitleStore } from "../application/sales-title";

type Db = Parameters<typeof createTitleChain>[0];
const db = prisma as unknown as Db;
type ChainArgs = Omit<Parameters<typeof createTitleChain>[1], "companyId" | "unitId">;
type LinkArgs = Omit<Parameters<typeof addTitleLink>[1], "companyId" | "titleChainId">;
type EvidenceArgs = Omit<Parameters<typeof addTitleEvidence>[1], "companyId" | "titleChainId">;

/**
 * SALES' TITLE CHAIN AND INVENTORY ITEMS, ON PRISMA (issue #194): exactly what TitleController.ts (the title chain, its
 * owners and evidence, and the four title reads) and sales.controller.ts (the inventory items) did between their body
 * parse and their answer, moved here whole - the same service calls in the same transactions, the same audit row after
 * each inventory write and none on the title chain (as on Express: what happened is written to the Unit's history) -
 * and their refusals translated into SalesTitleRefusal with the bodies each handler's `fail` answered.
 */
@Injectable()
export class PrismaSalesTitle implements SalesTitleStore {
  rules(): Record<string, unknown> {
    return { completenessWeights: COMPLETENESS_WEIGHTS, matchThresholds: MATCH_THRESHOLDS };
  }

  /** TitleController.ts `chainResponse`. */
  async chainView(companyId: string, where: { titleChainId?: string; unitId?: string }): Promise<Record<string, unknown> | null> {
    try {
      const view = await loadTitleChainView(db, { companyId, ...where });
      return view ? { ...view, completeness: titleChainCompleteness(view) } : null;
    } catch (e) {
      throw titleRefusalOf(e);
    }
  }

  noChainCompleteness(): unknown {
    return titleChainCompleteness(null);
  }

  async completeness(companyId: string, titleChainId: string): Promise<Record<string, unknown> | null> {
    try {
      const view = await loadTitleChainView(db, { companyId, titleChainId });
      if (!view) return null;
      return { titleChainId: view.chain.id, unitId: view.chain.unitId, ...titleChainCompleteness(view) };
    } catch (e) {
      throw titleRefusalOf(e);
    }
  }

  async createChain(input: { companyId: string; unitId: string; chain: Record<string, unknown>; user: SalesTitleUser }): Promise<string> {
    const { companyId, user } = input;
    try {
      const who = await actor(user);
      const chain = await prisma.$transaction((tx) =>
        createTitleChain(tx as unknown as Db, { companyId, unitId: input.unitId, ...(input.chain as ChainArgs), byUserId: who.userId, byPersonId: who.personId, scope: salesRecordScope(user, companyId) }),
      );
      return chain.id;
    } catch (e) {
      throw titleRefusalOf(e);
    }
  }

  async updateChain(input: { companyId: string; titleChainId: string; chain: Record<string, unknown>; user: SalesTitleUser }): Promise<void> {
    const { companyId, user } = input;
    try {
      const who = await actor(user);
      await prisma.$transaction((tx) =>
        updateTitleChainLocation(tx as unknown as Db, {
          companyId,
          titleChainId: input.titleChainId,
          ...(input.chain as ChainArgs),
          byUserId: who.userId,
          byPersonId: who.personId,
          scope: salesRecordScope(user, companyId),
        }),
      );
    } catch (e) {
      throw titleRefusalOf(e);
    }
  }

  async addLink(input: { companyId: string; titleChainId: string; link: Record<string, unknown>; user: SalesTitleUser }): Promise<unknown> {
    const { companyId, user } = input;
    const link = input.link as LinkArgs;
    try {
      const who = await actor(user);
      // brief 16 P3-A: the Company's own Person is recorded on first need BEFORE the transaction, so two requests at
      // once meet on a plain duplicate key (and the loser reads the winner's row) rather than on a write conflict that
      // would fail one of them. Inside the transaction it is then a read.
      if (isCompanySelfRef(link.owner)) await companySelfOwner(db, companyId);
      return await prisma.$transaction((tx) =>
        addTitleLink(tx as unknown as Db, { companyId, titleChainId: input.titleChainId, ...link, byUserId: who.userId, byPersonId: who.personId, scope: salesRecordScope(user, companyId) }),
      );
    } catch (e) {
      throw titleRefusalOf(e);
    }
  }

  /**
   * JSON with an existing `documentId`, or multipart with the file in `file`: the file goes to Spaces through
   * `uploadFile`, and its core Document row is recorded through the core Document service, linked to the chain's Unit.
   */
  async addEvidence(input: { companyId: string; titleChainId: string; evidence: Record<string, unknown>; file: UploadedEvidenceFile | null; user: SalesTitleUser }): Promise<unknown> {
    const { companyId, file } = input;
    const evidence = input.evidence as EvidenceArgs;
    try {
      const who = await actor(input.user);
      if (file && !who.userId) throw new SalesTitleRefusal(401, { success: false, error: "Authenticated user is required to upload evidence" });
      const chain = await prisma.titleChain.findFirst({ where: { id: input.titleChainId, companyId }, select: { id: true, unitId: true } });
      if (!chain) throw new SalesTitleRefusal(404, { success: false, error: "Title chain not found" });

      // brief 9 AC: an existing Document offered as evidence must already be private (refused, not re-ACLed). A
      // Document not in the Company falls through to the service's own 404, unchanged.
      if (evidence.documentId && !file) {
        await assertCompanyDocumentPrivate(db, { companyId, documentId: evidence.documentId, purpose: "title evidence" });
      }

      let upload: { url: string; file: UploadedEvidenceFile; private: boolean } | null = null;
      if (file) {
        const isIdentity = evidence.kind === "WITNESS" || evidence.kind === "IDENTITY_DOCUMENT";
        // R6-H-6 / ADR-047(b): title evidence is stored private, with no filename in its key or object metadata, and
        // served only through a signed URL made at read time.
        const result = await uploadFile(file, companyId, isIdentity ? "IDENTITY_CARD" : "OTHER", {
          name: file.originalname,
          description: `Title evidence (${evidence.kind})`,
          uploadedBy: who.userId!,
          context: "unit",
          companyId,
          visibility: "private",
        });
        if (!result.success || !result.document) throw new SalesTitleRefusal(400, { success: false, error: result.error || "Failed to upload the evidence document" });
        upload = { url: result.document.fileUrl, file, private: result.document.visibility === "private" };
      }

      return await prisma.$transaction(async (tx) => {
        let documentId = evidence.documentId ?? null;
        if (upload) {
          const doc = await recordDocument(tx as unknown as Db, {
            companyId,
            uploadedById: who.userId!,
            name: upload.file.originalname,
            fileName: upload.file.originalname,
            description: `Title evidence (${evidence.kind})`,
            type: `TITLE_${evidence.kind}`,
            url: upload.url,
            fileSize: upload.file.size,
            fileType: upload.file.mimetype,
            unitId: chain.unitId,
            // From the upload's own result: recordDocument refuses a TITLE_* row that is not private.
            visibility: upload.private ? DOCUMENT_PRIVATE : null,
          });
          documentId = doc.id;
        }
        return addTitleEvidence(tx as unknown as Db, { companyId, titleChainId: chain.id, ...evidence, documentId, byUserId: who.userId, byPersonId: who.personId });
      });
    } catch (e) {
      throw titleRefusalOf(e);
    }
  }

  async listInventory(companyId: string, unitId: string): Promise<unknown[]> {
    try {
      return await listInventoryItemPeriods(prisma, companyId, unitId);
    } catch (e) {
      throw inventoryRefusalOf(e);
    }
  }

  async attachInventory(input: { companyId: string; unitId: string; effectiveFrom: Date; user: SalesTitleUser }): Promise<unknown> {
    const { companyId, user } = input;
    try {
      const row = await prisma.$transaction((tx) => attachInventoryItem(tx, { companyId, unitId: input.unitId, effectiveFrom: input.effectiveFrom, byUserId: user.id }));
      await audit(user, companyId, "CREATE", row.id, row, "Unit added to sales inventory");
      return row;
    } catch (e) {
      throw inventoryRefusalOf(e);
    }
  }

  async detachInventory(input: { companyId: string; unitId: string; effectiveTo: Date; user: SalesTitleUser }): Promise<unknown> {
    const { companyId, user } = input;
    try {
      const row = await prisma.$transaction((tx) => detachInventoryItem(tx, { companyId, unitId: input.unitId, effectiveTo: input.effectiveTo, byUserId: user.id }));
      await audit(user, companyId, "UPDATE", row.id, row, "Unit taken out of sales inventory");
      return row;
    } catch (e) {
      throw inventoryRefusalOf(e);
    }
  }
}

/** TitleController.ts `actor`: the signed-in user, and their Person found from their own login. */
const actor = async (user: SalesTitleUser) => {
  const userId = user.id ?? null;
  return { userId, personId: userId ? await findPersonIdByLogin(db, userId) : null };
};

/** sales.controller.ts `audit`, for the SALES_INVENTORY_ITEM rows (no oldData: these writes only add or close). */
async function audit(user: SalesTitleUser, companyId: string, action: string, entityId: string, newData: unknown, description: string) {
  await createAuditLog({
    action,
    entityType: "SALES_INVENTORY_ITEM",
    entityId,
    newData,
    description,
    userId: user.id,
    userEmail: user.email,
    userRole: user.role,
    userName: user.name as string | undefined,
    companyId,
  });
}

/** sales.controller.ts `ruleStatus`. */
const ruleStatus = (e: unknown): number | null => {
  if (e instanceof UnitNotFoundError || e instanceof BuildingNotFoundError) return 404;
  if (e instanceof BuildingOwnerForbiddenError || e instanceof BuildingOwnerRuleError) return e.statusCode;
  if (e instanceof UnitRoleRuleError || e instanceof InventoryItemRuleError || e instanceof BuildingRoleRuleError || e instanceof SalesBuildingRuleError) return 409;
  if (e instanceof ListingRuleError) return e.code === "BAD_PRICE" || e.code === "BAD_INITIAL_STATE" ? 400 : 409;
  return null;
};

/** sales.controller.ts `fail`, every branch but the last. Anything else is returned as thrown, for the 500. */
function inventoryRefusalOf(e: unknown): unknown {
  const status = ruleStatus(e);
  if (!status) return e;
  const code = (e as { code?: string }).code ?? (e instanceof BuildingNotFoundError ? "BUILDING_NOT_FOUND" : "UNIT_NOT_FOUND");
  const details = (e as { details?: unknown }).details;
  return new SalesTitleRefusal(status, { success: false, error: (e as Error).message, code, ...(details === undefined ? {} : { details }) });
}

/** TitleController.ts `fail`, every branch but the last. Anything else is returned as thrown, for the 500. */
function titleRefusalOf(error: unknown): unknown {
  if (error instanceof SalesTitleRefusal) return error;
  if (error instanceof BuildingNotFoundError) return new SalesTitleRefusal(404, { success: false, error: error.message, code: "BUILDING_NOT_FOUND" });
  if (error instanceof DoubleSaleBlocked) return new SalesTitleRefusal(409, { success: false, code: error.code, error: error.message, data: { hold: error.hold, holds: error.holds } });
  if (error instanceof DocumentNotPrivate) return new SalesTitleRefusal(error.statusCode, { success: false, code: error.code, error: error.message });
  // brief 9 integration: layer 4 is SW's refusal (RECORD_NOT_IN_SCOPE, 404), answered in SW's one shape.
  if (error instanceof AccessRefused) return new SalesTitleRefusal(error.statusCode, accessRefusalBody(error) as unknown as Record<string, unknown>);
  // brief 9 SA: a refusal with a stable code (layer 4, self-clearance) carries it.
  if (error instanceof AppError) {
    return new SalesTitleRefusal(error.statusCode, { success: false, error: error.message, ...((error as { code?: unknown }).code ? { code: (error as { code?: unknown }).code } : {}) });
  }
  return error;
}
