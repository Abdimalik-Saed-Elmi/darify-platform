import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  facilityBulkCreateSchema,
  facilityCompanyCreateSchema,
  facilityListQuerySchema,
  facilityUpdateSchema,
} from "@/validation/admin/building/BuildingValidation";
import { CREATE_FACILITY, type CreateFacility, type FacilityActor } from "../application/create-facility";
import { BULK_CREATE_FACILITIES, type BulkCreateFacilities } from "../application/bulk-create-facilities";
import { DELETE_FACILITY, UPDATE_FACILITY, type DeleteFacility, type UpdateFacility } from "../application/edit-facility";
import { GET_FACILITY, LIST_FACILITIES, type GetFacility, type ListFacilities } from "../application/read-facilities";
import { FacilityRuleError } from "../domain/facility";
import { FACILITY_BULK_CREATE_ROUTES, FACILITY_BY_ID_ROUTES, FACILITY_CREATE_ROUTES, FACILITY_LIST_ROUTES } from "./facility.routes";
import {
  FACILITY_BULK_CREATE_FAILED,
  FACILITY_CREATE_FAILED,
  FACILITY_DELETE_FAILED,
  FACILITY_FETCH_FAILED,
  FACILITY_ID_REQUIRED,
  FACILITY_LIST_FAILED,
  FACILITY_UPDATE_FAILED,
  facilitiesCreated,
  facilitiesListed,
  facilityCreated,
  facilityDeleted,
  facilityFound,
  facilityRefused,
  facilityUpdated,
  facilityValidationRefused,
} from "./facility.response";

type RequestUser = { id: string; role: string; companyId?: string; name?: string; email?: string };
type GuardedRequest = Request & { user?: RequestUser; managerScope?: { buildingIds: string[] } };

/**
 * EVERY FACILITY ROUTE OF BOTH MOUNTS, on NestJS: POST /facilities (issue #103), POST /facilities/bulk, GET
 * /facilities, and GET, PUT and DELETE /facilities/:facilityId (#104) - the whole of what the Express router
 * FacilityCompany.Routes.ts served on /api/v1/admin and /api/v1/manager, now deleted.
 *
 * In front of each route the composition root (src/routes/nest/ported-routes.ts) runs the legacy chain exactly
 * as Express ran it - helmet, CORS, morgan, the SAME rate limiter instance, the 50 MB body parsers,
 * cookie-parser, sanitizeAll, apiLogger, the upload error middleware, then each mount's guards
 * (authenticate, requireWritableCompany, authorize(ADMIN) | checkRole([MANAGER]) + requireManagerScope) - so
 * each handler starts where its Express handler started, on the same request, and answers what it answered:
 *
 *   no Company on the user -> 400 "Company ID required" (the kernel's getCompanyIdOrRespond)
 *   the request schema     -> 400 { success:false, error: <zod fieldErrors> } (the same zod schema, so the
 *                             bytes are zod's own; class-validator would have to re-spell them)
 *   not a live Facility of the Company -> 404 "Facility not found"; a name taken -> 409
 *   anything else          -> 500 with the Express handler's words, logged as before.
 *
 * The rules themselves are the application services', which check permission (and, for a write, the
 * Company's writability) again for callers that pass no route.
 */
