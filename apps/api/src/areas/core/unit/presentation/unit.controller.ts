import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { bulkUnitCreateSchema, unitCreateSchema, unitListQuerySchema, unitUpdateSchema } from "@/validation/admin/building/BuildingValidation";
import { companyUnitListQuerySchema } from "@/validation/admin/unit/UnitCompanyValidation";
import { bulkAssignUnitTypeSchema } from "@/validation/admin/unit-type/UnitTypeValidation";
import { UnitRuleError, type Parser, type UploadedPicture } from "../domain/unit";
import type { UnitActor } from "../application/unit-access";
import { BULK_CREATE_UNITS, CREATE_UNIT, type BulkCreateUnits, type BulkCreateUnitsFields, type CreateUnit, type CreateUnitFields } from "../application/create-units";
import {
  BULK_ASSIGN_UNIT_TYPE,
  DELETE_UNIT,
  UPDATE_UNIT,
  type BulkAssignFields,
  type BulkAssignUnitType,
  type DeleteUnit,
  type UpdateUnit,
  type UpdateUnitFields,
} from "../application/edit-units";
import {
  GET_BUILDING_UNIT,
  GET_COMPANY_UNIT,
  LIST_BUILDING_UNITS,
  LIST_COMPANY_UNITS,
  type GetBuildingUnit,
  type GetCompanyUnit,
  type ListBuildingUnits,
  type ListCompanyUnits,
  type UnitListQuery,
} from "../application/read-units";
import { UPLOAD_UNIT_GALLERY, UPLOAD_UNIT_IMAGE, type UploadUnitGallery, type UploadUnitImage } from "../application/unit-pictures";
import {
  BUILDING_UNIT_BY_ID_ROUTES,
  BUILDING_UNITS_BULK_ROUTES,
  BUILDING_UNITS_ROUTES,
  COMPANY_UNIT_BY_ID_ROUTES,
  COMPANY_UNITS_ROUTES,
  UNIT_GALLERY_UPLOAD_ROUTES,
  UNIT_IMAGE_UPLOAD_ROUTES,
  UNITS_BULK_ASSIGN_TYPE_ROUTES,
} from "./unit.routes";
import {
  BUILDING_ID_REQUIRED,
  IDS_REQUIRED,
  UNIT_CREATE_FAILED,
  UNIT_DELETE_FAILED,
  UNIT_FETCH_FAILED,
  UNIT_GALLERY_UPLOAD_FAILED,
  UNIT_ID_REQUIRED,
  UNIT_IMAGE_UPLOAD_FAILED,
  UNIT_LIST_FAILED,
  UNIT_TYPE_ASSIGN_FAILED,
  UNIT_UPDATE_FAILED,
  UNITS_BULK_CREATE_FAILED,
  unitCreated,
  unitDeleted,
  unitFound,
  unitGalleryUploaded,
  unitImageUploaded,
  unitRefused,
  unitsBulkCreated,
  unitsListed,
  unitTypeAssigned,
  unitUpdated,
  unitValidationRefused,
} from "./unit.response";

type RequestUser = { id: string; role: string; companyId?: string; name?: string; email?: string };
type GuardedRequest = Request & { user?: RequestUser; managerScope?: { buildingIds: string[] } };
type SafeParse = { safeParse: (raw: unknown) => { success: true; data: unknown } | { success: false; error: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } } } };

/** A route's zod schema as the services' parser: the same schema, so every coercion and every 400 body is zod's own. */
const parserOf = <T,>(schema: SafeParse): Parser<T> => (raw) => {
  const r = schema.safeParse(raw);
  return r.success ? { ok: true, data: r.data as T } : { ok: false, fieldErrors: r.error.flatten().fieldErrors };
};
const parseCreate = parserOf<CreateUnitFields>(unitCreateSchema as unknown as SafeParse);
const parseBulk = parserOf<BulkCreateUnitsFields>(bulkUnitCreateSchema as unknown as SafeParse);
const parseUpdate = parserOf<UpdateUnitFields>(unitUpdateSchema as unknown as SafeParse);
const parseBuildingList = parserOf<UnitListQuery>(unitListQuerySchema as unknown as SafeParse);
const parseCompanyList = parserOf<UnitListQuery>(companyUnitListQuerySchema as unknown as SafeParse);
const parseBulkAssign = parserOf<BulkAssignFields>(bulkAssignUnitTypeSchema as unknown as SafeParse);

