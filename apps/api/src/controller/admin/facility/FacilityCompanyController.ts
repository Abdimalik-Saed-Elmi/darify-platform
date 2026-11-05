import { Request as ExpressRequest, Response } from "express";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  facilityBulkCreateSchema,
  facilityCompanyCreateSchema,
  facilityListQuerySchema,
  facilityUpdateSchema,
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

function isUniqueConstraintViolation(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    "code" in e &&
    (e as { code: string }).code === "P2002"
  );
}

/** GET /admin/facilities */
export const listCompanyFacilities = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = facilityListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { search, page = 1, limit = 50 } = parsed.data;
    const skip = (page - 1) * limit;

    const where: Prisma.FacilityWhereInput = {
      companyId,
      isDeleted: false,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              {
                description: { contains: search, mode: "insensitive" },
              },
            ],
          }
        : {}),
    };

    const facilities = await prisma.facility.findMany({
      where,
      orderBy: { name: "asc" },
      skip,
      take: limit,
    });

    return res.status(200).json({ success: true, data: facilities });
  } catch (error) {
    logger.error("Error listing company facilities:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list facilities",
    });
  }
};

/** GET /admin/facilities/:facilityId */
export const getCompanyFacilityById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { facilityId } = req.params;
    if (!facilityId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const facility = await prisma.facility.findFirst({
      where: {
        id: facilityId,
        companyId,
        isDeleted: false,
      },
    });

    if (!facility) {
      return res.status(404).json({
        success: false,
        error: "Facility not found",
      });
    }

    return res.status(200).json({ success: true, data: facility });
  } catch (error) {
    logger.error("Error fetching facility:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch facility",
    });
  }
};

/** POST /admin/facilities */
export const createCompanyFacility = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = facilityCompanyCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { name, description } = parsed.data;

    try {
      const facility = await prisma.facility.create({
        data: {
          name,
          description: description ?? null,
          companyId,
        },
      });

      await createAuditLog({
        action: "CREATE",
        entityType: "FACILITY",
        entityId: facility.id,
        newData: facility,
        description: `Created facility ${facility.name}`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId,
      });

      return res.status(201).json({
        success: true,
        data: facility,
        message: "Facility created successfully",
      });
    } catch (e: unknown) {
      if (isUniqueConstraintViolation(e)) {
        return res.status(409).json({
          success: false,
          error: "A facility with this name already exists for your company.",
        });
      }
      throw e;
    }
  } catch (error) {
    logger.error("Error creating facility:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create facility",
    });
  }
};

/** POST /admin/facilities/bulk */
export const createCompanyFacilitiesBulk = async (
  req: Request,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = facilityBulkCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { items } = parsed.data;

    try {
      const created = await prisma.$transaction(
        items.map((item) =>
          prisma.facility.create({
            data: {
              name: item.name,
              description: item.description ?? null,
              companyId,
            },
          }),
        ),
      );

      await createAuditLog({
        action: "CREATE",
        entityType: "FACILITY",
        entityId: created[0]?.id ?? "",
        newData: { count: created.length, names: created.map((f) => f.name) },
        description: `Bulk created ${created.length} facilities`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId,
      });

      return res.status(201).json({
        success: true,
        data: created,
        message: `${created.length} facilities created`,
      });
    } catch (e: unknown) {
      if (isUniqueConstraintViolation(e)) {
        return res.status(409).json({
          success: false,
          error:
            "One or more facility names already exist for your company. Remove duplicates and try again.",
        });
      }
      throw e;
    }
  } catch (error) {
    logger.error("Error bulk creating facilities:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create facilities",
    });
  }
};

/** PUT /admin/facilities/:facilityId */
export const updateCompanyFacility = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { facilityId } = req.params;
    if (!facilityId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const parsed = facilityUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.facility.findFirst({
      where: {
        id: facilityId,
        companyId,
        isDeleted: false,
      },
    });

    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Facility not found",
      });
    }

    const body = parsed.data;

    try {
      const updated = await prisma.facility.update({
        where: { id: facilityId },
        data: {
          ...(body.name !== undefined && { name: body.name }),
          ...(body.description !== undefined && { description: body.description }),
          ...(body.isActive !== undefined && { isActive: body.isActive }),
        },
      });

      await createAuditLog({
        action: "UPDATE",
        entityType: "FACILITY",
        entityId: facilityId,
        oldData: existing,
        newData: updated,
        description: `Updated facility ${updated.name}`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId,
      });

      return res.status(200).json({
        success: true,
        data: updated,
        message: "Facility updated successfully",
      });
    } catch (e: unknown) {
      if (isUniqueConstraintViolation(e)) {
        return res.status(409).json({
          success: false,
          error: "A facility with this name already exists for your company.",
        });
      }
      throw e;
    }
  } catch (error) {
    logger.error("Error updating facility:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update facility",
    });
  }
};

/** DELETE /admin/facilities/:facilityId */
export const deleteCompanyFacility = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { facilityId } = req.params;
    if (!facilityId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const existing = await prisma.facility.findFirst({
      where: {
        id: facilityId,
        companyId,
        isDeleted: false,
      },
    });

    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Facility not found",
      });
    }

    await prisma.facility.update({
      where: { id: facilityId },
      data: { isDeleted: true },
    });

    await createAuditLog({
      action: "DELETE",
      entityType: "FACILITY",
      entityId: facilityId,
      oldData: existing,
      description: `Deleted facility ${existing.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
    });

    return res.status(200).json({
      success: true,
      message: "Facility deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting facility:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete facility",
    });
  }
};
