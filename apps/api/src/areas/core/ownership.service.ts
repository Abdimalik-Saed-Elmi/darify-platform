import type { OccupancyType, Prisma } from "@prisma/client";
import { ensureOwnerPerson } from "@/areas/core/person.service";
import { syncOwnershipHistory } from "@/areas/core/unit-history.service";
import { notifyOwnershipObservers } from "@/areas/core/ownership-observers";
import { ConflictError } from "@/utils/errors";

/**
 * Core Ownership service: the ONLY code that writes Ownership (Phase 0 step 6; ADR-004, ADR-042).
 * `src/areas/core/ownership-single-writer.test.ts` fails the build if anything else writes it.
 *
 * Behaviour is today's, unchanged (Phase 0 changes structure, not behaviour):
 *   - one active Ownership per Unit: opening an active one closes the others at its start date;
 *   - every Ownership carries `ownerShare` = 100% (OWNER_SHARE_WHOLE). Joint ownership is allowed by
 *     the model, but nothing switches it on until PM's joint-owner rules are built (ADR-004);
 *   - `personId` is the Owner's core Person, beside `ownerId` (the owner's login), not in its place.
 *
 * Owner's Share is stored as an integer number of basis points (1/100 of a percent), so 10000 is
 * 100% and the shares of a Unit's concurrent Owners can be checked to sum to exactly 10000 with
 * integer arithmetic. Prisma's MongoDB connector has no Decimal and a Float cannot sum exactly
 * (the reason ADR-010 stores money as integer minor units).
 *
 * Core: imports nothing from a module. Callers that keep module caches (pm's occupancy) refresh
 * them themselves after calling in.
 */

type Db = Prisma.TransactionClient;

/** 100% in basis points. */
export const OWNER_SHARE_WHOLE = 10_000;

export type OpenOwnershipInput = {
  unitId: string;
  companyId: string;
  ownerId: string;
  startDate: Date;
  endDate?: Date | null;
  isActive?: boolean;
};

/** Opens an Ownership. When it is active, every other active Ownership of the Unit ends at its start date. */
export async function openOwnership(db: Db, input: OpenOwnershipInput): Promise<{ id: string }> {
  const isActive = input.isActive !== false;
  if (isActive) {
    await db.ownership.updateMany({
      where: { unitId: input.unitId, companyId: input.companyId, isDeleted: false, isActive: true },
      data: { isActive: false, endDate: input.startDate },
    });
  }
  const personId = await ensureOwnerPerson(db, input.ownerId);
  const created = await db.ownership.create({
    data: {
      unitId: input.unitId,
      companyId: input.companyId,
      ownerId: input.ownerId,
      startDate: input.startDate,
      endDate: input.endDate ?? undefined,
      isActive,
      ownerShare: OWNER_SHARE_WHOLE,
      ...(personId ? { personId } : {}),
    },
    select: { id: true },
  });
  // Phase 0 step 7: Unit History (ADR-012). Writes OWNERSHIP_ENDED for the one closed above and
  // OWNERSHIP_BEGAN for this one. No staff member has a Person, so authorisedByPersonId stays null.
  await syncOwnershipHistory(db, input.unitId);
  // Phase 0 step 8 (ADR-025): pm's Management Mandate follows the Ownership (ownership-observers.ts).
  await notifyOwnershipObservers(db, { unitId: input.unitId, companyId: input.companyId, ownershipId: created.id, kind: "opened" });
  return created;
}

export type OwnershipChange = {
  startDate?: Date;
  endDate?: Date | null;
  isActive?: boolean;
  /** Soft delete, as today. An Ownership row is never removed. */
  isDeleted?: boolean;
};

