import { openOwnership } from "@/business/core/ownership.service";
import type { OccupancyType, Prisma } from "@prisma/client";
import { UserRole } from "@prisma/client";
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

type TenantProfileDb = Prisma.TransactionClient | typeof prisma;

async function findOwnerForTenantProfile(ownerId: string, companyId: string, db: TenantProfileDb) {
  return db.user.findFirst({
    where: {
      id: ownerId,
      companyId,
      role: UserRole.PROPERTY_OWNER,
      isDeleted: false,
    },
    select: { id: true, name: true, email: true, phone: true },
  });
}

async function findTenantByOwnerEmail(email: string | null | undefined, companyId: string, db: TenantProfileDb) {
  if (!email) return null;
  return db.tenant.findFirst({
    where: {
      companyId,
      isDeleted: false,
      contactEmail: email,
    },
  });
}

/**
 * SECURITY #150 item 1: the EXISTING Tenant that `ensureTenantProfileForOwner` would reuse for this
 * owner, or null when it would create a fresh one (or the owner is not a live PROPERTY_OWNER of the
 * Company - the lease's own validation answers that, as before). The same two lookups
 * `ensureTenantProfileForOwner` makes, so the manager-scope check and the write cannot disagree about
 * which Tenant becomes PRIMARY on the lease.
 */
export async function findReusableTenantProfileForOwner(
  ownerId: string,
  companyId: string,
  db: TenantProfileDb = prisma,
) {
  const owner = await findOwnerForTenantProfile(ownerId, companyId, db);
  if (!owner) return null;
  return findTenantByOwnerEmail(owner.email, companyId, db);
}

/**
 * Ensure a Tenant row exists for an owner-occupied lease (no userId link —
 * PROPERTY_OWNER cannot be linked as tenant user). Match by email when possible.
 * SECURITY #150: a manager is refused before this runs when the Tenant it would reuse is outside his
 * buildings (see `findOwnerOccupierTenantProfile` in lease.service.ts and its callers).
 */
export async function ensureTenantProfileForOwner(
  ownerId: string,
  companyId: string,
  tx: Prisma.TransactionClient,
) {
  const owner = await findOwnerForTenantProfile(ownerId, companyId, tx);
  if (!owner) {
    throw new Error("Owner not found");
  }

  const byEmail = await findTenantByOwnerEmail(owner.email, companyId, tx);
  if (byEmail) return byEmail;

  return tx.tenant.create({
    data: {
      companyId,
      displayName: owner.name,
      contactEmail: owner.email,
      contactPhone: owner.phone ?? undefined,
      notes: `Owner-occupied profile for ${owner.name}`,
      isActive: true,
    },
  });
}
