import type { PeriodApportionment, Prisma } from "@prisma/client";
import { ownersForPeriod, ownershipsHeldOn, type OwnershipPeriod, type PeriodOwnersResult } from "@/areas/core/ownership-period";
import { inForceOn, quotaScheduleFailures, quotaSumOn, type QuotaInput } from "@/areas/assoc/quota-rules";
import { attachUnitRole, detachUnitRole, UnitRoleRuleError } from "@/areas/core/unit-role.service";
import { ConflictError, NotFoundError, ValidationError } from "@/utils/errors";
import { JournalRuleError } from "@/services/books/journal-rules";
import { associationAccounts } from "./association-books";

/**
 * Association Management: the Association, its role table on core Unit, and its Participation
 * Quotas (brief 8 B; ADR-041(c), ADR-042, ADR-046). The ONLY writer of `AssocUnit` and
 * `ParticipationQuota` (src/areas/assoc/assoc-single-writer.test.ts fails the build otherwise).
 *
 * The role-object pattern: an `AssocUnit` row says "this core Unit was in this Association from
 * effectiveFrom to effectiveTo". Attaching writes a row; detaching sets its effectiveTo once. The
 * Unit's identity never changes and no row is ever deleted, so the Unit's whole history in the
 * Association stays readable.
 *
 * Owners are core Persons reached through core Ownership (personId, ownerShare). There is no
 * owner table here.
 *
 * Quotas: every membership or quota change writes a NEW quota schedule (a version), effective
 * from a day, covering exactly the Units attached from that day and summing to exactly 10000
 * basis points. The previous schedule's rows are closed at that day (effectiveTo, set once), never
 * edited otherwise. Changes only move forward: a schedule may not start before the one in force.
 *
 * Reads only core (Unit, Ownership, Person) and platform (errors). Callers pass a transaction.
 * Brief 16 P3-B: one call into books, through this area's own `association-books.ts`, when the
 * Association is given its Cash & Bank Account (`takeBankIntoBook` below).
 *
 * Attach and detach go through core's shared role rules (section F: src/areas/core/unit-role.service.ts,
 * kind ASSOC_UNIT): one open period per Unit across every Association, no overlap with a closed one,
 * never deleted, and a ROLE_ATTACHED / ROLE_DETACHED Unit Event in the same transaction.
 *
 * MongoDB note, proved by association.mongo.test.ts: Prisma's `where: { effectiveTo: null }`
 * matches a stored null but NOT a field that was never written. So every create writes
 * `effectiveTo: null` explicitly, AND every "open rows" query uses the codebase convention
 * (books.service.ts) of null-or-unset, so a row written any other way is still found.
 */

type Db = Prisma.TransactionClient;

/** An open effective-dated row: effectiveTo null or never written (see the MongoDB note). */
const OPEN = { OR: [{ effectiveTo: null }, { effectiveTo: { isSet: false } }] };

/** Effective dates are calendar days: the UTC midnight of the day given (the pm/core day key). */
export function toUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export type AssociationDetails = {
  name: string;
  propertyId?: string | null;
  periodApportionment?: PeriodApportionment;
  moneyAccountId?: string | null;
};

export type MembershipChange = {
  companyId: string;
  associationId: string;
  effectiveFrom: Date;
  /** Units to attach on effectiveFrom. */
  attach?: string[];
  /** Units to detach on effectiveFrom. */
  detach?: string[];
  /** The complete new schedule, for every Unit attached on effectiveFrom. */
  quotas: QuotaInput[];
  byUserId?: string | null;
  /**
   * Brief 16: the building-level end. Honoured ONLY when the change leaves no Unit attached and `quotas` is
   * empty: the schedule in force is closed at the day and no new one is written (a schedule needs at least
   * one Unit, so an Association that has let go of its last Unit has none). In every other case it is ignored
   * and the rule above applies in full.
   */
  closing?: boolean;
};

async function loadAssociation(db: Db, companyId: string, associationId: string) {
  const a = await db.association.findFirst({ where: { id: associationId, companyId, isDeleted: false } });
  if (!a) throw new NotFoundError("Association not found");
  return a;
}

