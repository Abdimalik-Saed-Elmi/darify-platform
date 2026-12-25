import { Response } from "express";
import type { AuthRequest } from "@/middlewares/auth";
import { getPropertyOwnerScopeOrRespond } from "@/utils/property-owner-scope";
import { getPropertyOwnerFinancials } from "@/services/report/property-owner-financials.service";

/** GET /api/v1/property-owner/financials */
export const getPropertyOwnerFinancialsOverview = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const scope = await getPropertyOwnerScopeOrRespond(req, res);
    if (!scope) return;

    const data = await getPropertyOwnerFinancials({
      companyId: scope.companyId,
      ownerId: scope.userId,
      unitIds: scope.unitIds,
    });
    return res.status(200).json({ success: true, data });
  } catch (e) {
    console.error("getPropertyOwnerFinancialsOverview", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};
