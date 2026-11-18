import type { PeriodApportionment, Prisma } from "@prisma/client";
import { ownersForPeriod, ownershipsHeldOn, type OwnershipPeriod, type PeriodOwnersResult } from "@/areas/core/ownership-period";
import { inForceOn, quotaScheduleFailures, quotaSumOn, type QuotaInput, type UnitLabel } from "@/areas/assoc/quota-rules";
import { computeQuotaSchedule, QUOTA_BASES, QUOTA_REMAINDER_RULE, QuotaBasisError, type ComputedQuotaSchedule, type QuotaBasis } from "@/areas/assoc/quota-basis";
import { formatBasisPointsPercent } from "@/areas/core/basis-points";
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

/**
 * The quota tool, stage one (the owner, 18 November 2026): the schedule given as a BASIS and the
 * numbers a person actually knows, never as percentages. Every Unit that will be in the Association
 * from the day is named, as in `quotas`.
 *   - AREA:  no number is typed; each Unit's recorded size is read (and a Unit without one is refused by name);
 *   - EQUAL: no number is typed;
 *   - VALUE: `value` is typed for every Unit, and snapshotted on the row (a Unit holds no value field).
 */
export type QuotaBasisRequest = { basis: QuotaBasis; units: Array<{ unitId: string; value?: number | null }> };

