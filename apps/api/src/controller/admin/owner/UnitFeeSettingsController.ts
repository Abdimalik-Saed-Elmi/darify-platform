import { Request as ExpressRequest, Response } from "express";
import { OccupancyType } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { assertUnitInCompany } from "@/utils/unit-access";
import { denyIfManagerBuildingDenied } from "@/utils/manager-scope";
import { getActiveOwnershipForUnit } from "@/services/ownership-creation.service";
import { resolveOccupancyTypeForUnit } from "@/services/ownership-occupancy.service";
import { unitFeeSettingsUpsertSchema } from "@/validation/admin/owner/OwnerFinanceValidation";
import { ensureOpenMandate, feeSettingsForUnit } from "@/areas/pm/mandate/mandate.service";
import { feeSettingsResponseShim } from "@/areas/pm/mandate/fee-settings-response-shim";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

/** GET /units/:unitId/fee-settings */
export const getUnitFeeSettings = async (req: Request, res: Response) => {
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

    // Phase 0 step 8: the live terms of the Unit's open Mandate (ADR-025); response frozen (ADR-018).
    const settings = await feeSettingsForUnit(prisma, unitId, companyId);

    return res.status(200).json({
      success: true,
      data: settings ? feeSettingsResponseShim(settings) : {
        unitId,
        serviceFeeType: "PERCENTAGE",
        serviceFeeValue: 0,
        additionalFees: [],
      },
    });
  } catch (error) {
    logger.error("Error fetching unit fee settings:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch fee settings",
    });
  }
};

/** PUT /units/:unitId/fee-settings */
export const upsertUnitFeeSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitId } = req.params;
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit ID required" });
    }

    const parsed = unitFeeSettingsUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const unit = await assertUnitInCompany(unitId, companyId);
    if (!unit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;

    const ownership = await getActiveOwnershipForUnit(unitId, companyId);
    // Occupancy is derived from the Unit's active Lease, not the Ownership row.
    if (
      ownership &&
      (await resolveOccupancyTypeForUnit(unitId, companyId)) ===
        OccupancyType.OWNER_OCCUPIED
    ) {
      return res.status(400).json({
        success: false,
        error: "Fee settings apply to Rental units only (not owner-occupied)",
      });
    }

    const body = parsed.data;
    // Phase 0 step 8: the terms belong to the Unit's open Mandate (opened here if the Unit has none yet).
    const mandate = await ensureOpenMandate(prisma, unitId, companyId);
    const existing = await prisma.unitFeeSettings.findFirst({
      where: { unitId, companyId, mandateId: mandate.id, isDeleted: false },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });

    const settings = existing
      ? await prisma.unitFeeSettings.update({
          where: { id: existing.id },
          data: {
            serviceFeeType: body.serviceFeeType,
            serviceFeeValue: body.serviceFeeValue,
            additionalFees: body.additionalFees,
          },
        })
      : await prisma.unitFeeSettings.create({
          data: {
            companyId,
            unitId,
            mandateId: mandate.id,
            serviceFeeType: body.serviceFeeType,
            serviceFeeValue: body.serviceFeeValue,
            additionalFees: body.additionalFees,
          },
        });

    await createAuditLog({
      action: existing ? "UPDATE" : "CREATE",
      entityType: "UNIT_FEE_SETTINGS",
      entityId: settings.id,
      oldData: existing,
      newData: settings,
      description: `Updated fee settings for unit ${unitId}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { unitId, module: "owner-fees" },
    });

    return res.status(200).json({
      success: true,
      data: feeSettingsResponseShim(settings),
      message: "Fee settings saved",
    });
  } catch (error) {
    logger.error("Error saving unit fee settings:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to save fee settings",
    });
  }
};
