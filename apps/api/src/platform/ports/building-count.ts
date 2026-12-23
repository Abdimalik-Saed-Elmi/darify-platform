import prisma from "@/lib/prisma";

/**
 * HOW MANY BUILDINGS A COMPANY HAS - ASKED BY PLATFORM, ON BILLING'S BEHALF.
 *
 * Billing needs it to work out what a company pays: the buildings over its allowance are the only
 * thing counted for money (the owner, PLATFORM.md section 2). The areas decide where it may be read:
 *
 *   core     -> kernel only          so core cannot be the one to answer billing
 *   platform -> kernel + core        so platform may read a Building
 *   billing  -> kernel + platform    so billing may ask platform
 *
 * Which makes this the one honest home for the question, and no port registration is needed at all:
 * the first design put a `prisma.building.count` in billing, the architecture check refused it, and
 * the second put a registry in core, which it refused as well. The rules were right both times.
 */
export async function countBuildingsFor(companyId: string): Promise<number> {
  return prisma.building.count({ where: { companyId, isDeleted: false } });
}

/** Every company's building count and newest building, in one read, for the platform dashboard. */
export async function buildingCountsByCompany(): Promise<Map<string, { count: number; newest: Date | null }>> {
  const rows = await prisma.building.findMany({ where: { isDeleted: false }, select: { companyId: true, createdAt: true } });
  const out = new Map<string, { count: number; newest: Date | null }>();
  for (const b of rows) {
    const row = out.get(b.companyId) ?? { count: 0, newest: null };
    row.count += 1;
    if (!row.newest || b.createdAt > row.newest) row.newest = b.createdAt;
    out.set(b.companyId, row);
  }
  return out;
}
