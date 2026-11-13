import { linkOwnerOccupierProfile } from "@/areas/pm/person-links";
// ----- brief 14 D -----
import { assertUnitNotHeldForOthers, personIdsOfTenants } from "@/areas/pm/reservation/reservation.service";
import { assertLeaseTermMeetsMinimum } from "@/areas/pm/lease-minimum/lease-minimum.service";
// ----- end brief 14 D -----
// ----- brief 15 C -----
import { leaseLastDay } from "@/areas/pm/reservation/reservation-rules";
import { claimUnitLetting, ensureUnitLettingGuard, UnitLettingConflict } from "@/areas/pm/reservation/unit-letting-guard";
import { withCashAndBankTransaction, type TransactionRunner } from "@/services/financial/cash-and-bank-posting.service";

/**
 * A transaction that lets a Unit (brief 15 C, R10-R3 (a)): it writes the Unit's letting guard, so it
 * may lose a write conflict to a reservation (or another Lease) on the same Unit. It is retried on a
 * fresh snapshot, where its own in-transaction re-checks see what the other committed and refuse with
 * the rule's message. Nothing else about the transaction changes.
 */
/**
 * Brief 17 (the owner's ruling of 13 November 2026): a Lease may begin only on a Unit that is in
 * Property Management. In a Building with a Property Management period, a Unit is refused by name,
 * `UNIT_NOT_IN_PROPERTY_MANAGEMENT` (409), unless its role covers the Lease's OWN days (ledger review
 * F3): in force on the Lease's first day and still in force on its last (an open-ended Lease needs an
 * open role). Not today: a Lease typed in today may not run past its Unit's role, nor begin before
 * it. A Building with no period lets exactly as before. In the service, so a job or an import is
 * refused as a request is; checked before the transaction and again inside it, as the active-Lease
 * count is.
 */
function assertUnitMayBeLet(db: Prisma.TransactionClient, companyId: string, unitId: string, days: { from: PmDay; through: Date | null }): Promise<void> {
  return assertUnitsInPm(db, {
    companyId,
    unitIds: [unitId],
    on: days.from,
    through: days.through,
    sentence: (who) =>
      `${who.subject} ${who.verb} not in Property Management for the days of this lease, so the lease cannot begin on it. ` +
      `Add the unit to Property Management on its building's page for those days first. Nothing was changed.`,
  });
}

function lettingTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return withCashAndBankTransaction(work, { client: prisma as unknown as TransactionRunner });
}
// ----- end brief 15 C -----
import type { Prisma } from "@prisma/client";
import {
  LeaseOccupantType,
  LeaseStatus,
  LeaseTenantRole,
  PaymentFrequency,
  UserRole,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { assertUnitInCompany } from "@/utils/unit-access";
import { leaseCreateSchema } from "@/validation/admin/lease/LeaseValidation";
import type { z } from "zod";
import {
  insertGeneratedSchedules,
  type DbClient,
} from "@/services/rent-schedule.service";
import {
  paymentFrequencyFromMonths,
  paymentFrequencyMonths,
} from "@/utils/lease-period";
import {
  createOwnershipRecord,
  ensureTenantProfileForOwner,
  getActiveOwnershipForUnit,
} from "@/services/ownership-creation.service";
import {
  syncUnitOccupancy,
  syncUnitsOccupancy,
} from "@/services/unit-occupancy.service";
import { resolveLeaseOccupant } from "@/utils/occupancy";
import { assertUnitsInPm, type PmDay } from "@/areas/pm/pm-unit-scope";
import { utcDayOf } from "@/areas/pm/reservation/reservation-rules";
import { businessDateOf } from "@/utils/business-timezone";

export type LeaseCreateInput = z.infer<typeof leaseCreateSchema>;

/** Resolve billingPeriodMonths + mirrored paymentFrequency for create/update. */
export function resolveLeaseBillingFields(input: {
  billingPeriodMonths?: number | null;
  paymentFrequency?: PaymentFrequency | null;
}): {
  billingPeriodMonths: number | undefined;
  paymentFrequency: PaymentFrequency | undefined;
} {
  if (
    input.billingPeriodMonths != null &&
    Number.isFinite(input.billingPeriodMonths) &&
    input.billingPeriodMonths >= 1
  ) {
    const n = Math.min(120, Math.floor(input.billingPeriodMonths));
    return {
      billingPeriodMonths: n,
      paymentFrequency: paymentFrequencyFromMonths(n),
    };
  }
  if (input.paymentFrequency) {
    const fromFreq = paymentFrequencyMonths(input.paymentFrequency);
    return {
      billingPeriodMonths: fromFreq ?? undefined,
      paymentFrequency: input.paymentFrequency,
    };
  }
  return { billingPeriodMonths: 1, paymentFrequency: PaymentFrequency.MONTHLY };
}

export function normalizeLeaseTenantRoles(
  lines: NonNullable<LeaseCreateInput["tenants"]>,
): Array<NonNullable<LeaseCreateInput["tenants"]>[number] & { role: LeaseTenantRole }> {
  const mapped = lines.map((l, i) => ({
    ...l,
    role:
      l.role ??
      (i === 0 ? LeaseTenantRole.PRIMARY : LeaseTenantRole.CO_TENANT),
  }));

  const hasPrimary = mapped.some((l) => l.role === LeaseTenantRole.PRIMARY);
  if (!hasPrimary) {
    mapped[0] = { ...mapped[0], role: LeaseTenantRole.PRIMARY };
  }

  const primaryCount = mapped.filter(
    (l) => l.role === LeaseTenantRole.PRIMARY,
  ).length;
  if (primaryCount !== 1) {
    throw new Error("Exactly one PRIMARY tenant is required on the lease");
  }

  return mapped as Array<
    NonNullable<LeaseCreateInput["tenants"]>[number] & { role: LeaseTenantRole }
  >;
}

export async function assertLeaseInCompany(leaseId: string, companyId: string) {
  return prisma.lease.findFirst({
    where: { id: leaseId, companyId, isDeleted: false },
    include: {
      unit: {
        select: {
          id: true,
          unitNumber: true,
          buildingId: true,
          companyId: true,
          status: true,
        },
      },
    },
  });
}

export async function countActiveLeasesOnUnit(
  unitId: string,
  excludeLeaseId: string | undefined,
  db: DbClient,
): Promise<number> {
  return db.lease.count({
    where: {
      unitId,
      status: LeaseStatus.ACTIVE,
      isDeleted: false,
      ...(excludeLeaseId ? { id: { not: excludeLeaseId } } : {}),
    },
  });
}

/**
 * Re-derive the Unit's Occupancy caches after a Lease left it (delete, end).
 * Kept for existing callers; same as syncUnitOccupancy.
 */
export async function releaseUnitIfNoActiveLease(
  db: DbClient,
  unitId: string,
): Promise<void> {
  await syncUnitOccupancy(unitId, db);
}

async function validateTenantsForLease(
  companyId: string,
  lines: Array<{ tenantId: string }>,
  db: DbClient,
): Promise<void> {
  const ids = [...new Set(lines.map((l) => l.tenantId))];
  for (const tid of ids) {
    const t = await db.tenant.findFirst({
      where: { id: tid, companyId, isDeleted: false, isActive: true },
      select: { id: true },
    });
    if (!t) {
      throw new Error(`Tenant ${tid} not found or inactive in this company`);
    }
  }
}

export async function runCreateLeaseTransaction(input: {
  companyId: string;
  unitId: string;
  data: LeaseCreateInput;
}): Promise<Prisma.LeaseGetPayload<{ include: { tenants: true } }>> {
  const { companyId, unitId, data } = input;

  const unit = await assertUnitInCompany(unitId, companyId);
  if (!unit) {
    throw new Error("Unit not found");
  }
  // Brief 17, ledger review F3: judged on the Lease's own days, its first to its last (null: open-ended).
  const leaseDays = { from: utcDayOf(data.startDate), through: leaseLastDay({ endDate: data.endDate ?? null }) };
  await assertUnitMayBeLet(prisma, companyId, unitId, leaseDays);

  // A Unit is available for a new Lease exactly when it is vacant, i.e. has
  // no active Lease (Occupancy is derived — Unit.status is only a cache).
  const activeOutsideTx = await countActiveLeasesOnUnit(
    unitId,
    undefined,
    prisma,
  );
  if (activeOutsideTx > 0) {
    throw new Error("Unit already has an active lease");
  }

  const existingOwnership = await getActiveOwnershipForUnit(unitId, companyId);

  // The Lease decides Occupancy: its occupant is what was asked for. An
  // existing Ownership only fixes *which* Owner an owner-occupier Lease is for.
  const occupantType: LeaseOccupantType =
    resolveLeaseOccupant({
      occupantType: data.occupantType,
      occupancyType: data.occupancyType,
    }) === "OWNER"
      ? LeaseOccupantType.OWNER
      : LeaseOccupantType.TENANT;
  const assignOwnerId = existingOwnership
    ? existingOwnership.ownerId
    : data.ownerId;

  let rentAmount = data.rentAmount;
  let securityDeposit = data.securityDeposit ?? null;
  if (occupantType === LeaseOccupantType.OWNER) {
    rentAmount = 0;
    securityDeposit = 0;
  }

  const status = data.status ?? LeaseStatus.PENDING;

  // ----- brief 14 D -----
  // R10-D9 (a), D10: the Company's minimum term, on the Lease's dates only (a letting with an end date).
  await assertLeaseTermMeetsMinimum(companyId, { startDate: data.startDate, endDate: data.endDate ?? null, occupantType });
  // R10-D2: a live Reservation holds the Unit against anyone but the reserving Person, for the held
  // dates. Checked here and again inside the transaction, as the active-Lease count is. A PENDING
  // Lease still holds nothing (R10-D1 (a)).
  // An owner-occupier's Lease names no prospective tenant, so against a hold it is someone else.
  const leasePersonIds: (string | null)[] =
    occupantType === LeaseOccupantType.OWNER ? [] : await personIdsOfTenants(prisma, companyId, (data.tenants ?? []).map((t) => t.tenantId));
  // brief 15 C (R10-R1 (a)): the Lease's days, start to end (open-ended runs for ever), against the held days.
  const leaseLast = leaseLastDay({ endDate: data.endDate ?? null });
  await assertUnitNotHeldForOthers(prisma, { companyId, unitId, startDate: data.startDate, lastDay: leaseLast, personIds: leasePersonIds });
  await ensureUnitLettingGuard(prisma, companyId, unitId); // brief 15 C (R10-R3 (a))
  // ----- end brief 14 D -----

  return lettingTransaction(async (tx) => {
    // brief 15 C (R10-R3 (a)): the Unit's letting guard, before the in-transaction re-checks below.
    await claimUnitLetting(tx, companyId, unitId);
    // Assign owner during lease create only when unit was unassigned
    if (!existingOwnership && assignOwnerId) {
      const owner = await tx.user.findFirst({
        where: {
          id: assignOwnerId,
          companyId,
          role: UserRole.PROPERTY_OWNER,
          isDeleted: false,
        },
        select: { id: true },
      });
      if (!owner) {
        throw new Error("Owner not found or invalid");
      }
      await createOwnershipRecord(
        {
          unitId,
          companyId,
          ownerId: assignOwnerId,
          startDate: data.startDate,
          isActive: true,
        },
        tx,
      );
    }

    let tenantLines: Array<
      NonNullable<LeaseCreateInput["tenants"]>[number] & {
        role: LeaseTenantRole;
      }
    >;

    if (occupantType === LeaseOccupantType.OWNER) {
      const ownerId =
        existingOwnership?.ownerId ??
        assignOwnerId ??
        data.ownerId;
      if (!ownerId) {
        throw new Error("Owner is required for owner-occupied lease");
      }
      const tenantProfile = await ensureTenantProfileForOwner(
        ownerId,
        companyId,
        tx,
      );
      // Phase 0 step 5: a profile the flow created shares its Owner's Person (ADR-024).
      await linkOwnerOccupierProfile(tx, tenantProfile.id, ownerId);
      tenantLines = [
        {
          tenantId: tenantProfile.id,
          role: LeaseTenantRole.PRIMARY,
        },
      ];
    } else {
      if (!data.tenants || data.tenants.length < 1) {
        throw new Error("At least one tenant is required");
      }
      tenantLines = normalizeLeaseTenantRoles(data.tenants);
      await validateTenantsForLease(companyId, tenantLines, tx);
    }

    const u = await tx.unit.findFirst({
      where: { id: unitId, companyId, isDeleted: false },
      select: { id: true },
    });
    if (!u) {
      throw new Error("Unit not found");
    }

    await assertUnitMayBeLet(tx, companyId, unitId, leaseDays); // Brief 17: re-checked inside the transaction

    const activeInsideTx = await countActiveLeasesOnUnit(unitId, undefined, tx);
    if (activeInsideTx > 0) {
      throw new Error("Unit already has an active lease");
    }
    // brief 14 D (R10-D2): the hold, re-checked inside the transaction.
    await assertUnitNotHeldForOthers(tx, { companyId, unitId, startDate: data.startDate, lastDay: leaseLast, personIds: leasePersonIds });

    const billing = resolveLeaseBillingFields({
      billingPeriodMonths: data.billingPeriodMonths,
      paymentFrequency: data.paymentFrequency,
    });

    const lease = await tx.lease.create({
      data: {
        companyId,
        unitId,
        contractNumber: data.contractNumber ?? undefined,
        startDate: data.startDate,
        endDate: data.endDate ?? undefined,
        rentAmount,
        paymentFrequency: billing.paymentFrequency,
        billingPeriodMonths: billing.billingPeriodMonths,
        billingDay: data.billingDay ?? undefined,
        securityDeposit: securityDeposit ?? undefined,
        currency: data.currency ?? undefined,
        status,
        occupantType,
        isHistorical: data.isHistorical ?? false,
        notes: data.notes ?? undefined,
        termsAndConditions: data.termsAndConditions ?? undefined,
        additionalNotes: data.additionalNotes ?? undefined,
        autoRenew: data.autoRenew ?? false,
        leasePeriodMonths: data.leasePeriodMonths ?? undefined,
        numberOfMonths: data.numberOfMonths ?? undefined,
        discountType: data.discountType ?? undefined,
        discountAmount: data.discountAmount ?? undefined,
        tenants: {
          create: tenantLines.map((t) => ({
            tenantId: t.tenantId,
            role: t.role,
            startDate: t.startDate ?? undefined,
            endDate: t.endDate ?? undefined,
          })),
        },
      },
      include: { tenants: true },
    });

    if (status === LeaseStatus.ACTIVE) {
      await insertGeneratedSchedules(tx, lease.id, companyId, lease);
    }
    await syncUnitOccupancy(unitId, tx);

    return lease;
  });
}

export type LeaseOccupancyUpdateInput = {
  occupantType?: "TENANT" | "OWNER";
  ownerId?: string;
  occupancyType?: "OWNER_OCCUPIED" | "RENTAL" | "VACANT";
  tenants?: NonNullable<LeaseCreateInput["tenants"]>;
};

export function hasLeaseOccupancyInput(
  input: LeaseOccupancyUpdateInput,
): boolean {
  return (
    input.occupantType !== undefined ||
    input.ownerId !== undefined ||
    input.occupancyType !== undefined ||
    input.tenants !== undefined
  );
}

/** Update occupant type, primary tenant, and optional unit ownership on lease edit. */
export async function applyLeaseOccupancyUpdate(
  tx: DbClient,
  params: {
    companyId: string;
    leaseId: string;
    unitId: string;
    startDate: Date;
    input: LeaseOccupancyUpdateInput;
    currentOccupantType: LeaseOccupantType;
  },
): Promise<{
  occupantType: LeaseOccupantType;
  rentAmount?: number;
  securityDeposit?: number;
}> {
  const { companyId, leaseId, unitId, startDate, input, currentOccupantType } =
    params;

  const existingOwnership = await getActiveOwnershipForUnit(
    unitId,
    companyId,
    tx,
  );

  // The Lease decides Occupancy (see resolveLeaseOccupant); an existing
  // Ownership only fixes which Owner an owner-occupier Lease is for.
  const occupantType: LeaseOccupantType =
    resolveLeaseOccupant({
      occupantType: input.occupantType,
      occupancyType: input.occupancyType,
      current: currentOccupantType,
    }) === "OWNER"
      ? LeaseOccupantType.OWNER
      : LeaseOccupantType.TENANT;

  const assignOwnerId = existingOwnership
    ? existingOwnership.ownerId
    : input.ownerId;

  if (!existingOwnership && assignOwnerId) {
    const owner = await tx.user.findFirst({
      where: {
        id: assignOwnerId,
        companyId,
        role: UserRole.PROPERTY_OWNER,
        isDeleted: false,
      },
      select: { id: true },
    });
    if (!owner) {
      throw new Error("Owner not found or invalid");
    }
    await createOwnershipRecord(
      {
        unitId,
        companyId,
        ownerId: assignOwnerId,
        startDate,
        isActive: true,
      },
      tx,
    );
  }

  let primaryTenantId: string;

  if (occupantType === LeaseOccupantType.OWNER) {
    const ownerId =
      existingOwnership?.ownerId ?? assignOwnerId ?? input.ownerId;
    if (!ownerId) {
      throw new Error("Owner is required for owner-occupied lease");
    }
    const tenantProfile = await ensureTenantProfileForOwner(
      ownerId,
      companyId,
      tx,
    );
    // Phase 0 step 5: a profile the flow created shares its Owner's Person (ADR-024).
    await linkOwnerOccupierProfile(tx, tenantProfile.id, ownerId);
    primaryTenantId = tenantProfile.id;
  } else {
    if (!input.tenants || input.tenants.length < 1) {
      throw new Error("At least one tenant is required");
    }
    const tenantLines = normalizeLeaseTenantRoles(input.tenants);
    await validateTenantsForLease(companyId, tenantLines, tx);
    primaryTenantId = tenantLines.find(
      (t) => t.role === LeaseTenantRole.PRIMARY,
    )!.tenantId;
  }

  const existingPrimary = await tx.leaseTenant.findFirst({
    where: {
      leaseId,
      isDeleted: false,
      role: LeaseTenantRole.PRIMARY,
    },
  });

  if (existingPrimary) {
    if (existingPrimary.tenantId !== primaryTenantId) {
      await tx.leaseTenant.update({
        where: { id: existingPrimary.id },
        data: { tenantId: primaryTenantId },
      });
    }
  } else {
    await tx.leaseTenant.create({
      data: {
        leaseId,
        tenantId: primaryTenantId,
        role: LeaseTenantRole.PRIMARY,
      },
    });
  }

  const result: {
    occupantType: LeaseOccupantType;
    rentAmount?: number;
    securityDeposit?: number;
  } = { occupantType };

  if (
    occupantType === LeaseOccupantType.OWNER &&
    currentOccupantType !== LeaseOccupantType.OWNER
  ) {
    result.rentAmount = 0;
    result.securityDeposit = 0;
  }

  return result;
}

/** Apply status side-effects after lease row is updated (within or outside transaction). */
export async function applyLeaseStatusSideEffects(
  db: DbClient,
  lease: {
    id: string;
    companyId: string;
    unitId: string;
    status: LeaseStatus;
    paymentFrequency: PaymentFrequency;
    startDate: Date;
    endDate: Date | null;
    rentAmount: number;
    billingDay: number | null;
    isHistorical: boolean;
  },
  previousStatus: LeaseStatus,
  terminationReason?: string | null,
): Promise<void> {
  if (lease.status === LeaseStatus.ACTIVE && previousStatus !== LeaseStatus.ACTIVE) {
    const n = await countActiveLeasesOnUnit(lease.unitId, lease.id, db);
    if (n > 0) {
      throw new Error("Unit already has another active lease");
    }
    const schedCount = await db.rentSchedule.count({
      where: { leaseId: lease.id, isDeleted: false },
    });
    if (schedCount === 0) {
      const full = await db.lease.findFirst({ where: { id: lease.id } });
      if (full) await insertGeneratedSchedules(db, lease.id, lease.companyId, full);
    }
  }

  if (
    lease.status === LeaseStatus.TERMINATED ||
    lease.status === LeaseStatus.CANCELLED ||
    lease.status === LeaseStatus.EXPIRED
  ) {
    if (lease.status === LeaseStatus.TERMINATED && !terminationReason?.trim()) {
      throw new Error("terminationReason is required when terminating a lease");
    }
    await db.leaseTenant.updateMany({
      where: { leaseId: lease.id, isDeleted: false },
      data: { isActive: false },
    });
  }

  // Every Lease state change (activate, expire, terminate, cancel, renew, or
  // an occupant change on edit) re-derives the Unit's Occupancy caches.
  await syncUnitOccupancy(lease.unitId, db);
}

/**
 * Mark an ACTIVE Lease as Expired (it reached its end date) and leave its Unit
 * vacant. Used by the lease-auto-expire job.
 */
export async function expireLease(leaseId: string): Promise<void> {
  const expired = await prisma.$transaction(async (tx) => {
    const lease = await tx.lease.findFirst({
      where: { id: leaseId, isDeleted: false, status: LeaseStatus.ACTIVE },
    });
    if (!lease) return;
    const updated = await tx.lease.update({
      where: { id: lease.id },
      data: { status: LeaseStatus.EXPIRED },
    });
    await applyLeaseStatusSideEffects(tx, updated, lease.status);
    return updated;
  });
  if (expired) {
    const { billWaitingChargesIfLeaseEnded } = await import(
      "@/services/utility/utility-charge.service"
    );
    await billWaitingChargesIfLeaseEnded(expired);
  }
}

export const FORBIDDEN_TENANT_USER_ROLES: UserRole[] = [
  UserRole.GLOBAL_ADMIN,
  UserRole.ADMIN,
  UserRole.MANAGER,
  UserRole.PROPERTY_OWNER,
];

export async function validateUserForTenantProfile(
  userId: string,
  companyId: string,
): Promise<void> {
  const user = await prisma.user.findFirst({
    where: { id: userId, isDeleted: false },
    select: {
      id: true,
      companyId: true,
      role: true,
    },
  });
  if (!user) {
    throw new Error("User not found");
  }
  if (FORBIDDEN_TENANT_USER_ROLES.includes(user.role)) {
    throw new Error("This user role cannot be registered as a tenant");
  }
  if (user.companyId && user.companyId !== companyId) {
    throw new Error("User belongs to a different company");
  }
}

export async function promoteUserToTenantIfNeeded(
  userId: string,
  companyId: string,
  db: DbClient = prisma,
): Promise<void> {
  const user = await db.user.findFirst({
    where: { id: userId },
    select: { role: true, companyId: true },
  });
  if (!user) return;
  if (user.role === UserRole.TENANT) return;
  if (FORBIDDEN_TENANT_USER_ROLES.includes(user.role)) return;
  await db.user.update({
    where: { id: userId },
    data: {
      role: UserRole.TENANT,
      companyId: user.companyId ?? companyId,
    },
  });
}

const leaseUnitChangeInclude = {
  tenants: { where: { isDeleted: false } },
  unit: {
    select: {
      id: true,
      unitNumber: true,
      floorNumber: true,
      status: true,
      buildingId: true,
      building: { select: { id: true, name: true } },
    },
  },
} as const;

/**
 * Move a lease to another unit. Target must be vacant (no other ACTIVE lease)
 * or the lease’s current unit. Re-derives both Units' Occupancy caches.
 */
// ----- brief 14 D -----
/** The Person ids of a Lease's current Tenants, for the Reservation hold check (R10-D2). */
async function leasePersonIdsOf(db: DbClient, companyId: string, leaseId: string): Promise<(string | null)[]> {
  const rows = await db.leaseTenant.findMany({ where: { leaseId, isDeleted: false }, select: { tenantId: true } });
  return personIdsOfTenants(db, companyId, rows.map((r) => r.tenantId));
}

const ENDED_LEASE_STATUSES = new Set<string>([LeaseStatus.TERMINATED, LeaseStatus.CANCELLED, LeaseStatus.EXPIRED]);

/**
 * What an update of an existing Lease must satisfy (brief 14 D; ledger review F1; brief 15 C), in the
 * service so that every writer meets it. Called by the controller before, and again inside, its
 * transaction (`inTransaction: true`).
 * - R10-D10: a change of the dates is a new term (a renewal or extension), checked against the
 *   Company's minimum; a Lease whose dates are not being set is never re-checked, and a Lease being
 *   ended is not a term being sold.
 * - R10-D2 and R10-R1 (a): a Lease that goes ACTIVE, or whose start, end or move-out date moves, lands
 *   on its Unit's days (start to `moveOutDate ?? endDate`; open-ended runs for ever); a live Reservation
 *   for someone else refuses it exactly as it refuses a new Lease. So the sitting tenant cannot extend
 *   (or open-end) a Lease over a live hold. A Lease being ended is not checked.
 * - Ledger review F1 (brief 15 C): a change of the parties (`tenants`, or the occupant type) is a lease
 *   writer too: the reserving Person removed from their own Lease would leave another person's Lease on
 *   the held days. It is checked with the new parties.
 * - R10-R3 (a): when the hold applies, the Unit's letting guard is written inside the transaction.
 */
export async function assertLeaseUpdateAllowed(
  db: DbClient,
  input: {
    companyId: string;
    lease: { id: string; unitId: string; startDate: Date; endDate: Date | null; moveOutDate?: Date | null; status: string; occupantType: string };
    body: { startDate?: Date; endDate?: Date | null; moveOutDate?: Date | null; status?: string; occupantType?: string; tenants?: Array<{ tenantId: string }> };
    now?: Date;
    inTransaction?: boolean;
  },
): Promise<void> {
  const { companyId, lease, body } = input;
  const status = body.status ?? lease.status;
  const occupantType = body.occupantType ?? lease.occupantType;
  const startDate = body.startDate ?? lease.startDate;
  const endDate = body.endDate !== undefined ? body.endDate : lease.endDate;
  const moveOutDate = body.moveOutDate !== undefined ? body.moveOutDate : (lease.moveOutDate ?? null);
  if ((body.startDate !== undefined || body.endDate !== undefined) && !ENDED_LEASE_STATUSES.has(status)) {
    await assertLeaseTermMeetsMinimum(companyId, { startDate, endDate, occupantType }, db);
  }
  const activating = body.status === LeaseStatus.ACTIVE && lease.status !== LeaseStatus.ACTIVE;
  const datesMove = body.startDate !== undefined || body.endDate !== undefined || body.moveOutDate !== undefined;
  const partiesChange = body.tenants !== undefined || body.occupantType !== undefined; // ledger review F1
  if ((activating || datesMove || partiesChange) && !ENDED_LEASE_STATUSES.has(status)) {
    if (input.inTransaction) await claimUnitLetting(db, companyId, lease.unitId);
    else await ensureUnitLettingGuard(db, companyId, lease.unitId);
    const personIds: (string | null)[] =
      occupantType === LeaseOccupantType.OWNER
        ? []
        : body.tenants?.length
          ? await personIdsOfTenants(db, companyId, body.tenants.map((t) => t.tenantId))
          : await leasePersonIdsOf(db, companyId, lease.id);
    await assertUnitNotHeldForOthers(db, { companyId, unitId: lease.unitId, startDate, lastDay: leaseLastDay({ endDate, moveOutDate }), personIds, now: input.now });
  }
}

/**
 * Ledger review F1 (brief 15 C): a change to a Lease's parties (a LeaseTenant added, updated or
 * removed) is a lease writer. On a Lease that has not ended it runs in one transaction that writes the
 * Unit's letting guard (R10-R3 (a)), makes the change, and then checks the hold with the parties as
 * they now stand: a live Reservation for someone else refuses it, and the change rolls back. An ended
 * Lease lets nothing, so its parties change as before, without a transaction.
 */
export async function withLeasePartiesChange<T>(
  input: { companyId: string; leaseId: string; now?: Date },
  change: (db: DbClient) => Promise<T>,
): Promise<T> {
  const { companyId } = input;
  const leaseSelect = { id: true, unitId: true, startDate: true, endDate: true, moveOutDate: true, status: true, occupantType: true } as const;
  const first = await prisma.lease.findFirst({ where: { id: input.leaseId, companyId, isDeleted: false }, select: leaseSelect });
  if (!first || ENDED_LEASE_STATUSES.has(first.status)) return change(prisma);
  await ensureUnitLettingGuard(prisma, companyId, first.unitId);
  return lettingTransaction(async (tx) => {
    await claimUnitLetting(tx, companyId, first.unitId);
    // Re-review RR2: the Lease is read again on this transaction's snapshot, so a retry checks the hold
    // against the Lease's dates and Unit as they now stand, not as they were before the conflict.
    const lease = await tx.lease.findFirst({ where: { id: input.leaseId, companyId, isDeleted: false }, select: leaseSelect });
    if (!lease || ENDED_LEASE_STATUSES.has(lease.status)) return change(tx);
    if (lease.unitId !== first.unitId) throw new UnitLettingConflict(); // moved to another Unit meanwhile: reload
    const out = await change(tx);
    // An owner-occupier's Lease names no prospective tenant: against a hold it is someone else.
    const personIds = lease.occupantType === LeaseOccupantType.OWNER ? [] : await leasePersonIdsOf(tx, companyId, lease.id);
    await assertUnitNotHeldForOthers(tx, { companyId, unitId: lease.unitId, startDate: lease.startDate, lastDay: leaseLastDay(lease), personIds, now: input.now });
    return out;
  });
}
// ----- end brief 14 D -----

export async function changeLeaseUnit(input: {
  companyId: string;
  leaseId: string;
  newUnitId: string;
}): Promise<Prisma.LeaseGetPayload<{ include: typeof leaseUnitChangeInclude }>> {
  const { companyId, leaseId, newUnitId } = input;

  const lease = await assertLeaseInCompany(leaseId, companyId);
  if (!lease) {
    throw new Error("Lease not found");
  }

  if (
    lease.status === LeaseStatus.TERMINATED ||
    lease.status === LeaseStatus.CANCELLED ||
    lease.status === LeaseStatus.EXPIRED
  ) {
    throw new Error("Cannot change unit on a terminated, cancelled, or expired lease");
  }

  if (lease.unitId === newUnitId) {
    const unchanged = await prisma.lease.findFirst({
      where: { id: leaseId, companyId, isDeleted: false },
      include: leaseUnitChangeInclude,
    });
    if (!unchanged) throw new Error("Lease not found");
    return unchanged;
  }

  const newUnit = await assertUnitInCompany(newUnitId, companyId);
  if (!newUnit) {
    throw new Error("Unit not found");
  }
  // Brief 17: a Lease moved onto a Unit begins a letting on that Unit; the same refusal as a new Lease.
  // Ledger review F3: judged from the later of today (the Company's day) and the Lease's first day,
  // through the Lease's last day. The days already lived on the old Unit are not this Unit's.
  const leaseStart = utcDayOf(lease.startDate);
  await assertUnitMayBeLet(prisma, companyId, newUnitId, {
    from: (timeZone) => {
      const today = businessDateOf(new Date(), timeZone);
      return today.getTime() > leaseStart.getTime() ? today : leaseStart;
    },
    through: leaseLastDay(lease),
  });
  await ensureUnitLettingGuard(prisma, companyId, newUnitId); // brief 15 C (R10-R3 (a))

  return lettingTransaction(async (tx) => {
    await claimUnitLetting(tx, companyId, newUnitId); // brief 15 C (R10-R3 (a))
    const target = await tx.unit.findFirst({
      where: { id: newUnitId, companyId, isDeleted: false },
      select: { id: true, buildingId: true },
    });
    if (!target) {
      throw new Error("Unit not found");
    }

    const otherActive = await countActiveLeasesOnUnit(newUnitId, leaseId, tx);
    if (otherActive > 0) {
      throw new Error("Unit already has another active lease");
    }
    // brief 14 D (R10-D2): a Lease moved onto a Unit is a Lease on that Unit; a live hold for someone else refuses it.
    await assertUnitNotHeldForOthers(tx, { companyId, unitId: newUnitId, startDate: lease.startDate, lastDay: leaseLastDay(lease), personIds: await leasePersonIdsOf(tx, companyId, leaseId) });

    const oldUnitId = lease.unitId;

    const updated = await tx.lease.update({
      where: { id: leaseId },
      data: { unitId: newUnitId },
      include: leaseUnitChangeInclude,
    });

    await syncUnitsOccupancy([newUnitId, oldUnitId], tx);

    return updated;
  });
}

/**
 * Atomically swap unitIds between two ACTIVE leases in the same company.
 * Both leases must currently hold each other’s target units after the swap
 * (i.e. each receives the other’s current unit).
 */
export async function swapLeaseUnits(input: {
  companyId: string;
  leaseIdA: string;
  leaseIdB: string;
}): Promise<{
  leaseA: Prisma.LeaseGetPayload<{ include: typeof leaseUnitChangeInclude }>;
  leaseB: Prisma.LeaseGetPayload<{ include: typeof leaseUnitChangeInclude }>;
}> {
  const { companyId, leaseIdA, leaseIdB } = input;

  if (leaseIdA === leaseIdB) {
    throw new Error("Select two different leases");
  }

  const [leaseA, leaseB] = await Promise.all([
    assertLeaseInCompany(leaseIdA, companyId),
    assertLeaseInCompany(leaseIdB, companyId),
  ]);

  if (!leaseA || !leaseB) {
    throw new Error("One or both leases were not found");
  }

  if (leaseA.status !== LeaseStatus.ACTIVE || leaseB.status !== LeaseStatus.ACTIVE) {
    throw new Error("Both leases must be active to swap units");
  }

  if (leaseA.unitId === leaseB.unitId) {
    throw new Error("Both leases are already on the same unit");
  }

  const unitIdA = leaseA.unitId;
  const unitIdB = leaseB.unitId;
  // brief 15 C (R10-R3 (a)): each Lease lands on the other's Unit, so both Units' guards are written.
  await ensureUnitLettingGuard(prisma, companyId, unitIdA);
  await ensureUnitLettingGuard(prisma, companyId, unitIdB);

  return lettingTransaction(async (tx) => {
    await claimUnitLetting(tx, companyId, unitIdA);
    await claimUnitLetting(tx, companyId, unitIdB);
    // Re-read inside the transaction for consistency
    const [a, b] = await Promise.all([
      tx.lease.findFirst({
        where: {
          id: leaseIdA,
          companyId,
          isDeleted: false,
          status: LeaseStatus.ACTIVE,
        },
        select: { id: true, unitId: true },
      }),
      tx.lease.findFirst({
        where: {
          id: leaseIdB,
          companyId,
          isDeleted: false,
          status: LeaseStatus.ACTIVE,
        },
        select: { id: true, unitId: true },
      }),
    ]);

    if (!a || !b) {
      throw new Error("One or both leases were not found or are not active");
    }
    if (a.unitId !== unitIdA || b.unitId !== unitIdB) {
      throw new Error("Lease units changed; refresh and try again");
    }
    // brief 14 D (R10-D2): each Lease lands on the other's Unit; a live hold for someone else on either refuses the swap.
    await assertUnitNotHeldForOthers(tx, { companyId, unitId: unitIdB, startDate: leaseA.startDate, lastDay: leaseLastDay(leaseA), personIds: await leasePersonIdsOf(tx, companyId, leaseIdA) });
    await assertUnitNotHeldForOthers(tx, { companyId, unitId: unitIdA, startDate: leaseB.startDate, lastDay: leaseLastDay(leaseB), personIds: await leasePersonIdsOf(tx, companyId, leaseIdB) });

    // Two-step swap to avoid unique conflicts if any exist at app level;
    // Prisma MongoDB has no unique on (unitId + ACTIVE), but we still
    // clear A onto a temp path by writing B's unit only after A is moved.
    // Use a staging update: temporarily assign A to B's unit after parking
    // is unnecessary when there is no unique constraint — direct swap is fine.
    await tx.lease.update({
      where: { id: leaseIdA },
      data: { unitId: unitIdB },
    });
    await tx.lease.update({
      where: { id: leaseIdB },
      data: { unitId: unitIdA },
    });

    // Both Units stay occupied, but the occupant (tenant/owner) may differ.
    await syncUnitsOccupancy([unitIdA, unitIdB], tx);

    const [updatedA, updatedB] = await Promise.all([
      tx.lease.findFirst({
        where: { id: leaseIdA },
        include: leaseUnitChangeInclude,
      }),
      tx.lease.findFirst({
        where: { id: leaseIdB },
        include: leaseUnitChangeInclude,
      }),
    ]);

    if (!updatedA || !updatedB) {
      throw new Error("Failed to load leases after swap");
    }

    return { leaseA: updatedA, leaseB: updatedB };
  });
}
