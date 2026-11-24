import { Response } from "express";
import type { AuthRequest } from "@/middlewares/auth";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  getCommunicationAlertsForCompany,
  getCommunicationMonitorSnapshot,
} from "@/services/communication/communication-alerts.service";
import logger from "@/utils/logger";

/** GET /api/v1/admin/communication/alerts */
export const getAdminCommunicationAlerts = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const data = await getCommunicationAlertsForCompany(companyId);
    return res.status(200).json({ success: true, data });
  } catch (e) {
    logger.error("getAdminCommunicationAlerts", e);
    return res.status(500).json({
      success: false,
      error: "Failed to load communication alerts",
    });
  }
};

/** GET /api/v1/admin/communication/monitor */
export const getAdminCommunicationMonitor = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const raw = req.query.limit;
    const limit =
      typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : 20;

    const data = await getCommunicationMonitorSnapshot(companyId, limit);
    return res.status(200).json({ success: true, data });
  } catch (e) {
    logger.error("getAdminCommunicationMonitor", e);
    return res.status(500).json({
      success: false,
      error: "Failed to load communication monitor",
    });
  }
};
