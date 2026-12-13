import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  unitTypeBulkCreateSchema,
  unitTypeCreateSchema,
  unitTypeListQuerySchema,
  unitTypeUpdateSchema,
} from "@/validation/admin/unit-type/UnitTypeValidation";
import type { UnitTypeActor } from "../application/unit-type-access";
import { BULK_CREATE_UNIT_TYPES, CREATE_UNIT_TYPE, type BulkCreateUnitTypes, type CreateUnitType } from "../application/create-unit-types";
import { DELETE_UNIT_TYPE, UPDATE_UNIT_TYPE, type DeleteUnitType, type UpdateUnitType } from "../application/edit-unit-types";
import { GET_UNIT_TYPE, LIST_UNIT_TYPES, type GetUnitType, type ListUnitTypes } from "../application/read-unit-types";
import { UnitTypeInUseError, UnitTypeRuleError } from "../domain/unit-type";
import { UNIT_TYPE_BULK_ROUTES, UNIT_TYPE_BY_ID_ROUTES, UNIT_TYPE_ROUTES } from "./unit-type.routes";
import {
  UNIT_TYPE_BULK_CREATE_FAILED,
  UNIT_TYPE_CREATE_FAILED,
  UNIT_TYPE_DELETE_FAILED,
  UNIT_TYPE_FETCH_FAILED,
  UNIT_TYPE_ID_REQUIRED,
  UNIT_TYPE_LIST_FAILED,
  UNIT_TYPE_UPDATE_FAILED,
  unitTypeCreated,
  unitTypeDeleted,
  unitTypeFound,
  unitTypeInUse,
  unitTypeRefused,
  unitTypesBulkAnswered,
  unitTypesListed,
  unitTypeUpdated,
  unitTypeValidationRefused,
} from "./unit-type.response";

type RequestUser = { id: string; role: string; companyId?: string; name?: string; email?: string };
type GuardedRequest = Request & { user?: RequestUser; managerScope?: { buildingIds: string[] } };

/**
 * EVERY UNIT-TYPE ROUTE OF BOTH MOUNTS, on NestJS (issue #105): GET and POST /unit-types, POST /unit-types/bulk,
 * and GET, PUT and DELETE /unit-types/:unitTypeId - the whole of what the Express router UnitTypeCompany.Routes.ts
 * served on /api/v1/admin and /api/v1/manager, now deleted. The shape is FacilityController's (#104).
 *
 * In front of each route the composition root (src/routes/nest/ported-routes.ts) runs the legacy chain exactly as
 * Express ran it - helmet, CORS, morgan, the SAME rate limiter instance, the body parsers, cookie-parser,
 * sanitizeAll, apiLogger, the upload error middleware, then each mount's guards (authenticate,
 * requireWritableCompany, authorize(ADMIN) | checkRole([MANAGER]) + requireManagerScope) - so every 401 and 403
 * comes before any 400, and each handler starts where its Express handler started and answers what it answered:
 *
 *   no Company on the user -> 400 "Company ID required" (the kernel's getCompanyIdOrRespond)
 *   the request schema     -> 400 { success:false, error: <zod fieldErrors> }. The Management Charge rate is
 *                             strictServiceChargeRate (#146 item 2): null, "" (null) or a number from 0 with at
 *                             most two decimals; `true`, `[5]`, `"0x10"`, `"12.345"` are refused - Express
 *                             coerced them
 *   not a live Unit Type of the Company -> 404 "Unit type not found"; a name taken -> 409
 *   DELETE of a type live Units use -> 409 { success:false, error, code: UNIT_TYPE_IN_USE, liveUnits } (#146 item 1)
 *   anything else          -> 500 with the Express handler's words, logged as before.
 *
 * The rules themselves are the application services', which check permission (and, for a write, the Company's
 * writability) again for callers that pass no route.
 */
