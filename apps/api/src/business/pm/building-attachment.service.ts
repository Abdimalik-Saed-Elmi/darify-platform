import type { BuildingOwnerOrigin, Prisma } from "@prisma/client";
import { assertBuilding, attachBuildingRole, type BuildingUnit, detachBuildingRole, unitsOfBuilding } from "@/business/core/building-role.service";
import { assertCompanyAdmin, assertOwnerGiven, type BuildingOwnerActor } from "@/business/core/building-owner";
import { changeBuildingOwner, endBuildingOwner, openBuildingOwner, readBuildingOwners } from "@/business/core/building-owner.service";
import { recordBuildingPeriodCorrection } from "@/business/core/unit-history.service";
import { assertMayAttach, assertMayDetach, BuildingRoleRuleError, OPEN_SLOT, toUtcDayKey } from "@/business/core/building-roles";
import { UnitRoleRuleError } from "@/business/core/unit-roles";
import { companyTimeZone } from "@/platform/company-time-zone";
import { PM_START_CHANGE_REASON_MAX } from "@/business/pm/building-attachment.validation";
import { attachRentalUnit, correctRentalUnitStart, detachRentalUnit } from "@/business/pm/rental-unit.service";
import { claimUnitLetting, ensureUnitLettingGuard } from "@/business/pm/reservation/unit-letting-guard";
import { MONEY_EPSILON, ownerChangeBlockers } from "@/business/pm/unit-handover";
import { findActiveUnitOwnerId, OWNER_CHARGE_EXPENSE_REFERENCE, OWNER_CHARGE_SUPPLY_USAGE_REFERENCE } from "@/services/owner-charge.service";
import { getOwnerBalance } from "@/services/owner-ledger.service";
import { businessDateOf } from "@/utils/business-timezone";

/**
 * pm's building attachment (Brief 16 item 4; BRIEF-16-contracts.md section 2, ruling D1).
 * `PmBuildingAttachment` (`pm_building_attachments`) says "this Building is in Property Management
 * from effectiveFrom to effectiveTo", and nothing else. The ONLY writer of the table
 * (src/business/pm/building-attachment-single-writer.test.ts fails the build otherwise).
 *
 * Two layers in this file:
 *   - the table access for the PERIOD ROW (`openPmBuildingAttachment`, `closePmBuildingAttachment`,
 *     `listPmBuildingAttachmentPeriods`);
 *   - the bulk actions of contract 3.3 on top of it (`attachPmBuilding`, `changePmBuildingUnits`,
 *     `endPmBuilding`, `readPmBuildingPeriods`, and Brief 19's `changePmBuildingStart`, the one
 *     write that moves a period's start, as a recorded correction). Which Units are in Property Management is ALWAYS
 *     the per-unit role table (`RentalUnit`, rental-unit.service.ts): the bulk actions attach and
 *     detach Units only through the existing `attachRentalUnit` / `detachRentalUnit`, which write
 *     the Unit Events;
 *   - no existing Building has a row: nothing backfills it (ruling D2), and no mandate, lease, fee
 *     setting or staff assignment reads or is written by it. Property Management does not move.
 *
 * Rows are never deleted: ending sets `effectiveTo` once, and attaching again is a new row. The rules
 * (one open period per Building, no overlap, UTC day keys) are the core building-attachment
 * service's, shared with sales and assoc. No Unit Event is written here. Callers pass a transaction.
 *
 * One open period per Building is also held by the database (ledger review F1): `openSlot` under a
 * unique index (core building-roles.ts, `OPEN_SLOT`). The period row is the FIRST write of the tick,
 * so a tick the index refuses has attached no Unit.
 */

type Db = Prisma.TransactionClient;

export type OpenPmBuildingAttachment = {
  companyId: string;
  buildingId: string;
  effectiveFrom: Date;
  byUserId?: string | null;
  /**
   * Whether an owner is being recorded WITH this period, which is what `ownerOrigin` says on the row.
   * It is a parameter and not the constant `RECORDED`, because this function can be called on its own
   * (a test, a future job) and a row that claimed RECORDED with no `PmBuildingOwner` row behind it
   * would be the one pair the field exists to make impossible. `attachPmBuilding` passes true in the
   * same breath as it writes the owner; left out, the row says NOT_ASKED, which is then true of it.
   */
  ownerRecorded?: boolean;
};
export type ClosePmBuildingAttachment = { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null };

/** Every period of the Building in Property Management, closed ones included, oldest first. */
export const listPmBuildingAttachmentPeriods = (db: Db, companyId: string, buildingId: string) =>
  db.pmBuildingAttachment.findMany({ where: { companyId, buildingId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });

export async function openPmBuildingAttachment(db: Db, args: OpenPmBuildingAttachment) {
  return attachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "PM_BUILDING_ATTACHMENT", effectiveFrom: args.effectiveFrom }, {
    periods: () => listPmBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    create: (effectiveFrom) =>
      db.pmBuildingAttachment.create({
        data: {
          companyId: args.companyId,
          buildingId: args.buildingId,
          effectiveFrom,
          effectiveTo: null,
          openSlot: OPEN_SLOT,
          ownerOrigin: args.ownerRecorded ? "RECORDED" : "NOT_ASKED",
          attachedByUserId: args.byUserId ?? null,
          detachedByUserId: null,
        },
      }),
  });
}

export async function closePmBuildingAttachment(db: Db, args: ClosePmBuildingAttachment) {
  return detachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "PM_BUILDING_ATTACHMENT", effectiveTo: args.effectiveTo }, {
    periods: () => listPmBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    // The slot is freed in the write that ends the period: a closed row holds its own id (ledger review F1).
    close: (id, effectiveTo) => db.pmBuildingAttachment.update({ where: { id }, data: { effectiveTo, openSlot: id, ...(args.byUserId ? { detachedByUserId: args.byUserId } : {}) } }),
  });
}

// ---------------------------------------------------------------------------------------------
// THE BUILDING'S OWNER (the owner's ruling of 18 November 2026, 21:10 section 5; BUILDINGS-AND-OWNERS
// section 10). `PmBuildingOwner` (`pm_building_owners`) says who owns the Building in Property
// Management over a period, and this file is its ONLY writer. The rules are core's
// (src/business/core/building-owner.ts): one open period per Building, a change closes the period on
// record and opens a new one, nothing is edited or deleted, the actor must be the Company's
// administrator and the Person must be this Company's and live. Core is handed the three table
// callbacks below and names no table of ours.
//
// It is DATED here and nowhere else (section 10.4), because Property Management is the only business
// whose money is computed from who the owner was on a day. NOTHING COMPUTES MONEY FROM IT YET: see
// the note at the head of `recordPmBuildingOwner`.
// ---------------------------------------------------------------------------------------------

