import { companyTimeZone } from "@/areas/platform/company-time-zone";
import prisma from "@/lib/prisma";
import { Response } from "express";
import type { AuthRequest } from "@/middlewares/auth";
import { getManagerScopeOrRespond } from "@/utils/manager-scope";
import { getManagerFinancials } from "@/services/report/manager-financials.service";
import {
  dashboardFinancialsQuerySchema,
  resolveReportDateRange,
  resolveRentCollectionDateRange,
} from "@/validation/admin/report/ReportValidation";

/** GET /api/v1/manager/financials */
export const getManagerFinancialsOverview = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const scope = await getManagerScopeOrRespond(req, res);
    if (!scope) return;

    const parsed = dashboardFinancialsQuerySchema.safeParse(req.query);

    let period: ReturnType<typeof resolveReportDateRange> | undefined;
    if (parsed.success) {
      if (parsed.data.periodMode) {
        const resolved = resolveRentCollectionDateRange(parsed.data, await companyTimeZone(prisma, scope.companyId));
        period = resolved.allTime ? undefined : resolved.range;
      } else {
        const hasPeriod = Boolean(
          parsed.data.from ||
            parsed.data.to ||
            parsed.data.startDate ||
            parsed.data.endDate ||
            parsed.data.dateFrom ||
            parsed.data.dateTo,
        );
        period = hasPeriod ? resolveReportDateRange(parsed.data, 0, await companyTimeZone(prisma, scope.companyId)) : undefined;
      }
    }

    const data = await getManagerFinancials({
      companyId: scope.companyId,
      buildingIds: scope.buildingIds,
      period,
    });
    return res.status(200).json({ success: true, data });
  } catch (e) {
    console.error("getManagerFinancialsOverview", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};
