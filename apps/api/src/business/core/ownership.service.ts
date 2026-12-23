import type { OccupancyType, Prisma } from "@prisma/client";
import { ensureOwnerPerson, isCompanySelfPerson } from "@/business/core/person.service";
import { syncOwnershipHistory } from "@/business/core/unit-history.service";
import { notifyOwnershipObservers } from "@/business/core/ownership-observers";
import { ConflictError } from "@/utils/errors";
import { standingSharesWithDesignatedHolder } from "@/business/core/ownership-shares";
import { formatBasisPointsPercent } from "@/business/core/basis-points";

/**
 * Core Ownership service: the ONLY code that writes Ownership (Phase 0 step 6; ADR-004, ADR-042).
 * `src/business/core/ownership-single-writer.test.ts` fails the build if anything else writes it.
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

/**
 * One buyer. A sole buyer takes 10000 (ownerShare may be left out). Joint buyers (brief 9 B1, D8;
 * ADR-004 as amended, R6-C-1) give `parts` (2:1, 1:1:1): their Owner's Shares are COMPUTED from the
 * parts by largest remainder with ties to the recorded `residualShareHolder`, and an `ownerShare`
 * given beside them must equal the computed one.
 */
export type TransferBuyer = { personId: string; ownerShare?: number; parts?: number };

export type OwnershipTransferInput = {
  companyId: string;
  unitId: string;
  /** The seller's Ownership ends on this day (exclusive) and the buyers' begin on it. */
  transferDate: Date;
  /** The buyers' Persons and Owner's Shares (basis points), summing to exactly 10000 (ADR-042). */
  buyers: TransferBuyer[];
  /** Joint buyers only (brief 9 B1, D8): the buyer's Person who carries a leftover basis point, recorded on every Ownership of the set. */
  residualShareHolder?: string | null;
  /** ADR-044. */
  authorisedByPersonId?: string | null;
  /** Stored on the Unit Events this writes (summary.context). */
  context?: Record<string, unknown>;
  /**
   * Brief 16 P3-A: the seller's Person, as the sale names it. Read for ONE thing: a Unit with no
   * active Ownership may still change hands when the seller is the Company's own Person (checked
   * here, against core's Person, never taken on the caller's word). The Company has no owner login,
   * so it never has an Ownership row; there is then nothing to end on the seller's side.
   */
  sellerPersonId?: string | null;
};

export type OwnershipRow = { ownershipId: string; personId: string | null; ownerId: string; ownerShare: number };
export type OwnershipTransferResult = {
  ended: OwnershipRow[];
  began: Array<OwnershipRow & { personId: string }>;
  /** Brief 9 B1 (D8): the recorded designated holder of a joint set; null for a sole buyer. */
  residualShareHolder: string | null;
};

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
  const shares = buyerShares(buyers, input.residualShareHolder ?? null);
  for (const b of shares.buyers) {
    if (!Number.isInteger(b.ownerShare) || b.ownerShare < 1 || b.ownerShare > OWNER_SHARE_WHOLE) {
      refuse("BAD_OWNER_SHARE", "Each buyer's share must be more than 0% and no more than 100%.", { buyer: b });
    }
  }
  const total = shares.buyers.reduce((n, b) => n + b.ownerShare, 0);
  if (total !== OWNER_SHARE_WHOLE) refuse("SHARES_DO_NOT_SUM", `The buyers' shares add up to ${formatBasisPointsPercent(total)}. They must add up to exactly 100%.`, { total });

  const active = await db.ownership.findMany({
    where: { unitId: input.unitId, companyId: input.companyId, isDeleted: false, isActive: true },
    select: { id: true, personId: true, ownerId: true, ownerShare: true, startDate: true },
    orderBy: { id: "asc" },
  });
  // Brief 16 P3-A: no Ownership to end is allowed only when the Company itself is the seller.
  if (!active.length && !(await isCompanySelfPerson(db, input.companyId, input.sellerPersonId))) {
    refuse("NO_RECORDED_SELLER", "The Unit has no active Ownership to transfer. Record its current Owner first.");
  }
  if (!active.length) {
    // The Company is the seller and the Unit has no Owner on record now. An EARLIER Owner's period
    // (ended, never deleted) must still lie wholly before the transfer date, as the seller's own
    // period would: two Ownerships may not cover one day.
    const earlier = await db.ownership.findMany({
      where: { unitId: input.unitId, companyId: input.companyId, isDeleted: false },
      select: { id: true, startDate: true, endDate: true },
    });
    const reaches = earlier.find((o) => o.startDate.getTime() >= input.transferDate.getTime() || !o.endDate || o.endDate.getTime() > input.transferDate.getTime());
    if (reaches) {
      refuse("TRANSFER_INSIDE_EARLIER_OWNERSHIP", "An earlier owner's time on this unit reaches past the transfer date. Choose a transfer date on or after the day that ownership ended.", {
        ownershipId: reaches.id,
        earlierStart: reaches.startDate.toISOString(),
        earlierEnd: reaches.endDate ? reaches.endDate.toISOString() : null,
      });
    }
  }
  // Brief 16 P3-A (ledger review F2): the Company itself cannot be the seller of a Unit that has an
  // Owner on record. Ending that Owner's Ownership by a sale they were no party to is refused.
  if (active.length && (await isCompanySelfPerson(db, input.companyId, input.sellerPersonId))) {
    refuse(
      "SELLER_NOT_RECORDED_OWNER",
      "This unit has an owner on record, and the sale names the company itself as the seller. The company cannot sell a unit that someone else owns. Correct the owner on record or the title chain first.",
      { sellerPersonId: input.sellerPersonId, recordedOwners: active.map((o) => o.personId) },
    );
  }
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
  const owners: Array<{ personId: string; ownerId: string; ownerShare: number; parts: number | null }> = [];
  for (const b of shares.buyers) {
    const p = byId.get(b.personId);
    if (!p || p.isDeleted || p.companyId !== input.companyId) refuse("BUYER_NOT_FOUND", "No live Person with that id in this company.", { personId: b.personId });
    const u = p!.userId ? loginOf.get(p!.userId) : undefined;
    // TEMPORARY GATE (round 6 R6-I-2, approved as temporary and to be labelled so). The real fix keys
    // owner money on personId (the step 5 remainder, R6-J-1). Until then the office cannot complete a
    // sale to a buyer who never signs in: a limitation to tell the client about.
    if (!u || u.isDeleted || u.role !== "PROPERTY_OWNER" || u.companyId !== input.companyId) {
      refuse(
        "BUYER_HAS_NO_OWNER_LOGIN",
        // Brief 16 P3-A: plain words for the office (the code and details are unchanged; the web's
        // "Give the buyer an owner login" button is keyed on the code).
        "The buyer has no owner login yet. A unit can only belong to someone who has one.",
        { personId: b.personId, login: u ? { role: u.role, isDeleted: u.isDeleted } : null, temporaryGate: "R6-I-2" },
      );
    }
    owners.push({ personId: b.personId, ownerId: u!.id, ownerShare: b.ownerShare, parts: b.parts });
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
        // ----- brief 9 B1 (D8): on every Ownership of a joint set; written as null for a sole buyer
        // (explicitly: `where: { x: null }` does not match a field that was never written).
        ownerShareParts: o.parts,
        residualShareHolder: shares.residualShareHolder,
      },
      select: { id: true },
    });
    began.push({ ownershipId: row.id, personId: o.personId, ownerId: o.ownerId, ownerShare: o.ownerShare });
  }
  // Unit History (ADR-012): OWNERSHIP_ENDED for each seller, OWNERSHIP_BEGAN for each buyer.
  await syncOwnershipHistory(db, input.unitId, { authorisedByPersonId: input.authorisedByPersonId ?? null, context: input.context });
  // #210: a Module follows this change of Owner as it follows openOwnership's: pm closes the seller's Management Mandate and
  // opens the buyer's, in this transaction. Joint buyers are left as they were: one open Mandate per Unit needs one Owner to
  // hold it, and which of them is not decided (#228).
  if (began.length === 1) {
    await notifyOwnershipObservers(db, { unitId: input.unitId, companyId: input.companyId, ownershipId: began[0].ownershipId, kind: "opened" });
  }
  return {
    ended: active.map((o) => ({ ownershipId: o.id, personId: o.personId, ownerId: o.ownerId, ownerShare: o.ownerShare ?? OWNER_SHARE_WHOLE })),
    began,
    residualShareHolder: shares.residualShareHolder,
  };
}

