import { Controller, Delete, Inject, Patch, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { buildingCreateSchema, buildingUpdateSchema } from "@/validation/admin/building/BuildingValidation";
import {
  BuildingHasDependenciesError,
  BuildingPlanLimitError,
  BuildingRuleError,
  MANAGER_CREATE_FORBIDDEN,
  type BuildingEdit,
  type BuildingPicture,
  type BuildingRegistration,
} from "../domain/building";
import { assertMayEditBuilding, type BuildingActor } from "../application/building-access";
import { UPDATE_BUILDING, type UpdateBuilding } from "../application/update-building";
import { UPLOAD_BUILDING_COVER, UPLOAD_BUILDING_GALLERY, type UploadBuildingCover, type UploadBuildingGallery } from "../application/upload-building-pictures";
import { TOGGLE_BUILDING_STATUS, type ToggleBuildingStatus } from "../application/toggle-building-status";
import { DELETE_BUILDING, type DeleteBuilding } from "../application/delete-building";
import { CREATE_BUILDING, type CreateBuilding } from "../application/create-building";
import { BUILDING_BY_ID_ROUTES, BUILDING_CREATE_ROUTES, BUILDING_PICTURE_ROUTES, BUILDING_TOGGLE_STATUS_ROUTES } from "./building.routes";
import {
  BUILDING_CREATE_FAILED,
  buildingCreated,
  buildingPlanLimitRefused,
  BUILDING_COVER_FAILED,
  BUILDING_DELETE_FAILED,
  BUILDING_GALLERY_FAILED,
  BUILDING_PICTURE_ID_REQUIRED,
  buildingCoverUploaded,
  buildingGalleryUploaded,
  BUILDING_ID_REQUIRED,
  buildingDeleted,
  buildingHasDependencies,
  BUILDING_TOGGLE_FAILED,
  buildingNotFound,
  buildingRefused,
  buildingToggled,
  BUILDING_UPDATE_FAILED,
  buildingUpdated,
  buildingValidationRefused,
  type BuildingLabel,
} from "./building.response";

type RequestUser = { id: string; role: string; companyId?: string; name?: string; email?: string };
type GuardedRequest = Request & { user?: RequestUser; managerScope?: { buildingIds: string[] } };

/**
 * THE BUILDING EDITS ON NESTJS (issue #107, P2-09), on all three registrations the Express factory made:
 * /api/v1/admin/buildings, /api/v1/manager/buildings and the legacy /api/v1/admin/branches alias.
 *
 * In front of each the composition root (src/routes/nest/ported-routes.ts) runs the legacy chain exactly
 * as Express ran it - helmet, CORS, morgan, the SAME rate limiter instance, the 50 MB body parsers,
 * cookie-parser, sanitizeAll, apiLogger, the upload error middleware, then the mount's guards
 * (authenticate, requireWritableCompany, authorize(ADMIN) | checkRole([MANAGER]) + requireManagerScope) -
 * so each handler starts where its Express handler started, on the same request, and answers what it
 * answered. The rules themselves are the application services', which check permission and the
 * Company's writability again for callers that pass no route.
 */
@Controller()
export class BuildingController {
  constructor(
    @Inject(TOGGLE_BUILDING_STATUS) private readonly toggleBuildingStatus: ToggleBuildingStatus,
    @Inject(DELETE_BUILDING) private readonly deleteBuilding: DeleteBuilding,
    @Inject(UPDATE_BUILDING) private readonly updateBuilding: UpdateBuilding,
    @Inject(UPLOAD_BUILDING_COVER) private readonly uploadBuildingCover: UploadBuildingCover,
    @Inject(UPLOAD_BUILDING_GALLERY) private readonly uploadBuildingGallery: UploadBuildingGallery,
    @Inject(CREATE_BUILDING) private readonly createBuilding: CreateBuilding,
  ) {}

  /**
   * POST /api/v1/admin/buildings (B1, #109), answering what createBuilding answered, in its order:
   *
   *   no Company on the user            -> 400 "Company ID required" (the kernel's getCompanyIdOrRespond)
   *   the request schema refuses        -> 400 { success:false, error: <zod fieldErrors> } (buildingCreateSchema)
   *   the plan's Buildings are all used -> 403 { success:false, error, code: PLAN_LIMIT_EXCEEDED, limit, current, planName, requested }
   *   a second head office              -> 400 "Company already has a head office building"
   *   a refused pin                     -> 400 { success:false, error, code: PIN_INVALID | PIN_OUT_OF_COUNTRY }
   *   Units asked for without counts,
   *   without floors, or over 500       -> 400 { success:false, error } in the handler's words
   *   registered                        -> 201 { success, data: <row>, message: "<label> created successfully", unitsCreated }
   *   anything else - a failure after the Building is saved included -> 500 "Failed to create building", logged as before.
   *
   * The legacy /branches alias's POST is retired (the owner's ruling of 6 Dec) and not served here; the label stays
   * resourceLabel's, which reads the whole originalUrl (a /buildings path whose query names /branches says Branch).
   */
  @Post(BUILDING_CREATE_ROUTES.admin)
  async create(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    const label = labelOf(req);
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = buildingCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(buildingValidationRefused(parsed.error.flatten().fieldErrors));
        return;
      }

      const { building, unitsCreated } = await this.createBuilding.execute({
        actor: actorOf(req),
        companyId,
        registration: parsed.data as BuildingRegistration,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
      });
      res.status(201).json(buildingCreated(building, label, unitsCreated));
    } catch (error) {
      if (error instanceof BuildingPlanLimitError) {
        res.status(403).json(buildingPlanLimitRefused(error.refusal));
        return;
      }
      if (error instanceof BuildingRuleError) {
        answerRule(res, error, label);
        return;
      }
      logger.error("Error creating building:", error);
      res.status(500).json(buildingRefused(BUILDING_CREATE_FAILED));
    }
  }

  /**
   * POST /api/v1/manager/buildings (#109): the manager router's create stub - behind the manager mount's guards, an
   * inline 403 that reads nothing, the body included (Building.Routes.ts at the pinned ref). CreateBuilding refuses
   * a manager with the same words and code for a caller that passes no route.
   */
  @Post(BUILDING_CREATE_ROUTES.manager)
  refuseManagerRegistration(@Res() res: Response): void {
    res.status(403).json(buildingRefused(MANAGER_CREATE_FORBIDDEN, "MANAGER_CREATE_BUILDING_FORBIDDEN"));
  }

  /**
   * PATCH .../:buildingId/toggle-status (B4), answering what toggleBuildingStatus answered:
   *
   *   no Company on the user          -> 400 "Company ID required" (the kernel's getCompanyIdOrRespond)
   *   no id                           -> 400 "ID required"
   *   a manager's Building out of scope -> 403 BUILDING_ACCESS_DENIED, before any read
   *   no live Building of the Company -> 404 "<Building|Branch> not found"
   *   toggled                         -> 200 { success, data: <row>, message: "<label> activated|deactivated" }
   *   anything else                   -> 500 "Failed to toggle building status", logged as before.
   */
  @Patch([BUILDING_TOGGLE_STATUS_ROUTES.admin, BUILDING_TOGGLE_STATUS_ROUTES.manager, BUILDING_TOGGLE_STATUS_ROUTES.branches])
  async toggleStatus(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    const label = labelOf(req);
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const buildingId = buildingIdOf(req);
      if (!buildingId) {
        res.status(400).json(buildingRefused(BUILDING_ID_REQUIRED));
        return;
      }

      const building = await this.toggleBuildingStatus.execute({
        actor: actorOf(req),
        companyId,
        buildingId,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
      });
      res.status(200).json(buildingToggled(building, label));
    } catch (error) {
      if (error instanceof BuildingRuleError) {
        answerRule(res, error, label);
        return;
      }
      logger.error("Error toggling building status:", error);
      res.status(500).json(buildingRefused(BUILDING_TOGGLE_FAILED));
    }
  }

  /**
   * DELETE .../:buildingId (B6), answering what deleteBuilding answered:
   *
   *   no Company on the user            -> 400 "Company ID required" (the kernel's getCompanyIdOrRespond)
   *   no id                             -> 400 "ID required"
   *   a manager's Building out of scope -> 403 BUILDING_ACCESS_DENIED, before any read
   *   no live Building of the Company   -> 404 "<Building|Branch> not found"
   *   anything still on it             -> 400 "Cannot delete <building|branch>: remove dependencies first (...)"
   *   soft-deleted                      -> 200 { success, message: "<label> deleted successfully" }
   *   anything else                     -> 500 "Failed to delete building", logged as before.
   */
  @Delete([BUILDING_BY_ID_ROUTES.admin, BUILDING_BY_ID_ROUTES.manager, BUILDING_BY_ID_ROUTES.branches])
  async deleteOne(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    const label = labelOf(req);
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const buildingId = buildingIdOf(req);
      if (!buildingId) {
        res.status(400).json(buildingRefused(BUILDING_ID_REQUIRED));
        return;
      }

      await this.deleteBuilding.execute({
        actor: actorOf(req),
        companyId,
        buildingId,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
      });
      res.status(200).json(buildingDeleted(label));
    } catch (error) {
      if (error instanceof BuildingHasDependenciesError) {
        res.status(400).json(buildingHasDependencies(label, error.dependencies));
        return;
      }
      if (error instanceof BuildingRuleError) {
        answerRule(res, error, label);
        return;
      }
      logger.error("Error deleting building:", error);
      res.status(500).json(buildingRefused(BUILDING_DELETE_FAILED));
    }
  }

  /**
   * PUT .../:buildingId (B5), answering what updateBuilding answered, in its order:
   *
   *   no Company on the user            -> 400 "Company ID required" (the kernel's getCompanyIdOrRespond)
   *   no id                             -> 400 "ID required"
   *   a manager's Building out of scope -> 403 BUILDING_ACCESS_DENIED - BEFORE the body is read (403 before 400)
   *   the request schema refuses        -> 400 { success:false, error: <zod fieldErrors> } (buildingUpdateSchema)
   *   no live Building of the Company   -> 404 "<Building|Branch> not found"
   *   a second head office              -> 400 "Company already has a head office building"
   *   a refused pin                     -> 400 { success:false, error, code: PIN_INVALID | PIN_OUT_OF_COUNTRY }
   *   edited                            -> 200 { success, data: <row>, message: "<label> updated successfully" }
   *   anything else                     -> 500 "Failed to update building", logged as before.
   */
  @Put([BUILDING_BY_ID_ROUTES.admin, BUILDING_BY_ID_ROUTES.manager, BUILDING_BY_ID_ROUTES.branches])
  async update(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    const label = labelOf(req);
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const buildingId = buildingIdOf(req);
      if (!buildingId) {
        res.status(400).json(buildingRefused(BUILDING_ID_REQUIRED));
        return;
      }

      // The Express handler refused a manager's out-of-scope Building (denyIfManagerBuildingDenied) before it
      // read the body; the service asks again, for callers that pass no route.
      const actor = actorOf(req);
      assertMayEditBuilding(actor, companyId, buildingId);

      const parsed = buildingUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(buildingValidationRefused(parsed.error.flatten().fieldErrors));
        return;
      }

      const building = await this.updateBuilding.execute({
        actor,
        companyId,
        buildingId,
        edit: parsed.data as BuildingEdit,
        sentFields: Object.keys(req.body),
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
      });
      res.status(200).json(buildingUpdated(building, label));
    } catch (error) {
      if (error instanceof BuildingRuleError) {
        answerRule(res, error, label);
        return;
      }
      logger.error("Error updating building:", error);
      res.status(500).json(buildingRefused(BUILDING_UPDATE_FAILED));
    }
  }

  /**
   * POST .../upload/:buildingId/image (B2), answering what uploadBuildingImage answered. In front of it the
   * composition root runs the mount's guards, then the route's own multer (companyDocumentsUpload) and
   * validateUploadedFileContent, as the Express router did.
   *
   *   no Company on the user            -> 400 "Company ID required" (the kernel's getCompanyIdOrRespond)
   *   no id                             -> 400 "Building ID required"
   *   a manager's Building out of scope -> 403 BUILDING_ACCESS_DENIED, before any read
   *   no live Building of the Company   -> 404 "Building not found" (on every mount: these handlers had no label)
   *   no part named image, file or logo -> 400 "No image file uploaded"
   *   over 5 MB                         -> 400 "Building image must be 5MB or smaller"
   *   the store refuses it              -> 500 its error, else "Failed to upload building image"
   *   stored                            -> 200 { success, url, message: "Building image uploaded successfully" }
   *   anything else                     -> 500 "Failed to upload building image", logged as before.
   */
  @Post([BUILDING_PICTURE_ROUTES.cover.admin, BUILDING_PICTURE_ROUTES.cover.manager, BUILDING_PICTURE_ROUTES.cover.branches])
  async uploadCover(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const buildingId = (req.params as { buildingId?: string }).buildingId;
      if (!buildingId) {
        res.status(400).json(buildingRefused(BUILDING_PICTURE_ID_REQUIRED));
        return;
      }

      const url = await this.uploadBuildingCover.execute({ actor: actorOf(req), companyId, buildingId, pictures: picturesOf(req) });
      res.status(200).json(buildingCoverUploaded(url));
    } catch (error) {
      if (error instanceof BuildingRuleError) {
        answerPictureRule(res, error);
        return;
      }
      logger.error("Error uploading building image:", error);
      res.status(500).json(buildingRefused(BUILDING_COVER_FAILED));
    }
  }

  /**
   * POST .../upload/:buildingId/gallery (B3), answering what uploadBuildingGallery answered, behind the same
   * chain as the cover:
   *
   *   no Company / no id / out of scope / no live Building -> as the cover
   *   no gallery part                   -> 400 "No gallery files uploaded"
   *   no uploader                       -> 401 "Authenticated user is required to upload gallery images"
   *   a picture over 2 MB               -> 400 "Each gallery image must be 2MB or smaller (<name>)"
   *   the store refuses one             -> 500 its error, else "Failed to upload <name>" (earlier ones kept)
   *   stored                            -> 200 { success, data: [{ id, url, name }], message: "<n> gallery image(s) uploaded successfully" }
   *   anything else                     -> 500 "Failed to upload gallery images", logged as before.
   */
  @Post([BUILDING_PICTURE_ROUTES.gallery.admin, BUILDING_PICTURE_ROUTES.gallery.manager, BUILDING_PICTURE_ROUTES.gallery.branches])
  async uploadGallery(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const buildingId = (req.params as { buildingId?: string }).buildingId;
      if (!buildingId) {
        res.status(400).json(buildingRefused(BUILDING_PICTURE_ID_REQUIRED));
        return;
      }

      const uploaded = await this.uploadBuildingGallery.execute({ actor: actorOf(req), companyId, buildingId, pictures: picturesOf(req) });
      res.status(200).json(buildingGalleryUploaded(uploaded));
    } catch (error) {
      if (error instanceof BuildingRuleError) {
        answerPictureRule(res, error);
        return;
      }
      logger.error("Error uploading building gallery:", error);
      res.status(500).json(buildingRefused(BUILDING_GALLERY_FAILED));
    }
  }
}

