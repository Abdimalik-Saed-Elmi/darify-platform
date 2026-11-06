import type { UnitStatus } from "@prisma/client";
import prisma from "@/lib/prisma";

/** Unit in company (not deleted). Includes building for owner bootstrap flows. */
export async function assertUnitInCompany(
  unitId: string,
  companyId: string
): Promise<{ id: string; buildingId: string; status: UnitStatus } | null> {
  const u = await prisma.unit.findFirst({
    where: { id: unitId, companyId, isDeleted: false },
    select: { id: true, buildingId: true, status: true },
  });
  return u as { id: string; buildingId: string; status: UnitStatus } | null;
}
