import { DEFAULT_COMPANY_TIMEZONE } from "@/utils/business-timezone";
import { Response } from "express";
import type { AuthRequest } from "@/middlewares/auth";
import {
  globalReportRangeQuerySchema,
  resolveReportDateRange,
} from "@/validation/admin/report/ReportValidation";
import {
  getCompaniesFinancials,
  getPlatformSummary,
} from "@/services/report/platform-report.service";

/** GET /api/v1/global/reports/platform-summary */
export const globalReportPlatformSummary = async (
  _req: AuthRequest,
  res: Response,
) => {
  try {
    const data = await getPlatformSummary();
    return res.status(200).json({ success: true, data });
  } catch (e) {
    console.error("globalReportPlatformSummary", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/global/reports/companies-financials */
export const globalReportCompaniesFinancials = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const parsed = globalReportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }
    // Brief 15 A: a platform-wide report spans every Company, so no one Company's zone applies; its
    // preset periods ("today", "this month") are cut in the registration default zone.
    const range = resolveReportDateRange(parsed.data, 11, DEFAULT_COMPANY_TIMEZONE);
    const data = await getCompaniesFinancials(range);
    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    console.error("globalReportCompaniesFinancials", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};
