import type { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { startOfUtcDay } from "@/utils/date-buckets";
import { formatMoney } from "@/utils/money";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { UnitNotFoundError, UnitRoleRuleError } from "@/areas/core/unit-role.service";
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
  if (e instanceof UnitNotFoundError) return 404;
  if (e instanceof UnitRoleRuleError || e instanceof InventoryItemRuleError) return 409;
  if (e instanceof ListingRuleError) return e.code === "BAD_PRICE" || e.code === "BAD_INITIAL_STATE" ? 400 : 409;
  return null;
};

function fail(res: Response, e: unknown, what: string) {
  const status = ruleStatus(e);
  if (status) {
    const code = (e as { code?: string }).code ?? "UNIT_NOT_FOUND";
    return res.status(status).json({ success: false, error: (e as Error).message, code });
  }
  logger.error(`Error ${what}:`, e);
  return res.status(500).json({ success: false, error: `Failed to ${what}` });
}

const badRequest = (res: Response, error: unknown) => res.status(400).json({ success: false, error });

const view = (l: ListingView) => ({ ...l, askingPrice: formatMoney(l.askingPriceMinor / 100, l.currency) });

async function audit(req: Request, companyId: string, action: string, entityType: string, entityId: string, newData: unknown, description: string) {
  const u = who(req);
  await createAuditLog({ action, entityType, entityId, newData, description, userId: u.id, userEmail: u.email, userRole: u.role, userName: u.name, companyId });
}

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
        attachInventoryItem(tx, { companyId, unitId: req.params.unitId, effectiveFrom: parsed.data.effectiveFrom ?? startOfUtcDay(new Date()), byUserId: who(req).id }),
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

  return { attachInventory, detachInventory, listInventory, create, list, getOne, update, changeState };
}
