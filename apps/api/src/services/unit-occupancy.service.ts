import { syncLeaseHistoryForUnit } from "@/areas/pm/lease-history";
import { writeOwnershipOccupancyCache } from "@/areas/core/ownership.service";
import { ensureRentalProfile, writeRentalFields } from "@/areas/pm/rental-profile/rental-profile.service";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import type { DbClient } from "@/services/rent-schedule.service";
import {
  OCCUPANCY_LEASE_SELECT,
  occupancyFromLeases,
  occupancyUnitWhere,
  ownershipOccupancyCache,
  unitStatusCache,
  type Occupancy,
} from "@/utils/occupancy";

/**
 * The single writer of the Occupancy caches (Unit.status and the active
 * Ownership.occupancyType). Occupancy itself is derived from the Unit's active
 * Lease (utils/occupancy.ts); these columns only mirror it for legacy readers.
 *
 * Call after every Lease state change that can affect a Unit: create, status
 * change (activate, expire, terminate, cancel, renew), occupant change, unit
 * change or swap, and delete. Safe to call repeatedly; writes only on change.
 */
export async function syncUnitOccupancy(
  unitId: string,
  db: DbClient = prisma,
): Promise<Occupancy> {
  // `status` here is the Unit's ADR-018 mirror column, read only to keep the mirror in step with the
  // profile (ledger review S7, D3); the decision is the derived Occupancy below, never this value.
  const unit = await db.unit.findFirst({
    where: { id: unitId },
    select: { id: true, companyId: true, status: true, ...OCCUPANCY_LEASE_SELECT },
  });
  if (!unit) return "VACANT";

  const occupancy = occupancyFromLeases(unit.leases);

  // Phase 0 step 9 (ADR-005): the Occupancy cache lives on the pm RentalProfile (created from the
  // Unit's own columns if the backfill has not reached it, D2). Its single writer also writes the
  // Unit's mirror column, in one transaction when the caller's client can open one (D3). Written
  // when EITHER copy differs from the derived value, so a mirror left stale by a failed write heals
  // on the next sync.
  const status = unitStatusCache(occupancy);
  const rental = await ensureRentalProfile(db, unit.id);
  if (rental.status !== status || unit.status !== status) {
    await writeRentalFields(db, unit, { status });
  }

  const occupancyType = ownershipOccupancyCache(occupancy);
  // Phase 0 step 6: Ownership is written only by the core service (ADR-004).
  await writeOwnershipOccupancyCache(db, unit.id, occupancyType);

  // Phase 0 step 7: every Lease writer calls this after every Lease change, so this is where
  // pm hands the Unit's lease periods to the core Unit History service (ADR-012).
  await syncLeaseHistoryForUnit(db, unit.id);

  return occupancy;
}

/** Sync several Units (e.g. both sides of a Lease unit change or swap). */
export async function syncUnitsOccupancy(
  unitIds: readonly string[],
  db: DbClient = prisma,
): Promise<void> {
  for (const id of new Set(unitIds)) {
    await syncUnitOccupancy(id, db);
  }
}

/*
 * ONE OCCUPANCY PATH (the owner, 23 November 2026, 17:00 section 1). This used to break `occupied`
 * into `rented` and `ownerOccupied`; there is one figure now, a Unit with a running Lease, and the
 * two parts are gone rather than left to disagree with it.
 */
export type OccupancyCounts = {
  vacant: number;
  /** Units with a running Lease. */
  occupied: number;
  total: number;
};

/** Count Units in scope by derived Occupancy (from their active Leases). */
export async function countUnitsByOccupancy(
  where: Prisma.UnitWhereInput,
  db: DbClient = prisma,
): Promise<OccupancyCounts> {
  const scoped = (filter: ReturnType<typeof occupancyUnitWhere>) =>
    db.unit.count({
      where: { AND: [where, filter as Prisma.UnitWhereInput] },
    });
  const [occupied, total] = await Promise.all([
    scoped(occupancyUnitWhere("OCCUPIED")),
    db.unit.count({ where }),
  ]);
  return {
    occupied,
    vacant: Math.max(total - occupied, 0),
    total,
  };
}

/** Legacy `unitsByStatus` shape (AVAILABLE / OCCUPIED) from derived counts. */
export function unitsByStatusFromCounts(counts: OccupancyCounts): {
  AVAILABLE: number;
  OCCUPIED: number;
} {
  return { AVAILABLE: counts.vacant, OCCUPIED: counts.occupied };
}

/**
 * Heal legacy caches: Units still carrying the retired MAINTENANCE status get
 * their derived status back. Run by the daily lease-auto-expire job.
 */
export async function resyncRetiredUnitStatuses(
  companyId: string,
  db: DbClient = prisma,
): Promise<number> {
  // Phase 0 step 9 (ADR-005): the cache is read from the pm RentalProfile.
  const retired = await db.rentalProfile.findMany({
    where: { companyId, status: "MAINTENANCE" },
    select: { unitId: true },
  });
  const stale = await db.unit.findMany({
    where: { id: { in: retired.map((r) => r.unitId) }, isDeleted: false },
    select: { id: true },
  });
  await syncUnitsOccupancy(
    stale.map((u) => u.id),
    db,
  );
  return stale.length;
}
