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
 *
 * ONE OCCUPANCY PATH (the owner, 23 November 2026, 17:00 section 1): the answer is RENTAL when the
 * Unit has an active Lease and VACANT when it has none; OWNER_OCCUPIED is never returned.
 * IT TAKES THE LEASE, NOT A COLUMN, and that changed on 23 November 2026 after an independent
 * review. It used to read `activeLeaseOccupantType` and infer "there is an active Lease" from that
 * string being non-empty - while the schema tells the next reader that `Lease.occupantType` is
 * RETIRED and inert, and that dropping it "is a separate change". **Drop it, or write one row
 * without it, and these responses would have reported VACANT for an occupied Unit** - and that value
 * feeds the labels on the unit-assignment screens. The only thing holding it up was the column's
 * `@default(TENANT)`.
 *
 * So the question is asked of the thing that answers it: a Lease, or nothing.
 */
export function inferOccupancyType(input: {
  /** The Unit's active Lease, or null/undefined when it has none. Its fields are not read. */
  activeLease?: object | null;
  unitStatus?: string;
  requested?: OccupancyType | string | null;
}): OccupancyType {
  return ownershipOccupancyCache(
    deriveOccupancy(input.activeLease ?? null),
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
    // `id` only: nothing about the Lease is read, its EXISTENCE is the whole answer.
    select: { id: true },
  });
  return inferOccupancyType({ activeLease: lease });
}

/**
 * Ownership `where` fragment filtering by the owned Unit's derived Occupancy.
 * Accepts the domain words (OCCUPIED/VACANT) and the legacy values clients still send: RENTAL,
 * RENTED and the retired OWNER_OCCUPIED all mean OCCUPIED now (see toOccupancy).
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
