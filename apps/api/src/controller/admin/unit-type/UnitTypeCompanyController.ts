import { Request as ExpressRequest, Response } from "express";
import type { Prisma, UnitType } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  unitTypeBulkCreateSchema,
  unitTypeCreateSchema,
  unitTypeListQuerySchema,
  unitTypeUpdateSchema,
} from "@/validation/admin/unit-type/UnitTypeValidation";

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

/** GET /admin/unit-types */
export const listCompanyUnitTypes = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = unitTypeListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { search, isActive, page = 1, limit = 50 } = parsed.data;
    const skip = (page - 1) * limit;

    const where: Prisma.UnitTypeWhereInput = {
      companyId,
      isDeleted: false,
      ...(isActive !== undefined ? { isActive } : {}),
      ...(search
        ? { name: { contains: search, mode: "insensitive" } }
        : {}),
    };

    const unitTypes = await prisma.unitType.findMany({
      where,
      orderBy: { name: "asc" },
      skip,
      take: limit,
    });

    return res.status(200).json({ success: true, data: unitTypes });
  } catch (error) {
    logger.error("Error listing unit types:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list unit types",
    });
  }
};

/** GET /admin/unit-types/:unitTypeId */
export const getCompanyUnitTypeById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitTypeId } = req.params;
    if (!unitTypeId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const unitType = await prisma.unitType.findFirst({
      where: {
        id: unitTypeId,
        companyId,
        isDeleted: false,
      },
    });

    if (!unitType) {
      return res.status(404).json({
        success: false,
        error: "Unit type not found",
      });
    }

    return res.status(200).json({ success: true, data: unitType });
  } catch (error) {
    logger.error("Error fetching unit type:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch unit type",
    });
  }
};

/** POST /admin/unit-types */
export const createCompanyUnitType = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = unitTypeCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;

    try {
      const unitType = await prisma.unitType.create({
        data: {
          name: body.name,
          rooms: body.rooms ?? null,
          bathrooms: body.bathrooms ?? null,
          laundryRooms: body.laundryRooms ?? null,
          kitchens: body.kitchens ?? null,
          unitSizeSm: body.unitSizeSm ?? null,
          serviceChargeRate: body.serviceChargeRate ?? null,
          isActive: body.isActive ?? true,
          companyId,
        },
      });

      await createAuditLog({
        action: "CREATE",
        entityType: "UNIT_TYPE",
        entityId: unitType.id,
        newData: unitType,
        description: `Created unit type ${unitType.name}`,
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
        data: unitType,
        message: "Unit type created successfully",
      });
    } catch (e: unknown) {
      if (isUniqueConstraintViolation(e)) {
        return res.status(409).json({
          success: false,
          error: "A unit type with this name already exists for your company.",
        });
      }
      throw e;
    }
  } catch (error) {
    logger.error("Error creating unit type:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create unit type",
    });
  }
};

