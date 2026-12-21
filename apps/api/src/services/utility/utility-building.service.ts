import prisma from "@/lib/prisma";

/** Empty array means all buildings under the parent company. */
export function buildingIdFilter(
  assignedBuildingIds: string[],
): { in: string[] } | undefined {
  if (!assignedBuildingIds.length) return undefined;
  return { in: assignedBuildingIds };
}

/**
 * Union of assigned buildings across utility companies.
 * Empty result means unrestricted (any company has no building filter).
 */
export async function resolveAllAssignedBuildingIds(
  utilityCompanyIds: string[],
): Promise<string[]> {
  if (!utilityCompanyIds.length) return [];

  const companies = await prisma.utilityCompany.findMany({
    where: {
      id: { in: utilityCompanyIds },
      isDeleted: false,
      isActive: true,
    },
    select: { assignedBuildingIds: true },
  });

  const anyUnrestricted = companies.some(
    (c) => (c.assignedBuildingIds?.length ?? 0) === 0,
  );
  if (anyUnrestricted) return [];

  return [
    ...new Set(companies.flatMap((c) => c.assignedBuildingIds ?? [])),
  ];
}

export async function assertBuildingAssigned(
  parentCompanyId: string,
  buildingId: string,
  assignedBuildingIds: string[],
): Promise<boolean> {
  if (assignedBuildingIds.length && !assignedBuildingIds.includes(buildingId)) {
    return false;
  }
  const building = await prisma.building.findFirst({
    where: {
      id: buildingId,
      companyId: parentCompanyId,
      isDeleted: false,
      isActive: true,
    },
    select: { id: true },
  });
  return !!building;
}

export async function assertUnitBuildingAssigned(
  parentCompanyId: string,
  unitId: string,
  assignedBuildingIds: string[],
): Promise<boolean> {
  const unit = await prisma.unit.findFirst({
    where: {
      id: unitId,
      companyId: parentCompanyId,
      isDeleted: false,
    },
    select: { buildingId: true },
  });
  if (!unit) return false;
  // A Unit with no Building (ADR-028) is in no assigned Building: only a utility admin with no
  // Building restriction (company-wide) reaches it.
  if (!unit.buildingId) return assignedBuildingIds.length === 0;
  return assertBuildingAssigned(
    parentCompanyId,
    unit.buildingId,
    assignedBuildingIds,
  );
}

/**
 * Whether any of the given providers of the Company serves the Unit's Building. A provider with no Building listed
 * serves every Building of its Company. No provider at all, or none active and not removed, serves nothing - unlike
 * `resolveAllAssignedBuildingIds`, whose empty answer means "every Building".
 */
export async function unitServedByProviders(
  parentCompanyId: string,
  unitId: string,
  utilityCompanyIds: string[],
): Promise<boolean> {
  if (!utilityCompanyIds.length) return false;
  const providers = await prisma.utilityCompany.findMany({
    where: {
      id: { in: utilityCompanyIds },
      parentCompanyId,
      isDeleted: false,
      isActive: true,
    },
    select: { assignedBuildingIds: true },
  });
  if (!providers.length) return false;
  const everyBuilding = providers.some((p) => (p.assignedBuildingIds?.length ?? 0) === 0);
  return assertUnitBuildingAssigned(
    parentCompanyId,
    unitId,
    everyBuilding ? [] : [...new Set(providers.flatMap((p) => p.assignedBuildingIds ?? []))],
  );
}

export async function validateAssignedBuildingIds(
  parentCompanyId: string,
  buildingIds: string[],
): Promise<string[]> {
  if (!buildingIds.length) return [];
  const rows = await prisma.building.findMany({
    where: {
      id: { in: buildingIds },
      companyId: parentCompanyId,
      isDeleted: false,
      isActive: true,
    },
    select: { id: true },
  });
  const valid = new Set(rows.map((r) => r.id));
  return buildingIds.filter((id) => valid.has(id));
}
