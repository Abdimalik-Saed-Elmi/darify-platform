import { Response } from "express";
import prisma from "@/lib/prisma";
import type { AuthRequest } from "@/middlewares/auth";
import { getCompanyIdOrRespond } from "@/utils/company-context";

export type PropertyOwnerScope = {
  companyId: string;
  userId: string;
  /** Distinct unit IDs from active Ownership rows for this owner + company. */
  unitIds: string[];
};

/**
 * Resolves owned units via Ownership. Owners may have zero units (new account);
 * callers return empty lists / friendly messages — never other tenants' data.
 */
export async function getPropertyOwnerScopeOrRespond(
  req: AuthRequest,
  res: Response,
): Promise<PropertyOwnerScope | null> {
  const companyId = getCompanyIdOrRespond(req, res);
  if (!companyId) return null;

  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({
      success: false,
      error: "Unauthorized",
      code: "UNAUTHORIZED",
    });
    return null;
  }

  const ownershipRows = await prisma.ownership.findMany({
    where: {
      ownerId: userId,
      companyId,
      isDeleted: false,
      isActive: true,
    },
    select: { unitId: true },
  });

  const unitIds = [...new Set(ownershipRows.map((o) => o.unitId))];

  return { companyId, userId, unitIds };
}
