import { changeOwnership } from "@/business/core/ownership.service";
import { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";
import { UserRole } from "@prisma/client";
import logger from "@/utils/logger";
import { createAuditLog } from "@/lib/audit-log-writer";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { assertUnitInCompany } from "@/utils/unit-access";
import { denyIfManagerBuildingDenied, denyIfManagerOwnerLinkDenied } from "@/utils/manager-scope";
import { runCreateOwnershipTransaction } from "@/services/ownership-creation.service";
import { syncUnitOccupancy } from "@/services/unit-occupancy.service";
import { AppError } from "@/utils/errors";
import {
  ownershipCreateSchema,
  ownershipUpdateSchema,
} from "@/validation/admin/unit/OwnershipValidation";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

async function loadOwnershipForCompany(
  ownershipId: string,
  companyId: string
) {
  return prisma.ownership.findFirst({
    where: {
      id: ownershipId,
      companyId,
      isDeleted: false,
    },
    include: {
      unit: { select: { id: true, unitNumber: true, companyId: true, buildingId: true } },
    },
  });
}

/** GET /units/:unitId/ownerships */
export const listOwnershipsForUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitId } = req.params;
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit ID required" });
    }

    const unit = await assertUnitInCompany(unitId, companyId);
    if (!unit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;

    const rows = await prisma.ownership.findMany({
      where: { unitId, companyId, isDeleted: false },
      orderBy: { startDate: "desc" },
      include: {
        owner: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            phone: true,
          },
        },
      },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing ownerships:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list ownerships",
    });
  }
};

/** POST /units/:unitId/ownerships */
export const createOwnershipForUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitId } = req.params;
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit ID required" });
    }

    const parsed = ownershipCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;
    const unit = await assertUnitInCompany(unitId, companyId);
    if (!unit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;

    const owner = await prisma.user.findFirst({
      where: {
        id: body.ownerId,
        companyId,
        isDeleted: false,
      },
      select: { id: true, role: true },
    });

    if (!owner) {
      return res.status(400).json({
        success: false,
        error: "Owner must be an active user in your company.",
      });
    }

    if (owner.role !== UserRole.PROPERTY_OWNER) {
      return res.status(400).json({
        success: false,
        error: "Owner must have the PROPERTY_OWNER role.",
      });
    }
    if (await denyIfManagerOwnerLinkDenied(req, res, companyId, body.ownerId)) return;

    // Occupancy is derived from the active Lease; body.occupancyType is ignored.
    const created = await runCreateOwnershipTransaction({
      unitId,
      companyId,
      ownerId: body.ownerId,
      startDate: body.startDate,
      endDate: body.endDate,
      isActive: body.isActive,
    });

    await createAuditLog({
      action: "CREATE",
      entityType: "OWNERSHIP",
      entityId: created.id,
      newData: created,
      description: `Created ownership for unit ${unitId}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { unitId, ownerId: body.ownerId },
    });

    return res.status(201).json({
      success: true,
      data: created,
      message: "Ownership created successfully",
    });
  } catch (error) {
    // Phase 0 step 8 (ledger review D2): a refused Mandate (one open per Unit) is a 409, nothing was written.
    if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, error: error.message, code: (error as { code?: string }).code });
    logger.error("Error creating ownership:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create ownership",
    });
  }
};

/** PUT /ownerships/:ownershipId */
export const updateOwnership = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { ownershipId } = req.params;
    if (!ownershipId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const parsed = ownershipUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await loadOwnershipForCompany(ownershipId, companyId);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Ownership record not found",
      });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.unit.buildingId)) return;

    const body = parsed.data;
    // Reactivating an ended Ownership links its Owner to the Unit again: a manager may do it only for an Owner he
    // reaches, as when he links one through POST /units/:unitId/ownerships.
    if (!existing.isActive && body.isActive === true && (await denyIfManagerOwnerLinkDenied(req, res, companyId, existing.ownerId))) return;
    // Occupancy is derived from the active Lease; body.occupancyType is ignored.
    // Phase 0 step 6: the core Ownership service is the only writer (ADR-004).
    // Phase 0 step 8: the Mandate follows in the same transaction (ledger review D1).
    await prisma.$transaction((tx) =>
      changeOwnership(tx, ownershipId, {
        startDate: body.startDate,
        endDate: body.endDate,
        isActive: body.isActive,
      }),
    );
    await syncUnitOccupancy(existing.unitId);
    const updated = await prisma.ownership.findUniqueOrThrow({
      where: { id: ownershipId },
      include: {
        owner: {
          select: { id: true, name: true, email: true, role: true },
        },
      },
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "OWNERSHIP",
      entityId: ownershipId,
      oldData: existing,
      newData: updated,
      description: `Updated ownership ${ownershipId}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { unitId: existing.unitId },
    });

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Ownership updated successfully",
    });
  } catch (error) {
    // Phase 0 step 8 (ledger review D2): a refused Mandate (one open per Unit) is a 409, nothing was written.
    if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, error: error.message, code: (error as { code?: string }).code });
    logger.error("Error updating ownership:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update ownership",
    });
  }
};

/** DELETE /ownerships/:ownershipId */
export const deleteOwnership = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { ownershipId } = req.params;
    if (!ownershipId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const existing = await loadOwnershipForCompany(ownershipId, companyId);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Ownership record not found",
      });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.unit.buildingId)) return;

    // Phase 0 step 8: the Mandate follows in the same transaction (ledger review D1).
    await prisma.$transaction((tx) => changeOwnership(tx, ownershipId, { isDeleted: true }));

    await createAuditLog({
      action: "DELETE",
      entityType: "OWNERSHIP",
      entityId: ownershipId,
      oldData: existing,
      description: `Deleted ownership ${ownershipId}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { unitId: existing.unitId },
    });

    return res.status(200).json({
      success: true,
      message: "Ownership deleted successfully",
    });
  } catch (error) {
    // Phase 0 step 8 (ledger review D2): a refused Mandate (one open per Unit) is a 409, nothing was written.
    if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, error: error.message, code: (error as { code?: string }).code });
    logger.error("Error deleting ownership:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete ownership",
    });
  }
};
