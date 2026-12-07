import { Controller, Delete, Inject, Patch, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { buildingUpdateSchema } from "@/validation/admin/building/BuildingValidation";
import { BuildingHasDependenciesError, BuildingRuleError, type BuildingEdit } from "../domain/building";
import { assertMayEditBuilding, type BuildingActor } from "../application/building-access";
import { UPDATE_BUILDING, type UpdateBuilding } from "../application/update-building";
import { TOGGLE_BUILDING_STATUS, type ToggleBuildingStatus } from "../application/toggle-building-status";
import { DELETE_BUILDING, type DeleteBuilding } from "../application/delete-building";
import { BUILDING_BY_ID_ROUTES, BUILDING_TOGGLE_STATUS_ROUTES } from "./building.routes";
import {
  BUILDING_DELETE_FAILED,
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
  ) {}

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
 * Express handler's own refusal), NOT_FOUND and the edit's own refusals (HEAD_OFFICE_TAKEN, PIN_*) can reach
 * here: the guards and the request schema refuse the rest first.
 */
function answerRule(res: Response, e: BuildingRuleError, label: BuildingLabel): void {
  if (e.code === "NOT_FOUND") {
    res.status(404).json(buildingNotFound(label));
  } else if (e.code === "BUILDING_ACCESS_DENIED") {
    res.status(403).json(buildingRefused(e.message, e.code));
  } else if (e.code === "HEAD_OFFICE_TAKEN") {
    res.status(400).json(buildingRefused(e.message));
  } else if (e.code === "PIN_INVALID" || e.code === "PIN_OUT_OF_COUNTRY") {
    // pinRefusal (BuildingController.ts at the pinned ref): the words and the code.
    res.status(400).json(buildingRefused(e.message, e.code));
  } else {
    res.status(e.statusCode).json({ success: false, error: e.message, code: e.code, ...(e.reason ? { reason: e.reason } : {}) });
  }
}
