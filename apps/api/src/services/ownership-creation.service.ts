import { openOwnership } from "@/areas/core/ownership.service";
import type { OccupancyType, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { syncUnitOccupancy } from "@/services/unit-occupancy.service";

export type CreateOwnershipRecordInput = {
  unitId: string;
  companyId: string;
  ownerId: string;
  startDate: Date;
  endDate?: Date | null;
  isActive?: boolean;
  /** Ignored: Occupancy is derived from the Unit's active Lease. */
  occupancyType?: OccupancyType;
};

/**
 * Creates an ownership row and, when active, deactivates other active ownerships on the unit.
 * Must run inside a transaction when composing with other writes.
 */
export async function createOwnershipRecord(
  input: CreateOwnershipRecordInput,
  tx: Prisma.TransactionClient
) {
  // Phase 0 step 6: the core Ownership service is the only writer (ADR-004).
  const created = await openOwnership(tx, {
    unitId: input.unitId,
    companyId: input.companyId,
    ownerId: input.ownerId,
    startDate: input.startDate,
    endDate: input.endDate,
    isActive: input.isActive,
  });

  // occupancyType is a derived cache — let its single writer fill it in.
  await syncUnitOccupancy(input.unitId, tx);

  return tx.ownership.findUniqueOrThrow({
    where: { id: created.id },
    include: {
      owner: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          phone: true,
        },
      },
    },
  });
}

export async function runCreateOwnershipTransaction(input: CreateOwnershipRecordInput) {
  return prisma.$transaction((tx) => createOwnershipRecord(input, tx));
}

/** Active ownership for a unit (company-scoped). */
export async function getActiveOwnershipForUnit(
  unitId: string,
  companyId: string,
  tx?: Prisma.TransactionClient,
) {
  const db = tx ?? prisma;
  return db.ownership.findFirst({
    where: {
      unitId,
      companyId,
      isDeleted: false,
      isActive: true,
    },
    include: {
      owner: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
        },
      },
    },
  });
}

/*
 * `ensureTenantProfileForOwner` STOOD HERE AND IS GONE (one occupancy path — the owner, 23 November
 * 2026, 17:00 section 1). It made the Owner's Tenant profile as a side effect of a Lease create on
 * the second path. Two reasons it is removed rather than kept dormant:
 *
 *   it matched an existing profile BY EMAIL and returned whatever it found, so a profile belonging
 *   to a different human on the same address silently became the Owner's tenant; and
 *
 *   leaving a second, wronger maker beside the real one invites the next caller to pick it.
 *
 * The one answer to "who makes the Owner's Tenant profile" is now
 * `ensureOwnerTenantProfile` (services/owner-tenant-profile.service.ts), which matches on the
 * Owner's PERSON and is called deliberately rather than from inside a Lease create.
 */
