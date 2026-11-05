import { LeaseStatus, OccupancyType } from "@prisma/client";
import prisma from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import {
  deriveOccupancy,
  occupancyUnitWhere,
  ownershipOccupancyCache,
  toOccupancy,
} from "@/utils/occupancy";
import { syncUnitsOccupancy } from "@/services/unit-occupancy.service";

/**
 * Ownership.occupancyType is a derived cache of the Unit's Occupancy (see
 * utils/occupancy.ts). It is always the Occupancy of the Unit's active Lease,
 * never a separately chosen value.
 *
 * `unitStatus` and `requested` are accepted for older callers but ignored.
 */
export function inferOccupancyType(input: {
  activeLeaseOccupantType?: string | null;
  unitStatus?: string;
  requested?: OccupancyType | string | null;
}): OccupancyType {
  const occupant = input.activeLeaseOccupantType ?? null;
  return ownershipOccupancyCache(
    deriveOccupancy(occupant ? { occupantType: occupant } : null),
  ) as OccupancyType;
}

/** Occupancy (as Ownership.occupancyType) derived from the Unit's active Lease. */
export async function resolveOccupancyTypeForUnit(
  unitId: string,
  companyId: string,
  _requested?: OccupancyType | null,
  tx?: Prisma.TransactionClient,
): Promise<OccupancyType> {
  const db = tx ?? prisma;
  const lease = await db.lease.findFirst({
    where: { unitId, companyId, isDeleted: false, status: LeaseStatus.ACTIVE },
    orderBy: { startDate: "desc" },
    select: { occupantType: true },
  });
  return inferOccupancyType({ activeLeaseOccupantType: lease?.occupantType });
}

/**
 * Ownership `where` fragment filtering by the owned Unit's derived Occupancy.
 * Accepts OccupancyType values (RENTAL/OWNER_OCCUPIED/VACANT) or domain words.
 */
export function ownershipOccupancyWhere(
  value: string | null | undefined,
): Prisma.OwnershipWhereInput {
  const filter = toOccupancy(value);
  if (!filter) return {};
  return { unit: occupancyUnitWhere(filter) as Prisma.UnitWhereInput };
}

/** Refresh the Occupancy caches of owned Units (via syncUnitOccupancy). */
export async function reconcileOwnershipOccupancy(params: {
  companyId: string;
  unitIds?: string[];
  ownerId?: string;
}): Promise<number> {
  if (params.unitIds && params.unitIds.length === 0 && !params.ownerId) {
    return 0;
  }

  const rows = await prisma.ownership.findMany({
    where: {
      companyId: params.companyId,
      isDeleted: false,
      isActive: true,
      ...(params.ownerId ? { ownerId: params.ownerId } : {}),
      ...(params.unitIds?.length ? { unitId: { in: params.unitIds } } : {}),
    },
    select: { unitId: true },
  });

  const unitIds = rows.map((r) => r.unitId);
  await syncUnitsOccupancy(unitIds);
  return unitIds.length;
}