async function assertUnitsInCompany(db: Db, companyId: string, unitIds: string[], propertyId: string | null) {
  if (!unitIds.length) return;
  const units = await db.unit.findMany({ where: { id: { in: unitIds }, companyId, isDeleted: false }, select: { id: true, propertyId: true } });
  const found = new Map(units.map((u) => [u.id, u]));
  const missing = unitIds.filter((id) => !found.has(id));
  if (missing.length) throw new ValidationError(`Unit(s) not found in your company: ${missing.join(", ")}`);
  if (propertyId) {
    const elsewhere = units.filter((u) => u.propertyId !== propertyId).map((u) => u.id);
    if (elsewhere.length) throw new ValidationError(`Unit(s) not on the Association's Property: ${elsewhere.join(", ")}`);
  }
}

/** Names Units by number in a refusal (round 10 H4); an id that is not found is shown as itself. */
async function unitLabelsFor(db: Db, unitIds: string[]): Promise<(unitId: string) => string> {
  if (!unitIds.length) return (id) => id;
  const rows = await db.unit.findMany({ where: { id: { in: unitIds } }, select: { id: true, unitNumber: true } });
  const numbers = new Map(rows.map((u) => [u.id, u.unitNumber]));
  return (id) => numbers.get(id) ?? id;
}

// ----- brief 16 P3-B -----
/**
 * The Association has just been given a Cash & Bank Account (`moneyAccountId`): check it and take it
 * into the Association's Book now, in the caller's transaction, by the same books rule the first levy
 * posting used to apply (`ensureAssociationBank`, through `associationAccounts`).
 *
 * Before, the field was stored unchecked and the rule ran only at the first levy run or payment. So a
 * wrong account was accepted here and refused later, somewhere else; and a right one stayed in the
 * Company's Book, open to a rent receipt or an expense, until the first levy posted. Now a refusal
 * rolls the whole change back (the Association keeps the account it had), and an accepted account is
 * the Association's from this moment: `postCashAndBank` lets only its levy money in.
 *
 * books' refusal is a rule the administrator broke, so it is answered as one (400), with its words.
 */
async function takeBankIntoBook(db: Db, companyId: string, associationId: string): Promise<void> {
  try {
    await associationAccounts(db, { companyId, associationId });
  } catch (error) {
    if (error instanceof JournalRuleError) throw new ValidationError(error.message);
    throw error;
  }
}
// ----- end brief 16 P3-B -----

/**
 * Creates an Association with its first Units and quota schedule, effective from one day.
 * `id` (Brief 16 ledger review F1) is given only by the building tick, which must write its period
 * row, naming the Association, before the Association itself; every other caller leaves it out and
 * the database chooses the id as before.
 */
export async function createAssociation(
  db: Db,
  input: AssociationDetails & { companyId: string; effectiveFrom: Date; quotas: QuotaInput[]; byUserId?: string | null; id?: string },
): Promise<{ id: string }> {
  const name = input.name.trim();
  if (!name) throw new ValidationError("An Association needs a name");
  if (input.propertyId) {
    const p = await db.property.findFirst({ where: { id: input.propertyId, companyId: input.companyId, isDeleted: false }, select: { id: true } });
    if (!p) throw new ValidationError("Property not found in your company");
  }
  const created = await db.association.create({
    data: {
      ...(input.id ? { id: input.id } : {}),
      companyId: input.companyId,
      name,
      ...(input.propertyId ? { propertyId: input.propertyId } : {}),
      ...(input.periodApportionment ? { periodApportionment: input.periodApportionment } : {}),
      ...(input.moneyAccountId ? { moneyAccountId: input.moneyAccountId } : {}),
    },
    select: { id: true },
  });
  if (input.moneyAccountId) await takeBankIntoBook(db, input.companyId, created.id); // brief 16 P3-B
  await changeMembership(db, {
    companyId: input.companyId,
    associationId: created.id,
    effectiveFrom: input.effectiveFrom,
    attach: input.quotas.map((q) => q.unitId),
    quotas: input.quotas,
    byUserId: input.byUserId,
  });
  return created;
}