export type MembershipChange = {
  companyId: string;
  associationId: string;
  effectiveFrom: Date;
  /** Units to attach on effectiveFrom. */
  attach?: string[];
  /** Units to detach on effectiveFrom. */
  detach?: string[];
  /** The complete new schedule, for every Unit attached on effectiveFrom. Empty when `quotaBasis` is given. */
  quotas: QuotaInput[];
  /**
   * The same schedule, computed here from a basis instead of typed as figures (give one or the other).
   * A convenience and never a bypass: what is computed goes through `quotaScheduleFailures` and the
   * post-write re-proof below exactly as typed figures do.
   */
  quotaBasis?: QuotaBasisRequest | null;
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

/**
 * Names Units by number in a refusal (round 10 H4); an id that is not found is shown as itself.
 *
 * SCOPED TO THE COMPANY (the review of the quota tool, 18 November 2026). The ids come from the caller:
 * `assertUnitsInCompany` checks `attach` and never `quotas`, so a schedule naming another company's
 * Unit reached this read, and the refusal ("Unit 77 has a quota but is not in the Association") read
 * that company's unit number out of its record. An id that is not this company's is shown as the id
 * the caller sent, which tells him nothing he did not already have.
 */
async function unitLabelsFor(db: Db, companyId: string, unitIds: string[]): Promise<(unitId: string) => string> {
  if (!unitIds.length) return (id) => id;
  const rows = await db.unit.findMany({ where: { id: { in: unitIds }, companyId }, select: { id: true, unitNumber: true } });
  const numbers = new Map(rows.map((u) => [u.id, u.unitNumber]));
  return (id) => numbers.get(id) ?? id;
}

// ----- the quota tool, stage one (the owner, 18 November 2026) -----
/**
 * `basisInputThousandths` on its way out of the service: a plain NUMBER, never the BigInt the column holds
 * and never a string.
 *   - Not the BigInt: `JSON.stringify` throws on one, so a row read back and returned as it is would turn
 *     every association read into a 500 at the response, far from here.
 *   - Not a string: nothing is lost as a number. The computation refuses an input above 1e12, so the
 *     thousandths never pass 1e15, and Number.MAX_SAFE_INTEGER is 9,007,199,254,740,991 (about nine
 *     trillion of the typed currency for ONE Unit). A screen gets a number it can format, not a string it
 *     must parse.
 * Should a row ever hold more than a number is exact for (written by something other than this service),
 * it is refused loudly here rather than rounded quietly, and the refusal NAMES THE ROW (Association,
 * schedule, Unit), because the person who meets it is an operator with a 500 and a database to search.
 *
 * THIS AND `MAX_INPUT` (quota-basis.ts) ARE EACH OTHER'S ONLY PROTECTION. The ceiling on what may be
 * typed is what keeps the thousandths below 2^53; raise it without widening this and every read of an
 * Association holding such a row fails here. That is the loud failure this exists for, and both ends
 * are pinned by a test (the boundary at 1e12; a seeded row of 9,007,199,254,740,993 thousandths).
 */
type KeptRow = { associationId: string; unitId: string; version: number; basisInputThousandths?: bigint | number | null };
function keptForJson(row: KeptRow | null | undefined): number | null {
  const kept = row?.basisInputThousandths;
  if (row === null || row === undefined || kept === null || kept === undefined) return null;
  const n = Number(kept);
  if (!Number.isSafeInteger(n)) {
    throw new Error(
      `Participation Quota of Unit ${row.unitId} in Association ${row.associationId} (schedule ${row.version}): basisInputThousandths ${String(kept)} is larger than a number holds exactly, so it is not returned rounded`,
    );
  }
  return n;
}

/** One square foot in square metres (exact, by definition). */
const SQM_PER_SQFT = 0.09290304;

/** Unit numbers in the order a person reads them (2 before 10), then by id, so "the first" is one Unit and always the same one. */
const byUnitNumber = (numbers: Map<string, string | null | undefined>) => (a: string, b: string) =>
  String(numbers.get(a) ?? "").localeCompare(String(numbers.get(b) ?? ""), "en", { numeric: true }) || (a < b ? -1 : a > b ? 1 : 0);

/**
 * Turns a basis and its inputs into a schedule, through the one pure function (`computeQuotaSchedule`),
 * for the preview and for the save alike, so the two cannot disagree.
 *
 * AREA reads core Unit: `sizeSqm`, or `sizeSqft` converted when only that is recorded, so one schedule
 * is never part square metres and part square feet. A Unit with neither (or with 0) has NO size and is
 * refused by name. A NEGATIVE size is a wrong record, not a missing one: it is passed on as it is and
 * refused as "must be more than zero", and it never falls through to the other measure, which would
 * compute a share from a figure nobody was shown. What is snapshotted for AREA is therefore always
 * square metres: a row cannot say its figure was recorded in feet.
 *
 * The Units are put in unit-number order first: the remainder goes to the largest Unit and the FIRST
 * among equals, and "first" must not depend on the order a screen sent them in.
 *
 * LIVE UNITS OF THIS COMPANY ONLY (`isDeleted: false`, as `assertUnitsInCompany` has for an attach).
 * Without it the preview showed 5000 / 5000, balanced, with a deleted Unit's number and size, and the
 * save then refused it: a screen showing figures it cannot save is the complaint this tool exists to
 * remove. It holds for the save too, so the two still read the same Units: a deleted Unit that is
 * still attached is detached in the same change (`detach`) and left off the list; it is not given a
 * new share by a basis.
 *
 * Reads only. A refusal is a `ValidationError` with the quota prefix every other quota refusal carries.
 */
async function scheduleFromBasis(db: Db, companyId: string, request: QuotaBasisRequest): Promise<{ computed: ComputedQuotaSchedule; unitLabel: UnitLabel; numbers: Map<string, string | null | undefined> }> {
  if (!QUOTA_BASES.includes(request.basis)) throw new ValidationError(`Participation Quotas refused: the basis must be one of ${QUOTA_BASES.join(", ")}.`);
  const ids = [...new Set(request.units.map((u) => u.unitId))];
  const rows = ids.length ? await db.unit.findMany({ where: { id: { in: ids }, companyId, isDeleted: false }, select: { id: true, unitNumber: true, sizeSqm: true, sizeSqft: true } }) : [];
  const found = new Map(rows.map((u) => [u.id, u]));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length) throw new ValidationError(`Unit(s) not found in your company: ${missing.join(", ")}`);
  const numbers = new Map(rows.map((u) => [u.id, u.unitNumber]));
  const unitLabel: UnitLabel = (id) => numbers.get(id) ?? id;

  if (request.basis !== "VALUE") {
    const typed = request.units.filter((u) => u.value !== undefined && u.value !== null).map((u) => `Unit ${unitLabel(u.unitId)}`);
    if (typed.length) {
      const why = request.basis === "AREA" ? "A share by area is worked out from each Unit's recorded size" : "Equal shares need no number";
      throw new ValidationError(`Participation Quotas refused: ${why}, so no value is typed (${typed.join(", ")}). Choose the VALUE basis to type values.`);
    }
  }
  const size = (id: string): number | null => {
    const u = found.get(id);
    // 0 or nothing in square metres means "not recorded there": look at square feet. Anything else,
    // a negative included, IS the recorded size and is judged as it stands.
    if (u?.sizeSqm != null && u.sizeSqm !== 0) return u.sizeSqm;
    if (u?.sizeSqft != null && u.sizeSqft !== 0) return u.sizeSqft * SQM_PER_SQFT;
    return null;
  };
  const order = byUnitNumber(numbers);
  const units = [...request.units]
    .sort((a, b) => order(a.unitId, b.unitId))
    .map((u) => ({ unitId: u.unitId, input: request.basis === "AREA" ? size(u.unitId) : request.basis === "VALUE" ? u.value ?? null : null }));
  try {
    return { computed: computeQuotaSchedule(request.basis, units, unitLabel), unitLabel, numbers };
  } catch (error) {
    if (error instanceof QuotaBasisError) throw new ValidationError(`Participation Quotas refused: ${error.failures.join(" ")}`);
    throw error;
  }
}

