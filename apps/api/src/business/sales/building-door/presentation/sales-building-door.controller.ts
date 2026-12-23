import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { buildingAttachmentEndSchema } from "@/business/sales/sales.validation";
import { buildingTitleChainSchema, buildingTitleEvidenceSchema } from "@/validation/admin/sales/TitleValidation";
import { SalesBuildingDoorRefusal, type SalesDoorUser } from "../domain/sales-building-door";
import {
  ADD_BUILDING_TITLE_EVIDENCE,
  CREATE_BUILDING_TITLE_CHAINS,
  END_SALES_BUILDING,
  READ_SALES_BUILDING_PERIODS,
  type AddBuildingTitleEvidence,
  type CreateBuildingTitleChains,
  type EndSalesBuilding,
  type ReadSalesBuildingPeriods,
} from "../application/sales-building-door";
import { SALES_BUILDING_ATTACHMENTS_ROUTE, SALES_BUILDING_END_ROUTE, SALES_BUILDING_TITLE_CHAIN_ROUTE, SALES_BUILDING_TITLE_EVIDENCE_ROUTE } from "./sales-building-door.routes";

type GuardedRequest = Request & { user?: SalesDoorUser };

/**
 * SALES' BUILDING DOOR ON NESTJS (issue #110, P2-12): GET .../attachments, POST .../attachment/end, POST .../title-chain
 * and POST .../title-chain/evidence under /sales/buildings/:buildingId on the admin mount - what Sales.Routes.ts served
 * through sales.controller.ts (listBuildingAttachments, endBuildingAttachment) and TitleController.ts
 * (createBuildingTitleChains, addBuildingTitleEvidence), all four deleted.
 *
 * In front of each route the composition root runs the legacy chain exactly as Express ran it - the legacy app's
 * front middleware, the admin mount's guards (authenticate, requireWritableCompany, authorize(ADMIN)), then the sales
 * Module switch - so each handler starts where its Express handler started, and answers:
 *
 *   no Company on the user -> 400 "Company ID required" (getCompanyIdOrRespond)
 *   the request schema     -> 400 { success:false, error: <zod fieldErrors> } (no code, as both handlers answered it)
 *   a rule                 -> its status and body (SalesBuildingDoorRefusal, the translation of each handler's `fail`)
 *   anything else          -> 500 { success:false, error: "Failed to <what>" }, logged (the title chain's log line
 *                             reads "Error: <what>:", sales.controller's "Error <what>:", as they did).
 */
@Controller()
export class SalesBuildingDoorController {
  constructor(
    @Inject(READ_SALES_BUILDING_PERIODS) private readonly readPeriods: ReadSalesBuildingPeriods,
    @Inject(END_SALES_BUILDING) private readonly endBuilding: EndSalesBuilding,
    @Inject(CREATE_BUILDING_TITLE_CHAINS) private readonly createChains: CreateBuildingTitleChains,
    @Inject(ADD_BUILDING_TITLE_EVIDENCE) private readonly addEvidence: AddBuildingTitleEvidence,
  ) {}

  /** GET /api/v1/admin/sales/buildings/:buildingId/attachments: every period with its counts (Brief 16, contract 3.1). */
  @Get(SALES_BUILDING_ATTACHMENTS_ROUTE)
  async list(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      res.status(200).json({ success: true, data: { periods: await this.readPeriods.execute({ companyId, buildingId: req.params.buildingId }) } });
    } catch (e) {
      answer(res, e, "list the building's sales periods", "Error ");
    }
  }

  /** POST /api/v1/admin/sales/buildings/:buildingId/attachment/end: refused while any unit has open business. */
  @Post(SALES_BUILDING_END_ROUTE)
  async end(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = buildingAttachmentEndSchema.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const result = await this.endBuilding.execute({ companyId, buildingId: req.params.buildingId, effectiveTo: parsed.data.effectiveTo, user: req.user ?? {} });
      res.status(200).json({ success: true, data: result });
    } catch (e) {
      answer(res, e, "take the building out of sales", "Error ");
    }
  }

  /** POST /api/v1/admin/sales/buildings/:buildingId/title-chain: the chain and its owners, written to each Unit that has no chain. */
  @Post(SALES_BUILDING_TITLE_CHAIN_ROUTE)
  async titleChain(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = buildingTitleChainSchema.safeParse(multipartBody(req));
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const { links, ...chain } = parsed.data;
      const data = await this.createChains.execute({ companyId, buildingId: req.params.buildingId, chain, links: links ?? [], user: req.user ?? {} });
      res.status(201).json({ success: true, data });
    } catch (e) {
      answer(res, e, "write the building's title chain", "Error: ");
    }
  }

  /** POST /api/v1/admin/sales/buildings/:buildingId/title-chain/evidence: one existing private document, on each chain that lacks it. */
  @Post(SALES_BUILDING_TITLE_EVIDENCE_ROUTE)
  async titleEvidence(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = buildingTitleEvidenceSchema.safeParse(multipartBody(req));
      if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
      const data = await this.addEvidence.execute({ companyId, buildingId: req.params.buildingId, evidence: parsed.data, user: req.user ?? {} });
      res.status(201).json({ success: true, data });
    } catch (e) {
      answer(res, e, "add the title evidence to the building's chains", "Error: ");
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
  if (e instanceof SalesBuildingDoorRefusal) {
    res.status(e.statusCode).json(e.body);
    return;
  }
  logger.error(`${logPrefix}${what}:`, e);
  res.status(500).json({ success: false, error: `Failed to ${what}` });
}