/** Amends the Association's own details. Units and quotas change only through `changeMembership`. */
export async function amendAssociationDetails(db: Db, companyId: string, associationId: string, change: Partial<AssociationDetails>): Promise<void> {
  await loadAssociation(db, companyId, associationId);
  const data: Prisma.AssociationUpdateInput = {};
  if (change.name !== undefined) {
    const name = change.name.trim();
    if (!name) throw new ValidationError("An Association needs a name");
    data.name = name;
  }
  if (change.periodApportionment !== undefined) data.periodApportionment = change.periodApportionment;
  if (change.moneyAccountId !== undefined) data.moneyAccountId = change.moneyAccountId;
  if (change.propertyId !== undefined) {
    if (change.propertyId) {
      const p = await db.property.findFirst({ where: { id: change.propertyId, companyId, isDeleted: false }, select: { id: true } });
      if (!p) throw new ValidationError("Property not found in your company");
      const attached = await db.assocUnit.findMany({ where: { associationId, ...OPEN }, select: { unitId: true } });
      await assertUnitsInCompany(db, companyId, attached.map((r) => r.unitId), change.propertyId);
    }
    data.propertyId = change.propertyId;
  }
  if (!Object.keys(data).length) return;
  await db.association.update({ where: { id: associationId }, data, select: { id: true } });
  if (change.moneyAccountId) await takeBankIntoBook(db, companyId, associationId); // brief 16 P3-B
}

/**
 * Attaches and detaches Units and writes the new quota schedule, all effective from one day.
 * Refuses (and writes nothing the caller's transaction keeps) unless, on that day, the quotas
 * cover exactly the attached Units and sum to exactly 10000.
 */
export async function changeMembership(db: Db, change: MembershipChange): Promise<{ version: number }> {
  const association = await loadAssociation(db, change.companyId, change.associationId);
  const at = toUtcDay(change.effectiveFrom);
  const attach = [...new Set(change.attach ?? [])];
  const detach = [...new Set(change.detach ?? [])];
  const both = attach.filter((id) => detach.includes(id));
  if (both.length) throw new ValidationError(`Unit(s) both attached and detached: ${both.join(", ")}`);

  const latest = await db.participationQuota.findFirst({ where: { associationId: association.id }, orderBy: [{ version: "desc" }], select: { version: true, effectiveFrom: true } });
  if (latest && at.getTime() < latest.effectiveFrom.getTime()) {
    throw new ConflictError(`Changes only move forward: the schedule in force starts ${latest.effectiveFrom.toISOString().slice(0, 10)}, after ${at.toISOString().slice(0, 10)}.`);
  }

  const open = await db.assocUnit.findMany({ where: { associationId: association.id, ...OPEN } });
  const openByUnit = new Map(open.map((r) => [r.unitId, r]));
  const notAttached = detach.filter((id) => !openByUnit.has(id));
  if (notAttached.length) throw new ValidationError(`Unit(s) not attached to this Association: ${notAttached.join(", ")}`);
  const already = attach.filter((id) => openByUnit.has(id));
  if (already.length) throw new ConflictError(`Unit(s) already attached to this Association: ${already.join(", ")}`);
  await assertUnitsInCompany(db, change.companyId, attach, association.propertyId ?? null);
  // The rule, checked before anything is written.
  const attachedOnDay = [...open.map((r) => r.unitId).filter((id) => !detach.includes(id)), ...attach];
  const closing = change.closing === true && attach.length === 0 && attachedOnDay.length === 0 && change.quotas.length === 0;
  let failures = closing ? [] : quotaScheduleFailures(change.quotas, attachedOnDay);
  if (failures.length) {
    // Only a refusal reads the Unit numbers, so a good write makes no extra query.
    const unitLabel = await unitLabelsFor(db, [...new Set([...change.quotas.map((q) => q.unitId), ...attachedOnDay])]);
    failures = quotaScheduleFailures(change.quotas, attachedOnDay, unitLabel);
    throw new ValidationError(`Participation Quotas refused: ${failures.join(" ")}`);
  }

  // Every ASSOC_UNIT row of the Unit, in any Association: core's rules then give one Association at
  // a time and no overlap with a closed period, as for every Module's role table.
  const periods = (unitId: string) => async () =>
    (await db.assocUnit.findMany({ where: { unitId }, select: { id: true, effectiveFrom: true, effectiveTo: true } })).map((r) => ({ ...r, effectiveTo: r.effectiveTo ?? null }));
  const role = { companyId: change.companyId, kind: "ASSOC_UNIT" as const };
  try {
    for (const unitId of detach) {
      await detachUnitRole(db, { ...role, unitId, effectiveTo: at }, {
        periods: periods(unitId),
        close: (id, effectiveTo) => db.assocUnit.update({ where: { id }, data: { effectiveTo, detachedById: change.byUserId ?? null }, select: { id: true, effectiveFrom: true, effectiveTo: true } }),
      });
    }
    for (const unitId of attach) {
      await attachUnitRole(db, { ...role, unitId, effectiveFrom: at }, {
        periods: periods(unitId),
        create: (effectiveFrom) =>
          db.assocUnit.create({
            data: { companyId: change.companyId, associationId: association.id, unitId, effectiveFrom, effectiveTo: null, attachedById: change.byUserId ?? null },
            select: { id: true, effectiveFrom: true, effectiveTo: true },
          }),
      });
    }
  } catch (error) {
    if (error instanceof UnitRoleRuleError) throw new ConflictError(`${error.message} (${error.code})`);
    throw error;
  }
  const version = (latest?.version ?? 0) + 1;
  await db.participationQuota.updateMany({ where: { associationId: association.id, ...OPEN }, data: { effectiveTo: at } });
  for (const q of change.quotas) {
    await db.participationQuota.create({
      data: { companyId: change.companyId, associationId: association.id, unitId: q.unitId, basisPoints: q.basisPoints, version, effectiveFrom: at, effectiveTo: null, createdById: change.byUserId ?? null },
      select: { id: true },
    });
  }

  // Re-read and prove the invariant from what is stored, not from what was meant.
  const stored = await db.participationQuota.findMany({ where: { associationId: association.id }, select: { unitId: true, basisPoints: true, effectiveFrom: true, effectiveTo: true } });
  const sum = quotaSumOn(stored, at);
  if (!closing && sum !== 10_000) throw new Error(`Invariant broken after write: quotas in force on ${at.toISOString().slice(0, 10)} sum to ${sum}`);
  return { version };
}