/** Every owner period of the Building in Property Management, closed ones included, oldest first. */
export const listPmBuildingOwnerPeriods = (db: Db, companyId: string, buildingId: string) =>
  db.pmBuildingOwner.findMany({ where: { companyId, buildingId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });

/** The three callbacks core's owner service runs inside the caller's transaction. */
const ownerTable = (db: Db, companyId: string, buildingId: string) => ({
  periods: () => listPmBuildingOwnerPeriods(db, companyId, buildingId),
  create: (ownerPersonId: string, effectiveFrom: Date, byUserId: string | null) =>
    db.pmBuildingOwner.create({
      data: { companyId, buildingId, ownerPersonId, effectiveFrom, effectiveTo: null, openSlot: OPEN_SLOT, recordedByUserId: byUserId, endedByUserId: null },
    }),
  // The slot is freed in the write that ends the period: a closed row holds its own id (ledger review F1).
  close: (id: string, effectiveTo: Date, byUserId: string | null) =>
    db.pmBuildingOwner.update({ where: { id }, data: { effectiveTo, openSlot: id, endedByUserId: byUserId } }),
});

/** The owner on record and the whole history, with each Person's name (contract 3.3's read shape). */
export const readPmBuildingOwners = (db: Db, companyId: string, buildingId: string) =>
  readBuildingOwners(db, { companyId, buildingId }, ownerTable(db, companyId, buildingId));

export type PmBuildingOwnerWrite = { companyId: string; buildingId: string; ownerPersonId: string; effectiveFrom: Date; actor: BuildingOwnerActor };

/**
 * Open the Building's FIRST owner period, in the caller's transaction, as the tick is made. The owner
 * is required with the attachment (`attachPmBuilding` calls this), so a Building in Property
 * Management always has somebody on record as its owner.
 *
 * WHAT IT IS NOT, STATED HERE BECAUSE THE DATES INVITE THE ASSUMPTION. No money is computed from this
 * row. The rent, the Service Fee and the Owner Invoice are computed from the Unit-level `Ownership`
 * and the Management Mandate's Representative Owner, and this row is NOT reconciled with either:
 * nothing stops a building-level owner disagreeing with the owners of its Units, and
 * `changePmBuildingOwner` closes no Mandate (ADR-025 governs a Unit's owner, not a building's). The
 * dates exist so that the history is there on the day something DOES read it - which is item D's
 * re-key or stage (b) of section 10.3, and is owned there, not here.
 */
export async function recordPmBuildingOwner(db: Db, args: PmBuildingOwnerWrite) {
  return openBuildingOwner(
    db,
    { companyId: args.companyId, buildingId: args.buildingId, kind: "PM_BUILDING_ATTACHMENT", ownerPersonId: args.ownerPersonId, effectiveFrom: args.effectiveFrom, actor: args.actor },
    ownerTable(db, args.companyId, args.buildingId),
  );
}

/**
 * Change the owner on record from `effectiveFrom`: the period on record ends on that day and a new
 * one opens on it (ADR-025's shape at building level). Nothing is edited and nothing is deleted, so
 * who owned the building last March stays answerable next March. The Units, their Leases, their
 * Mandates and every money row are untouched: a change of the building's owner is a change of record,
 * not a handover (a Unit's handover is unit-handover.ts and has its own rules and refusals).
 */
export async function changePmBuildingOwner(db: Db, args: PmBuildingOwnerWrite) {
  return changeBuildingOwner(
    db,
    { companyId: args.companyId, buildingId: args.buildingId, kind: "PM_BUILDING_ATTACHMENT", ownerPersonId: args.ownerPersonId, effectiveFrom: args.effectiveFrom, actor: args.actor },
    ownerTable(db, args.companyId, args.buildingId),
  );
}

// ---------------------------------------------------------------------------------------------
// The bulk actions (BRIEF-16-contracts.md section 3.3). Every one takes the caller's transaction.
// ---------------------------------------------------------------------------------------------

export type PmBuildingAttachmentRefusal =
  | "UNIT_NOT_IN_BUILDING"
  | "BUILDING_HAS_OPEN_LETTINGS"
  | "UNIT_HAS_OPEN_LETTINGS"
  | "CHANGE_BEFORE_ATTACHMENT"
  | "UNIT_LET_OUTSIDE_PROPERTY_MANAGEMENT"
  // Brief 19: the start-date correction.
  | "START_DATE_UNCHANGED"
  | "START_MOVE_STRANDS_DOCUMENTS"
  | "START_MOVE_CLOSES_ENDED_ROLE"
  | "START_CHANGE_CANNOT_BE_RECORDED"
  | "REASON_REQUIRED";

/** A refusal of this file's own (409). The core rules refuse with `BuildingRoleRuleError` / `UnitRoleRuleError`. */
export class PmBuildingAttachmentError extends Error {
  readonly statusCode = 409;
  constructor(
    readonly code: PmBuildingAttachmentRefusal,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "PmBuildingAttachmentError";
  }
}

/** The contract's period shape (3.3 and 3.4): ISO strings, and the Units in Property Management over the period. */
export type PmBuildingPeriod = {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  unitCount: number;
  unitIds: string[];
  /** The owner whose period overlaps this one, and their name, for the screen (section 10.4: record them, SHOW them). */
  ownerPersonId: string | null;
  ownerName: string | null;
  ownerIsCompanySelf: boolean;
  ownerFrom: string | null;
  /**
   * RECORDED or NOT_ASKED (schema `BuildingOwnerOrigin`). It is returned so a screen can tell "nobody
   * was ever asked about this period" from "the owner went missing", which read the same before it
   * existed and is why ADR-023 and ADR-025 both put such a marker in the data.
   */
  ownerOrigin: BuildingOwnerOrigin;
};

const isOpen = (p: { effectiveTo?: Date | null }) => p.effectiveTo == null;
const listed = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/**
 * The law of the build (contract section 1): every unit id in a building-level call is a live Unit
 * of THIS Building, in this Company. Returns the named Units in Unit-number order; otherwise
 * `UNIT_NOT_IN_BUILDING`, naming the Units by number. Reads only: nothing is written before it.
 */
async function unitsNamedInBuilding(db: Db, companyId: string, buildingId: string, unitIds: readonly string[]): Promise<BuildingUnit[]> {
  const inBuilding = await unitsOfBuilding(db, companyId, buildingId);
  const wanted = new Set(unitIds);
  const known = new Set(inBuilding.map((u) => u.id));
  const outside = [...wanted].filter((id) => !known.has(id));
  if (outside.length) {
    // Named by number where the Unit is this Company's (another Building's, or a deleted one); an id
    // that is not this Company's Unit is never named.
    const theirs = await db.unit.findMany({ where: { id: { in: outside }, companyId }, select: { id: true, unitNumber: true } });
    const units = outside.map((id) => ({ unitId: id, unitNumber: theirs.find((u) => u.id === id)?.unitNumber ?? null }));
    const numbers = units.flatMap((u) => (u.unitNumber ? [u.unitNumber] : []));
    const unknown = units.length - numbers.length;
    const who = [...(numbers.length ? [`${numbers.length === 1 ? "Unit" : "Units"} ${listed(numbers)}`] : []), ...(unknown ? [`${unknown} unit${unknown === 1 ? "" : "s"} that could not be found`] : [])];
    throw new PmBuildingAttachmentError("UNIT_NOT_IN_BUILDING", `${listed(who)} ${units.length === 1 ? "is" : "are"} not in this building. Nothing was changed.`, { units });
  }
  return inBuilding.filter((u) => wanted.has(u.id));
}

/** The Units, of those given, that hold an open `RentalUnit` row. */
async function unitsWithOpenRentalUnit(db: Db, companyId: string, units: readonly BuildingUnit[]): Promise<Set<string>> {
  if (!units.length) return new Set();
  const rows = await db.rentalUnit.findMany({ where: { companyId, unitId: { in: units.map((u) => u.id) } }, select: { unitId: true, effectiveTo: true } });
  return new Set(rows.filter(isOpen).map((r) => r.unitId));
}

export type OpenLettingReason = "ACTIVE_OR_PENDING_LEASE" | "UNPAID_INVOICE" | "OWNER_BALANCE_NOT_PAID_OUT";
export type UnitOpenLettings = { unitId: string; unitNumber: string; reasons: OpenLettingReason[]; invoices: string[] };

const REASON_WORDS: Record<OpenLettingReason, string> = {
  ACTIVE_OR_PENDING_LEASE: "an active or pending lease",
  UNPAID_INVOICE: "an unpaid invoice",
  OWNER_BALANCE_NOT_PAID_OUT: "an owner balance not paid out",
};

/**
 * What still ties each Unit to Property Management on `on` (contract 3.3, round-10 default A14).
 * Empty: nothing. It writes nothing and decides no money: each test is a read PM already has.
 *   - a Lease that is ACTIVE or PENDING: the same test the handover listener applies (unit-handover.ts);
 *   - an unpaid Invoice: the handover's own read (`ownerChangeBlockers`, round 6 R6-I-1, RUN-DECISIONS
 *     I-6: any Invoice that is not cancelled with a balance, utility-only ones included), taken on both
 *     sides of `on`;
 *   - an owner balance not paid out: the Owner Ledger balance (`getOwnerBalance`) of the Unit's active
 *     Owner (`findActiveUnitOwnerId`). The Owner Ledger keeps ONE balance per Owner, not per Unit, so
 *     this refuses while the Company holds anything for that Owner, whichever Unit earned it.
 */
export async function openLettingsOfUnits(db: Db, args: { companyId: string; units: readonly BuildingUnit[]; on: Date }): Promise<UnitOpenLettings[]> {
  const { companyId, units } = args;
  if (!units.length) return [];
  const leases = await db.lease.findMany({
    where: { companyId, unitId: { in: units.map((u) => u.id) }, isDeleted: false, status: { in: ["ACTIVE", "PENDING"] } },
    select: { unitId: true },
  });
  const leased = new Set(leases.map((l) => l.unitId));
  const owed = new Map<string, boolean>();
  const out: UnitOpenLettings[] = [];
  for (const unit of units) {
    const reasons: OpenLettingReason[] = [];
    if (leased.has(unit.id)) reasons.push("ACTIVE_OR_PENDING_LEASE");
    const blockers = await ownerChangeBlockers(db, { companyId, unitId: unit.id, transferDate: args.on });
    const unpaid = [...blockers.openBeforeTransfer, ...blockers.issuedForLaterPeriods.filter((i) => i.balance > MONEY_EPSILON)];
    if (unpaid.length) reasons.push("UNPAID_INVOICE");
    const ownerId = await findActiveUnitOwnerId(db, companyId, unit.id);
    if (ownerId) {
      if (!owed.has(ownerId)) owed.set(ownerId, (await getOwnerBalance(ownerId, companyId, db)) > MONEY_EPSILON);
      if (owed.get(ownerId)) reasons.push("OWNER_BALANCE_NOT_PAID_OUT");
    }
    if (reasons.length) out.push({ unitId: unit.id, unitNumber: unit.unitNumber, reasons, invoices: unpaid.map((i) => i.invoiceNumber) });
  }
  return out;
}

export type LettingLeftOutReason = "ACTIVE_OR_PENDING_LEASE" | "HELD_RESERVATION";
export type UnitLettingLeftOut = { unitId: string; unitNumber: string; reasons: LettingLeftOutReason[] };

const LEFT_OUT_WORDS: Record<LettingLeftOutReason, string> = {
  ACTIVE_OR_PENDING_LEASE: "an active or pending lease",
  HELD_RESERVATION: "a held reservation",
};

/**
 * Brief 17, ledger review F5. Since Brief 17 a Unit with no role in a Building that has a Property
 * Management period is outside Property Management: not billed the Owner Service Charge, not on the
 * manager's lists, not in the occupancy reports. A Unit that is LET (an ACTIVE or PENDING Lease) or
 * RESERVED (a Reservation still HELD: its holding deposit is still with the Company) must therefore
 * never be left without a role: its rent and Service Fee would go on while everything else stopped.
 * Which of the given Units carry such a letting; reads only.
 */
export async function lettingsOnUnits(db: Db, companyId: string, units: readonly BuildingUnit[]): Promise<UnitLettingLeftOut[]> {
  if (!units.length) return [];
  const ids = units.map((u) => u.id);
  const leases = await db.lease.findMany({ where: { companyId, unitId: { in: ids }, isDeleted: false, status: { in: ["ACTIVE", "PENDING"] } }, select: { unitId: true } });
  const held = await db.reservation.findMany({ where: { companyId, unitId: { in: ids }, state: "HELD" }, select: { unitId: true } });
  const leased = new Set(leases.map((l) => l.unitId));
  const reserved = new Set(held.map((r) => r.unitId));
  return units.flatMap((u) => {
    const reasons: LettingLeftOutReason[] = [...(leased.has(u.id) ? ["ACTIVE_OR_PENDING_LEASE" as const] : []), ...(reserved.has(u.id) ? ["HELD_RESERVATION" as const] : [])];
    return reasons.length ? [{ unitId: u.id, unitNumber: u.unitNumber, reasons }] : [];
  });
}

const leftOutSentence = (found: readonly UnitLettingLeftOut[]) => found.map((u) => `Unit ${u.unitNumber} has ${listed(u.reasons.map((r) => LEFT_OUT_WORDS[r]))}`).join("; ");

const lettingsSentence = (open: readonly UnitOpenLettings[]) => open.map((u) => `Unit ${u.unitNumber} has ${listed(u.reasons.map((r) => REASON_WORDS[r]))}`).join("; ");

export type AttachPmBuilding = {
  companyId: string;
  buildingId: string;
  effectiveFrom: Date;
  unitIds: readonly string[];
  byUserId?: string | null;
  /**
   * THE OWNER, AND IT IS REQUIRED (the owner's ruling of 18 November 2026, 21:10 point 2). Required
   * HERE, in the service, and not only on the form: a background job, a bulk import or a second
   * controller never passes a request schema, and the column is optional only so the field could be
   * added to rows that already exist. `ownerPersonId` is the core Person the form chose - or the
   * Company's own Person, when "This company owns it" was clicked, which the controller resolves
   * through `resolveBuildingOwner` before it opens the transaction. `actor` is checked again by the
   * core write (the Company's administrator).
   */
  owner: { ownerPersonId: string; actor: BuildingOwnerActor };
};

/**
 * The Property Management tick on a Building (contract 3.3; round-10 default A13: the tick records
 * the dated attachment, and Mandates, Leases, fee settings and staff assignments are not touched).
 * Opens the period row and attaches, through `attachRentalUnit`, each named Unit that has no open
 * `RentalUnit` row. A Unit already in Property Management (a sale handover attached it) is left as
 * it is and counted. `unitIds` may be a subset of the Building's Units (four of ten).
 */
export async function attachPmBuilding(db: Db, args: AttachPmBuilding) {
  const { companyId, buildingId } = args;
  // The owner first, before a single read: a tick with nobody on record is not a tick we make. The
  // sentence is core's, so all three doors refuse in the same words (building-owner.ts).
  assertOwnerGiven("PM_BUILDING_ATTACHMENT", { ownerPersonId: args.owner?.ownerPersonId });
  await assertBuilding(db, companyId, buildingId);
  // Recording an owner is the Company's administrator's (core's rule, checked again by the write
  // below). Asserted HERE so it is refused before the first write rather than after one.
  //
  // WHY THE BUILDING IS CHECKED FIRST, and the reason is ADR-018 rather than secrecy: a call naming
  // another Company's building answered `BUILDING_NOT_FOUND` before this field existed, that answer is
  // recorded in the route characterisation, and this change is not the place to move it. (It leaks
  // nothing either way round: `companyId` comes from the token on every HTTP path, so the admin check
  // can only fail on the ROLE, and an earlier version of this comment claimed the reveal as the reason.
  // A reviewer took the weaker justification apart; the recorded refusal is the load-bearing one.)
  //
  // CORE ORDERS IT THE OTHER WAY - `openBuildingOwner` and `changeBuildingOwner` assert the actor and
  // then the Building - so the change-owner route refuses a cross-company call with NOT_COMPANY_ADMIN
  // while this one answers not-found. Both are safe; they are not the same rule, and that is said here
  // rather than left for somebody to find by probing two routes.
  assertCompanyAdmin(args.owner.actor, companyId, "PM_BUILDING_ATTACHMENT");
  const from = toUtcDayKey(args.effectiveFrom);
  const units = await unitsNamedInBuilding(db, companyId, buildingId, args.unitIds);
  const already = await unitsWithOpenRentalUnit(db, companyId, units);
  // Brief 17, ledger review F5: the tick may not leave a let or reserved Unit out. A Unit of the
  // Building that is not named and holds no role of its own (a sale handover's) would be outside
  // Property Management from this moment. Refused by name, before the first write.
  const named = new Set(units.map((u) => u.id));
  const notNamed = (await unitsOfBuilding(db, companyId, buildingId)).filter((u) => !named.has(u.id));
  const keptByOwnRole = await unitsWithOpenRentalUnit(db, companyId, notNamed);
  const leftOutLet = await lettingsOnUnits(db, companyId, notNamed.filter((u) => !keptByOwnRole.has(u.id)));
  if (leftOutLet.length) {
    throw new PmBuildingAttachmentError(
      "UNIT_LET_OUTSIDE_PROPERTY_MANAGEMENT",
      `${leftOutSentence(leftOutLet)}. A unit that is let or reserved cannot be left out of Property Management: include ${leftOutLet.length === 1 ? "it" : "them"}, or end the letting first. Nothing was changed.`,
      { units: leftOutLet },
    );
  }
  // `ownerRecorded` and the owner write below are one claim in two statements: the row says RECORDED
  // and the owner row is written, in this transaction, or neither happens.
  const attachment = await openPmBuildingAttachment(db, { companyId, buildingId, effectiveFrom: from, byUserId: args.byUserId, ownerRecorded: true });
  // The owner, in the same transaction as the period it belongs to: an attachment is never committed
  // without one. Second, not first, because the period row must be the tick's first write (its unique
  // index is what makes "one open period per building" a database guarantee).
  const owner = await recordPmBuildingOwner(db, { companyId, buildingId, ownerPersonId: args.owner.ownerPersonId.trim(), effectiveFrom: from, actor: args.owner.actor });
  const attached: string[] = [];
  for (const unit of units) {
    if (already.has(unit.id)) continue;
    await attachRentalUnit(db, { companyId, unitId: unit.id, effectiveFrom: from, byUserId: args.byUserId, context: { buildingAttachmentId: attachment.id } });
    attached.push(unit.id);
  }
  return { attachment, owner, attached, alreadyAttached: units.filter((u) => already.has(u.id)).map((u) => u.id), unitCount: units.length };
}

export type ChangePmBuildingUnits = { companyId: string; buildingId: string; effectiveFrom: Date; attach?: readonly string[]; detach?: readonly string[]; byUserId?: string | null };

/**
 * Add Units to, or take Units out of, Property Management under the Building's OPEN attachment
 * (contract 3.3). The period row itself is not written. A Unit is taken out only when nothing still
 * ties it to Property Management (`UNIT_HAS_OPEN_LETTINGS`, the same test as ending the Building).
 * Every check runs before the first write.
 */
export async function changePmBuildingUnits(db: Db, args: ChangePmBuildingUnits) {
  const { companyId, buildingId } = args;
  await assertBuilding(db, companyId, buildingId);
  const on = toUtcDayKey(args.effectiveFrom);
  const periods = await listPmBuildingAttachmentPeriods(db, companyId, buildingId);
  const attachment = periods.find(isOpen);
  if (!attachment) {
    throw periods.length
      ? new BuildingRoleRuleError("ALREADY_DETACHED", "This building's period in Property Management has already ended.")
      : new BuildingRoleRuleError("NOT_ATTACHED", "This building is not in Property Management.");
  }
  if (on.getTime() < attachment.effectiveFrom.getTime()) {
    throw new PmBuildingAttachmentError("CHANGE_BEFORE_ATTACHMENT", "A unit change cannot be dated before the building's period in Property Management began.", {
      attachmentId: attachment.id,
      effectiveFrom: attachment.effectiveFrom.toISOString(),
    });
  }
  const toAttach = await unitsNamedInBuilding(db, companyId, buildingId, args.attach ?? []);
  const toDetach = await unitsNamedInBuilding(db, companyId, buildingId, args.detach ?? []);
  const open = await openLettingsOfUnits(db, { companyId, units: toDetach, on });
  if (open.length) {
    throw new PmBuildingAttachmentError("UNIT_HAS_OPEN_LETTINGS", `${lettingsSentence(open)}. Settle that before taking ${open.length === 1 ? "the unit" : "these units"} out of Property Management. Nothing was changed.`, { units: open });
  }
  // Brief 17, ledger review F5: nor may a later edit take out a Unit whose reservation is still held
  // (a Lease is already refused above).
  const heldOut = (await lettingsOnUnits(db, companyId, toDetach)).filter((u) => u.reasons.includes("HELD_RESERVATION"));
  if (heldOut.length) {
    throw new PmBuildingAttachmentError(
      "UNIT_LET_OUTSIDE_PROPERTY_MANAGEMENT",
      `${leftOutSentence(heldOut)}. A unit that is let or reserved cannot be taken out of Property Management: refund, forfeit or convert the reservation first. Nothing was changed.`,
      { units: heldOut },
    );
  }
  const already = await unitsWithOpenRentalUnit(db, companyId, toAttach);
  const detached: string[] = [];
  for (const unit of toDetach) {
    await detachRentalUnit(db, { companyId, unitId: unit.id, effectiveTo: on, byUserId: args.byUserId, context: { buildingAttachmentId: attachment.id } });
    detached.push(unit.id);
  }
  const attached: string[] = [];
  for (const unit of toAttach) {
    if (already.has(unit.id)) continue;
    await attachRentalUnit(db, { companyId, unitId: unit.id, effectiveFrom: on, byUserId: args.byUserId, context: { buildingAttachmentId: attachment.id } });
    attached.push(unit.id);
  }
  return { attachment, attached, alreadyAttached: toAttach.filter((u) => already.has(u.id)).map((u) => u.id), detached };
}

export type EndPmBuilding = {
  companyId: string;
  buildingId: string;
  effectiveTo: Date;
  byUserId?: string | null;
  /**
   * Who is ending it. Required because ending the period also ends the OWNER period (one fact, one
   * day), and that write is the Company's administrator's. Optional-looking callers do not exist: the
   * controller has the actor, and so does every test.
   */
  actor: BuildingOwnerActor;
};

/**
 * End the Building's period in Property Management (contract 3.3; round-10 default A14: ending is
 * refused while there is open business). Refused `BUILDING_HAS_OPEN_LETTINGS`, naming the Units and
 * the reasons, while any Unit of the Building that is in Property Management has open lettings
 * (`openLettingsOfUnits`). Otherwise the Building's open `RentalUnit` rows are detached through
 * `detachRentalUnit` and the period row is closed. Nothing is deleted.
 */
export async function endPmBuilding(db: Db, args: EndPmBuilding) {
  const { companyId, buildingId } = args;
  await assertBuilding(db, companyId, buildingId);
  const to = toUtcDayKey(args.effectiveTo);
  // The core rule first (not attached, already ended, an end before the start), before any other read.
  assertMayDetach("PM_BUILDING_ATTACHMENT", await listPmBuildingAttachmentPeriods(db, companyId, buildingId), to);
  const inBuilding = await unitsOfBuilding(db, companyId, buildingId);
  const inPm = await unitsWithOpenRentalUnit(db, companyId, inBuilding);
  const units = inBuilding.filter((u) => inPm.has(u.id));
  const open = await openLettingsOfUnits(db, { companyId, units, on: to });
  if (open.length) {
    throw new PmBuildingAttachmentError("BUILDING_HAS_OPEN_LETTINGS", `This building cannot leave Property Management yet: ${lettingsSentence(open)}. Nothing was changed.`, { units: open });
  }
  // Ending the period ends the OWNER period with it, and that write is the administrator's: refused
  // here, before the first write, rather than after the units have been detached.
  //
  // SAID OUT LOUD: this sits AFTER the open-lettings refusal, so a caller who is not an administrator
  // learns which of the building's units have an active lease, an unpaid invoice or an un-paid-out
  // owner balance before being refused. The route is ADMIN-only (the admin router's chain), so the
  // only way to reach it is to be one; the order is kept because the lettings refusal is this route's
  // recorded answer and moving it would change a refusal nobody asked to change.
  assertCompanyAdmin(args.actor, companyId, "PM_BUILDING_ATTACHMENT");
  const detached: string[] = [];
  for (const unit of units) {
    await detachRentalUnit(db, { companyId, unitId: unit.id, effectiveTo: to, byUserId: args.byUserId });
    detached.push(unit.id);
  }
  const attachment = await closePmBuildingAttachment(db, { companyId, buildingId, effectiveTo: to, byUserId: args.byUserId });
  // The owner period ends on the same day: an ended attachment must not still answer with an owner on
  // record, and a later re-tick would meet an open row and be refused. Nothing is deleted.
  const owner = await endBuildingOwner(
    db,
    { companyId, buildingId, kind: "PM_BUILDING_ATTACHMENT", effectiveTo: to, actor: args.actor },
    ownerTable(db, companyId, buildingId),
  );
  return { attachment, owner, detached };
}

/**
 * Every period of the Building in Property Management, oldest first, in the contract's shape (3.3,
 * and the building page read 3.4). `unitIds` are the Building's live Units with a `RentalUnit` row
 * overlapping the period (half-open on both sides), in Unit-number order. Read-only.
 */
export async function readPmBuildingPeriods(db: Db, companyId: string, buildingId: string): Promise<PmBuildingPeriod[]> {
  await assertBuilding(db, companyId, buildingId);
  const periods = await listPmBuildingAttachmentPeriods(db, companyId, buildingId);
  if (!periods.length) return [];
  const units = await unitsOfBuilding(db, companyId, buildingId);
  const rows = units.length ? await db.rentalUnit.findMany({ where: { companyId, unitId: { in: units.map((u) => u.id) } }, select: { unitId: true, effectiveFrom: true, effectiveTo: true } }) : [];
  const end = (d: Date | null | undefined) => (d == null ? Number.POSITIVE_INFINITY : d.getTime());
  // The owner periods of the same Building, matched to each attachment period by overlap: a change of
  // owner inside one period is the LAST owner whose period overlaps it, which is the owner on record.
  const owners = await readPmBuildingOwners(db, companyId, buildingId);
  return periods.map((p) => {
    const overlapping = new Set(rows.filter((r) => r.effectiveFrom.getTime() < end(p.effectiveTo) && p.effectiveFrom.getTime() < end(r.effectiveTo)).map((r) => r.unitId));
    const unitIds = units.filter((u) => overlapping.has(u.id)).map((u) => u.id);
    const owner =
      owners.periods.filter((o) => Date.parse(o.effectiveFrom) < end(p.effectiveTo) && p.effectiveFrom.getTime() < (o.effectiveTo ? Date.parse(o.effectiveTo) : Number.POSITIVE_INFINITY)).slice(-1)[0] ?? null;
    return {
      id: p.id,
      effectiveFrom: p.effectiveFrom.toISOString(),
      effectiveTo: p.effectiveTo ? p.effectiveTo.toISOString() : null,
      unitCount: unitIds.length,
      unitIds,
      ownerPersonId: owner?.ownerPersonId ?? null,
      ownerName: owner?.name ?? null,
      ownerIsCompanySelf: owner?.isCompanySelf ?? false,
      ownerFrom: owner?.effectiveFrom ?? null,
      ownerOrigin: p.ownerOrigin,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Brief 19: change the START of the open period (the owner's ruling of 13 November 2026).
// ---------------------------------------------------------------------------------------------

/** How many standing documents a refusal names in its sentence, and how many it lists in `details`. */
const STANDING_NAMED = 5;
const STANDING_LISTED = 50;

/** The caller may not correct a start: not this Company's administrator (403). */
export class PmBuildingAttachmentForbiddenError extends Error {
  readonly statusCode = 403;
  readonly code = "NOT_COMPANY_ADMIN";
  constructor(message: string) {
    super(message);
    this.name = "PmBuildingAttachmentForbiddenError";
  }
}

/** Who is asking. The route is ADMIN-only; the service checks again (a job or an import bypasses the route). */
export type PmBuildingStartActor = { userId: string; role: string; companyId?: string | null; name?: string | null };

export type ChangePmBuildingStart = { companyId: string; buildingId: string; effectiveFrom: Date; reason: string; actor: PmBuildingStartActor; now?: Date };

export type StandingDocumentKind = "OWNER_INVOICE" | "RENT_INVOICE" | "LEASE" | "RESERVATION" | "OWNER_CHARGED_EXPENSE" | "OWNER_CHARGED_SUPPLY_USAGE" | "OWNER_CHARGE" | "RENT_SCHEDULE";

/** Something already raised on a day that a later start would close: named in the refusal. */
export type StandingDocument = { kind: StandingDocumentKind; id: string; number: string | null; unitId: string; unitNumber: string; firstDay: string; label: string };

const STANDING_ORDER: readonly StandingDocumentKind[] = ["OWNER_INVOICE", "RENT_INVOICE", "LEASE", "RESERVATION", "OWNER_CHARGED_EXPENSE", "OWNER_CHARGED_SUPPLY_USAGE", "OWNER_CHARGE", "RENT_SCHEDULE"];

type RoleRow = { id: string; unitId: string; effectiveFrom: Date; effectiveTo?: Date | null };
/** A stretch of days a later start would put before the period, for one Unit (half-open): a moving role's old first day up to the new start, or the whole of a role that had already ended. */
type ClosedDays = { from: Date; to: Date };

const endOf = (d: Date | null | undefined) => (d == null ? Number.POSITIVE_INFINITY : d.getTime());
/** A row begun and ended on one date holds no day: it is never moved and overlaps nothing. */
const holdsDays = (r: { effectiveFrom: Date; effectiveTo?: Date | null }) => endOf(r.effectiveTo) > r.effectiveFrom.getTime();
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Everything the change needs to know, and every refusal that needs no document read. Reads only,
 * so it runs before the transaction (the guard documents are made from it) and again inside it.
 *
 * WHICH ROLES MOVE (the owner: "the units ticked with the building"; a Unit added later keeps its
 * own date):
 *   - EARLIER: every role of the Building's live Units that began ON the period's old start, open or
 *     since ended. A role that began on any other day is not touched.
 *   - LATER: every role that began on or after the old start and BEFORE the new one (the ones ticked
 *     with the Building, and the ones added later that the new start would pass) and that still runs
 *     on the new start. Each moves to the new start. A role that began on or after the new start
 *     keeps its date. A role of this period that had already ended on or before the new start
 *     (`endedBefore`) is never re-dated, shortened or deleted; it is JUDGED with the others
 *     (ledger review F1): what stands on its days is named, and while it exists the later start
 *     is refused.
 *   - a role that began BEFORE the old start (a sale handover's, older than the tick) never moves.
 */
async function planPmBuildingStartChange(db: Db, args: ChangePmBuildingStart) {
  const { companyId, buildingId, actor } = args;
  if (!actor || actor.role !== "ADMIN" || !actor.companyId || actor.companyId !== companyId) {
    throw new PmBuildingAttachmentForbiddenError("Only the company's administrator can change the start date of a period in Property Management.");
  }
  const reason = typeof args.reason === "string" ? args.reason.trim() : "";
  if (!reason || reason.length > PM_START_CHANGE_REASON_MAX) {
    throw new PmBuildingAttachmentError("REASON_REQUIRED", `Give the reason for changing the start date (at most ${PM_START_CHANGE_REASON_MAX} characters).`);
  }
  await assertBuilding(db, companyId, buildingId);
  const to = toUtcDayKey(args.effectiveFrom);
  const periods = await listPmBuildingAttachmentPeriods(db, companyId, buildingId);
  const attachment = periods.find(isOpen);
  if (!attachment) {
    throw periods.length
      ? new BuildingRoleRuleError("ALREADY_DETACHED", "This building's period in Property Management has already ended.")
      : new BuildingRoleRuleError("NOT_ATTACHED", "This building is not in Property Management.");
  }
  const from = attachment.effectiveFrom;
  if (to.getTime() === from.getTime()) {
    throw new PmBuildingAttachmentError("START_DATE_UNCHANGED", `This building's period in Property Management already starts on ${dayOf(from)}. Nothing was changed.`, {
      attachmentId: attachment.id,
      effectiveFrom: from.toISOString(),
    });
  }
  const earlier = to.getTime() < from.getTime();
  // EARLIER may not run back into a closed period of this Building: the core rule and its own words.
  if (earlier) assertMayAttach("PM_BUILDING_ATTACHMENT", periods.filter((p) => !isOpen(p)), to);

  const units = await unitsOfBuilding(db, companyId, buildingId);
  const rows: RoleRow[] = units.length
    ? await db.rentalUnit.findMany({
        where: { companyId, unitId: { in: units.map((u) => u.id) } },
        select: { id: true, unitId: true, effectiveFrom: true, effectiveTo: true },
        orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }],
      })
    : [];
  const moving = rows.filter((r) => {
    if (!holdsDays(r)) return false;
    const began = r.effectiveFrom.getTime();
    if (earlier) return began === from.getTime();
    return began >= from.getTime() && began < to.getTime() && endOf(r.effectiveTo) > to.getTime();
  });

  // Ledger review F1: the roles of this period (begun on or after its old start) that hold a day
  // before a LATER start and had already ended by it. They do not move; they are judged.
  const endedBefore = earlier ? [] : rows.filter((r) => holdsDays(r) && r.effectiveFrom.getTime() >= from.getTime() && r.effectiveFrom.getTime() < to.getTime() && endOf(r.effectiveTo) <= to.getTime());

  // Ledger review F2: where the period's own correction is recorded, in every case. The Units of the
  // period: every live Unit holding a role with a day on or after the earlier of the two starts.
  // A period none of whose Units still holds such a role is recorded on every live Unit of the
  // Building. A Building with no live Unit at all has no history to write in: refused, not unrecorded.
  const horizon = Math.min(from.getTime(), to.getTime());
  const inPeriod = new Set(rows.filter((r) => holdsDays(r) && endOf(r.effectiveTo) > horizon).map((r) => r.unitId));
  const recordOn = inPeriod.size ? units.filter((u) => inPeriod.has(u.id)) : units;
  if (!recordOn.length) {
    throw new PmBuildingAttachmentError("START_CHANGE_CANNOT_BE_RECORDED", "This building has no unit, so the correction could not be recorded in any unit's history. Nothing was changed.");
  }

  if (earlier) {
    // A role moved earlier may not run back into an earlier role of its own Unit (the per-unit rule's
    // code), named by Unit, before anything is written: one clash refuses the whole change.
    const clashing = new Set(
      moving.filter((r) => rows.some((o) => o.id !== r.id && o.unitId === r.unitId && holdsDays(o) && to.getTime() < endOf(o.effectiveTo) && o.effectiveFrom.getTime() < endOf(r.effectiveTo))).map((r) => r.unitId),
    );
    if (clashing.size) {
      const numbers = units.filter((u) => clashing.has(u.id)).map((u) => u.unitNumber);
      throw new UnitRoleRuleError(
        "ATTACH_INSIDE_PAST_PERIOD",
        `${numbers.length === 1 ? "Unit" : "Units"} ${listed(numbers)} ${numbers.length === 1 ? "was" : "were"} in Property Management until a later date. Choose a date on or after that period ended. Nothing was changed.`,
      );
    }
  }
  return { attachment, from, to, earlier, reason, units, rows, moving, endedBefore, recordOn };
}

/**
 * What already stands on the days a LATER start would close, Unit by Unit. These are the documents
 * the Property Management rule gates (pm-unit-scope.ts; Brief 17 and Brief 18), each judged on the
 * day or days the rule judges it on:
 *   - an Owner Invoice (Owner Service Charge) line for the Unit: the first day of its period;
 *   - a rent Invoice of the Unit (rent, deposit or utility-only): its period, first to last day;
 *   - a Lease on the Unit: its first day to the last day rent runs on it (for ever with no end date);
 *   - a Reservation of the Unit: its held days;
 *   - an Owner Charge on the Unit's Owner Ledger, for an Expense or a Supply usage: the day of the
 *     work, as the Company's business day (the Expense's date, the usage's `usedAt`);
 *   - a Rent Schedule of such a Lease: its period.
 * What does NOT count, because it was withdrawn and stands on nothing: a CANCELLED Owner Invoice or
 * Invoice, a deleted Invoice, a CANCELLED or deleted Lease (and its schedules), a deleted Rent
 * Schedule, a REFUNDED Reservation (the deposit went back), an Owner Charge reversed on the ledger or
 * whose Expense was cancelled. A Lease that ran and is now TERMINATED or EXPIRED, a FORFEITED or
 * CONVERTED Reservation and a paid Invoice DO count: they happened on those days.
 * Reads only.
 */
async function documentsOnClosedDays(db: Db, companyId: string, units: readonly BuildingUnit[], closing: ReadonlyMap<string, readonly ClosedDays[]>): Promise<StandingDocument[]> {
  const ids = [...closing.keys()];
  if (!ids.length) return [];
  const numberOf = new Map(units.map((u) => [u.id, u.unitNumber]));
  const out: StandingDocument[] = [];
  /** The first closed day a document running from `first` to `last` (inclusive; null: for ever) stands on, if any. */
  const firstClosedDay = (unitId: string | null | undefined, first: Date, last: Date | null): Date | null => {
    const stretches = unitId ? closing.get(unitId) : undefined;
    if (!stretches) return null;
    const a = toUtcDayKey(first).getTime();
    const b = last ? toUtcDayKey(last).getTime() : Number.POSITIVE_INFINITY;
    const days = stretches.filter((c) => a < c.to.getTime() && b >= c.from.getTime()).map((c) => Math.max(a, c.from.getTime()));
    return days.length ? new Date(Math.min(...days)) : null;
  };
  const add = (kind: StandingDocumentKind, id: string, number: string | null, unitId: string, on: Date, label: (unit: string) => string) => {
    const unitNumber = numberOf.get(unitId) ?? "";
    out.push({ kind, id, number, unitId, unitNumber, firstDay: on.toISOString(), label: label(unitNumber) });
  };

  // Owner Invoices (the Owner Service Charge): a line is owed for the first day of its period.
  const lines = await db.ownerInvoiceLine.findMany({ where: { companyId, unitId: { in: ids } }, select: { id: true, unitId: true, periodStart: true, ownerInvoiceId: true } });
  const billed = lines.flatMap((l) => {
    const on = firstClosedDay(l.unitId, l.periodStart, l.periodStart);
    return on ? [{ line: l, on }] : [];
  });
  if (billed.length) {
    const ownerInvoices = await db.ownerInvoice.findMany({ where: { companyId, id: { in: [...new Set(billed.map((b) => b.line.ownerInvoiceId))] } }, select: { id: true, invoiceNumber: true, status: true } });
    const live = new Map(ownerInvoices.filter((i) => i.status !== "CANCELLED").map((i) => [i.id, i.invoiceNumber]));
    for (const { line, on } of billed) {
      const number = live.get(line.ownerInvoiceId);
      if (number) add("OWNER_INVOICE", line.ownerInvoiceId, number, line.unitId, on, (unit) => `Owner Invoice ${number} (Unit ${unit}, ${toUtcDayKey(line.periodStart).toISOString().slice(0, 7)})`);
    }
  }

  // Rent Invoices of the Unit.
  const invoices = await db.invoice.findMany({ where: { companyId, unitId: { in: ids }, isDeleted: false }, select: { id: true, unitId: true, invoiceNumber: true, status: true, periodStartDate: true, periodEndDate: true } });
  for (const i of invoices) {
    if (i.status === "CANCELLED") continue;
    const on = firstClosedDay(i.unitId, i.periodStartDate, i.periodEndDate);
    if (on) add("RENT_INVOICE", i.id, i.invoiceNumber, i.unitId, on, (unit) => `invoice ${i.invoiceNumber} (Unit ${unit})`);
  }

  // Leases on the Unit, and (below) their Rent Schedules.
  const leases = (
    await db.lease.findMany({
      where: { companyId, unitId: { in: ids }, isDeleted: false },
      select: { id: true, unitId: true, contractNumber: true, startDate: true, endDate: true, moveOutDate: true, terminatedAt: true, status: true },
    })
  ).filter((l) => l.status !== "CANCELLED");
  for (const l of leases) {
    // The last day rent runs (lease.service `leaseBilledLastDay`): for ever with no end date, unless
    // the Lease is over and says when it ended.
    const over = l.status === "TERMINATED" || l.status === "EXPIRED";
    const ended = l.moveOutDate ?? l.terminatedAt ?? null;
    const last = l.endDate ? (l.moveOutDate && l.moveOutDate.getTime() > l.endDate.getTime() ? l.moveOutDate : l.endDate) : over ? ended : null;
    const on = firstClosedDay(l.unitId, l.startDate, last);
    if (on) {
      const began = dayOf(toUtcDayKey(l.startDate));
      add("LEASE", l.id, l.contractNumber ?? null, l.unitId, on, (unit) => (l.contractNumber ? `lease ${l.contractNumber} (Unit ${unit}, from ${began})` : `the lease on Unit ${unit} from ${began}`));
    }
  }

  // Reservations of the Unit: held, or settled by a forfeit or a conversion. A refund undid the hold.
  const reservations = await db.reservation.findMany({ where: { companyId, unitId: { in: ids }, state: { in: ["HELD", "CONVERTED", "FORFEITED"] } }, select: { id: true, unitId: true, holdFrom: true, holdUntil: true } });
  for (const r of reservations) {
    const on = firstClosedDay(r.unitId, r.holdFrom, r.holdUntil);
    if (on) add("RESERVATION", r.id, null, r.unitId, on, (unit) => `the reservation on Unit ${unit} from ${dayOf(toUtcDayKey(r.holdFrom))} to ${dayOf(toUtcDayKey(r.holdUntil))}`);
  }

  // Owner Charges on the Owner Ledger: an Expense or a Supply usage charged to the Unit's owner.
  const charges = await db.ownerLedgerTransaction.findMany({
    where: { companyId, type: "OWNER_CHARGE", unitId: { in: ids }, isDeleted: false },
    select: { id: true, unitId: true, referenceType: true, referenceId: true, createdAt: true },
  });
  if (charges.length) {
    const timeZone = await companyTimeZone(db, companyId);
    const refs = (type: string) => [...new Set(charges.filter((c) => c.referenceType === type && c.referenceId).map((c) => c.referenceId as string))];
    const expenseIds = refs(OWNER_CHARGE_EXPENSE_REFERENCE);
    const usageIds = refs(OWNER_CHARGE_SUPPLY_USAGE_REFERENCE);
    const expenses = expenseIds.length ? await db.expense.findMany({ where: { companyId, id: { in: expenseIds } }, select: { id: true, title: true, expenseDate: true, createdAt: true, cancelledAt: true } }) : [];
    const usages = usageIds.length ? await db.inventoryUsage.findMany({ where: { companyId, id: { in: usageIds } }, select: { id: true, usedAt: true } }) : [];
    const seen = new Set<string>();
    for (const c of charges) {
      const unitId = c.unitId;
      if (!unitId) continue;
      const expense = c.referenceType === OWNER_CHARGE_EXPENSE_REFERENCE ? expenses.find((e) => e.id === c.referenceId) : undefined;
      const usage = c.referenceType === OWNER_CHARGE_SUPPLY_USAGE_REFERENCE ? usages.find((u) => u.id === c.referenceId) : undefined;
      if (expense?.cancelledAt) continue;
      // One Expense or usage may hold several ledger rows (an adjustment): it is named once per Unit.
      const key = `${unitId}:${expense ? `e:${expense.id}` : usage ? `u:${usage.id}` : `c:${c.id}`}`;
      if (seen.has(key)) continue;
      const worked = businessDateOf(expense ? (expense.expenseDate ?? expense.createdAt) : usage ? usage.usedAt : c.createdAt, timeZone);
      const on = firstClosedDay(unitId, worked, worked);
      if (!on) continue;
      seen.add(key);
      if (expense) add("OWNER_CHARGED_EXPENSE", expense.id, null, unitId, on, (unit) => `the owner-charged expense "${expense.title}" of ${dayOf(worked)} (Unit ${unit})`);
      else if (usage) add("OWNER_CHARGED_SUPPLY_USAGE", usage.id, null, unitId, on, (unit) => `the supply usage charged to the owner on ${dayOf(worked)} (Unit ${unit})`);
      else add("OWNER_CHARGE", c.id, null, unitId, on, (unit) => `an owner charge of ${dayOf(worked)} (Unit ${unit})`);
    }
  }

  // Rent Schedules of those Leases (one made by hand for a closed day is found here too).
  if (leases.length) {
    const unitOfLease = new Map(leases.map((l) => [l.id, l.unitId]));
    const schedules = await db.rentSchedule.findMany({ where: { companyId, leaseId: { in: leases.map((l) => l.id) }, isDeleted: false }, select: { id: true, leaseId: true, periodStartDate: true, periodEndDate: true } });
    for (const s of schedules) {
      const unitId = unitOfLease.get(s.leaseId);
      const on = firstClosedDay(unitId, s.periodStartDate, s.periodEndDate);
      if (on && unitId) add("RENT_SCHEDULE", s.id, null, unitId, on, (unit) => `the rent schedule for ${dayOf(toUtcDayKey(s.periodStartDate))} to ${dayOf(toUtcDayKey(s.periodEndDate))} (Unit ${unit})`);
    }
  }

  const unitOrder = new Map(units.map((u, i) => [u.id, i]));
  return out.sort(
    (a, b) => STANDING_ORDER.indexOf(a.kind) - STANDING_ORDER.indexOf(b.kind) || (unitOrder.get(a.unitId) ?? 0) - (unitOrder.get(b.unitId) ?? 0) || a.firstDay.localeCompare(b.firstDay) || a.id.localeCompare(b.id),
  );
}

/**
 * Before the transaction (as a Lease's writers do, unit-letting-guard.ts): the same checks, so a
 * refusal that needs no document read is answered without opening one, and, for a LATER start, the
 * letting-guard document of every Unit whose days would close is made sure of, so that inside the
 * transaction the claim is an update of an existing document. Writes nothing else.
 */
export async function preparePmBuildingStartChange(db: Db, args: ChangePmBuildingStart): Promise<void> {
  const plan = await planPmBuildingStartChange(db, args);
  if (plan.earlier) return;
  for (const unitId of new Set([...plan.moving, ...plan.endedBefore].map((r) => r.unitId))) await ensureUnitLettingGuard(db, args.companyId, unitId);
}

/** One Unit's days that a LATER start closed: what the handler reads again after the commit (ledger review F3). */
export type PmStartClosedDays = { unitId: string; from: Date; to: Date };

/**
 * Change the START of the Building's OPEN period in Property Management, with a reason (the owner's
 * ruling of 13 November 2026: "A mistyped start with no correction forces people into deleting and
 * recreating, which loses the history the whole design exists to keep").
 *
 *   - EARLIER opens days and invalidates nothing: allowed. Refused only where it would run back into
 *     an earlier closed period of the Building, or an earlier role of one of the Units that move
 *     (`ATTACH_INSIDE_PAST_PERIOD`). No ownership test is added: the charge run already requires
 *     that the owner held the Unit on the day it bills.
 *   - LATER closes days: refused, naming them, while anything already raised stands on the days it
 *     would put before the period (`START_MOVE_STRANDS_DOCUMENTS`, `documentsOnClosedDays`). EVERY
 *     role of this period with a day before the new start is judged (ledger review F1): the ones
 *     that move, and the ones that had already ended. A role that had already ended is never
 *     deleted, shortened or re-dated; while one exists the later start is refused, by Unit
 *     (`START_MOVE_CLOSES_ENDED_ROLE`), even with nothing standing on it. With neither it is allowed.
 *   - the same date is refused (`START_DATE_UNCHANGED`); only an open period is corrected.
 *
 * What is written, in the caller's transaction: the period row's start (the first write); a
 * CORRECTION Unit Event of the PERIOD on every Unit of the period, moved or not (ledger review F2:
 * the append-only record of who, the old start, the new start and the reason, in every case); then
 * each role that moves, through `correctRentalUnitStart`, which appends the role's own CORRECTION.
 * Nothing is deleted or re-created; no Mandate, Lease, fee setting, staff assignment or money row is
 * written; Real Estate and Association are not read.
 *
 * Guarded as the neighbouring writes are: the period row and each role row are written, so a
 * concurrent end, unit removal or second correction conflicts on the same document; for a LATER
 * start each Unit whose days close has its letting guard claimed BEFORE the documents are read, so a
 * Lease or a Reservation written for it at the same moment conflicts with this transaction. An Owner
 * Invoice or an Owner Charge raised at the same moment claims no guard: the caller reads the closed
 * days again after the commit (`documentsStrandedByPmStartChange`, ledger review F3).
 */
export async function changePmBuildingStart(db: Db, args: ChangePmBuildingStart) {
  const { companyId, actor } = args;
  const { attachment, from, to, earlier, reason, units, rows, moving, endedBefore, recordOn } = await planPmBuildingStartChange(db, args);
  const numberOf = new Map(units.map((u) => [u.id, u.unitNumber]));

  // The days this change closes, Unit by Unit: what the handler reads again after the commit.
  const closed: PmStartClosedDays[] = earlier ? [] : moving.map((r) => ({ unitId: r.unitId, from: r.effectiveFrom, to }));
  if (!earlier) {
    const closing = new Map<string, ClosedDays[]>();
    const close = (unitId: string, days: ClosedDays) => closing.set(unitId, [...(closing.get(unitId) ?? []), days]);
    for (const r of moving) close(r.unitId, { from: r.effectiveFrom, to });
    // Ledger review F1: a role of this period that had already ended has days before the new start too.
    for (const r of endedBefore) close(r.unitId, { from: r.effectiveFrom, to: r.effectiveTo as Date });
    for (const unitId of closing.keys()) {
      await ensureUnitLettingGuard(db, companyId, unitId);
      await claimUnitLetting(db, companyId, unitId);
    }
    const standing = await documentsOnClosedDays(db, companyId, units, closing);
    if (standing.length) {
      const named = standing.slice(0, STANDING_NAMED).map((d) => d.label);
      const more = standing.length - named.length;
      const one = standing.length === 1;
      const latestAllowed = new Date(Math.min(...standing.map((d) => Date.parse(d.firstDay))));
      // Ledger review F9: a start on the old date is no later start at all, and not every document can be withdrawn.
      const remedy =
        latestAllowed.getTime() > from.getTime()
          ? `Cancel or reverse ${one ? "it" : "them"} first where that is possible, or choose a start date on or before ${dayOf(latestAllowed)}.`
          : `No later start date is possible unless ${one ? "it is" : "they are"} cancelled or reversed.`;
      throw new PmBuildingAttachmentError(
        "START_MOVE_STRANDS_DOCUMENTS",
        `The start date cannot be moved later, to ${dayOf(to)}: ${one ? "a document already stands" : `${standing.length} documents already stand`} on days before it that would no longer be in Property Management: ` +
          `${listed(more > 0 ? [...named, `${more} more`] : named)}. ${remedy} Nothing was changed.`,
        { effectiveFrom: from.toISOString(), requested: to.toISOString(), latestAllowed: latestAllowed.toISOString(), count: standing.length, documents: standing.slice(0, STANDING_LISTED) },
      );
    }
    if (endedBefore.length) {
      // Ledger review F1 (b): nothing stands on them, but the Unit WAS in Property Management on days
      // the new start would put before the period. An ended role is never deleted or re-dated to make
      // room, so the move is refused, by Unit, until the owner rules otherwise.
      const ended = units.flatMap((u) => endedBefore.filter((r) => r.unitId === u.id));
      const names = ended.map((r) => `Unit ${numberOf.get(r.unitId) ?? ""} (in from ${dayOf(r.effectiveFrom)}, out on ${dayOf(r.effectiveTo as Date)})`);
      const latestAllowed = new Date(Math.min(...ended.map((r) => r.effectiveFrom.getTime())));
      throw new PmBuildingAttachmentError(
        "START_MOVE_CLOSES_ENDED_ROLE",
        `The start date cannot be moved later, to ${dayOf(to)}: ${listed(names)} ${names.length === 1 ? "was" : "were"} in Property Management on days before it. ` +
          `A unit's ended time in Property Management is never deleted or shortened to make room. ` +
          `${latestAllowed.getTime() > from.getTime() ? `Choose a start date on or before ${dayOf(latestAllowed)}.` : "No later start date is possible for this period."} ` +
          // The owner's ruling A (14 November 2026): "a refusal that names the way forward is worth
          // three that only say no". The door was walked through the real services before it was
          // named here (building-start-change.b19.test.ts, "ruling A"): ending the period and
          // ticking again leaves both periods and both roles on record, with an honest gap between
          // them, and rewrites nothing. Ending is itself refused while a letting is still open,
          // which is why that condition is in the sentence rather than discovered afterwards.
          `To start later instead, end this building's period and tick it again from the later date: ` +
          `that keeps the ended time on record and leaves an honest gap, rather than rewriting it. ` +
          `Every letting on the building must be settled before its period can end. Nothing was changed.`,
        {
          effectiveFrom: from.toISOString(),
          requested: to.toISOString(),
          latestAllowed: latestAllowed.toISOString(),
          units: ended.map((r) => ({ unitId: r.unitId, unitNumber: numberOf.get(r.unitId) ?? null, effectiveFrom: r.effectiveFrom.toISOString(), effectiveTo: (r.effectiveTo as Date).toISOString() })),
        },
      );
    }
  }

  // The period row first: a concurrent end or correction of it conflicts here, before any Unit is written.
  const updated = await db.pmBuildingAttachment.update({ where: { id: attachment.id }, data: { effectiveFrom: to } });
  // Ledger review F2: the period's own correction, on every Unit of the period, whether its role moves or not.
  const movingUnits = new Set(moving.map((r) => r.unitId));
  for (const unit of recordOn) {
    await recordBuildingPeriodCorrection(db, {
      companyId,
      unitId: unit.id,
      kind: "PM_BUILDING_ATTACHMENT",
      attachmentId: attachment.id,
      previousEffectiveFrom: from,
      effectiveFrom: to,
      reason,
      unitRoleMoved: movingUnits.has(unit.id),
      byUserId: actor.userId,
      byUserName: actor.name ?? null,
      now: args.now,
    });
  }
  const moved: string[] = [];
  for (const unit of units) {
    for (const row of moving.filter((r) => r.unitId === unit.id)) {
      await correctRentalUnitStart(db, {
        companyId,
        unitId: unit.id,
        roleId: row.id,
        effectiveFrom: to,
        reason,
        byUserId: actor.userId,
        byUserName: actor.name ?? null,
        context: { buildingAttachmentId: attachment.id, correction: true },
        now: args.now,
      });
      if (!moved.includes(unit.id)) moved.push(unit.id);
    }
  }
  const stayed = new Set(rows.filter((r) => isOpen(r) && !moving.some((m) => m.id === r.id)).map((r) => r.unitId));
  return {
    attachment: updated,
    correction: true as const,
    direction: earlier ? ("EARLIER" as const) : ("LATER" as const),
    previousEffectiveFrom: from,
    effectiveFrom: to,
    reason,
    moved,
    kept: units.filter((u) => stayed.has(u.id) && !moved.includes(u.id)).map((u) => u.id),
    /** The Units whose history holds the period's correction. */
    recordedOn: recordOn.map((u) => u.id),
    closed,
  };
}

/**
 * Ledger review F3. An Owner Invoice, an owner-charged Expense or a Supply usage raised at the same
 * moment as a LATER start claims nothing this change writes, so it can commit beside it and stand on
 * a day that is now before the period. After the commit the caller reads the closed days again with
 * the same check; whatever is found is for an alarm, not a refusal: the change is already made.
 * Reads only.
 */
export async function documentsStrandedByPmStartChange(db: Db, args: { companyId: string; buildingId: string; closed: readonly PmStartClosedDays[] }): Promise<StandingDocument[]> {
  if (!args.closed.length) return [];
  const closing = new Map<string, ClosedDays[]>();
  for (const c of args.closed) closing.set(c.unitId, [...(closing.get(c.unitId) ?? []), { from: c.from, to: c.to }]);
  return documentsOnClosedDays(db, args.companyId, await unitsOfBuilding(db, args.companyId, args.buildingId), closing);
}
