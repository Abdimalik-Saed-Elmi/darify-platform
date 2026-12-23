import type { Prisma } from "@prisma/client";
import { assertBuilding, type BuildingFacts } from "@/business/core/building-role.service";
import {
  assertCompanyAdmin,
  assertMayChangeOwner,
  assertOwnerGiven,
  type BuildingOwnerActor,
  type BuildingOwnerChoice,
  type BuildingOwnerKind,
  BuildingOwnerRuleError,
  isDatedOwner,
  type OwnerPeriod,
  ownerOnRecord,
  ownerWord,
  toUtcDayKey,
} from "@/business/core/building-owner";
import { ensureCompanySelfPerson } from "@/business/core/person.service";

/**
 * Core half of the building's owner (the owner's ruling of 18 November 2026, 21:10 section 5;
 * `docs/plans/BUILDINGS-AND-OWNERS.md` section 10). The sibling of building-role.service.ts, and
 * written the same way:
 *
 *   - the rules (building-owner.ts) are written ONCE and run for all three businesses;
 *   - core NEVER names a module table. The dated side takes the module's own rows as callbacks
 *     (`BuildingOwnerTable`), run in the module's transaction, exactly as `attachBuildingRole` does.
 *     So Property Management keeps its own `pm_building_owners` rows and core still reads only
 *     kernel, the Building, and the Person;
 *   - the Building must exist in the Company and not be deleted. Nothing on the Building changes:
 *     there is no owner column on `Building`, because the kind is the attachment (§10.2).
 *
 * THE SEARCH IS COMPANY-WIDE, AND IT ALREADY EXISTS. Finding the owner is person-directory.service.ts
 * (`searchPersons`: name, phone, ID or passport number, email, across the Company) and recording a new
 * one inline is its `recordPerson`. Nothing is re-implemented here: *"the reason a company ends up
 * with the same person three times is always a search that only looked in one place."* This file only
 * takes the Person the form chose and checks it is this Company's and live.
 *
 * "THIS COMPANY OWNS IT" (point 4) is one click and one row: the Company's own Person
 * (`ensureCompanySelfPerson`, Brief 16 P3-A), the SAME record the Company already holds as a
 * title-chain owner and as the seller of its own Units. No second concept, no flag on the attachment.
 * Core may not read platform's Company (ADR-019), so the Company's name is handed in by the caller,
 * as `building-businesses.ts` takes its readers; it is used only if the Person has to be created.
 *
 * WHAT THIS DOES NOT DO. It computes no money and no money path reads it: the owner money of
 * Property Management still keys on the login id through the Ownership of each Unit, and what the
 * books do differently when the owner is the Company is the expensive half, left out on purpose
 * (§10.7). Nothing is deleted: a change of owner ends the period on record and opens a new one
 * (ADR-025's shape).
 */

type Db = Prisma.TransactionClient;

/** The Person chosen as the owner. `isCompanySelf` is true when the Company owns its own building. */
export type BuildingOwner = { ownerPersonId: string; name: string | null; isCompanySelf: boolean };

/**
 * One module's owner rows for ONE building, handed in as callbacks (the dated side only). The shape
 * of `BuildingRoleTable` (building-role.service.ts), with the Person on each row.
 */
export type BuildingOwnerTable<T extends OwnerPeriod> = {
  /** Every owner period of this business on this Building, closed ones included, oldest first. */
  periods: () => Promise<T[]>;
  /**
   * Insert the new open row. `effectiveFrom` is already a UTC-midnight day key, and `byUserId` is the
   * login that recorded it: the row has a field for it (`recordedByUserId`), and a dated owner with no
   * record of who put it there is the fault the module switch was pulled up on ("no reason given").
   */
  create: (ownerPersonId: string, effectiveFrom: Date, byUserId: string | null) => Promise<T>;
  /** Close the row: `effectiveTo` (already a day key) and `byUserId` (`endedByUserId`), in ONE write. */
  close: (id: string, effectiveTo: Date, byUserId: string | null) => Promise<T>;
};

/**
 * The live Person of this Company, by id. The Company's own Person is INCLUDED here, unlike the
 * Persons picker (person-directory.service.ts's `pickable` leaves it out): it is never offered in a
 * search, and it is what "This company owns it" chooses.
 */
async function livePerson(db: Db, companyId: string, personId: string) {
  return db.person.findFirst({ where: { id: personId, companyId, isDeleted: false }, select: { id: true, name: true, isCompanySelf: true } });
}

