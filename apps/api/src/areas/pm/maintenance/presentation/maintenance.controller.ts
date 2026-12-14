import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  maintenanceCompanyCreateSchema,
  maintenanceCompanyListQuerySchema,
  maintenanceCreateSchema,
  maintenanceListQuerySchema,
  maintenanceUpdateSchema,
} from "@/validation/admin/building/BuildingValidation";
import { BUILDING_ACCESS_DENIED_BODY, managerBuildingFilter, managerDenied, type MaintenanceActor } from "../domain/maintenance";
import { MAINTENANCE_REQUESTS, type MaintenanceAudit, type MaintenanceRequests, type MaintenanceRow, type MaintenanceView } from "../application/maintenance";
import {
  MAINTENANCE_BUILDING_BY_ID_ROUTES,
  MAINTENANCE_BUILDING_ROUTES,
  MAINTENANCE_COMPANY_BY_ID_ROUTES,
  MAINTENANCE_COMPANY_ROUTES,
  MAINTENANCE_COSTS_ROUTES,
} from "./maintenance.routes";

type GuardedRequest = Request & { user?: MaintenanceActor & { companyId?: string }; managerScope?: { buildingIds: string[] } };

/**
 * PROPERTY MANAGEMENT'S MAINTENANCE REQUESTS ON NESTJS (issue #163, P2-13): every route of the five registrations,
 * which MaintenanceCompany.Routes.ts and BuildingMaintenance.Routes.ts served through MaintenanceCompanyController,
 * BuildingMaintenanceController and MaintenanceCostController - all deleted.
 *
 * Phase 2 preserves Express behaviour, so each handler below is its Express handler transcribed: the same checks IN
 * THE SAME ORDER (the two routers differ - the company router parses the body before it reads anything, the building
 * router checks the scope and the Building first; recorded in src/gateway/maintenance-handover.test.ts), the same
 * bodies, and the same 500 for anything thrown. In front of each route the composition root runs the legacy chain
 * exactly as Express ran it (the legacy app's front middleware, the mount's guards, and on the admin mounts the pm
 * write gate), so each handler starts where its Express handler started.
 */
@Controller()
export class MaintenanceController {
  constructor(@Inject(MAINTENANCE_REQUESTS) private readonly requests: MaintenanceRequests) {}

  // ======================================================================== the company router (both mounts)