/** Changes an Ownership's dates, active flag or soft-delete flag. Keys left undefined are untouched. */
export async function changeOwnership(db: Db, ownershipId: string, change: OwnershipChange): Promise<void> {
  const data: Prisma.OwnershipUpdateInput = {};
  if (change.startDate !== undefined) data.startDate = change.startDate;
  if (change.endDate !== undefined) data.endDate = change.endDate;
  if (change.isActive !== undefined) data.isActive = change.isActive;
  if (change.isDeleted !== undefined) data.isDeleted = change.isDeleted;
  const row = await db.ownership.update({ where: { id: ownershipId }, data, select: { unitId: true, companyId: true } });
  // Phase 0 step 7: Unit History (ADR-012): an end, or a CORRECTION for any other change.
  await syncOwnershipHistory(db, row.unitId);
  // Phase 0 step 8 (ADR-025): the Mandate mirrors the change.
  await notifyOwnershipObservers(db, { unitId: row.unitId, companyId: row.companyId, ownershipId, kind: "changed" });
}

/**
 * Writes the Occupancy cache on a Unit's active Ownerships. The cache is pm's (ADR-005) and leaves
 * Ownership in step 9; until then pm's single cache writer (`syncUnitOccupancy`) writes it here.
 */
export async function writeOwnershipOccupancyCache(db: Db, unitId: string, occupancyType: OccupancyType): Promise<void> {
  await db.ownership.updateMany({
    where: { unitId, isActive: true, isDeleted: false, occupancyType: { not: occupancyType } },
    data: { occupancyType },
  });
}

// ---------------------------------------------------------------- brief 8 section I: a sale

/** Why a change of Owner by sale was refused. Thrown before anything is written. */
export class OwnershipTransferRefused extends ConflictError {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "OwnershipTransferRefused";
  }
}

export type TransferBuyer = { personId: string; ownerShare: number };

export type OwnershipTransferInput = {
  companyId: string;
  unitId: string;
  /** The seller's Ownership ends on this day (exclusive) and the buyers' begin on it. */
  transferDate: Date;
  /** The buyers' Persons and Owner's Shares (basis points), summing to exactly 10000 (ADR-042). */
  buyers: TransferBuyer[];
  /** ADR-044. */
  authorisedByPersonId?: string | null;
  /** Stored on the Unit Events this writes (summary.context). */
  context?: Record<string, unknown>;
};

export type OwnershipRow = { ownershipId: string; personId: string | null; ownerId: string; ownerShare: number };
export type OwnershipTransferResult = { ended: OwnershipRow[]; began: Array<OwnershipRow & { personId: string }> };

/**
 * A change of Owner by sale (brief 8 section I; ADR-004: "any module may call it, sales at
 * completion"). Every active Ownership of the Unit ends on `transferDate`; each buyer's Person gets a
 * new Ownership from it, with its Owner's Share. Nothing is deleted. The seller's period and the
 * buyers' meet on the transfer date without overlapping ([start, end)), the shape openOwnership
 * already writes, so ADR-046 M6-Q1 attribution (ownership-periods.ts) reads both correctly.
 *
 * WHAT Ownership.ownerId FORCES. The buyer is a Person (ADR-003, ADR-026's Person-first direction),
 * but Ownership.ownerId is still a REQUIRED link to a User (ADR-003 kept it, with personId beside it)
 * and every pm reader of owner money (Owner Ledger, Owner Invoices, the owner portal) is keyed on it.
 * So a buyer must have an owner login (role PROPERTY_OWNER) before completion. A buyer with no
 * login, or with a tenant login, is refused rather than given a placeholder User (that would be a
 * fabricated identity) or a Person-only row (ownerId cannot be null). Making ownerId optional is a
 * schema change to a core model that every owner-money reader would have to handle: round 6.
 *
 * Joint buyers: the model allows them (ADR-004) and this writes them, with shares that sum to
 * exactly 10000. Whether a Module accepts them is the Module's rule (pm does not yet: ADR-004).
 */
function refuse(code: string, message: string, details: Record<string, unknown> = {}): never {
  throw new OwnershipTransferRefused(code, message, details);
}