/**
 * The Person named as the owner must be this Company's and live, whoever is asking and whatever door
 * it came through. `resolveBuildingOwner` does this for a request; the dated writes below do it again
 * on the id they are handed, because a Module's writer may be reached by a job, an import or a second
 * controller that never ran the resolve. One read, and it is the same read.
 */
export async function assertOwnerPerson(db: Db, companyId: string, kind: BuildingOwnerKind, ownerPersonId: string): Promise<BuildingOwner> {
  const person = ownerPersonId ? await livePerson(db, companyId, ownerPersonId) : null;
  if (!person) {
    throw new BuildingOwnerRuleError(
      "OWNER_NOT_FOUND",
      `That ${ownerWord(kind)} is not on this company's records. Search for them by name, phone or ID, or add them here.`,
      { kind, ownerPersonId: ownerPersonId || null },
    );
  }
  return { ownerPersonId: person.id, name: person.name, isCompanySelf: person.isCompanySelf };
}

/**
 * The owner the form chose, checked: the Company's administrator is asking, the Building is this
 * Company's and live, the field was filled in, and the Person is this Company's and live.
 *
 * Call this BEFORE opening a transaction (as the HTTP controllers of the neighbouring writes do):
 * "This company owns it" may have to CREATE the Company's own Person, and inside a transaction
 * MongoDB answers the loser of that race with a write conflict that aborts the whole transaction
 * (person.service.ts's note on `ensureCompanySelfPerson`). Called before, it is a read inside.
 */
export async function resolveBuildingOwner(
  db: Db,
  args: {
    companyId: string;
    buildingId: string;
    kind: BuildingOwnerKind;
    actor: BuildingOwnerActor;
    choice: BuildingOwnerChoice;
    /** The Company's own name, needed only if "This company owns it" has to create its Person. */
    companyName?: string | null;
  },
): Promise<{ building: BuildingFacts; owner: BuildingOwner }> {
  assertCompanyAdmin(args.actor, args.companyId, args.kind);
  const building = await assertBuilding(db, args.companyId, args.buildingId);
  const choice = assertOwnerGiven(args.kind, args.choice);
  if (choice.companyOwnsIt) {
    const id = await ensureCompanySelfPerson(db, { companyId: args.companyId, name: args.companyName ?? "" });
    const person = await livePerson(db, args.companyId, id);
    return { building, owner: { ownerPersonId: id, name: person?.name ?? args.companyName ?? null, isCompanySelf: true } };
  }
  return { building, owner: await assertOwnerPerson(db, args.companyId, args.kind, choice.ownerPersonId as string) };
}

/**
 * For a business whose owner is NOT dated (the association's head owner and the seller, §10.4) that
 * is all there is: `resolveBuildingOwner` checks the choice and the Module writes the Person on its
 * own attachment row, so each Module stays the single writer of its own table.
 *
 * For Property Management the owner is dated, and the two writes below keep the history.
 */

/**
 * Open the FIRST owner period of a dated business (Property Management, §10.4), in the caller's
 * transaction: the attachment is being made, and the owner is required with it. Refused when a period
 * is already open — a change goes through `changeBuildingOwner`, which keeps the old period.
 */
export async function openBuildingOwner<T extends OwnerPeriod>(
  db: Db,
  args: { companyId: string; buildingId: string; kind: BuildingOwnerKind; ownerPersonId: string; effectiveFrom: Date; actor: BuildingOwnerActor },
  table: Pick<BuildingOwnerTable<T>, "periods" | "create">,
): Promise<T> {
  assertCompanyAdmin(args.actor, args.companyId, args.kind);
  if (!isDatedOwner(args.kind)) {
    throw new BuildingOwnerRuleError("OWNER_NOT_DATED", `The ${ownerWord(args.kind)} of this building is not dated: record it on the attachment itself.`, { kind: args.kind });
  }
  await assertBuilding(db, args.companyId, args.buildingId);
  await assertOwnerPerson(db, args.companyId, args.kind, args.ownerPersonId);
  const periods = await table.periods();
  const open = ownerOnRecord(periods);
  if (open) {
    throw new BuildingOwnerRuleError(
      "OWNER_UNCHANGED",
      `This building already has an ${ownerWord(args.kind)} on record. Change the owner instead, so the old one stays on record with its dates.`,
      { kind: args.kind, ownerPersonId: open.ownerPersonId },
    );
  }
  return table.create(args.ownerPersonId, toUtcDayKey(args.effectiveFrom), args.actor.userId || null);
}

/**
 * Change the owner of a dated business from `on` (ADR-025's shape, applied to the building: the
 * period on record ENDS on that day and a new one OPENS on it). Nothing is edited and nothing is
 * deleted, so who the rent belonged to last March stays answerable next March.
 *
 * The close is written FIRST, so a second tick that got there first leaves this transaction with
 * nothing written (the Module's unique index on its open slot refuses the second open row).
 */