/** POST /admin/unit-types/bulk */
export const createCompanyUnitTypesBulk = async (
  req: Request,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = unitTypeBulkCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { items } = parsed.data;
    const created: UnitType[] = [];
    const errors: { index: number; name: string; error: string }[] = [];
    const seenInBatch = new Map<string, number>();

    const existing = await prisma.unitType.findMany({
      where: { companyId },
      select: { name: true },
    });
    const existingNames = new Set(
      existing.map((row) => row.name.trim().toLowerCase()),
    );

    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      const nameKey = item.name.trim().toLowerCase();

      const firstIndex = seenInBatch.get(nameKey);
      if (firstIndex !== undefined) {
        errors.push({
          index,
          name: item.name,
          error: `Duplicate name in this batch (same as row ${firstIndex + 1})`,
        });
        continue;
      }
      seenInBatch.set(nameKey, index);

      if (existingNames.has(nameKey)) {
        errors.push({
          index,
          name: item.name,
          error: "A unit type with this name already exists for your company.",
        });
        continue;
      }

      try {
        const unitType = await prisma.unitType.create({
          data: {
            name: item.name,
            rooms: item.rooms ?? null,
            bathrooms: item.bathrooms ?? null,
            laundryRooms: item.laundryRooms ?? null,
            kitchens: item.kitchens ?? null,
            unitSizeSm: item.unitSizeSm ?? null,
            serviceChargeRate: item.serviceChargeRate ?? null,
            isActive: item.isActive ?? true,
            companyId,
          },
        });

        created.push(unitType);
        existingNames.add(nameKey);

        await createAuditLog({
          action: "CREATE",
          entityType: "UNIT_TYPE",
          entityId: unitType.id,
          newData: unitType,
          description: `Created unit type ${unitType.name}`,
          ipAddress: req.ip,
          userAgent: req.get("User-Agent"),
          userId: req.user?.id,
          userName: req.user?.name,
          userEmail: req.user?.email,
          userRole: req.user?.role,
          companyId,
        });
      } catch (e: unknown) {
        if (isUniqueConstraintViolation(e)) {
          existingNames.add(nameKey);
          errors.push({
            index,
            name: item.name,
            error: "A unit type with this name already exists for your company.",
          });
          continue;
        }
        logger.error("Error creating unit type in bulk:", e);
        errors.push({
          index,
          name: item.name,
          error: "Failed to create this unit type",
        });
      }
    }

    const payload = {
      created,
      errors,
    };

    if (created.length === 0) {
      return res.status(409).json({
        success: false,
        data: payload,
        error:
          errors[0]?.error ||
          "Could not create unit types. Check names and try again.",
      });
    }

    const status = errors.length > 0 ? 207 : 201;
    return res.status(status).json({
      success: true,
      data: payload,
      message:
        errors.length > 0
          ? `Created ${created.length} unit type${created.length === 1 ? "" : "s"}; ${errors.length} failed`
          : `${created.length} unit type${created.length === 1 ? "" : "s"} created successfully`,
    });
  } catch (error) {
    logger.error("Error bulk creating unit types:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create unit types",
    });
  }
};

/** PUT /admin/unit-types/:unitTypeId */
export const updateCompanyUnitType = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitTypeId } = req.params;
    if (!unitTypeId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const parsed = unitTypeUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.unitType.findFirst({
      where: {
        id: unitTypeId,
        companyId,
        isDeleted: false,
      },
    });

    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Unit type not found",
      });
    }

    const body = parsed.data;

    try {
      const updated = await prisma.unitType.update({
        where: { id: unitTypeId },
        data: {
          ...(body.name !== undefined && { name: body.name }),
          ...(body.rooms !== undefined && { rooms: body.rooms }),
          ...(body.bathrooms !== undefined && { bathrooms: body.bathrooms }),
          ...(body.laundryRooms !== undefined && {
            laundryRooms: body.laundryRooms,
          }),
          ...(body.kitchens !== undefined && { kitchens: body.kitchens }),
          ...(body.unitSizeSm !== undefined && { unitSizeSm: body.unitSizeSm }),
          ...(body.serviceChargeRate !== undefined && {
            serviceChargeRate: body.serviceChargeRate,
          }),
          ...(body.isActive !== undefined && { isActive: body.isActive }),
        },
      });

      await createAuditLog({
        action: "UPDATE",
        entityType: "UNIT_TYPE",
        entityId: unitTypeId,
        oldData: existing,
        newData: updated,
        description: `Updated unit type ${updated.name}`,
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
        message: "Unit type updated successfully",
      });
    } catch (e: unknown) {
      if (isUniqueConstraintViolation(e)) {
        return res.status(409).json({
          success: false,
          error: "A unit type with this name already exists for your company.",
        });
      }
      throw e;
    }
  } catch (error) {
    logger.error("Error updating unit type:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update unit type",
    });
  }
};

/** DELETE /admin/unit-types/:unitTypeId */
export const deleteCompanyUnitType = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitTypeId } = req.params;
    if (!unitTypeId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const existing = await prisma.unitType.findFirst({
      where: {
        id: unitTypeId,
        companyId,
        isDeleted: false,
      },
    });

    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Unit type not found",
      });
    }

    await prisma.unitType.update({
      where: { id: unitTypeId },
      data: { isDeleted: true, isActive: false },
    });

    await createAuditLog({
      action: "DELETE",
      entityType: "UNIT_TYPE",
      entityId: unitTypeId,
      oldData: existing,
      description: `Deleted unit type ${existing.name}`,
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
      message: "Unit type deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting unit type:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete unit type",
    });
  }
};
