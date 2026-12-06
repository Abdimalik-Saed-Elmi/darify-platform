import { Controller, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { facilityBulkCreateSchema, facilityCompanyCreateSchema } from "@/validation/admin/building/BuildingValidation";
import { CREATE_FACILITY, type CreateFacility, type FacilityActor } from "../application/create-facility";
import { BULK_CREATE_FACILITIES, type BulkCreateFacilities } from "../application/bulk-create-facilities";
import { FacilityRuleError } from "../domain/facility";
import { FACILITY_BULK_CREATE_ROUTES, FACILITY_CREATE_ROUTES } from "./facility.routes";
import {
  FACILITY_BULK_CREATE_FAILED,
  FACILITY_CREATE_FAILED,
  facilitiesCreated,
  facilityCreated,
  facilityRefused,
  facilityValidationRefused,
} from "./facility.response";

type RequestUser = { id: string; role: string; companyId?: string; name?: string; email?: string };
type GuardedRequest = Request & { user?: RequestUser; managerScope?: { buildingIds: string[] } };

/**
 * POST /api/v1/admin/facilities and POST /api/v1/manager/facilities, on NestJS (issue #103).
 *
 * The first route the Express app no longer serves. In front of it the composition root
 * (src/routes/nest/ported-routes.ts) runs the legacy chain exactly as Express ran it - helmet,
 * CORS, morgan, the SAME rate limiter instance, the 50 MB body parsers, cookie-parser, sanitizeAll,
 * apiLogger, the upload error middleware, then each mount's guards (authenticate, requireWritableCompany,
 * authorize(ADMIN) | checkRole([MANAGER]) + requireManagerScope) - so this handler starts where
 * createCompanyFacility started, on the same request, and answers what it answered:
 *
 *   no Company on the user -> 400 "Company ID required" (the kernel's getCompanyIdOrRespond)
 *   the request schema     -> 400 { success:false, error: <zod fieldErrors> } (the same zod schema,
 *                             so the bytes are zod's own; class-validator would have to re-spell them)
 *   created                -> 201 { success, data: <row>, message }
 *   duplicate name         -> 409; anything else -> 500 "Failed to create facility", logged as before.
 *
 * The rules themselves are the application service's (CreateFacility), which checks permission and the
 * Company's writability again for callers that pass no route.
 */
@Controller()
export class FacilityController {
  constructor(
    @Inject(CREATE_FACILITY) private readonly createFacility: CreateFacility,
    @Inject(BULK_CREATE_FACILITIES) private readonly bulkCreateFacilities: BulkCreateFacilities,
  ) {}

  @Post([FACILITY_CREATE_ROUTES.admin, FACILITY_CREATE_ROUTES.manager])
  async create(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = facilityCompanyCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(facilityValidationRefused(parsed.error.flatten().fieldErrors));
        return;
      }

      const facility = await this.createFacility.execute({
        actor: actorOf(req),
        companyId,
        name: parsed.data.name,
        description: parsed.data.description,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
      });
      res.status(201).json(facilityCreated(facility));
    } catch (error) {
      if (error instanceof FacilityRuleError) {
        answerRule(res, error);
        return;
      }
      logger.error("Error creating facility:", error);
      res.status(500).json(facilityRefused(FACILITY_CREATE_FAILED));
    }
  }

  /**
   * POST /api/v1/admin/facilities/bulk and POST /api/v1/manager/facilities/bulk (#104), behind the same
   * legacy chain, answering what createCompanyFacilitiesBulk answered:
   *
   *   no Company on the user -> 400 "Company ID required"
   *   the request schema     -> 400 { success:false, error: <zod fieldErrors> } (facilityBulkCreateSchema)
   *   created                -> 201 { success, data: <rows in order>, message: "<n> facilities created" }
   *   a name taken           -> 409; anything else -> 500 "Failed to create facilities", logged as before.
   */
  @Post([FACILITY_BULK_CREATE_ROUTES.admin, FACILITY_BULK_CREATE_ROUTES.manager])
  async createBulk(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = facilityBulkCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(facilityValidationRefused(parsed.error.flatten().fieldErrors));
        return;
      }

      const facilities = await this.bulkCreateFacilities.execute({
        actor: actorOf(req),
        companyId,
        items: parsed.data.items,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
      });
      res.status(201).json(facilitiesCreated(facilities));
    } catch (error) {
      if (error instanceof FacilityRuleError) {
        answerRule(res, error);
        return;
      }
      logger.error("Error bulk creating facilities:", error);
      res.status(500).json(facilityRefused(FACILITY_BULK_CREATE_FAILED));
    }
  }
}

/** The acting user as the guards left them on the request: req.user (authenticate), req.managerScope (requireManagerScope). */
function actorOf(req: GuardedRequest): FacilityActor {
  const user = req.user as RequestUser;
  return {
    userId: user.id,
    role: user.role,
    companyId: user.companyId ?? null,
    managerBuildingIds: req.managerScope?.buildingIds,
    name: user.name,
    email: user.email,
  };
}

/**
 * A rule refusal. On the HTTP path only DUPLICATE_NAME can reach here: the guards and the request schema
 * refuse everything else first. The rest are answered in the shapes of the guards they mirror (BATCH_SIZE
 * in the house 400 under `items`, where the request schema puts a batch's size refusal).
 */
function answerRule(res: Response, e: FacilityRuleError): void {
  if (e.code === "DUPLICATE_NAME") {
    res.status(409).json(facilityRefused(e.message));
  } else if (e.code === "NAME_REQUIRED" || e.code === "NAME_TOO_LONG") {
    res.status(400).json(facilityValidationRefused({ name: [e.message] }));
  } else if (e.code === "BATCH_SIZE") {
    res.status(400).json(facilityValidationRefused({ items: [e.message] }));
  } else {
    res.status(e.statusCode).json({ success: false, error: e.message, code: e.code, ...(e.reason ? { reason: e.reason } : {}) });
  }
}