/**
 * EVERY UNIT ROUTE OF THE THREE MOUNTS, on NestJS (issue #108): GET and POST .../units, POST .../units/bulk, and GET,
 * PUT and DELETE .../units/:unitId under /admin/buildings/:buildingId, its legacy alias /admin/branches/:branchId
 * and /manager/buildings/:buildingId; and GET /units, POST /units/bulk-assign-type, GET /units/:unitId and the two
 * picture uploads on /admin and /manager - the whole of what the Express routers buildUnitsRoutes
 * (Building.Routes.ts) and UnitCompany.Routes.ts served, now deleted.
 *
 * In front of each route the composition root (src/routes/nest/ported-routes.ts) runs the legacy chain exactly as
 * Express ran it - helmet, CORS, morgan, the SAME rate limiter instance, the body parsers, cookie-parser,
 * sanitizeAll, apiLogger, the upload error middleware, then each mount's guards (authenticate,
 * requireWritableCompany, authorize(ADMIN) | checkRole([MANAGER]) + requireManagerScope) and, on the uploads,
 * multer and the file-content check - so every 401 and 403 comes before any 400, and each handler starts where its
 * Express handler started and answers what it answered:
 *
 *   no Company on the user -> 400 "Company ID required" (the kernel's getCompanyIdOrRespond)
 *   no path id             -> 400 "Building ID required" | "IDs required" | "Unit ID required" (unreachable)
 *   the rules              -> the application services' refusals, in the Express handlers' order and words
 *   anything else          -> 500 with the Express handler's words, logged as before.
 */
@Controller()
export class UnitController {
  constructor(
    @Inject(LIST_BUILDING_UNITS) private readonly listBuildingUnits: ListBuildingUnits,
    @Inject(GET_BUILDING_UNIT) private readonly getBuildingUnit: GetBuildingUnit,
    @Inject(CREATE_UNIT) private readonly createUnit: CreateUnit,
    @Inject(BULK_CREATE_UNITS) private readonly bulkCreateUnits: BulkCreateUnits,
    @Inject(UPDATE_UNIT) private readonly updateUnit: UpdateUnit,
    @Inject(DELETE_UNIT) private readonly deleteUnit: DeleteUnit,
    @Inject(LIST_COMPANY_UNITS) private readonly listCompanyUnits: ListCompanyUnits,
    @Inject(GET_COMPANY_UNIT) private readonly getCompanyUnit: GetCompanyUnit,
    @Inject(BULK_ASSIGN_UNIT_TYPE) private readonly bulkAssignUnitType: BulkAssignUnitType,
    @Inject(UPLOAD_UNIT_IMAGE) private readonly uploadUnitImage: UploadUnitImage,
    @Inject(UPLOAD_UNIT_GALLERY) private readonly uploadUnitGallery: UploadUnitGallery,
  ) {}

  // ---- the three building-unit registrations ----------------------------------------------------------------

  /** GET .../units: listUnits' answers - 200 (occupancy derived), 403 out of scope, 404 Building, the query's 400, 500. */
  @Get([BUILDING_UNITS_ROUTES.admin, BUILDING_UNITS_ROUTES.branches, BUILDING_UNITS_ROUTES.manager])
  async list(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    await answer(res, "Error listing units:", UNIT_LIST_FAILED, async () => {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const buildingId = buildingIdOf(req);
      if (!buildingId) {
        res.status(400).json(unitRefused(BUILDING_ID_REQUIRED));
        return;
      }
      const units = await this.listBuildingUnits.execute({ actor: actorOf(req), companyId, buildingId, query: req.query, parse: parseBuildingList });
      res.status(200).json(unitsListed(units));
    });
  }

  /** GET .../units/:unitId: getUnitById's answers - 200, 403, 404 Building, 404 Unit, 500. */
  @Get([BUILDING_UNIT_BY_ID_ROUTES.admin, BUILDING_UNIT_BY_ID_ROUTES.branches, BUILDING_UNIT_BY_ID_ROUTES.manager])
  async getOne(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    await answer(res, "Error fetching unit:", UNIT_FETCH_FAILED, async () => {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const buildingId = buildingIdOf(req);
      const unitId = req.params.unitId as string | undefined;
      if (!buildingId || !unitId) {
        res.status(400).json(unitRefused(IDS_REQUIRED));
        return;
      }
      const unit = await this.getBuildingUnit.execute({ actor: actorOf(req), companyId, buildingId, unitId });
      res.status(200).json(unitFound(unit));
    });
  }