export type QuotaPreviewRequest = {
  companyId: string;
  /** An existing Association: the schedule must cover its Units on the day, after `attach` and `detach`. Left out for one not yet created. */
  associationId?: string | null;
  attach?: string[];
  detach?: string[];
  quotaBasis: QuotaBasisRequest;
};

/**
 * THE PREVIEW: what a save with this basis would write, and who would take the remainder, computed by
 * the same function and judged by the same rule (`quotaScheduleFailures`) as the save. WRITES NOTHING.
 *
 * Two kinds of "no":
 *   - the inputs cannot be turned into a schedule at all (a Unit with no size on AREA, a missing or
 *     non-positive VALUE): a `ValidationError`, naming each Unit, because there are no figures to show;
 *   - a schedule was computed but the rule would refuse to save it (a Unit of the Association left off,
 *     a Unit so small its share rounds to 0%): the figures come back with `balanced: false` and the
 *     rule's own sentences in `failures`, so the screen can show both.
 *
 * It does not check the day (`changeMembership` refuses a schedule that starts before the one in force)
 * or the attach/detach rules of core's role table: those are the save's, and they do not change a figure.
 */
export async function previewQuotaSchedule(db: Db, request: QuotaPreviewRequest) {
  const attach = [...new Set(request.attach ?? [])];
  const detach = [...new Set(request.detach ?? [])];
  let attachedOnDay: string[];
  if (request.associationId) {
    const association = await loadAssociation(db, request.companyId, request.associationId);
    const open = await db.assocUnit.findMany({ where: { associationId: association.id, ...OPEN }, select: { unitId: true } });
    // The save's own check on the Units being attached (live, this company's, on the Association's
    // Property), so the preview does not show figures for a Unit the save will refuse.
    await assertUnitsInCompany(db, request.companyId, attach, association.propertyId ?? null);
    attachedOnDay = [...new Set([...open.map((r) => r.unitId).filter((id) => !detach.includes(id)), ...attach])];
  } else {
    // NOT CHECKED HERE, deliberately, and said rather than left silent:
    //   - the Property of an Association that does not exist yet. The preview is not told it (the
    //     create body names it, and the building tick takes it from the Building), so there is nothing
    //     to compare a Unit's Property with; `createAssociation` checks it at the save.
    //   - the Building. "Every Unit is a live Unit of THIS Building" is the building tick's rule
    //     (`attachAssocBuilding`, UNIT_NOT_IN_BUILDING), not the Association's: an Association made on
    //     the association route may hold Units of several Buildings on one Property. A preview that
    //     enforced it would refuse schedules that route saves.
    if (attach.length || detach.length) throw new ValidationError("Attach and detach apply to an existing Association: name it, or list every Unit of the new one under the basis.");
    attachedOnDay = [...new Set(request.quotaBasis.units.map((u) => u.unitId))];
  }
  const { computed, numbers } = await scheduleFromBasis(db, request.companyId, request.quotaBasis);
  const others = attachedOnDay.filter((id) => !numbers.has(id));
  if (others.length) {
    const rows = await db.unit.findMany({ where: { id: { in: others }, companyId: request.companyId }, select: { id: true, unitNumber: true } });
    for (const u of rows) numbers.set(u.id, u.unitNumber);
  }
  const unitLabel: UnitLabel = (id) => numbers.get(id) ?? id;
  const failures = quotaScheduleFailures(computed.quotas, attachedOnDay, unitLabel);
  const sum = computed.quotas.reduce((n, q) => n + q.basisPoints, 0);
  const holder = computed.remainder;
  return {
    basis: computed.basis,
    /** What `basisInputThousandths` counts thousandths OF: square metres for AREA, the person's own figure for VALUE, one share for EQUAL. */
    basisInputUnit: computed.basis === "AREA" ? ("SQM" as const) : computed.basis === "VALUE" ? ("VALUE" as const) : ("EQUAL_SHARE" as const),
    /** By unit number: the order the remainder rule read them in. */
    quotas: computed.quotas.map((q) => ({
      unitId: q.unitId,
      unitNumber: numbers.get(q.unitId) ?? null,
      basisInputThousandths: q.basisInputThousandths,
      basisPoints: q.basisPoints,
      percent: formatBasisPointsPercent(q.basisPoints),
      tookRemainder: q.tookRemainder,
    })),
    sum,
    /** Null when the split was exact and nobody took anything. */
    remainder: holder
      ? {
          unitId: holder.unitId,
          unitNumber: numbers.get(holder.unitId) ?? null,
          points: holder.points,
          percent: formatBasisPointsPercent(holder.points),
          rule: QUOTA_REMAINDER_RULE,
          sentence: `Unit ${unitLabel(holder.unitId)} takes the ${formatBasisPointsPercent(holder.points)} left over by rounding: it is the largest Unit${computed.basis === "EQUAL" ? " (all are equal, so the first by unit number)" : ", or the first by unit number among the largest"}.`,
        }
      : null,
    /** True when a save with these inputs would pass the quota rule. */
    balanced: failures.length === 0,
    failures,
  };
}
// ----- end the quota tool, stage one -----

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
  input: AssociationDetails & { companyId: string; effectiveFrom: Date; quotas: QuotaInput[]; quotaBasis?: QuotaBasisRequest | null; byUserId?: string | null; id?: string },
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
    // A new Association attaches exactly the Units its schedule names, however the schedule is given.
    attach: input.quotaBasis ? input.quotaBasis.units.map((u) => u.unitId) : input.quotas.map((q) => q.unitId),
    quotas: input.quotas,
    quotaBasis: input.quotaBasis,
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
export async function changeMembership(db: Db, change: MembershipChange): Promise<{ version: number; remainder: ComputedQuotaSchedule["remainder"] }> {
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
  // The quota tool, stage one: a schedule given by its basis is computed HERE, into the same rows a
  // person would have typed, and from this line on it is treated exactly as typed figures are.
  if (change.quotaBasis && change.quotas.length) throw new ValidationError("Participation Quotas refused: give the schedule by a basis or as figures, not both.");
  const computed = change.quotaBasis ? (await scheduleFromBasis(db, change.companyId, change.quotaBasis)).computed : null;
  const schedule: Array<QuotaInput & { basisInputThousandths?: number; tookRemainder?: boolean }> = computed ? computed.quotas : change.quotas;
  const closing = change.closing === true && attach.length === 0 && attachedOnDay.length === 0 && schedule.length === 0 && !change.quotaBasis;
  let failures = closing ? [] : quotaScheduleFailures(schedule, attachedOnDay);
  if (failures.length) {
    // Only a refusal reads the Unit numbers, so a good write makes no extra query.
    const unitLabel = await unitLabelsFor(db, change.companyId, [...new Set([...schedule.map((q) => q.unitId), ...attachedOnDay])]);
    failures = quotaScheduleFailures(schedule, attachedOnDay, unitLabel);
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
  // How the figure was reached is stored with it (basis, the number it came from, who took the
  // remainder). A schedule typed as figures stores none of the three: basis null reads "entered by hand".
  // The kept figure is a BigInt column (a 57,000,000-shilling flat is 57,000,000,000 thousandths, past 32 bits).
  const reached = (q: (typeof schedule)[number]) =>
    computed ? { basis: computed.basis, basisInputThousandths: q.basisInputThousandths == null ? null : BigInt(q.basisInputThousandths), tookRemainder: q.tookRemainder === true } : {};
  for (const q of schedule) {
    await db.participationQuota.create({
      data: { companyId: change.companyId, associationId: association.id, unitId: q.unitId, basisPoints: q.basisPoints, version, effectiveFrom: at, effectiveTo: null, createdById: change.byUserId ?? null, ...reached(q) },
      select: { id: true },
    });
  }

  // Re-read and prove the invariant from what is stored, not from what was meant.
  const stored = await db.participationQuota.findMany({ where: { associationId: association.id }, select: { unitId: true, basisPoints: true, tookRemainder: true, effectiveFrom: true, effectiveTo: true } });
  const sum = quotaSumOn(stored, at);
  if (!closing && sum !== 10_000) throw new Error(`Invariant broken after write: quotas in force on ${at.toISOString().slice(0, 10)} sum to ${sum}`);
  // The remainder has ONE holder, and the screen names him: more than one stored is a wrong record.
  const holders = inForceOn(stored, at).filter((r) => r.tookRemainder === true).length;
  if (holders > 1) throw new Error(`Invariant broken after write: ${holders} Units are recorded as taking the rounding remainder on ${at.toISOString().slice(0, 10)}; there is one`);
  return { version, remainder: computed?.remainder ?? null };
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
          // The quota tool: how the figure was reached. Null basis = entered by hand (every row before the tool).
          quotaBasis: quotasNow.get(r.unitId)?.basis ?? null,
          quotaBasisInputThousandths: keptForJson(quotasNow.get(r.unitId)),
          tookRemainder: quotasNow.get(r.unitId)?.tookRemainder === true,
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
          basis: rows[0].basis ?? null,
          quotas: rows.map((q) => ({ unitId: q.unitId, basisPoints: q.basisPoints, basisInputThousandths: keptForJson(q), tookRemainder: q.tookRemainder === true })),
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
  // Only what this function uses, as the levy run's own read does. It feeds the levy run and
  // GET /:id/period-owners; a whole document carries `basisInputThousandths`, a BigInt, and one
  // `...q` into the result would make every response here a 500 (JSON.stringify throws on a BigInt).
  const quotas = inForceOn(await db.participationQuota.findMany({ where: { associationId }, select: { unitId: true, basisPoints: true, effectiveFrom: true, effectiveTo: true } }), first);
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