@Controller()
export class FacilityController {
  constructor(
    @Inject(CREATE_FACILITY) private readonly createFacility: CreateFacility,
    @Inject(BULK_CREATE_FACILITIES) private readonly bulkCreateFacilities: BulkCreateFacilities,
    @Inject(LIST_FACILITIES) private readonly listFacilities: ListFacilities,
    @Inject(GET_FACILITY) private readonly getFacility: GetFacility,
    @Inject(UPDATE_FACILITY) private readonly updateFacility: UpdateFacility,
    @Inject(DELETE_FACILITY) private readonly deleteFacility: DeleteFacility,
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

  /**
   * GET /api/v1/admin/facilities and GET /api/v1/manager/facilities (#104): listCompanyFacilities' answers -
   * 200 { success, data: <the Company's live rows by name, paged> }; the query schema's 400; 500 "Failed to
   * list facilities". req.query is the legacy chain's own (Express 4's qs parser ran on this request).
   */
  @Get([FACILITY_LIST_ROUTES.admin, FACILITY_LIST_ROUTES.manager])
  async list(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = facilityListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json(facilityValidationRefused(parsed.error.flatten().fieldErrors));
        return;
      }

      const facilities = await this.listFacilities.execute({ actor: actorOf(req), companyId, search: parsed.data.search, page: parsed.data.page, limit: parsed.data.limit });
      res.status(200).json(facilitiesListed(facilities));
    } catch (error) {
      if (error instanceof FacilityRuleError) {
        answerRule(res, error);
        return;
      }
      logger.error("Error listing company facilities:", error);
      res.status(500).json(facilityRefused(FACILITY_LIST_FAILED));
    }
  }

  /** GET /facilities/:facilityId on both mounts (#104): getCompanyFacilityById's answers - 200, 404, 500. */
  @Get([FACILITY_BY_ID_ROUTES.admin, FACILITY_BY_ID_ROUTES.manager])
  async getOne(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const facilityId = req.params.facilityId as string | undefined;
      if (!facilityId) {
        res.status(400).json(facilityRefused(FACILITY_ID_REQUIRED));
        return;
      }

      const facility = await this.getFacility.execute({ actor: actorOf(req), companyId, facilityId });
      res.status(200).json(facilityFound(facility));
    } catch (error) {
      if (error instanceof FacilityRuleError) {
        answerRule(res, error);
        return;
      }
      logger.error("Error fetching facility:", error);
      res.status(500).json(facilityRefused(FACILITY_FETCH_FAILED));
    }
  }

  /**
   * PUT /facilities/:facilityId on both mounts (#104): updateCompanyFacility's answers - the update schema's
   * 400 (the #117 cap included) BEFORE the row is looked up, 404, 409, 200 { success, data, message }, 500.
   */
  @Put([FACILITY_BY_ID_ROUTES.admin, FACILITY_BY_ID_ROUTES.manager])
  async update(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const facilityId = req.params.facilityId as string | undefined;
      if (!facilityId) {
        res.status(400).json(facilityRefused(FACILITY_ID_REQUIRED));
        return;
      }

      const parsed = facilityUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(facilityValidationRefused(parsed.error.flatten().fieldErrors));
        return;
      }

      const facility = await this.updateFacility.execute({
        actor: actorOf(req),
        companyId,
        facilityId,
        patch: parsed.data,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
      });
      res.status(200).json(facilityUpdated(facility));
    } catch (error) {
      if (error instanceof FacilityRuleError) {
        answerRule(res, error);
        return;
      }
      logger.error("Error updating facility:", error);
      res.status(500).json(facilityRefused(FACILITY_UPDATE_FAILED));
    }
  }

  /** DELETE /facilities/:facilityId on both mounts (#104): deleteCompanyFacility's answers - 404, 200, 500. A soft delete. */
  @Delete([FACILITY_BY_ID_ROUTES.admin, FACILITY_BY_ID_ROUTES.manager])
  async remove(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const facilityId = req.params.facilityId as string | undefined;
      if (!facilityId) {
        res.status(400).json(facilityRefused(FACILITY_ID_REQUIRED));
        return;
      }

      await this.deleteFacility.execute({ actor: actorOf(req), companyId, facilityId, ipAddress: req.ip, userAgent: req.get("User-Agent") });
      res.status(200).json(facilityDeleted());
    } catch (error) {
      if (error instanceof FacilityRuleError) {
        answerRule(res, error);
        return;
      }
      logger.error("Error deleting facility:", error);
      res.status(500).json(facilityRefused(FACILITY_DELETE_FAILED));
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
 * A rule refusal. On the HTTP path only DUPLICATE_NAME and NOT_FOUND can reach here: the guards and the
 * request schemas refuse everything else first. The rest are answered in the shapes of the guards or schemas
 * they mirror (BATCH_SIZE in the house 400 under `items`, where the request schema puts a batch's size
 * refusal; EMPTY_PATCH as the update schema's refine, which names no field).
 */
function answerRule(res: Response, e: FacilityRuleError): void {
  if (e.code === "DUPLICATE_NAME" || e.code === "NOT_FOUND") {
    res.status(e.statusCode).json(facilityRefused(e.message));
  } else if (e.code === "NAME_REQUIRED" || e.code === "NAME_TOO_LONG") {
    res.status(400).json(facilityValidationRefused({ name: [e.message] }));
  } else if (e.code === "BATCH_SIZE") {
    res.status(400).json(facilityValidationRefused({ items: [e.message] }));
  } else if (e.code === "EMPTY_PATCH") {
    res.status(400).json(facilityValidationRefused({}));
  } else if (e.code === "BAD_PAGE") {
    res.status(400).json(facilityValidationRefused({ page: [e.message] }));
  } else {
    res.status(e.statusCode).json({ success: false, error: e.message, code: e.code, ...(e.reason ? { reason: e.reason } : {}) });
  }
}