/** The file parts multer left on the request (getUploadedFiles, BuildingController.ts): an array, or by field. */
function picturesOf(req: Request): BuildingPicture[] {
  const raw = (req as Request & { files?: unknown }).files as BuildingPicture[] | Record<string, BuildingPicture[]> | undefined;
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  return Object.values(raw).flat();
}

/**
 * A picture upload's rule refusal: the picture handlers' own words, never a label - a missing Building is
 * "Building not found" on the /branches alias too - and no code but the manager-scope refusal's.
 */
function answerPictureRule(res: Response, e: BuildingRuleError): void {
  if (e.code === "BUILDING_ACCESS_DENIED") {
    res.status(403).json(buildingRefused(e.message, e.code));
  } else if (e.code === "NOT_FOUND" || e.code === "NO_PICTURE" || e.code === "PICTURE_TOO_LARGE" || e.code === "PICTURE_NOT_STORED" || e.code === "NO_UPLOADER") {
    res.status(e.statusCode).json(buildingRefused(e.message));
  } else {
    res.status(e.statusCode).json({ success: false, error: e.message, code: e.code, ...(e.reason ? { reason: e.reason } : {}) });
  }
}

/** The legacy alias called a Building a Branch: resourceLabel (BuildingController.ts), unchanged. */
function labelOf(req: Request): BuildingLabel {
  return req.originalUrl.includes("/branches") ? "Branch" : "Building";
}

