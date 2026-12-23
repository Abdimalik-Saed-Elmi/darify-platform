import { Controller, Get, Inject, Patch, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { inventoryAttachSchema, inventoryDetachSchema } from "@/business/sales/sales.validation";
import { titleChainCreateSchema, titleChainUpdateSchema, titleEvidenceCreateSchema, titleLinkCreateSchema } from "@/validation/admin/sales/TitleValidation";
import { SalesTitleRefusal, type SalesTitleUser, type UploadedEvidenceFile } from "../domain/sales-title";
import { SALES_TITLE, type SalesTitle } from "../application/sales-title";
import {
  SALES_INVENTORY_ATTACH_ROUTE,
  SALES_INVENTORY_DETACH_ROUTE,
  SALES_INVENTORY_ITEMS_ROUTE,
  SALES_TITLE_CHAIN_ROUTE,
  SALES_TITLE_COMPLETENESS_ROUTE,
  SALES_TITLE_EVIDENCE_ROUTE,
  SALES_TITLE_LINKS_ROUTE,
  SALES_TITLE_RULES_ROUTE,
  SALES_TITLE_UNIT_CHAIN_ROUTE,
} from "./sales-title.routes";

type GuardedRequest = Request & { user?: SalesTitleUser; file?: UploadedEvidenceFile };

/**
 * SALES' TITLE CHAIN AND INVENTORY ITEMS ON NESTJS (issue #194, P2-15): what Title.Routes.ts served through
 * TitleController.ts (the rules, a Unit's chain, a chain, its completeness, and the chain create, edit, owner and
 * evidence writes) and Sales.Routes.ts through sales.controller.ts (a Unit's inventory periods, its attach and its
 * detach), all eleven handlers deleted there.
 *
 * In front of each route the composition root runs the legacy chain exactly as Express ran it - the legacy app's front
 * middleware, the admin mount's guards (authenticate, requireWritableCompany, authorize(ADMIN)), the sales Module
 * switch as each router ran it, and the evidence's multer (singleFileUpload) - so each handler starts where its
 * Express handler started, and answers:
 *
 *   no Company on the user -> 400 "Company ID required" (getCompanyIdOrRespond; the rules read asks for none)
 *   the request schema     -> 400 { success:false, error: <zod fieldErrors> }
 *   a rule                 -> its status and body (SalesTitleRefusal, the translation of each handler's `fail`)
 *   anything else          -> 500 { success:false, error: "Failed to <what>" }, logged as each controller logged it
 *                             ("Error: <what>:" for the title chain, "Error <what>:" for the inventory items).
 */
@Controller()
export class SalesTitleController {
  constructor(@Inject(SALES_TITLE) private readonly sales: SalesTitle) {}

  /** GET .../title/rules: the weights and thresholds in force, so a screen can show them. No Company is asked for. */
  @Get(SALES_TITLE_RULES_ROUTE)
  rules(@Req() _req: GuardedRequest, @Res() res: Response): void {
    res.status(200).json({ success: true, data: this.sales.rules() });
  }

  /** GET .../title/units/:unitId/chain */
  @Get(SALES_TITLE_UNIT_CHAIN_ROUTE)
  async unitChain(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const data = await this.sales.chainOfUnit(companyId, req.params.unitId);
      if (!data) {
        res.status(404).json({ success: false, error: "This Unit has no title chain", data: { completeness: this.sales.noChainCompleteness() } });
        return;
      }
      res.status(200).json({ success: true, data });
    } catch (e) {
      answer(res, e, "load the title chain", "Error: ");
    }
  }

  /** POST .../title/units/:unitId/chain */
  @Post(SALES_TITLE_UNIT_CHAIN_ROUTE)
  async createChain(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = titleChainCreateSchema.safeParse(multipartBody(req));
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const data = await this.sales.createChain({ companyId, unitId: req.params.unitId, chain: parsed.data, user: req.user ?? {} });
      res.status(201).json({ success: true, data });
    } catch (e) {
      answer(res, e, "create the title chain", "Error: ");
    }
  }

  /** GET .../title/chains/:chainId */
  @Get(SALES_TITLE_CHAIN_ROUTE)
  async chain(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const data = await this.sales.chain(companyId, req.params.chainId);
      if (!data) {
        res.status(404).json({ success: false, error: "Title chain not found" });
        return;
      }
      res.status(200).json({ success: true, data });
    } catch (e) {
      answer(res, e, "load the title chain", "Error: ");
    }
  }

  /** PATCH .../title/chains/:chainId */
  @Patch(SALES_TITLE_CHAIN_ROUTE)
  async updateChain(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = titleChainUpdateSchema.safeParse(multipartBody(req));
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const data = await this.sales.updateChain({ companyId, titleChainId: req.params.chainId, chain: parsed.data, user: req.user ?? {} });
      res.status(200).json({ success: true, data });
    } catch (e) {
      answer(res, e, "update the title chain", "Error: ");
    }
  }

  /** POST .../title/chains/:chainId/links */
  @Post(SALES_TITLE_LINKS_ROUTE)
  async addLink(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = titleLinkCreateSchema.safeParse(multipartBody(req));
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const data = await this.sales.addLink({ companyId, titleChainId: req.params.chainId, link: parsed.data, user: req.user ?? {} });
      res.status(201).json({ success: true, data });
    } catch (e) {
      answer(res, e, "add the owner to the title chain", "Error: ");
    }
  }

  /** POST .../title/chains/:chainId/evidence: JSON with an existing documentId, or multipart with the file in `file`. */
  @Post(SALES_TITLE_EVIDENCE_ROUTE)
  async addEvidence(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = titleEvidenceCreateSchema.safeParse(multipartBody(req));
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const data = await this.sales.addEvidence({ companyId, titleChainId: req.params.chainId, evidence: parsed.data, file: req.file ?? null, user: req.user ?? {} });
      res.status(201).json({ success: true, data });
    } catch (e) {
      answer(res, e, "add the title evidence", "Error: ");
    }
  }

  /** GET .../title/chains/:chainId/completeness: the score, every check, and what is missing. */
  @Get(SALES_TITLE_COMPLETENESS_ROUTE)
  async completeness(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const data = await this.sales.completeness(companyId, req.params.chainId);
      if (!data) {
        res.status(404).json({ success: false, error: "Title chain not found" });
        return;
      }
      res.status(200).json({ success: true, data });
    } catch (e) {
      answer(res, e, "score the title chain", "Error: ");
    }
  }

  /** GET /sales/units/:unitId/inventory-items: every period, closed ones included. */
  @Get(SALES_INVENTORY_ITEMS_ROUTE)
  async listInventory(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      res.status(200).json({ success: true, data: await this.sales.listInventory(companyId, req.params.unitId) });
    } catch (e) {
      answer(res, e, "list sales inventory", "Error ");
    }
  }

  /** POST /sales/units/:unitId/inventory-item */
  @Post(SALES_INVENTORY_ATTACH_ROUTE)
  async attachInventory(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = inventoryAttachSchema.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const data = await this.sales.attachInventory({ companyId, unitId: req.params.unitId, effectiveFrom: parsed.data.effectiveFrom ?? new Date(), user: req.user ?? {} });
      res.status(201).json({ success: true, data });
    } catch (e) {
      answer(res, e, "add the unit to sales inventory", "Error ");
    }
  }

  /** POST /sales/units/:unitId/inventory-item/detach */
  @Post(SALES_INVENTORY_DETACH_ROUTE)
  async detachInventory(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = inventoryDetachSchema.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const data = await this.sales.detachInventory({ companyId, unitId: req.params.unitId, effectiveTo: parsed.data.effectiveTo ?? new Date(), user: req.user ?? {} });
      res.status(200).json({ success: true, data });
    } catch (e) {
      answer(res, e, "take the unit out of sales inventory", "Error ");
    }
  }
}

/** TitleController.ts `body`: multipart bodies carry nested objects as JSON strings. */
function multipartBody(req: Request): Record<string, unknown> {
  const b = { ...(req.body ?? {}) } as Record<string, unknown>;
  for (const k of ["person", "owner", "address"]) {
    if (typeof b[k] === "string" && (b[k] as string).trim().startsWith("{")) {
      try {
        b[k] = JSON.parse(b[k] as string);
      } catch {
        /* left as is: zod reports it */
      }
    }
  }
  return b;
}

const badRequest = (res: Response, error: unknown): void => {
  res.status(400).json({ success: false, error });
};

/** A rule's refusal as the body Express answered, or the 500 that hides everything else (each handler's `fail`). */
function answer(res: Response, e: unknown, what: string, logPrefix: "Error " | "Error: "): void {
  if (e instanceof SalesTitleRefusal) {
    res.status(e.statusCode).json(e.body);
    return;
  }
  logger.error(`${logPrefix}${what}:`, e);
  res.status(500).json({ success: false, error: `Failed to ${what}` });
}