export async function changeBuildingOwner<T extends OwnerPeriod>(
  db: Db,
  args: { companyId: string; buildingId: string; kind: BuildingOwnerKind; ownerPersonId: string; effectiveFrom: Date; actor: BuildingOwnerActor },
  table: BuildingOwnerTable<T>,
): Promise<{ closed: T; opened: T }> {
  assertCompanyAdmin(args.actor, args.companyId, args.kind);
  await assertBuilding(db, args.companyId, args.buildingId);
  await assertOwnerPerson(db, args.companyId, args.kind, args.ownerPersonId);
  const day = toUtcDayKey(args.effectiveFrom);
  const open = assertMayChangeOwner(args.kind, await table.periods(), args.ownerPersonId, day);
  const by = args.actor.userId || null;
  const closed = await table.close(open.id, day, by);
  const opened = await table.create(args.ownerPersonId, day, by);
  return { closed, opened };
}

/**
 * End the owner period because the building's period in the business is ending. The attachment and
 * its owner are one fact, so the Module's "end this building's period" call ends this on the same
 * day: otherwise an ended attachment would still answer with an owner on record, and a later
 * re-attach would meet an open row and be refused. Nothing is deleted.
 *
 * Returns the row closed, or null when none was open: ending is the Module's own rule to refuse
 * twice, and this must not turn an already-ended period into a second refusal.
 */
export async function endBuildingOwner<T extends OwnerPeriod>(
  db: Db,
  args: { companyId: string; buildingId: string; kind: BuildingOwnerKind; effectiveTo: Date; actor: BuildingOwnerActor },
  table: Pick<BuildingOwnerTable<T>, "periods" | "close">,
): Promise<T | null> {
  assertCompanyAdmin(args.actor, args.companyId, args.kind);
  const periods = await table.periods();
  const open = ownerOnRecord(periods);
  if (!open) return null;
  const to = toUtcDayKey(args.effectiveTo);
  if (to.getTime() < toUtcDayKey(open.effectiveFrom).getTime()) {
    throw new BuildingOwnerRuleError(
      "OWNER_CHANGE_BEFORE_START",
      `The ${ownerWord(args.kind)} on record holds this building from ${toUtcDayKey(open.effectiveFrom).toISOString().slice(0, 10)}, so the period cannot end before that. Nothing was changed.`,
      { kind: args.kind, effectiveFrom: open.effectiveFrom.toISOString(), requested: to.toISOString() },
    );
  }
  return table.close(open.id, to, args.actor.userId || null);
}

/**
 * Who owns this building in this business today, and the whole history of it, oldest first (§10.4's
 * "record them, show them"). Read-only. The Persons are read here so a screen gets a name and not an
 * id; the Company's own Person reads as what it is (`isCompanySelf`).
 */
export async function readBuildingOwners<T extends OwnerPeriod>(
  db: Db,
  args: { companyId: string; buildingId: string },
  table: Pick<BuildingOwnerTable<T>, "periods">,
): Promise<{
  owner: (BuildingOwner & { effectiveFrom: string }) | null;
  periods: Array<{ id: string; ownerPersonId: string; name: string | null; isCompanySelf: boolean; effectiveFrom: string; effectiveTo: string | null }>;
}> {
  await assertBuilding(db, args.companyId, args.buildingId);
  const periods = await table.periods();
  if (!periods.length) return { owner: null, periods: [] };
  const persons = await db.person.findMany({
    where: { id: { in: [...new Set(periods.map((p) => p.ownerPersonId))] }, companyId: args.companyId },
    select: { id: true, name: true, isCompanySelf: true },
  });
  const byId = new Map(persons.map((p) => [p.id, p]));
  const rows = periods.map((p) => ({
    id: p.id,
    ownerPersonId: p.ownerPersonId,
    name: byId.get(p.ownerPersonId)?.name ?? null,
    isCompanySelf: byId.get(p.ownerPersonId)?.isCompanySelf ?? false,
    effectiveFrom: toUtcDayKey(p.effectiveFrom).toISOString(),
    effectiveTo: p.effectiveTo ? toUtcDayKey(p.effectiveTo).toISOString() : null,
  }));
  const open = ownerOnRecord(periods);
  const current = open ? rows.find((r) => r.id === open.id) ?? null : null;
  return {
    owner: current ? { ownerPersonId: current.ownerPersonId, name: current.name, isCompanySelf: current.isCompanySelf, effectiveFrom: current.effectiveFrom } : null,
    periods: rows,
  };
}