/** `/buildings/:buildingId` or the legacy `/branches/:branchId` (resolveBuildingId, src/utils/building-access.ts). */
function buildingIdOf(req: Request): string | undefined {
  const p = req.params as { buildingId?: string; branchId?: string };
  return p.buildingId ?? p.branchId;
}

/** The acting user as the guards left them on the request: req.user (authenticate), req.managerScope (requireManagerScope). */
function actorOf(req: GuardedRequest): BuildingActor {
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
 * A rule refusal. On the HTTP path only BUILDING_ACCESS_DENIED (a manager's Building out of scope, the
 * Express handler's own refusal), NOT_FOUND and the edit's and the registration's own refusals (HEAD_OFFICE_TAKEN,
 * PIN_*, AUTO_GENERATE_REFUSED) can reach here: the guards and the request schema refuse the rest first.
 * MANAGER_CREATE_BUILDING_FORBIDDEN and NOT_PERMITTED are a caller without a route's (CreateBuilding asks again).
 */
function answerRule(res: Response, e: BuildingRuleError, label: BuildingLabel): void {
  if (e.code === "NOT_FOUND") {
    res.status(404).json(buildingNotFound(label));
  } else if (e.code === "BUILDING_ACCESS_DENIED") {
    res.status(403).json(buildingRefused(e.message, e.code));
  } else if (e.code === "HEAD_OFFICE_TAKEN" || e.code === "AUTO_GENERATE_REFUSED") {
    res.status(400).json(buildingRefused(e.message));
  } else if (e.code === "MANAGER_CREATE_BUILDING_FORBIDDEN") {
    res.status(403).json(buildingRefused(e.message, e.code));
  } else if (e.code === "PIN_INVALID" || e.code === "PIN_OUT_OF_COUNTRY") {
    // pinRefusal (BuildingController.ts at the pinned ref): the words and the code.
    res.status(400).json(buildingRefused(e.message, e.code));
  } else {
    res.status(e.statusCode).json({ success: false, error: e.message, code: e.code, ...(e.reason ? { reason: e.reason } : {}) });
  }
}