/**
 * Brief 9 B1, D8 (ADR-004 as amended; round 6 R6-C-1): joint ownership is switched on only for a
 * share set that records a `residualShareHolder` and is computed by largest remainder. The
 * computation is core/ownership-shares.ts, NOT utils/apportion.ts (the levy rotation): a standing
 * share never rotates. A sole buyer holds 10000 and records neither.
 */
function buyerShares(
  buyers: TransferBuyer[],
  residualShareHolder: string | null,
): { buyers: Array<{ personId: string; ownerShare: number; parts: number | null }>; residualShareHolder: string | null } {
  if (buyers.length === 1) {
    const b = buyers[0];
    return { buyers: [{ personId: b.personId, ownerShare: b.ownerShare ?? OWNER_SHARE_WHOLE, parts: null }], residualShareHolder: null };
  }
  if (!residualShareHolder) {
    refuse(
      "RESIDUAL_HOLDER_REQUIRED",
      "Joint Owners need a designated residual holder (residualShareHolder): the buyer who carries a basis point that does not divide, recorded on the Ownership (ADR-004).",
      { buyers: buyers.length },
    );
  }
  const holder = residualShareHolder as string;
  if (!buyers.some((b) => b.personId === holder)) {
    refuse("RESIDUAL_HOLDER_NOT_A_BUYER", "The designated residual holder must be one of the buyers.", { residualShareHolder: holder });
  }
  const noParts = buyers.filter((b) => !Number.isSafeInteger(b.parts) || (b.parts as number) < 1);
  if (noParts.length) {
    refuse(
      "SHARES_NOT_LARGEST_REMAINDER",
      "Joint Owner's Shares are computed by largest remainder from each buyer's parts (for example 1:1:1 for thirds), so the set can be reproduced from the record. Give every buyer whole parts of 1 or more.",
      { buyersWithoutParts: noParts.map((b) => b.personId) },
    );
  }
  const computed = standingSharesWithDesignatedHolder(
    buyers.map((b) => ({ key: b.personId, parts: b.parts as number })),
    holder,
  );
  const differs = buyers
    .map((b, i) => ({ personId: b.personId, given: b.ownerShare, computed: computed[i].basisPoints }))
    .filter((d) => d.given !== undefined && d.given !== d.computed);
  if (differs.length) {
    refuse(
      "SHARES_NOT_LARGEST_REMAINDER",
      "These Owner's Shares are not the largest-remainder split of the parts with ties to the designated holder. Leave ownerShare out to have it computed, or correct it.",
      { expected: computed.map((c) => ({ personId: c.key, parts: c.parts, ownerShare: c.basisPoints })), differs },
    );
  }
  return { buyers: computed.map((c) => ({ personId: c.key, ownerShare: c.basisPoints, parts: c.parts })), residualShareHolder: holder };
}
