import { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";
import type { MaintenanceRequest, Prisma } from "@prisma/client";
import logger from "@/utils/logger";
import {
  sendMaintenanceCreatedMessages,
  sendMaintenanceUpdatedMessages,
} from "@/services/messaging/maintenance-messages";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { assertBuildingInCompany } from "@/utils/building-access";
import {
  applyManagerBuildingId,
  denyIfManagerBuildingDenied,
} from "@/utils/manager-scope";
import {
  maintenanceCompanyCreateSchema,
  maintenanceCompanyListQuerySchema,
  maintenanceUpdateSchema,
} from "@/validation/admin/building/BuildingValidation";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

async function assertUserInCompany(
  userId: string,
  companyId: string
): Promise<boolean> {
  const u = await prisma.user.findFirst({
    where: { id: userId, companyId, isDeleted: false },
    select: { id: true },
  });
  return !!u;
}

const maintenanceIncludes = {
  include: {
    building: { select: { id: true, name: true } },
    reportedBy: {
      select: { id: true, name: true, email: true },
    },
    assignedTo: {
      select: { id: true, name: true, email: true },
    },
    unit: {
      select: { id: true, unitNumber: true, floorNumber: true },
    },
  },
} satisfies Pick<Prisma.MaintenanceRequestFindManyArgs, "include">;

/** GET /admin/maintenance-requests */
export const listCompanyMaintenanceRequests = async (
  req: Request,
  res: Response
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = maintenanceCompanyListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const {
      search,
      buildingId,
      status,
      priority,
      unitId,
      page = 1,
      limit = 50,
    } = parsed.data;
    const skip = (page - 1) * limit;

    if (buildingId) {
      const ok = await assertBuildingInCompany(buildingId, companyId);
      if (!ok) {
        return res.status(404).json({
          success: false,
          error: "Building not found",
        });
      }
    }

    const where: Prisma.MaintenanceRequestWhereInput = {
      companyId,
      isDeleted: false,
      ...(status ? { status } : {}),
      ...(priority ? { priority } : {}),
      ...(unitId ? { unitId } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" } },
              {
                description: { contains: search, mode: "insensitive" },
              },
            ],
          }
        : {}),
    };
    if (!applyManagerBuildingId(req, res, where, buildingId)) return;

    const requests = await prisma.maintenanceRequest.findMany({
      where,
      ...maintenanceIncludes,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    });

    return res.status(200).json({ success: true, data: requests });
  } catch (error) {
    logger.error("Error listing maintenance requests:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list maintenance requests",
    });
  }
};

/** GET /admin/maintenance-requests/:maintenanceId */
export const getCompanyMaintenanceById = async (
  req: Request,
  res: Response
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { maintenanceId } = req.params;
    if (!maintenanceId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const row = await prisma.maintenanceRequest.findFirst({
      where: {
        id: maintenanceId,
        companyId,
        isDeleted: false,
      },
      ...maintenanceIncludes,
    });

    if (!row) {
      return res.status(404).json({
        success: false,
        error: "Maintenance request not found",
      });
    }
    if (denyIfManagerBuildingDenied(req, res, row.buildingId)) return;

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching maintenance request:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch maintenance request",
    });
  }
};

