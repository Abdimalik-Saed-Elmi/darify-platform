import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { getOrCreateCompanySettings } from "@/utils/company-settings";

/**
 * Alert settings. `maintenanceAlertsEnabled` controls maintenance alert
 * Messages to staff (sent on the channels enabled in Automation settings).
 * There are no in-app notifications.
 */

const getCompanyIdOrRespond = (req: Request, res: Response): string | null => {
  const companyId = (req as any).user?.companyId;
  if (!companyId) {
    res.status(400).json({ success: false, error: "Company ID required" });
    return null;
  }
  return companyId;
};

/**
 * GET /api/v1/admin/settings/notifications
 */
export const getSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const settings = await getOrCreateCompanySettings(companyId);

    return res.status(200).json({
      success: true,
      data: {
        id: settings.id,
        maintenanceAlertsEnabled: settings.maintenanceAlertsEnabled,
      },
    });
  } catch (error) {
    console.error("Error fetching alert settings:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch alert settings",
    });
  }
};

/**
 * PUT /api/v1/admin/settings/notifications
 */
export const updateSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { maintenanceAlertsEnabled } = req.body;

    if (
      maintenanceAlertsEnabled !== undefined &&
      typeof maintenanceAlertsEnabled !== "boolean"
    ) {
      return res.status(400).json({
        success: false,
        error: "maintenanceAlertsEnabled must be a boolean",
      });
    }

    await getOrCreateCompanySettings(companyId);

    const settings = await prisma.companySettings.update({
      where: { companyId },
      data:
        maintenanceAlertsEnabled !== undefined ? { maintenanceAlertsEnabled } : {},
    });

    return res.status(200).json({
      success: true,
      data: {
        id: settings.id,
        maintenanceAlertsEnabled: settings.maintenanceAlertsEnabled,
      },
    });
  } catch (error) {
    console.error("Error updating alert settings:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update alert settings",
    });
  }
};
