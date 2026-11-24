import prisma from "@/lib/prisma";

/**
 * Unit in company (not deleted). Includes building for owner bootstrap flows.
 * Phase 0 step 9 (ADR-005): no longer returns the Occupancy cache (`status`), which is pm's; no
 * caller read it.
 */
export async function assertUnitInCompany(
  unitId: string,
  companyId: string
): Promise<{ id: string; buildingId: string } | null> {
  const u = await prisma.unit.findFirst({
    where: { id: unitId, companyId, isDeleted: false },
    select: { id: true, buildingId: true },
  });
  return u as { id: string; buildingId: string } | null;
}