/** POST /admin/maintenance-requests */
export const createCompanyMaintenanceRequest = async (
  req: Request,
  res: Response
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const reporterId = req.user?.id;
    if (!reporterId) {
      return res.status(401).json({ success: false, error: "Unauthorized" });
    }

    const parsed = maintenanceCompanyCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { buildingId, ...rest } = parsed.data;

    const building = await prisma.building.findFirst({
      where: { id: buildingId, companyId, isDeleted: false },
      select: { id: true },
    });

    if (!building) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
      });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    if (rest.unitId) {
      const unit = await prisma.unit.findFirst({
        where: {
          id: rest.unitId,
          buildingId,
          companyId,
          isDeleted: false,
        },
        select: { id: true },
      });
      if (!unit) {
        return res.status(400).json({
          success: false,
          error: "Unit does not belong to this building.",
        });
      }
    }

    const reqRow = await prisma.maintenanceRequest.create({
      data: {
        title: rest.title,
        description: rest.description ?? null,
        priority: rest.priority ?? undefined,
        unitId: rest.unitId ?? undefined,
        scheduledAt: rest.scheduledAt ?? undefined,
        companyId,
        buildingId,
        reportedById: reporterId,
      },
      ...maintenanceIncludes,
    });

    await createAuditLog({
      action: "CREATE",
      entityType: "MAINTENANCE_REQUEST",
      entityId: reqRow.id,
      newData: reqRow,
      description: `Created maintenance request: ${reqRow.title}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { buildingId },
    });

    void sendMaintenanceCreatedMessages(reqRow as MaintenanceRequest, req.user?.id);

    return res.status(201).json({
      success: true,
      data: reqRow,
      message: "Maintenance request created successfully",
    });
  } catch (error) {
    logger.error("Error creating maintenance request:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create maintenance request",
    });
  }
};

/** PUT /admin/maintenance-requests/:maintenanceId */
export const updateCompanyMaintenanceRequest = async (
  req: Request,
  res: Response
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { maintenanceId } = req.params;
    if (!maintenanceId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const parsed = maintenanceUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.maintenanceRequest.findFirst({
      where: {
        id: maintenanceId,
        companyId,
        isDeleted: false,
      },
    });

    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Maintenance request not found",
      });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.buildingId)) return;

    const body = parsed.data;
    const buildingId = existing.buildingId;

    if (body.unitId !== undefined && body.unitId !== null) {
      const unit = await prisma.unit.findFirst({
        where: {
          id: body.unitId,
          buildingId,
          companyId,
          isDeleted: false,
        },
        select: { id: true },
      });
      if (!unit) {
        return res.status(400).json({
          success: false,
          error: "Unit does not belong to this building.",
        });
      }
    }

    if (body.assignedToId) {
      const inCompany = await assertUserInCompany(body.assignedToId, companyId);
      if (!inCompany) {
        return res.status(400).json({
          success: false,
          error: "Assignee must be a user in your company.",
        });
      }
    }

    const updated = await prisma.maintenanceRequest.update({
      where: { id: maintenanceId },
      data: {
        ...(body.title !== undefined && { title: body.title }),
        ...(body.description !== undefined && { description: body.description }),
        ...(body.status !== undefined && { status: body.status }),
        ...(body.priority !== undefined && { priority: body.priority }),
        ...(body.unitId !== undefined && { unitId: body.unitId }),
        ...(body.assignedToId !== undefined && {
          assignedToId: body.assignedToId,
        }),
        ...(body.scheduledAt !== undefined && { scheduledAt: body.scheduledAt }),
        ...(body.completedAt !== undefined && { completedAt: body.completedAt }),
      },
      ...maintenanceIncludes,
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "MAINTENANCE_REQUEST",
      entityId: maintenanceId,
      oldData: existing,
      newData: updated,
      description: `Updated maintenance request: ${updated.title}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { buildingId },
    });

    void sendMaintenanceUpdatedMessages(
      existing as MaintenanceRequest,
      updated as MaintenanceRequest,
      req.user?.id,
    );

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Maintenance request updated successfully",
    });
  } catch (error) {
    logger.error("Error updating maintenance request:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update maintenance request",
    });
  }
};

/** DELETE /admin/maintenance-requests/:maintenanceId */
export const deleteCompanyMaintenanceRequest = async (
  req: Request,
  res: Response
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { maintenanceId } = req.params;
    if (!maintenanceId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const existing = await prisma.maintenanceRequest.findFirst({
      where: {
        id: maintenanceId,
        companyId,
        isDeleted: false,
      },
    });

    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Maintenance request not found",
      });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.buildingId)) return;

    await prisma.maintenanceRequest.update({
      where: { id: maintenanceId },
      data: { isDeleted: true },
    });

    await createAuditLog({
      action: "DELETE",
      entityType: "MAINTENANCE_REQUEST",
      entityId: maintenanceId,
      oldData: existing,
      description: `Deleted maintenance request: ${existing.title}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { buildingId: existing.buildingId },
    });

    return res.status(200).json({
      success: true,
      message: "Maintenance request deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting maintenance request:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete maintenance request",
    });
  }
};