// ------------------------------------------------------------------ reads

export type AssociationView = Awaited<ReturnType<typeof readAssociation>>;

/**
 * An Association as of a day: its Units with their quota and current Owners (core Persons via core
 * Ownership), plus the full, never-deleted history of its role rows and quota schedules.
 */
export async function readAssociation(db: Db, companyId: string, associationId: string, asOf: Date) {
  const a = await loadAssociation(db, companyId, associationId);
  const roles = await db.assocUnit.findMany({ where: { associationId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });
  const quotas = await db.participationQuota.findMany({ where: { associationId }, orderBy: [{ version: "asc" }, { unitId: "asc" }] });
  const day = toUtcDay(asOf);
  const attached = inForceOn(roles, day);
  const quotasNow = new Map(inForceOn(quotas, day).map((q) => [q.unitId, q]));
  const unitIds = [...new Set(roles.map((r) => r.unitId))];
  const units = await db.unit.findMany({ where: { id: { in: unitIds } }, select: { id: true, unitNumber: true, floorNumber: true, buildingId: true, propertyId: true } });
  const unitById = new Map(units.map((u) => [u.id, u]));
  const ownerships = await db.ownership.findMany({
    where: { unitId: { in: attached.map((r) => r.unitId) }, companyId },
    select: { id: true, unitId: true, personId: true, startDate: true, endDate: true, isActive: true, isDeleted: true, ownerShare: true },
  });
  const held = ownershipsHeldOn(ownerships, day);
  const personIds = [...new Set(held.map((o) => o.personId).filter((p): p is string => !!p))];
  const persons = await db.person.findMany({ where: { id: { in: personIds } }, select: { id: true, name: true, phone: true, email: true } });
  const personById = new Map(persons.map((p) => [p.id, p]));

  return {
    id: a.id,
    name: a.name,
    propertyId: a.propertyId,
    periodApportionment: a.periodApportionment,
    moneyAccountId: a.moneyAccountId,
    createdAt: a.createdAt,
    asOf: day,
    quotaSum: [...quotasNow.values()].reduce((s, q) => s + q.basisPoints, 0),
    units: attached
      .map((r) => {
        const u = unitById.get(r.unitId);
        return {
          unitId: r.unitId,
          unitNumber: u?.unitNumber ?? null,
          floorNumber: u?.floorNumber ?? null,
          buildingId: u?.buildingId ?? null,
          joinedOn: r.effectiveFrom,
          quotaBasisPoints: quotasNow.get(r.unitId)?.basisPoints ?? null,
          owners: held
            .filter((o) => o.unitId === r.unitId)
            .map((o) => ({ ownershipId: o.id, personId: o.personId, ownerShare: o.ownerShare ?? 10_000, name: o.personId ? personById.get(o.personId)?.name ?? null : null, since: o.startDate })),
        };
      })
      .sort((x, y) => String(x.unitNumber).localeCompare(String(y.unitNumber), undefined, { numeric: true })),
    history: {
      units: roles.map((r) => ({ unitId: r.unitId, effectiveFrom: r.effectiveFrom, effectiveTo: r.effectiveTo })),
      quotaSchedules: [...new Set(quotas.map((q) => q.version))].map((version) => {
        const rows = quotas.filter((q) => q.version === version);
        return {
          version,
          effectiveFrom: rows[0].effectiveFrom,
          effectiveTo: rows[0].effectiveTo,
          sum: rows.reduce((s, q) => s + q.basisPoints, 0),
          quotas: rows.map((q) => ({ unitId: q.unitId, basisPoints: q.basisPoints })),
        };
      }),
    },
  };
}

export async function listAssociations(db: Db, companyId: string, asOf: Date) {
  const day = toUtcDay(asOf);
  const rows = await db.association.findMany({ where: { companyId, isDeleted: false }, orderBy: [{ name: "asc" }, { id: "asc" }] });
  const ids = rows.map((r) => r.id);
  const roles = await db.assocUnit.findMany({ where: { associationId: { in: ids } }, select: { associationId: true, effectiveFrom: true, effectiveTo: true } });
  const quotas = await db.participationQuota.findMany({ where: { associationId: { in: ids } }, select: { associationId: true, basisPoints: true, effectiveFrom: true, effectiveTo: true } });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    propertyId: r.propertyId,
    periodApportionment: r.periodApportionment,
    moneyAccountId: r.moneyAccountId,
    unitCount: inForceOn(roles.filter((x) => x.associationId === r.id), day).length,
    quotaSum: quotaSumOn(quotas.filter((x) => x.associationId === r.id), day),
  }));
}