@Controller()
export class UnitTypeController {
  constructor(
    @Inject(LIST_UNIT_TYPES) private readonly listUnitTypes: ListUnitTypes,
    @Inject(GET_UNIT_TYPE) private readonly getUnitType: GetUnitType,
    @Inject(CREATE_UNIT_TYPE) private readonly createUnitType: CreateUnitType,
    @Inject(BULK_CREATE_UNIT_TYPES) private readonly bulkCreateUnitTypes: BulkCreateUnitTypes,
    @Inject(UPDATE_UNIT_TYPE) private readonly updateUnitType: UpdateUnitType,
    @Inject(DELETE_UNIT_TYPE) private readonly deleteUnitType: DeleteUnitType,
  ) {}

  /** GET /unit-types on both mounts: listCompanyUnitTypes' answers - 200, the query schema's 400, 500. */
  @Get([UNIT_TYPE_ROUTES.admin, UNIT_TYPE_ROUTES.manager])
  async list(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = unitTypeListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json(unitTypeValidationRefused(parsed.error.flatten().fieldErrors));
        return;
      }

      const { search, isActive, page, limit } = parsed.data;
      const unitTypes = await this.listUnitTypes.execute({ actor: actorOf(req), companyId, isActive, search, page, limit });
      res.status(200).json(unitTypesListed(unitTypes));
    } catch (error) {
      if (error instanceof UnitTypeRuleError) {
        answerRule(res, error);
        return;
      }
      logger.error("Error listing unit types:", error);
      res.status(500).json(unitTypeRefused(UNIT_TYPE_LIST_FAILED));
    }
  }

  /** GET /unit-types/:unitTypeId on both mounts: getCompanyUnitTypeById's answers - 200, 404, 500. */
  @Get([UNIT_TYPE_BY_ID_ROUTES.admin, UNIT_TYPE_BY_ID_ROUTES.manager])
  async getOne(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const unitTypeId = req.params.unitTypeId as string | undefined;
      if (!unitTypeId) {
        res.status(400).json(unitTypeRefused(UNIT_TYPE_ID_REQUIRED));
        return;
      }

      const unitType = await this.getUnitType.execute({ actor: actorOf(req), companyId, unitTypeId });
      res.status(200).json(unitTypeFound(unitType));
    } catch (error) {
      if (error instanceof UnitTypeRuleError) {
        answerRule(res, error);
        return;
      }
      logger.error("Error fetching unit type:", error);
      res.status(500).json(unitTypeRefused(UNIT_TYPE_FETCH_FAILED));
    }
  }

  /** POST /unit-types on both mounts: createCompanyUnitType's answers - 201, the schema's 400, 409, 500. */
  @Post([UNIT_TYPE_ROUTES.admin, UNIT_TYPE_ROUTES.manager])
  async create(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = unitTypeCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(unitTypeValidationRefused(parsed.error.flatten().fieldErrors));
        return;
      }

      const unitType = await this.createUnitType.execute({
        actor: actorOf(req),
        companyId,
        fields: parsed.data,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
      });
      res.status(201).json(unitTypeCreated(unitType));
    } catch (error) {
      if (error instanceof UnitTypeRuleError) {
        answerRule(res, error);
        return;
      }
      logger.error("Error creating unit type:", error);
      res.status(500).json(unitTypeRefused(UNIT_TYPE_CREATE_FAILED));
    }
  }

  /**
   * POST /unit-types/bulk on both mounts: createCompanyUnitTypesBulk's answers - the schema's 400; 201 all created;
   * 207 some refused; 409 none created (the first refusal's words); 500 "Failed to create unit types".
   */
  @Post([UNIT_TYPE_BULK_ROUTES.admin, UNIT_TYPE_BULK_ROUTES.manager])
  async createBulk(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = unitTypeBulkCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(unitTypeValidationRefused(parsed.error.flatten().fieldErrors));
        return;
      }

      const result = await this.bulkCreateUnitTypes.execute({
        actor: actorOf(req),
        companyId,
        items: parsed.data.items,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
      });
      for (const e of result.errors) if (e.cause !== undefined) logger.error("Error creating unit type in bulk:", e.cause);
      const answer = unitTypesBulkAnswered(result);
      res.status(answer.status).json(answer.body);
    } catch (error) {
      if (error instanceof UnitTypeRuleError) {
        answerRule(res, error);
        return;
      }
      logger.error("Error bulk creating unit types:", error);
      res.status(500).json(unitTypeRefused(UNIT_TYPE_BULK_CREATE_FAILED));
    }
  }

  /** PUT /unit-types/:unitTypeId on both mounts: updateCompanyUnitType's answers - the schema's 400 BEFORE the lookup, 404, 409, 200, 500. */
  @Put([UNIT_TYPE_BY_ID_ROUTES.admin, UNIT_TYPE_BY_ID_ROUTES.manager])
  async update(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const unitTypeId = req.params.unitTypeId as string | undefined;
      if (!unitTypeId) {
        res.status(400).json(unitTypeRefused(UNIT_TYPE_ID_REQUIRED));
        return;
      }

      const parsed = unitTypeUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(unitTypeValidationRefused(parsed.error.flatten().fieldErrors));
        return;
      }

      const unitType = await this.updateUnitType.execute({
        actor: actorOf(req),
        companyId,
        unitTypeId,
        patch: parsed.data,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
      });
      res.status(200).json(unitTypeUpdated(unitType));
    } catch (error) {
      if (error instanceof UnitTypeRuleError) {
        answerRule(res, error);
        return;
      }
      logger.error("Error updating unit type:", error);
      res.status(500).json(unitTypeRefused(UNIT_TYPE_UPDATE_FAILED));
    }
  }

  /** DELETE /unit-types/:unitTypeId on both mounts: deleteCompanyUnitType's answers - 404, 200, 500 - and 409 while live Units use the type (#146 item 1). A soft delete. */
  @Delete([UNIT_TYPE_BY_ID_ROUTES.admin, UNIT_TYPE_BY_ID_ROUTES.manager])
  async remove(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const unitTypeId = req.params.unitTypeId as string | undefined;
      if (!unitTypeId) {
        res.status(400).json(unitTypeRefused(UNIT_TYPE_ID_REQUIRED));
        return;
      }

      await this.deleteUnitType.execute({ actor: actorOf(req), companyId, unitTypeId, ipAddress: req.ip, userAgent: req.get("User-Agent") });
      res.status(200).json(unitTypeDeleted());
    } catch (error) {
      if (error instanceof UnitTypeRuleError) {
        answerRule(res, error);
        return;
      }
      logger.error("Error deleting unit type:", error);
      res.status(500).json(unitTypeRefused(UNIT_TYPE_DELETE_FAILED));
    }
  }
}