  /** POST .../units: createUnit's answers - 201, 403 scope / plan limit, 404 Building, 400 schema / floor / facility / type, 409, 500. */
  @Post([BUILDING_UNITS_ROUTES.admin, BUILDING_UNITS_ROUTES.branches, BUILDING_UNITS_ROUTES.manager])
  async create(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    await answer(res, "Error creating unit:", UNIT_CREATE_FAILED, async () => {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const buildingId = buildingIdOf(req);
      if (!buildingId) {
        res.status(400).json(unitRefused(BUILDING_ID_REQUIRED));
        return;
      }
      const unit = await this.createUnit.execute({ actor: actorOf(req), companyId, buildingId, body: req.body, parse: parseCreate, ...requestFacts(req) });
      res.status(201).json(unitCreated(unit));
    });
  }

  /** POST .../units/bulk: createUnitsBulk's answers - 201, 403, 404, the 400s, the 409s (conflicts, nothing to create, P2002), 500. */
  @Post([BUILDING_UNITS_BULK_ROUTES.admin, BUILDING_UNITS_BULK_ROUTES.branches, BUILDING_UNITS_BULK_ROUTES.manager])
  async createBulk(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    await answer(res, "Error bulk creating units:", UNITS_BULK_CREATE_FAILED, async () => {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const buildingId = buildingIdOf(req);
      if (!buildingId) {
        res.status(400).json(unitRefused(BUILDING_ID_REQUIRED));
        return;
      }
      const result = await this.bulkCreateUnits.execute({ actor: actorOf(req), companyId, buildingId, body: req.body, parse: parseBulk, ...requestFacts(req) });
      res.status(201).json(unitsBulkCreated(result));
    });
  }

  /** PUT .../units/:unitId: updateUnit's answers - the schema's 400 BEFORE the lookups, 404 Unit, 404 Building, the 400s, 409, 200, 500. */
  @Put([BUILDING_UNIT_BY_ID_ROUTES.admin, BUILDING_UNIT_BY_ID_ROUTES.branches, BUILDING_UNIT_BY_ID_ROUTES.manager])
  async update(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    await answer(res, "Error updating unit:", UNIT_UPDATE_FAILED, async () => {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const buildingId = buildingIdOf(req);
      const unitId = req.params.unitId as string | undefined;
      if (!buildingId || !unitId) {
        res.status(400).json(unitRefused(IDS_REQUIRED));
        return;
      }
      const unit = await this.updateUnit.execute({ actor: actorOf(req), companyId, buildingId, unitId, body: req.body, parse: parseUpdate, ...requestFacts(req) });
      res.status(200).json(unitUpdated(unit));
    });
  }

  /** DELETE .../units/:unitId: deleteUnit's answers - 404, 400 while Ownerships or maintenance stand, 200, 500. A soft delete. */
  @Delete([BUILDING_UNIT_BY_ID_ROUTES.admin, BUILDING_UNIT_BY_ID_ROUTES.branches, BUILDING_UNIT_BY_ID_ROUTES.manager])
  async remove(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    await answer(res, "Error deleting unit:", UNIT_DELETE_FAILED, async () => {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const buildingId = buildingIdOf(req);
      const unitId = req.params.unitId as string | undefined;
      if (!buildingId || !unitId) {
        res.status(400).json(unitRefused(IDS_REQUIRED));
        return;
      }
      await this.deleteUnit.execute({ actor: actorOf(req), companyId, buildingId, unitId, ...requestFacts(req) });
      res.status(200).json(unitDeleted());
    });
  }

  // ---- the Company's units, both mounts ------------------------------------------------------------------------

  /** GET /units: listCompanyUnits' answers - the query's 400, 404 Building, 403 out of scope, 200, 500. */
  @Get([COMPANY_UNITS_ROUTES.admin, COMPANY_UNITS_ROUTES.manager])
  async listCompany(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    await answer(res, "Error listing company units:", UNIT_LIST_FAILED, async () => {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const units = await this.listCompanyUnits.execute({ actor: actorOf(req), companyId, query: req.query, parse: parseCompanyList });
      res.status(200).json(unitsListed(units));
    });
  }

  /** POST /units/bulk-assign-type (C1): bulkAssignUnitType's answers - the schema's 400, 404 type, 404 none, 400 not all, 403, 200, 500. */
  @Post([UNITS_BULK_ASSIGN_TYPE_ROUTES.admin, UNITS_BULK_ASSIGN_TYPE_ROUTES.manager])
  async assignType(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    await answer(res, "Error bulk assigning unit type:", UNIT_TYPE_ASSIGN_FAILED, async () => {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const result = await this.bulkAssignUnitType.execute({ actor: actorOf(req), companyId, body: req.body, parse: parseBulkAssign, ...requestFacts(req) });
      res.status(200).json(unitTypeAssigned(result));
    });
  }