// ------------------------------------------------- who owes a Unit's share

export type UnitPeriodOwners = {
  unitId: string;
  /** The Unit's quota in force on the period's first day (null if it was not in the Association). */
  quotaBasisPoints: number | null;
  result: PeriodOwnersResult;
};

/**
 * For section C's levy run: for each Unit in the Association on the period's first day, its quota
 * and which Person(s) owe that Unit's share for the period, by the Association's
 * `periodApportionment`. Exact integer weights (core `ownersForPeriod`); C apportions money over
 * them by largest remainder.
 */
export async function periodOwnersForAssociation(db: Db, companyId: string, associationId: string, period: OwnershipPeriod): Promise<UnitPeriodOwners[]> {
  const a = await loadAssociation(db, companyId, associationId);
  const first = toUtcDay(period.start);
  const quotas = inForceOn(await db.participationQuota.findMany({ where: { associationId } }), first);
  const unitIds = quotas.map((q) => q.unitId).sort();
  const ownerships = await db.ownership.findMany({
    where: { unitId: { in: unitIds }, companyId },
    select: { id: true, unitId: true, personId: true, startDate: true, endDate: true, isActive: true, isDeleted: true, ownerShare: true },
  });
  return unitIds.map((unitId) => ({
    unitId,
    quotaBasisPoints: quotas.find((q) => q.unitId === unitId)?.basisPoints ?? null,
    result: ownersForPeriod(
      ownerships.filter((o) => o.unitId === unitId),
      period,
      a.periodApportionment,
    ),
  }));
}
