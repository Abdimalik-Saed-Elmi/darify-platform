import { Controller, Get, Inject, Patch, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { changeCommitteeSchema, changeSharedPartsSchema, updateAssocBuildingAttachmentSchema } from "@/validation/admin/association/BuildingAttachmentValidation";
import { AssocBuildingDoorRefusal, type AssocAuditRequest } from "../domain/assoc-building-door";
import {
  AMEND_ASSOC_BUILDING_ATTACHMENT,
  CHANGE_ASSOC_COMMITTEE,
  CHANGE_ASSOC_SHARED_PARTS,
  READ_ASSOC_BUILDING_PERIODS,
  type AmendAssocBuildingAttachment,
  type ChangeAssocCommittee,
  type ChangeAssocSharedParts,
  type ReadAssocBuildingPeriods,
} from "../application/assoc-building-door";
import { ASSOC_BUILDING_ATTACHMENT_ROUTE, ASSOC_BUILDING_ATTACHMENTS_ROUTE, ASSOC_COMMITTEE_ROUTE, ASSOC_SHARED_PARTS_ROUTE } from "./assoc-building-door.routes";

type GuardedRequest = Request & { user?: AssocAuditRequest["user"] };

/**
 * THE ASSOCIATION'S BUILDING DOOR ON NESTJS (issue #110, P2-12): GET .../attachments, PATCH .../attachment, POST
 * .../attachment/shared-parts and POST .../attachment/committee under /associations/buildings/:buildingId on the
 * admin mount - what Association.Routes.ts served through BuildingAttachmentController.ts, now deleted from it.
 *
 * In front of each route the composition root runs the legacy chain exactly as Express ran it - the legacy app's
 * front middleware, the admin mount's guards (authenticate, requireWritableCompany, authorize(ADMIN)), then the
 * association Module switch - so each handler starts where its Express handler started, and answers:
 *
 *   no Company on the user -> 400 "Company ID required" (getCompanyIdOrRespond)
 *   the request schema     -> 400 { success:false, error: <zod flatten()>, code: VALIDATION_FAILED }
 *   a rule                 -> its status and body (AssocBuildingDoorRefusal, the infrastructure's translation of `fail`)
 *   anything else          -> 500 { success:false, error: "Failed to <what>", code: INTERNAL_ERROR }, logged.
 */
@Controller()
export class AssocBuildingDoorController {
  constructor(
    @Inject(READ_ASSOC_BUILDING_PERIODS) private readonly readPeriods: ReadAssocBuildingPeriods,
    @Inject(AMEND_ASSOC_BUILDING_ATTACHMENT) private readonly amendAttachment: AmendAssocBuildingAttachment,
    @Inject(CHANGE_ASSOC_SHARED_PARTS) private readonly sharedParts: ChangeAssocSharedParts,
    @Inject(CHANGE_ASSOC_COMMITTEE) private readonly committee: ChangeAssocCommittee,
  ) {}

  /** GET /api/v1/admin/associations/buildings/:buildingId/attachments */
  @Get(ASSOC_BUILDING_ATTACHMENTS_ROUTE)
  async list(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const periods = await this.readPeriods.execute({ companyId, buildingId: req.params.buildingId });
      res.status(200).json({ success: true, data: { periods } });
    } catch (e) {
      answer(res, e, "read the building's association periods");
    }
  }

  /** PATCH /api/v1/admin/associations/buildings/:buildingId/attachment (bylaws, voting rule, quorum, founding date) */
  @Patch(ASSOC_BUILDING_ATTACHMENT_ROUTE)
  async amend(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = updateAssocBuildingAttachmentSchema.safeParse(req.body);
      if (!parsed.success) return invalid(res, parsed.error.flatten());
      const data = await this.amendAttachment.execute(write(req, companyId, parsed.data));
      res.status(200).json({ success: true, data });
    } catch (e) {
      answer(res, e, "amend the building's association attachment");
    }
  }

  /** POST /api/v1/admin/associations/buildings/:buildingId/attachment/shared-parts */
  @Post(ASSOC_SHARED_PARTS_ROUTE)
  async changeSharedParts(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = changeSharedPartsSchema.safeParse(req.body);
      if (!parsed.success) return invalid(res, parsed.error.flatten());
      const data = await this.sharedParts.execute(write(req, companyId, parsed.data));
      res.status(200).json({ success: true, data });
    } catch (e) {
      answer(res, e, "change the building's shared parts");
    }
  }

  /** POST /api/v1/admin/associations/buildings/:buildingId/attachment/committee */
  @Post(ASSOC_COMMITTEE_ROUTE)
  async changeCommittee(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = changeCommitteeSchema.safeParse(req.body);
      if (!parsed.success) return invalid(res, parsed.error.flatten());
      const data = await this.committee.execute(write(req, companyId, parsed.data));
      res.status(200).json({ success: true, data });
    } catch (e) {
      answer(res, e, "change the building's committee");
    }
  }
}

/** One write's input: the parsed body, the raw body for the audit row, who did it, and what the audit logger reads. */
function write<F>(req: GuardedRequest, companyId: string, fields: F) {
  return { companyId, buildingId: req.params.buildingId, fields, rawBody: req.body, byUserId: req.user?.id ?? null, audit: auditRequestOf(req) };
}

/** What AuditLogger(req) reads off the request, exactly (src/lib/audit-logger.ts). */
function auditRequestOf(req: GuardedRequest): AssocAuditRequest {
  return {
    user: req.user,
    headers: { "x-forwarded-for": req.headers["x-forwarded-for"], "x-real-ip": req.headers["x-real-ip"], "user-agent": req.headers["user-agent"] },
    connection: { remoteAddress: req.connection?.remoteAddress },
    socket: { remoteAddress: req.socket?.remoteAddress },
  };
}

const invalid = (res: Response, error: unknown): void => {
  res.status(400).json({ success: false, error: error, code: "VALIDATION_FAILED" });
};

/** A rule's refusal as the body Express answered, or the 500 that hides everything else (BuildingAttachmentController.ts `fail`). */
function answer(res: Response, e: unknown, what: string): void {
  if (e instanceof AssocBuildingDoorRefusal) {
    res.status(e.statusCode).json(e.body);
    return;
  }
  logger.error(`Error ${what}:`, e);
  res.status(500).json({ success: false, error: `Failed to ${what}`, code: "INTERNAL_ERROR" });
}