  /** GET /maintenance-requests (listCompanyMaintenanceRequests). */
  @Get([MAINTENANCE_COMPANY_ROUTES.admin, MAINTENANCE_COMPANY_ROUTES.manager])
  async listCompany(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const parsed = maintenanceCompanyListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const { search, buildingId, status, priority, unitId, page = 1, limit = 50 } = parsed.data;
      const skip = (page - 1) * limit;
      if (buildingId) {
        if (!(await this.requests.buildingInCompany(buildingId, companyId))) {
          res.status(404).json({ success: false, error: "Building not found" });
          return;
        }
      }
      const where: Record<string, unknown> = {
        companyId,
        isDeleted: false,
        ...(status ? { status } : {}),
        ...(priority ? { priority } : {}),
        ...(unitId ? { unitId } : {}),
        ...(search
          ? {
              OR: [{ title: { contains: search, mode: "insensitive" } }, { description: { contains: search, mode: "insensitive" } }],
            }
          : {}),
      };
      // applyManagerBuildingId
      const filtered = managerBuildingFilter(req.managerScope?.buildingIds, buildingId);
      if ("denied" in filtered) {
        res.status(403).json(BUILDING_ACCESS_DENIED_BODY);
        return;
      }
      if (filtered.value !== undefined) where.buildingId = filtered.value;
      res.status(200).json({ success: true, data: await this.requests.list(where, "company", { skip, take: limit }) });
    } catch (error) {
      fail(res, error, "Error listing maintenance requests:", "Failed to list maintenance requests");
    }
  }

  /** GET /maintenance-requests/:maintenanceId/costs (getMaintenanceRequestCosts). */
  @Get([MAINTENANCE_COSTS_ROUTES.admin, MAINTENANCE_COSTS_ROUTES.manager])
  async costs(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const request = await this.requests.costRef(companyId, req.params.maintenanceId);
      if (!request) {
        res.status(404).json({ success: false, error: "Maintenance request not found" });
        return;
      }
      if (denied(req, res, request.buildingId)) return;
      res.status(200).json({ success: true, data: await this.requests.costs(companyId, request.id) });
    } catch (error) {
      fail(res, error, "Error fetching maintenance request costs:", "Failed to fetch maintenance costs");
    }
  }

  /** GET /maintenance-requests/:maintenanceId (getCompanyMaintenanceById). */
  @Get([MAINTENANCE_COMPANY_BY_ID_ROUTES.admin, MAINTENANCE_COMPANY_BY_ID_ROUTES.manager])
  async getCompany(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const { maintenanceId } = req.params;
      if (!maintenanceId) {
        res.status(400).json({ success: false, error: "ID required" });
        return;
      }
      const row = await this.requests.findOne({ id: maintenanceId, companyId, isDeleted: false }, "company");
      if (!row) {
        res.status(404).json({ success: false, error: "Maintenance request not found" });
        return;
      }
      if (denied(req, res, row.buildingId)) return;
      res.status(200).json({ success: true, data: row });
    } catch (error) {
      fail(res, error, "Error fetching maintenance request:", "Failed to fetch maintenance request");
    }
  }

  /** POST /maintenance-requests (createCompanyMaintenanceRequest): the Building is named in the body. */
  @Post([MAINTENANCE_COMPANY_ROUTES.admin, MAINTENANCE_COMPANY_ROUTES.manager])
  async createCompany(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const reporterId = req.user?.id;
      if (!reporterId) {
        res.status(401).json({ success: false, error: "Unauthorized" });
        return;
      }
      const parsed = maintenanceCompanyCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const { buildingId, ...rest } = parsed.data;
      if (!(await this.requests.buildingInCompany(buildingId, companyId))) {
        res.status(404).json({ success: false, error: "Building not found" });
        return;
      }
      if (denied(req, res, buildingId)) return;
      if (rest.unitId && !(await this.requests.unitInBuilding(rest.unitId, buildingId, companyId))) {
        res.status(400).json({ success: false, error: "Unit does not belong to this building." });
        return;
      }
      const row = await this.createRow(req, companyId, buildingId, reporterId, rest, "company");
      res.status(201).json({ success: true, data: row, message: "Maintenance request created successfully" });
    } catch (error) {
      fail(res, error, "Error creating maintenance request:", "Failed to create maintenance request");
    }
  }

  /** PUT /maintenance-requests/:maintenanceId (updateCompanyMaintenanceRequest): the body is parsed BEFORE the lookup. */
  @Put([MAINTENANCE_COMPANY_BY_ID_ROUTES.admin, MAINTENANCE_COMPANY_BY_ID_ROUTES.manager])
  async updateCompany(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const { maintenanceId } = req.params;
      if (!maintenanceId) {
        res.status(400).json({ success: false, error: "ID required" });
        return;
      }
      const parsed = maintenanceUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const existing = await this.requests.findOne({ id: maintenanceId, companyId, isDeleted: false }, null);
      if (!existing) {
        res.status(404).json({ success: false, error: "Maintenance request not found" });
        return;
      }
      if (denied(req, res, existing.buildingId)) return;
      const updated = await this.updateRow(req, res, companyId, existing, existing.buildingId, parsed.data, "company");
      if (!updated) return;
      res.status(200).json({ success: true, data: updated, message: "Maintenance request updated successfully" });
    } catch (error) {
      fail(res, error, "Error updating maintenance request:", "Failed to update maintenance request");
    }
  }

  /** DELETE /maintenance-requests/:maintenanceId (deleteCompanyMaintenanceRequest): marked deleted, nothing else. */
  @Delete([MAINTENANCE_COMPANY_BY_ID_ROUTES.admin, MAINTENANCE_COMPANY_BY_ID_ROUTES.manager])
  async deleteCompany(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const { maintenanceId } = req.params;
      if (!maintenanceId) {
        res.status(400).json({ success: false, error: "ID required" });
        return;
      }
      const existing = await this.requests.findOne({ id: maintenanceId, companyId, isDeleted: false }, null);
      if (!existing) {
        res.status(404).json({ success: false, error: "Maintenance request not found" });
        return;
      }
      if (denied(req, res, existing.buildingId)) return;
      await this.requests.remove(maintenanceId, deleteAudit(req, companyId, existing, existing.buildingId));
      res.status(200).json({ success: true, message: "Maintenance request deleted successfully" });
    } catch (error) {
      fail(res, error, "Error deleting maintenance request:", "Failed to delete maintenance request");
    }
  }

  // ======================================================================== the building router (three registrations)

  /** GET a Building's requests (listMaintenanceRequests): the scope, then the Building, then the query. */
  @Get([MAINTENANCE_BUILDING_ROUTES.admin, MAINTENANCE_BUILDING_ROUTES.branches, MAINTENANCE_BUILDING_ROUTES.manager])
  async listBuilding(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const buildingId = buildingIdOf(req);
      if (!buildingId) {
        res.status(400).json({ success: false, error: "Building ID required" });
        return;
      }
      if (denied(req, res, buildingId)) return;
      if (!(await this.requests.buildingInCompany(buildingId, companyId))) {
        res.status(404).json({ success: false, error: "Building not found" });
        return;
      }
      const parsed = maintenanceListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const { status, priority, unitId, page = 1, limit = 50 } = parsed.data;
      const skip = (page - 1) * limit;
      const where = {
        companyId,
        buildingId,
        isDeleted: false,
        ...(status ? { status } : {}),
        ...(priority ? { priority } : {}),
        ...(unitId ? { unitId } : {}),
      };
      res.status(200).json({ success: true, data: await this.requests.list(where, "building", { skip, take: limit }) });
    } catch (error) {
      fail(res, error, "Error listing maintenance requests:", "Failed to list maintenance requests");
    }
  }

  /** GET a Building's request (getMaintenanceById). */
  @Get([MAINTENANCE_BUILDING_BY_ID_ROUTES.admin, MAINTENANCE_BUILDING_BY_ID_ROUTES.branches, MAINTENANCE_BUILDING_BY_ID_ROUTES.manager])
  async getBuilding(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const buildingId = buildingIdOf(req);
      const { maintenanceId } = req.params;
      if (!buildingId || !maintenanceId) {
        res.status(400).json({ success: false, error: "IDs required" });
        return;
      }
      if (denied(req, res, buildingId)) return;
      if (!(await this.requests.buildingInCompany(buildingId, companyId))) {
        res.status(404).json({ success: false, error: "Building not found" });
        return;
      }
      const row = await this.requests.findOne({ id: maintenanceId, buildingId, companyId, isDeleted: false }, "building");
      if (!row) {
        res.status(404).json({ success: false, error: "Maintenance request not found" });
        return;
      }
      res.status(200).json({ success: true, data: row });
    } catch (error) {
      fail(res, error, "Error fetching maintenance request:", "Failed to fetch maintenance request");
    }
  }

  /** POST a Building's request (createMaintenanceRequest): the scope and the Building BEFORE the body is parsed. */
  @Post([MAINTENANCE_BUILDING_ROUTES.admin, MAINTENANCE_BUILDING_ROUTES.branches, MAINTENANCE_BUILDING_ROUTES.manager])
  async createBuilding(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const reporterId = req.user?.id;
      if (!reporterId) {
        res.status(401).json({ success: false, error: "Unauthorized" });
        return;
      }
      const buildingId = buildingIdOf(req);
      if (!buildingId) {
        res.status(400).json({ success: false, error: "Building ID required" });
        return;
      }
      if (denied(req, res, buildingId)) return;
      if (!(await this.requests.buildingInCompany(buildingId, companyId))) {
        res.status(404).json({ success: false, error: "Building not found" });
        return;
      }
      const parsed = maintenanceCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const body = parsed.data;
      if (body.unitId && !(await this.requests.unitInBuilding(body.unitId, buildingId, companyId))) {
        res.status(400).json({ success: false, error: "Unit does not belong to this building." });
        return;
      }
      const row = await this.createRow(req, companyId, buildingId, reporterId, body, "building-create");
      res.status(201).json({ success: true, data: row, message: "Maintenance request created successfully" });
    } catch (error) {
      fail(res, error, "Error creating maintenance request:", "Failed to create maintenance request");
    }
  }

  /** PUT a Building's request (updateMaintenanceRequest): the scope, then the body, then the lookup. */
  @Put([MAINTENANCE_BUILDING_BY_ID_ROUTES.admin, MAINTENANCE_BUILDING_BY_ID_ROUTES.branches, MAINTENANCE_BUILDING_BY_ID_ROUTES.manager])
  async updateBuilding(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const buildingId = buildingIdOf(req);
      const { maintenanceId } = req.params;
      if (!buildingId || !maintenanceId) {
        res.status(400).json({ success: false, error: "IDs required" });
        return;
      }
      if (denied(req, res, buildingId)) return;
      const parsed = maintenanceUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const existing = await this.requests.findOne({ id: maintenanceId, buildingId, companyId, isDeleted: false }, null);
      if (!existing) {
        res.status(404).json({ success: false, error: "Maintenance request not found" });
        return;
      }
      const updated = await this.updateRow(req, res, companyId, existing, buildingId, parsed.data, "building");
      if (!updated) return;
      res.status(200).json({ success: true, data: updated, message: "Maintenance request updated successfully" });
    } catch (error) {
      fail(res, error, "Error updating maintenance request:", "Failed to update maintenance request");
    }
  }

  /** DELETE a Building's request (deleteMaintenanceRequest): marked deleted, nothing else. */
  @Delete([MAINTENANCE_BUILDING_BY_ID_ROUTES.admin, MAINTENANCE_BUILDING_BY_ID_ROUTES.branches, MAINTENANCE_BUILDING_BY_ID_ROUTES.manager])
  async deleteBuilding(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const buildingId = buildingIdOf(req);
      const { maintenanceId } = req.params;
      if (!buildingId || !maintenanceId) {
        res.status(400).json({ success: false, error: "IDs required" });
        return;
      }
      if (denied(req, res, buildingId)) return;
      const existing = await this.requests.findOne({ id: maintenanceId, buildingId, companyId, isDeleted: false }, null);
      if (!existing) {
        res.status(404).json({ success: false, error: "Maintenance request not found" });
        return;
      }
      await this.requests.remove(maintenanceId, deleteAudit(req, companyId, existing, buildingId));
      res.status(200).json({ success: true, message: "Maintenance request deleted successfully" });
    } catch (error) {
      fail(res, error, "Error deleting maintenance request:", "Failed to delete maintenance request");
    }
  }

  // ======================================================================== shared by both routers

  /** The create both handlers made: the same data keys (undefined ones included), the audit row, the detached alerts. */
  private createRow(
    req: GuardedRequest,
    companyId: string,
    buildingId: string,
    reporterId: string,
    body: { title: string; description?: string; priority?: string; unitId?: string; scheduledAt?: Date | null },
    view: MaintenanceView,
  ): Promise<MaintenanceRow> {
    return this.requests.create(
      {
        title: body.title,
        description: body.description ?? null,
        priority: body.priority ?? undefined,
        unitId: body.unitId ?? undefined,
        scheduledAt: body.scheduledAt ?? undefined,
        companyId,
        buildingId,
        reportedById: reporterId,
      },
      view,
      (row) => ({
        action: "CREATE",
        entityType: "MAINTENANCE_REQUEST",
        entityId: row.id,
        newData: row,
        description: `Created maintenance request: ${row.title}`,
        ...who(req),
        companyId,
        metadata: { buildingId },
      }),
      req.user ?? {},
    );
  }

  /**
   * The update both handlers made after their lookup: the Unit check (a null unit clears it, unchecked), the assignee
   * check, the update with only the keys the body gave, the audit row, the detached alerts. Null when it answered 400.
   */
  private async updateRow(
    req: GuardedRequest,
    res: Response,
    companyId: string,
    existing: MaintenanceRow,
    buildingId: string,
    body: {
      title?: string;
      description?: string;
      status?: string;
      priority?: string;
      unitId?: string | null;
      assignedToId?: string | null;
      scheduledAt?: Date | null;
      completedAt?: Date | null;
    },
    view: MaintenanceView,
  ): Promise<MaintenanceRow | null> {
    if (body.unitId !== undefined && body.unitId !== null) {
      if (!(await this.requests.unitInBuilding(body.unitId, buildingId, companyId))) {
        res.status(400).json({ success: false, error: "Unit does not belong to this building." });
        return null;
      }
    }
    if (body.assignedToId) {
      if (!(await this.requests.userInCompany(body.assignedToId, companyId))) {
        res.status(400).json({ success: false, error: "Assignee must be a user in your company." });
        return null;
      }
    }
    const maintenanceId = existing.id;
    return this.requests.update(
      existing,
      {
        ...(body.title !== undefined && { title: body.title }),
        ...(body.description !== undefined && { description: body.description }),
        ...(body.status !== undefined && { status: body.status }),
        ...(body.priority !== undefined && { priority: body.priority }),
        ...(body.unitId !== undefined && { unitId: body.unitId }),
        ...(body.assignedToId !== undefined && { assignedToId: body.assignedToId }),
        ...(body.scheduledAt !== undefined && { scheduledAt: body.scheduledAt }),
        ...(body.completedAt !== undefined && { completedAt: body.completedAt }),
      },
      view,
      (updated) => ({
        action: "UPDATE",
        entityType: "MAINTENANCE_REQUEST",
        entityId: maintenanceId,
        oldData: existing,
        newData: updated,
        description: `Updated maintenance request: ${updated.title}`,
        ...who(req),
        companyId,
        metadata: { buildingId },
      }),
      req.user ?? {},
    );
  }
}

