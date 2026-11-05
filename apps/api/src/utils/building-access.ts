import { Request } from "express";
import prisma from "@/lib/prisma";

/**
 * Path param from canonical `/buildings/:buildingId` or legacy `/branches/:branchId`.
 */
export function resolveBuildingId(req: Request): string | undefined {
  const p = req.params as { buildingId?: string; branchId?: string };
  return p.buildingId ?? p.branchId;
}

export async function assertBuildingInCompany(
  buildingId: string,
  companyId: string
): Promise<boolean> {
  const b = await prisma.building.findFirst({
    where: { id: buildingId, companyId, isDeleted: false },
    select: { id: true },
  });
  return !!b;
}

export async function getBuildingCompanyId(
  buildingId: string
): Promise<string | null> {
  const b = await prisma.building.findUnique({
    where: { id: buildingId },
    select: { companyId: true, isDeleted: true },
  });
  if (!b || b.isDeleted) return null;
  return b.companyId;
}
