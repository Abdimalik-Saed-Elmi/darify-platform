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
  const isActive = input.isActive !== false;

  if (isActive) {
    await tx.ownership.updateMany({
      where: {
        unitId: input.unitId,
        companyId: input.companyId,
        isDeleted: false,
        isActive: true,
      },
      data: {
        isActive: false,
        endDate: input.startDate,
      },
    });
  }

  const created = await tx.ownership.create({
    data: {
      unitId: input.unitId,
      companyId: input.companyId,
      ownerId: input.ownerId,
      startDate: input.startDate,
      endDate: input.endDate ?? undefined,
      isActive,
    },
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

/**
 * Ensure a Tenant row exists for an owner-occupied lease (no userId link —
 * PROPERTY_OWNER cannot be linked as tenant user). Match by email when possible.
 */
export async function ensureTenantProfileForOwner(
  ownerId: string,
  companyId: string,
  tx: Prisma.TransactionClient,
) {
  const owner = await tx.user.findFirst({
    where: {
      id: ownerId,
      companyId,
      role: UserRole.PROPERTY_OWNER,
      isDeleted: false,
    },
    select: { id: true, name: true, email: true, phone: true },
  });
  if (!owner) {
    throw new Error("Owner not found");
  }

  if (owner.email) {
    const byEmail = await tx.tenant.findFirst({
      where: {
        companyId,
        isDeleted: false,
        contactEmail: owner.email,
      },
    });
    if (byEmail) return byEmail;
  }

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
