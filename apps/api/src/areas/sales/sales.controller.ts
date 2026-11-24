import type { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { formatMoney } from "@/utils/money";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { UnitNotFoundError, UnitRoleRuleError } from "@/areas/core/unit-role.service";
import { assertBuilding, BuildingNotFoundError } from "@/areas/core/building-role.service";
import { BuildingRoleRuleError } from "@/areas/core/building-roles";
import { BuildingOwnerForbiddenError, BuildingOwnerRuleError } from "@/areas/core/building-owner";
import { resolveBuildingOwner } from "@/areas/core/building-owner.service";
import { attachSalesBuilding, endSalesBuilding, readSalesBuildingPeriods, SalesBuildingRuleError, updateSalesBuildingAttachment } from "@/areas/sales/building-attachment.service";
import { attachInventoryItem, detachInventoryItem, InventoryItemRuleError, listInventoryItemPeriods } from "@/areas/sales/inventory-item.service";
import { ListingRuleError } from "@/areas/sales/listing-rules";
import {
  createListing,
  getListing,
  listListings,
  transitionListing,
  updateListing,
  withPossession,
  type ListingView,
  type TenancyEncumbranceReader,
} from "@/areas/sales/listing.service";
import {
  buildingAttachmentEndSchema,
  buildingAttachmentUpdateSchema,
  buildingAttachSchema,
  inventoryAttachSchema,
  inventoryDetachSchema,
  listingCreateSchema,
  listingListQuerySchema,
  listingStateSchema,
  listingUpdateSchema,
} from "@/areas/sales/sales.validation";

/**
 * HTTP handlers of the sales API (brief 8 F), in the pattern of the admin controllers: company from
 * the token (getCompanyIdOrRespond), zod bodies, `{ success, data }` responses, an audit row per
 * write (createAuditLog), errors logged and answered without internals.
 *
 * Built by a factory so the composition root can hand in the tenancy reader: sales imports nothing
 * from pm (ADR-041(c)). Mounted behind the sales module switch and the ADMIN role.
 */

type Who = { id?: string; email?: string; role?: string; name?: string };
const who = (req: Request): Who => ((req as Request & { user?: Who }).user ?? {});

const ruleStatus = (e: unknown): number | null => {
  if (e instanceof UnitNotFoundError || e instanceof BuildingNotFoundError) return 404;
  // The seller's own refusals keep their sentence and their code (403 for the actor, 409 for the rule).
  if (e instanceof BuildingOwnerForbiddenError || e instanceof BuildingOwnerRuleError) return e.statusCode;
  if (e instanceof UnitRoleRuleError || e instanceof InventoryItemRuleError || e instanceof BuildingRoleRuleError || e instanceof SalesBuildingRuleError) return 409;
  if (e instanceof ListingRuleError) return e.code === "BAD_PRICE" || e.code === "BAD_INITIAL_STATE" ? 400 : 409;
  return null;
};

function fail(res: Response, e: unknown, what: string) {
  const status = ruleStatus(e);
  if (status) {
    const code = (e as { code?: string }).code ?? (e instanceof BuildingNotFoundError ? "BUILDING_NOT_FOUND" : "UNIT_NOT_FOUND");
    const details = (e as { details?: unknown }).details;
    return res.status(status).json({ success: false, error: (e as Error).message, code, ...(details === undefined ? {} : { details }) });
  }
  logger.error(`Error ${what}:`, e);
  return res.status(500).json({ success: false, error: `Failed to ${what}` });
}

const badRequest = (res: Response, error: unknown) => res.status(400).json({ success: false, error });

/** Who is asking, in the shape the core owner rules take. */
const actorOf = (req: Request, companyId: string) => {
  const u = who(req);
  return { userId: u.id ?? "", role: u.role ?? "", companyId, name: u.name ?? null };
};

/**
 * The SELLER the body named, resolved before any transaction opens (the owner's ruling of 18 November
 * 2026, 21:10 points 2 and 4). "This company owns it" may have to CREATE the Company's own Person,
 * which must not happen inside a transaction (person.service.ts's note on `ensureCompanySelfPerson`);
 * inside it the service's own check is then a read. The Company's name is read here because core may
 * not read platform's Company (ADR-019).
 */
async function resolveSellerForBuilding(req: Request, companyId: string, buildingId: string, choice: { ownerPersonId?: string; companyOwnsIt?: true }) {
  const company = await prisma.company.findFirst({ where: { id: companyId }, select: { name: true } });
  const out = await resolveBuildingOwner(prisma, {
    companyId,
    buildingId,
    kind: "SALES_BUILDING_ATTACHMENT",
    actor: actorOf(req, companyId),
    // The parsed body's, never `req.body` read again: the schema is what says an id looks like an id.
    choice: { ownerPersonId: choice.ownerPersonId ?? null, companyOwnsIt: choice.companyOwnsIt === true },
    companyName: company?.name ?? null,
  });
  return out.owner;
}

const view = (l: ListingView) => ({ ...l, askingPrice: formatMoney(l.askingPriceMinor / 100, l.currency) });

/** `oldData` is the before-image of a row amended in place (ledger review F3); left out where a write only adds. */
async function audit(req: Request, companyId: string, action: string, entityType: string, entityId: string, newData: unknown, description: string, oldData?: unknown) {
  const u = who(req);
  await createAuditLog({ action, entityType, entityId, ...(oldData === undefined ? {} : { oldData }), newData, description, userId: u.id, userEmail: u.email, userRole: u.role, userName: u.name, companyId });
}

/** The bulk building calls touch every Unit of a Building in one transaction: more time than the 5 s default. */
const BULK_TX = { maxWait: 10_000, timeout: 60_000 };

export function makeSalesController(deps: { readEncumbrance?: TenancyEncumbranceReader } = {}) {
  const read = deps.readEncumbrance;

  /** POST /sales/units/:unitId/inventory-item */
  const attachInventory = async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = inventoryAttachSchema.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const row = await prisma.$transaction((tx) =>
        attachInventoryItem(tx, { companyId, unitId: req.params.unitId, effectiveFrom: parsed.data.effectiveFrom ?? new Date(), byUserId: who(req).id }),
      );
      await audit(req, companyId, "CREATE", "SALES_INVENTORY_ITEM", row.id, row, "Unit added to sales inventory");
      return res.status(201).json({ success: true, data: row });
    } catch (e) {
      return fail(res, e, "add the unit to sales inventory");
    }
  };

  /** POST /sales/units/:unitId/inventory-item/detach */
  const detachInventory = async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = inventoryDetachSchema.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const row = await prisma.$transaction((tx) =>
        detachInventoryItem(tx, { companyId, unitId: req.params.unitId, effectiveTo: parsed.data.effectiveTo ?? new Date(), byUserId: who(req).id }),
      );
      await audit(req, companyId, "UPDATE", "SALES_INVENTORY_ITEM", row.id, row, "Unit taken out of sales inventory");
      return res.status(200).json({ success: true, data: row });
    } catch (e) {
      return fail(res, e, "take the unit out of sales inventory");
    }
  };

  /** GET /sales/units/:unitId/inventory-items: every period, closed ones included. */
  const listInventory = async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      return res.status(200).json({ success: true, data: await listInventoryItemPeriods(prisma, companyId, req.params.unitId) });
    } catch (e) {
      return fail(res, e, "list sales inventory");
    }
  };

  /** GET /sales/buildings/:buildingId/attachments: every period with its counts (Brief 16, contract 3.1). */
  const listBuildingAttachments = async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      await assertBuilding(prisma, companyId, req.params.buildingId);
      return res.status(200).json({ success: true, data: { periods: await readSalesBuildingPeriods(prisma, companyId, req.params.buildingId) } });
    } catch (e) {
      return fail(res, e, "list the building's sales periods");
    }
  };

  /** POST /sales/buildings/:buildingId/attachment: opens the period and puts the building's units into inventory. */
  const attachBuilding = async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = buildingAttachSchema.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const company = await prisma.company.findFirst({ where: { id: companyId }, select: { currency: true } });
      const seller = await resolveSellerForBuilding(req, companyId, req.params.buildingId, parsed.data);
      const result = await prisma.$transaction(
        // The currency is the Company's, as a Listing's is (ADR-010; ledger review F3): never the body's.
        (tx) =>
          attachSalesBuilding(tx, {
            companyId,
            buildingId: req.params.buildingId,
            ...parsed.data,
            ownerPersonId: seller.ownerPersonId,
            actor: actorOf(req, companyId),
            currency: company?.currency ?? "USD",
            byUserId: who(req).id,
          }),
        BULK_TX,
      );
      await audit(req, companyId, "CREATE", "SALES_BUILDING_ATTACHMENT", result.attachment.id, { ...result.attachment, attachedUnitIds: result.attachedUnitIds, sellerName: seller.name }, `Building added to sales, sold for ${seller.name ?? "the person on record"}`);
      return res.status(201).json({ success: true, data: result });
    } catch (e) {
      return fail(res, e, "add the building to sales");
    }
  };

  /**
   * PATCH /sales/buildings/:buildingId/attachment: the open period's descriptive fields, with the cost
   * and the asking price. The row is amended in place, so the audit row carries the row as it was
   * (`oldData`) beside what was sent (ledger review F3). `currency` is not accepted.
   */
  const updateBuildingAttachment = async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = buildingAttachmentUpdateSchema.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, parsed.error.flatten());
      // A changed seller is resolved first, for the same reason the attach does it: the one click may
      // have to record the Company's own Person. Left out of the body, the seller is untouched.
      const changesSeller = parsed.data.ownerPersonId !== undefined || parsed.data.companyOwnsIt === true;
      const seller = changesSeller ? await resolveSellerForBuilding(req, companyId, req.params.buildingId, parsed.data) : null;
      const fields = { ...parsed.data, ...(seller ? { ownerPersonId: seller.ownerPersonId } : {}) };
      const { before, attachment } = await prisma.$transaction((tx) => updateSalesBuildingAttachment(tx, { companyId, buildingId: req.params.buildingId, fields, actor: actorOf(req, companyId) }));
      // The before-image IS the seller's history: it is undated, so the audit row is where "who it was" lives.
      await audit(req, companyId, "UPDATE", "SALES_BUILDING_ATTACHMENT", attachment.id, fields, seller ? `Building's seller changed to ${seller.name ?? "the person on record"}` : "Building's sales details updated", before);
      return res.status(200).json({ success: true, data: attachment });
    } catch (e) {
      return fail(res, e, "update the building's sales details");
    }
  };

  /** POST /sales/buildings/:buildingId/attachment/end: refused while any unit has open business. */
  const endBuildingAttachment = async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = buildingAttachmentEndSchema.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const result = await prisma.$transaction((tx) => endSalesBuilding(tx, { companyId, buildingId: req.params.buildingId, effectiveTo: parsed.data.effectiveTo, byUserId: who(req).id }), BULK_TX);
      await audit(req, companyId, "UPDATE", "SALES_BUILDING_ATTACHMENT", result.attachment.id, { ...result.attachment, detachedUnitIds: result.detachedUnitIds }, "Building taken out of sales");
      return res.status(200).json({ success: true, data: result });
    } catch (e) {
      return fail(res, e, "take the building out of sales");
    }
  };

  /** POST /sales/listings */
  const create = async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = listingCreateSchema.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const company = await prisma.company.findFirst({ where: { id: companyId }, select: { currency: true } });
      const row = await prisma.$transaction((tx) => createListing(tx, { companyId, ...parsed.data, currency: company?.currency ?? "USD", byUserId: who(req).id }));
      await audit(req, companyId, "CREATE", "SALES_LISTING", row.id, row, "Listing created");
      const [v] = await withPossession([row], read);
      return res.status(201).json({ success: true, data: view(v) });
    } catch (e) {
      return fail(res, e, "create the listing");
    }
  };

  /** GET /sales/listings */
  const list = async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = listingListQuerySchema.safeParse(req.query);
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const { rows, total } = await listListings(prisma, { companyId, ...parsed.data });
      const page = parsed.data.page ?? 1;
      const limit = parsed.data.limit ?? 50;
      return res.status(200).json({ success: true, data: (await withPossession(rows, read)).map(view), pagination: { page, limit, total } });
    } catch (e) {
      return fail(res, e, "list listings");
    }
  };

  /** GET /sales/listings/:listingId */
  const getOne = async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const row = await getListing(prisma, companyId, req.params.listingId);
      if (!row) return res.status(404).json({ success: false, error: "Listing not found" });
      const [v] = await withPossession([row], read);
      return res.status(200).json({ success: true, data: view(v) });
    } catch (e) {
      return fail(res, e, "read the listing");
    }
  };

  /** PATCH /sales/listings/:listingId: asking price, availability, notes. */
  const update = async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = listingUpdateSchema.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, parsed.error.flatten());
      const row = await prisma.$transaction((tx) => updateListing(tx, { companyId, listingId: req.params.listingId, ...parsed.data }));
      if (!row) return res.status(404).json({ success: false, error: "Listing not found" });
      await audit(req, companyId, "UPDATE", "SALES_LISTING", row.id, parsed.data, "Listing updated");
      const [v] = await withPossession([row], read);
      return res.status(200).json({ success: true, data: view(v) });
    } catch (e) {
      return fail(res, e, "update the listing");
    }
  };

  /** POST /sales/listings/:listingId/state: staff moves (list, withdraw, relist). */
  const changeState = async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = listingStateSchema.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const row = await prisma.$transaction((tx) => transitionListing(tx, { companyId, listingId: req.params.listingId, to: parsed.data.to, by: "STAFF" }));
      if (!row) return res.status(404).json({ success: false, error: "Listing not found" });
      await audit(req, companyId, "UPDATE", "SALES_LISTING", row.id, { state: row.state }, `Listing ${row.state.toLowerCase()}`);
      const [v] = await withPossession([row], read);
      return res.status(200).json({ success: true, data: view(v) });
    } catch (e) {
      return fail(res, e, "change the listing state");
    }
  };

  return { attachInventory, detachInventory, listInventory, listBuildingAttachments, attachBuilding, updateBuildingAttachment, endBuildingAttachment, create, list, getOne, update, changeState };
}