export async function transferOwnership(db: Db, input: OwnershipTransferInput): Promise<OwnershipTransferResult> {
  const { buyers } = input;
  if (!buyers.length) refuse("NO_BUYER", "A sale needs at least one buyer.");
  const ids = buyers.map((b) => b.personId);
  if (new Set(ids).size !== ids.length) refuse("BUYER_TWICE", "A buyer appears twice.");
  for (const b of buyers) {
    if (!Number.isInteger(b.ownerShare) || b.ownerShare < 1 || b.ownerShare > OWNER_SHARE_WHOLE) {
      refuse("BAD_OWNER_SHARE", "Each Owner's Share is a whole number of basis points from 1 to 10000.", { buyer: b });
    }
  }
  const total = buyers.reduce((n, b) => n + b.ownerShare, 0);
  if (total !== OWNER_SHARE_WHOLE) refuse("SHARES_DO_NOT_SUM", "The buyers' Owner's Shares must sum to exactly 10000 (100%).", { total });

  const active = await db.ownership.findMany({
    where: { unitId: input.unitId, companyId: input.companyId, isDeleted: false, isActive: true },
    select: { id: true, personId: true, ownerId: true, ownerShare: true, startDate: true },
    orderBy: { id: "asc" },
  });
  if (!active.length) refuse("NO_RECORDED_SELLER", "The Unit has no active Ownership to transfer. Record its current Owner first.");
  const late = active.filter((o) => o.startDate.getTime() >= input.transferDate.getTime());
  if (late.length) {
    refuse("TRANSFER_BEFORE_SELLER", "The transfer date must be after the seller's Ownership began.", { sellerStart: late[0].startDate.toISOString() });
  }
  if (active.some((o) => o.personId && ids.includes(o.personId))) refuse("BUYER_IS_SELLER", "A buyer already owns the Unit.");

  const persons = await db.person.findMany({ where: { id: { in: ids } }, select: { id: true, companyId: true, isDeleted: true, userId: true } });
  const byId = new Map(persons.map((p) => [p.id, p]));
  const logins = await db.user.findMany({
    where: { id: { in: persons.map((p) => p.userId).filter((u): u is string => !!u) } },
    select: { id: true, role: true, companyId: true, isDeleted: true },
  });
  const loginOf = new Map(logins.map((u) => [u.id, u]));
  const owners: Array<{ personId: string; ownerId: string; ownerShare: number }> = [];
  for (const b of buyers) {
    const p = byId.get(b.personId);
    if (!p || p.isDeleted || p.companyId !== input.companyId) refuse("BUYER_NOT_FOUND", "No live Person with that id in this company.", { personId: b.personId });
    const u = p!.userId ? loginOf.get(p!.userId) : undefined;
    if (!u || u.isDeleted || u.role !== "PROPERTY_OWNER" || u.companyId !== input.companyId) {
      refuse(
        "BUYER_HAS_NO_OWNER_LOGIN",
        "The buyer has no owner login. An Ownership still links to a User (Ownership.ownerId), so create the buyer's owner login before completing the handover.",
        { personId: b.personId, login: u ? { role: u.role, isDeleted: u.isDeleted } : null },
      );
    }
    owners.push({ personId: b.personId, ownerId: u!.id, ownerShare: b.ownerShare });
  }

  for (const o of active) {
    await db.ownership.update({ where: { id: o.id }, data: { isActive: false, endDate: input.transferDate }, select: { id: true } });
  }
  const began: OwnershipTransferResult["began"] = [];
  for (const o of owners) {
    const row = await db.ownership.create({
      data: {
        unitId: input.unitId,
        companyId: input.companyId,
        ownerId: o.ownerId,
        personId: o.personId,
        ownerShare: o.ownerShare,
        startDate: input.transferDate,
        isActive: true,
      },
      select: { id: true },
    });
    began.push({ ownershipId: row.id, personId: o.personId, ownerId: o.ownerId, ownerShare: o.ownerShare });
  }
  // Unit History (ADR-012): OWNERSHIP_ENDED for each seller, OWNERSHIP_BEGAN for each buyer.
  await syncOwnershipHistory(db, input.unitId, { authorisedByPersonId: input.authorisedByPersonId ?? null, context: input.context });
  return {
    ended: active.map((o) => ({ ownershipId: o.id, personId: o.personId, ownerId: o.ownerId, ownerShare: o.ownerShare ?? OWNER_SHARE_WHOLE })),
    began,
  };
}