/** The acting user as the guards left them on the request: req.user (authenticate), req.managerScope (requireManagerScope). */
function actorOf(req: GuardedRequest): UnitTypeActor {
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
 * A rule refusal. On the HTTP path only DUPLICATE_NAME, NOT_FOUND and IN_USE can reach here: the guards and the
 * request schemas refuse everything else first. The rest are answered in the shapes of the guards or schemas they mirror.
 */
function answerRule(res: Response, e: UnitTypeRuleError): void {
  const field: Partial<Record<UnitTypeRuleError["code"], string>> = {
    NAME_REQUIRED: "name",
    NAME_TOO_LONG: "name",
    BAD_RATE: "serviceChargeRate",
    BATCH_SIZE: "items",
    BAD_PAGE: "page",
  };
  if (e instanceof UnitTypeInUseError) {
    res.status(409).json(unitTypeInUse(e.message, e.liveUnits));
  } else if (e.code === "DUPLICATE_NAME" || e.code === "NOT_FOUND") {
    res.status(e.statusCode).json(unitTypeRefused(e.message));
  } else if (e.code === "EMPTY_PATCH") {
    res.status(400).json(unitTypeValidationRefused({}));
  } else if (field[e.code]) {
    res.status(400).json(unitTypeValidationRefused({ [field[e.code] as string]: [e.message] }));
  } else if (e.statusCode === 400) {
    res.status(400).json(unitTypeValidationRefused({}));
  } else {
    res.status(e.statusCode).json({ success: false, error: e.message, code: e.code, ...(e.reason ? { reason: e.reason } : {}) });
  }
}