/** resolveBuildingId (utils/building-access): the path's :buildingId, or the legacy alias's :branchId. */
function buildingIdOf(req: Request): string | undefined {
  const p = req.params as { buildingId?: string; branchId?: string };
  return p.buildingId ?? p.branchId;
}

/** denyIfManagerBuildingDenied: answers the 403 and says so. */
function denied(req: GuardedRequest, res: Response, buildingId: string | null | undefined): boolean {
  if (!managerDenied(req.managerScope?.buildingIds, buildingId)) return false;
  res.status(403).json(BUILDING_ACCESS_DENIED_BODY);
  return true;
}

/** The audit row's request and actor fields, in the handlers' order. */
function who(req: GuardedRequest): Pick<MaintenanceAudit, "ipAddress" | "userAgent" | "userId" | "userName" | "userEmail" | "userRole"> {
  return {
    ipAddress: req.ip,
    userAgent: req.get("User-Agent"),
    userId: req.user?.id,
    userName: req.user?.name,
    userEmail: req.user?.email,
    userRole: req.user?.role,
  };
}

function deleteAudit(req: GuardedRequest, companyId: string, existing: MaintenanceRow, buildingId: string): MaintenanceAudit {
  return {
    action: "DELETE",
    entityType: "MAINTENANCE_REQUEST",
    entityId: existing.id,
    oldData: existing,
    description: `Deleted maintenance request: ${existing.title}`,
    ...who(req),
    companyId,
    metadata: { buildingId },
  };
}

/** The catch of every handler: logged, and the 500 that hides it. */
function fail(res: Response, error: unknown, log: string, message: string): void {
  logger.error(log, error);
  res.status(500).json({ success: false, error: message });
}