  /** GET /units/:unitId: getCompanyUnitById's answers - 403 out of scope, 404, 200 the Unit page, 500. */
  @Get([COMPANY_UNIT_BY_ID_ROUTES.admin, COMPANY_UNIT_BY_ID_ROUTES.manager])
  async getCompany(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    await answer(res, "Error fetching unit:", UNIT_FETCH_FAILED, async () => {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const unitId = req.params.unitId as string | undefined;
      if (!unitId) {
        res.status(400).json(unitRefused(UNIT_ID_REQUIRED));
        return;
      }
      const unit = await this.getCompanyUnit.execute({ actor: actorOf(req), companyId, unitId });
      res.status(200).json(unitFound(unit));
    });
  }

  /** POST /units/upload/:unitId/image (C2): uploadUnitImage's answers - 403, 404, 400 no part / too large, 500 storage, 200. */
  @Post([UNIT_IMAGE_UPLOAD_ROUTES.admin, UNIT_IMAGE_UPLOAD_ROUTES.manager])
  async uploadImage(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    await answer(res, "Error uploading unit image:", UNIT_IMAGE_UPLOAD_FAILED, async () => {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const unitId = req.params.unitId as string | undefined;
      if (!unitId) {
        res.status(400).json(unitRefused(UNIT_ID_REQUIRED));
        return;
      }
      const url = await this.uploadUnitImage.execute({ actor: actorOf(req), companyId, unitId, files: uploadedFiles(req) });
      res.status(200).json(unitImageUploaded(url));
    });
  }

  /** POST /units/upload/:unitId/gallery (C3): uploadUnitGallery's answers - 403, 404, 400 no part, 401, 400 too large, 500 storage, 200. */
  @Post([UNIT_GALLERY_UPLOAD_ROUTES.admin, UNIT_GALLERY_UPLOAD_ROUTES.manager])
  async uploadGallery(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    await answer(res, "Error uploading unit gallery:", UNIT_GALLERY_UPLOAD_FAILED, async () => {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const unitId = req.params.unitId as string | undefined;
      if (!unitId) {
        res.status(400).json(unitRefused(UNIT_ID_REQUIRED));
        return;
      }
      const uploaded = await this.uploadUnitGallery.execute({ actor: actorOf(req), companyId, unitId, files: uploadedFiles(req) });
      res.status(200).json(unitGalleryUploaded(uploaded));
    });
  }
}

/** Runs a handler body: a rule refusal is answered in its shape; anything else is the handler's logged 500. */
async function answer(res: Response, logAs: string, failed: string, body: () => Promise<void>): Promise<void> {
  try {
    await body();
  } catch (error) {
    if (error instanceof UnitRuleError) {
      answerRule(res, error);
      return;
    }
    logger.error(logAs, error);
    res.status(500).json(unitRefused(failed));
  }
}

/** resolveBuildingId: the canonical :buildingId, or the legacy alias's :branchId. */
function buildingIdOf(req: GuardedRequest): string | undefined {
  const p = req.params as { buildingId?: string; branchId?: string };
  return p.buildingId ?? p.branchId;
}

/** The acting user as the guards left them on the request: req.user (authenticate), req.managerScope (requireManagerScope). */
function actorOf(req: GuardedRequest): UnitActor {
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

const requestFacts = (req: GuardedRequest) => ({ ipAddress: req.ip, userAgent: req.get("User-Agent") });

/** multer's parts as the handlers read them: req.files (upload.any()) or req.file. */
function uploadedFiles(req: GuardedRequest): UploadedPicture[] {
  const r = req as GuardedRequest & { files?: unknown; file?: UploadedPicture };
  if (Array.isArray(r.files)) return r.files as UploadedPicture[];
  if (r.file) return [r.file];
  return [];
}

/**
 * A rule refusal, in the shape its Express branch answered: the zod 400 under `error`; the manager's out-of-scope
 * Building with its code; the plan limit and the bulk conflicts with the keys they added after `error`; every other
 * refusal `{ success: false, error }` at its status.
 */
function answerRule(res: Response, e: UnitRuleError): void {
  switch (e.code) {
    case "VALIDATION":
      res.status(400).json(unitValidationRefused(e.fieldErrors ?? {}));
      return;
    case "BUILDING_ACCESS_DENIED":
    case "NOT_PERMITTED":
      res.status(e.statusCode).json(unitRefused(e.message, { code: e.code }));
      return;
    case "COMPANY_READ_ONLY":
      res.status(e.statusCode).json(unitRefused(e.message, { code: e.code, ...(e.reason ? { reason: e.reason } : {}) }));
      return;
    default:
      res.status(e.statusCode).json(unitRefused(e.message, e.extra ?? {}));
  }
}
