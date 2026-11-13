import type { Prisma } from "@prisma/client";
import { assertBuilding, attachBuildingRole, type BuildingUnit, detachBuildingRole, unitsOfBuilding } from "@/areas/core/building-role.service";
import { assertMayDetach, BuildingRoleRuleError, OPEN_SLOT, toUtcDayKey } from "@/areas/core/building-roles";
import { attachRentalUnit, detachRentalUnit } from "@/areas/pm/rental-unit.service";
import { MONEY_EPSILON, ownerChangeBlockers } from "@/areas/pm/unit-handover";
import { findActiveUnitOwnerId } from "@/services/owner-charge.service";
import { getOwnerBalance } from "@/services/owner-ledger.service";

/**
 * pm's building attachment (Brief 16 item 4; BRIEF-16-contracts.md section 2, ruling D1).
 * `PmBuildingAttachment` (`pm_building_attachments`) says "this Building is in Property Management
 * from effectiveFrom to effectiveTo", and nothing else. The ONLY writer of the table
 * (src/areas/pm/building-attachment-single-writer.test.ts fails the build otherwise).
 *
 * Two layers in this file:
 *   - the table access for the PERIOD ROW (`openPmBuildingAttachment`, `closePmBuildingAttachment`,
 *     `listPmBuildingAttachmentPeriods`);
 *   - the bulk actions of contract 3.3 on top of it (`attachPmBuilding`, `changePmBuildingUnits`,
 *     `endPmBuilding`, `readPmBuildingPeriods`). Which Units are in Property Management is ALWAYS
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

export type OpenPmBuildingAttachment = { companyId: string; buildingId: string; effectiveFrom: Date; byUserId?: string | null };
export type ClosePmBuildingAttachment = { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null };

/** Every period of the Building in Property Management, closed ones included, oldest first. */
export const listPmBuildingAttachmentPeriods = (db: Db, companyId: string, buildingId: string) =>
  db.pmBuildingAttachment.findMany({ where: { companyId, buildingId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });

export async function openPmBuildingAttachment(db: Db, args: OpenPmBuildingAttachment) {
  return attachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "PM_BUILDING_ATTACHMENT", effectiveFrom: args.effectiveFrom }, {
    periods: () => listPmBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    create: (effectiveFrom) =>
      db.pmBuildingAttachment.create({
        data: { companyId: args.companyId, buildingId: args.buildingId, effectiveFrom, effectiveTo: null, openSlot: OPEN_SLOT, attachedByUserId: args.byUserId ?? null, detachedByUserId: null },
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
// The bulk actions (BRIEF-16-contracts.md section 3.3). Every one takes the caller's transaction.
// ---------------------------------------------------------------------------------------------

export type PmBuildingAttachmentRefusal = "UNIT_NOT_IN_BUILDING" | "BUILDING_HAS_OPEN_LETTINGS" | "UNIT_HAS_OPEN_LETTINGS" | "CHANGE_BEFORE_ATTACHMENT" | "UNIT_LET_OUTSIDE_PROPERTY_MANAGEMENT";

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
export type PmBuildingPeriod = { id: string; effectiveFrom: string; effectiveTo: string | null; unitCount: number; unitIds: string[] };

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

export type AttachPmBuilding = { companyId: string; buildingId: string; effectiveFrom: Date; unitIds: readonly string[]; byUserId?: string | null };

/**
 * The Property Management tick on a Building (contract 3.3; round-10 default A13: the tick records
 * the dated attachment, and Mandates, Leases, fee settings and staff assignments are not touched).
 * Opens the period row and attaches, through `attachRentalUnit`, each named Unit that has no open
 * `RentalUnit` row. A Unit already in Property Management (a sale handover attached it) is left as
 * it is and counted. `unitIds` may be a subset of the Building's Units (four of ten).
 */
export async function attachPmBuilding(db: Db, args: AttachPmBuilding) {
  const { companyId, buildingId } = args;
  await assertBuilding(db, companyId, buildingId);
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
  const attachment = await openPmBuildingAttachment(db, { companyId, buildingId, effectiveFrom: from, byUserId: args.byUserId });
  const attached: string[] = [];
  for (const unit of units) {
    if (already.has(unit.id)) continue;
    await attachRentalUnit(db, { companyId, unitId: unit.id, effectiveFrom: from, byUserId: args.byUserId, context: { buildingAttachmentId: attachment.id } });
    attached.push(unit.id);
  }
  return { attachment, attached, alreadyAttached: units.filter((u) => already.has(u.id)).map((u) => u.id), unitCount: units.length };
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

export type EndPmBuilding = { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null };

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
  const detached: string[] = [];
  for (const unit of units) {
    await detachRentalUnit(db, { companyId, unitId: unit.id, effectiveTo: to, byUserId: args.byUserId });
    detached.push(unit.id);
  }
  const attachment = await closePmBuildingAttachment(db, { companyId, buildingId, effectiveTo: to, byUserId: args.byUserId });
  return { attachment, detached };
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
  return periods.map((p) => {
    const overlapping = new Set(rows.filter((r) => r.effectiveFrom.getTime() < end(p.effectiveTo) && p.effectiveFrom.getTime() < end(r.effectiveTo)).map((r) => r.unitId));
    const unitIds = units.filter((u) => overlapping.has(u.id)).map((u) => u.id);
    return { id: p.id, effectiveFrom: p.effectiveFrom.toISOString(), effectiveTo: p.effectiveTo ? p.effectiveTo.toISOString() : null, unitCount: unitIds.length, unitIds };
  });
}
