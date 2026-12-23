import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { OBJECT_ID, pmBuildingOwnerSchema } from "@/business/pm/building-attachment.validation";
import { PmBuildingDoorRefusal, type PmDoorActor } from "../domain/pm-building-door";
import { CHANGE_PM_BUILDING_OWNER, READ_PM_BUILDING_PERIODS, type ChangePmBuildingOwner, type ReadPmBuildingPeriods } from "../application/pm-building-door";
import { PM_BUILDING_ATTACHMENTS_ROUTE, PM_BUILDING_OWNER_ROUTE } from "./pm-building-door.routes";

type GuardedRequest = Request & { user?: PmDoorActor };

/**
 * PROPERTY MANAGEMENT'S BUILDING DOOR ON NESTJS (issue #110, P2-12): GET /pm/buildings/:buildingId/attachments and
 * POST /pm/buildings/:buildingId/attachment/owner on the admin mount - what PmBuildingAttachment.Routes.ts served
 * through listPmBuildingAttachments and changePmBuildingOwnerHandler (building-attachment.controller.ts), both
 * deleted from it.
 *
 * In front of each route the composition root runs the legacy chain exactly as Express ran it - the legacy app's
 * front middleware, the admin mount's guards (authenticate, requireWritableCompany, authorize(ADMIN)), then the
 * mount's own requirePmForWrites - so each handler starts where its Express handler started, and answers:
 *
 *   no Company on the user      -> 400 "Company ID required" (getCompanyIdOrRespond)
 *   a :buildingId that is no id -> 404 BUILDING_NOT_FOUND (an id that is not an id is a Building that does not exist)
 *   the request schema          -> 400 { success:false, error: <zod fieldErrors>, code: VALIDATION_FAILED }
 *   a rule                      -> its status and body (PmBuildingDoorRefusal, the infrastructure's translation of
 *                                  `fail`), and 409 CONCURRENT_CHANGE on a write conflict
 *   anything else               -> 500 { success:false, error: "Failed to <what>", code: INTERNAL_ERROR }, logged.
 */
@Controller()
export class PmBuildingDoorController {
  constructor(
    @Inject(READ_PM_BUILDING_PERIODS) private readonly readPeriods: ReadPmBuildingPeriods,
    @Inject(CHANGE_PM_BUILDING_OWNER) private readonly changeOwner: ChangePmBuildingOwner,
  ) {}

  /** GET /api/v1/admin/pm/buildings/:buildingId/attachments - every period, closed ones included. */
  @Get(PM_BUILDING_ATTACHMENTS_ROUTE)
  async list(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const buildingId = buildingIdOrRespond(req, res);
      if (!buildingId) return;
      res.status(200).json({ success: true, data: { periods: await this.readPeriods.execute({ companyId, buildingId }) } });
    } catch (e) {
      answer(res, e, "list the building's periods in Property Management");
    }
  }

  /**
   * POST /api/v1/admin/pm/buildings/:buildingId/attachment/owner (the owner's ruling of 18 November 2026, 21:10
   * point 5): change who owns the building, from a day. The period on record closes on that day and a new one opens
   * on it; nothing is edited or deleted. It changes a RECORD, not a tenancy: no Lease, Mandate, Invoice or money row.
   */
  @Post(PM_BUILDING_OWNER_ROUTE)
  async owner(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const buildingId = buildingIdOrRespond(req, res);
      if (!buildingId) return;
      const parsed = pmBuildingOwnerSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors, code: "VALIDATION_FAILED" });
        return;
      }
      // The CHOICE IS THE PARSED BODY's, never `req.body` read again: the schema is what says an owner id looks
      // like an id.
      const { effectiveFrom, ownerPersonId, companyOwnsIt } = parsed.data;
      const result = await this.changeOwner.execute({ companyId, buildingId, effectiveFrom, choice: { ownerPersonId, companyOwnsIt }, actor: req.user ?? {} });
      res.status(200).json({ success: true, data: result });
    } catch (e) {
      answer(res, e, "change the building's owner in Property Management");
    }
  }
}

/** The Building id of the path, or a 404 answered: an id that is not an id is a Building that does not exist. */
function buildingIdOrRespond(req: Request, res: Response): string | null {
  const id = req.params.buildingId;
  if (typeof id === "string" && OBJECT_ID.test(id)) return id;
  res.status(404).json({ success: false, error: "Building not found", code: "BUILDING_NOT_FOUND" });
  return null;
}

/** A rule's refusal as the body Express answered, or the 500 that hides everything else (building-attachment.controller.ts `fail`). */
function answer(res: Response, e: unknown, what: string): void {
  if (e instanceof PmBuildingDoorRefusal) {
    res.status(e.statusCode).json(e.body);
    return;
  }
  logger.error(`Error ${what}:`, e);
  res.status(500).json({ success: false, error: `Failed to ${what}`, code: "INTERNAL_ERROR" });
}
