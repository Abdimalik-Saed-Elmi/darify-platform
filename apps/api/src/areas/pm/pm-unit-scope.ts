import { companyTimeZone } from "@/areas/platform/company-time-zone";
import { businessDateOf } from "@/utils/business-timezone";

/**
 * Which Units are "in Property Management" (Brief 17; the owner's ruling of 13 November 2026):
 *
 *   "The per-unit Property Management role decides, only in buildings that have a Property
 *    Management period, for the manager's lists, the charge run and the lease form. ... A charge is
 *    owed because a service was agreed, never because someone owns something."
 *
 * ONE predicate, read by every Property Management list, by the Owner Service Charge run and by the
 * lease form. It answers with the Units that are OUTSIDE Property Management, so a caller adds a
 * clause only when the answer is not empty.
 *
 *   1. Read the `PmBuildingAttachment` rows of the Buildings asked about (every Building of the
 *      Company when `buildingIds` is null).
 *   2. THE CONTROL: if there is none, the answer is `[]` and nothing else is read. A Building that was
 *      never ticked into Property Management behaves exactly as it did before this file existed
 *      (ruling D2: no existing Building has a row).
 *   3. A Building with ANY period row counts on EVERY day: a period that has begun, one dated in the
 *      future, or one that has ended (ledger review F1). The tick is the record of which Units were
 *      agreed, and it is honoured from the moment it is made, not from its first day: before a
 *      period's first day no role is in force yet, so no Unit of the Building is in; after it has
 *      ended its Units' roles were ended with it, so none is in.
 *   4. In those Buildings a live Unit is IN when it holds a `RentalUnit` role in force on that day
 *      (`effectiveFrom <= on`, and `effectiveTo` null, unset or after `on`: half-open, compared in
 *      code because MongoDB's null and unset differ, as building-attachment.service.ts does). Every
 *      other live Unit of those Buildings is returned.
 *
 * The day. Role and attachment dates are UTC-midnight day labels (core building-roles `toUtcDayKey`).
 * `on` must be such a label. When it is not given it is TODAY IN THE COMPANY'S ZONE: Brief 15's
 * `businessDateOf(now, companyTimeZone)`, so a role dated the 1st is in force from 00:00 in
 * Mogadishu, not from 03:00. The zone is read only after step 2 finds an attachment. The charge run
 * passes the first day of the period it bills (itself a UTC-midnight label), never today.
 *
 * A span of days (ledger review F3). A letting is judged on the days it runs, not on the day it is
 * typed in: with `through` given, a role must be in force on `on` AND still in force on `through`
 * (the last day, inclusive); `through: null` is open-ended and needs an open role. `on` may also be
 * a function of the Company's zone (ledger review F4: the day of the work), so the zone is still
 * read only after a period is found.
 *
 * Reads only. No Mandate, Lease, Ownership or fee setting is read or written here.
 */

/** A UTC-midnight day label, or how to make one from the Company's zone (read only once a period is found). */
export type PmDay = Date | ((timeZone: string) => Date);

type Row = { buildingId: string; effectiveFrom: Date; effectiveTo?: Date | null };
type RoleRow = { unitId: string; effectiveFrom: Date; effectiveTo?: Date | null };

/** The slice of a Prisma client this file reads (the global client or a transaction). */
export type PmUnitScopeDb = {
  pmBuildingAttachment: { findMany(args: object): Promise<unknown> };
  unit: { findMany(args: object): Promise<unknown>; findFirst(args: object): Promise<unknown> };
  rentalUnit: { findMany(args: object): Promise<unknown> };
};

export const UNIT_NOT_IN_PROPERTY_MANAGEMENT = "UNIT_NOT_IN_PROPERTY_MANAGEMENT";

/** In force on `on`, and, when a span is asked about, through its last day (`null`: for ever, so the role must be open). */
const inForceOn = (p: { effectiveFrom: Date; effectiveTo?: Date | null }, on: Date, through?: Date | null) => {
  if (p.effectiveFrom.getTime() > on.getTime()) return false;
  if (p.effectiveTo == null) return true;
  if (through === null) return false;
  const last = through && through.getTime() > on.getTime() ? through : on;
  return p.effectiveTo.getTime() > last.getTime();
};

/** Today as the Company's date label (UTC midnight of the Company's calendar date; Brief 15 A). */
export async function pmScopeToday(db: unknown, companyId: string, now: Date = new Date()): Promise<Date> {
  return businessDateOf(now, await companyTimeZone(db, companyId));
}

/**
 * The live Units, in Buildings that have a Property Management period (begun, future or ended), that
 * hold no Property Management role in force on `on`. `[]` when no Building asked about has a period.
 *
 * @param buildingIds the Buildings asked about; null = every Building of the Company.
 * @param on a UTC-midnight day label (or a function of the Company's zone giving one); omitted = today in the Company's zone.
 * @param onlyUnitIds narrows the answer to these Units (a single-Unit check reads one Unit, not a Building).
 * @param through the last day of a span beginning on `on` (inclusive); null = open-ended; omitted = the one day.
 */
export async function unitIdsOutsidePm(
  db: unknown,
  companyId: string,
  buildingIds: readonly string[] | null,
  on?: PmDay,
  onlyUnitIds?: readonly string[],
  through?: Date | null,
): Promise<string[]> {
  if (buildingIds && !buildingIds.length) return [];
  if (onlyUnitIds && !onlyUnitIds.length) return [];
  const client = db as PmUnitScopeDb;

  const periods = (await client.pmBuildingAttachment.findMany({
    where: { companyId, ...(buildingIds ? { buildingId: { in: [...buildingIds] } } : {}) },
    select: { buildingId: true, effectiveFrom: true, effectiveTo: true },
  })) as Row[];
  // The control: no attachment, no clause, no further read.
  if (!periods.length) return [];

  const day = typeof on === "function" ? on(await companyTimeZone(db, companyId)) : (on ?? (await pmScopeToday(db, companyId)));
  // Ledger review F1: any period row, begun or not, makes the roles decide on every day.
  const attached = [...new Set(periods.map((p) => p.buildingId))];

  const units = (await client.unit.findMany({
    where: { companyId, buildingId: { in: attached }, isDeleted: false, ...(onlyUnitIds ? { id: { in: [...onlyUnitIds] } } : {}) },
    select: { id: true },
  })) as Array<{ id: string }>;
  if (!units.length) return [];

  const roles = (await client.rentalUnit.findMany({
    where: { companyId, unitId: { in: units.map((u) => u.id) } },
    select: { unitId: true, effectiveFrom: true, effectiveTo: true },
  })) as RoleRow[];
  const inPm = new Set(roles.filter((r) => inForceOn(r, day, through)).map((r) => r.unitId));
  return units.filter((u) => !inPm.has(u.id)).map((u) => u.id);
}

/**
 * RULING K (the owner, 15 November 2026): "the Service Fee is not owed **before the role**".
 *
 * The first day this Unit was ever in Property Management — the earliest start of any role it has
 * held, begun or ended. `null` means the question does not arise:
 *
 *   - the Company has no Property Management period anywhere (THE CONTROL: nothing else is read,
 *     and every caller behaves exactly as it did before this file existed);
 *   - or the Unit has never held a role, which is not "before the role" — it is ruling G's case,
 *     and ruling K did not touch it.
 *
 * Note what this is NOT: it is not "in force on a day". A role that has since ENDED still began,
 * so days after it are not before it. That distinction is the whole of ruling K's second half: the
 * fee is refused for days the company had not started managing, never for days after it stopped —
 * those are ruling J's, where "the service was agreed when the lease began, so the fee is owed".
 */
export async function unitRoleBeganOn(db: unknown, companyId: string, unitId: string): Promise<Date | null> {
  const client = db as PmUnitScopeDb;
  const periods = (await client.pmBuildingAttachment.findMany({
    where: { companyId },
    select: { buildingId: true },
  })) as Array<{ buildingId: string }>;
  if (!periods.length) return null;
  const roles = (await client.rentalUnit.findMany({
    where: { companyId, unitId },
    select: { unitId: true, effectiveFrom: true, effectiveTo: true },
  })) as RoleRow[];
  if (!roles.length) return null;
  return new Date(Math.min(...roles.map((r) => r.effectiveFrom.getTime())));
}

/** A Unit named to a Property Management action that is not in Property Management (409). */
export class UnitNotInPropertyManagementError extends Error {
  readonly statusCode = 409;
  readonly code = UNIT_NOT_IN_PROPERTY_MANAGEMENT;
  constructor(
    message: string,
    readonly details: { units: Array<{ unitId: string; unitNumber: string | null }> },
  ) {
    super(message);
    this.name = "UnitNotInPropertyManagementError";
  }
}

const listed = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** Unit numbers of the given Units, for a refusal that names them. */
export async function namePmUnits(db: unknown, companyId: string, unitIds: readonly string[]): Promise<Array<{ unitId: string; unitNumber: string | null }>> {
  if (!unitIds.length) return [];
  const rows = (await (db as PmUnitScopeDb).unit.findMany({ where: { id: { in: [...unitIds] }, companyId }, select: { id: true, unitNumber: true } })) as Array<{ id: string; unitNumber: string | null }>;
  return unitIds.map((id) => ({ unitId: id, unitNumber: rows.find((r) => r.id === id)?.unitNumber ?? null }));
}

/** "Unit 3" / "Units 1, 2 and 3", in plain words, for the refusals below. */
export function pmUnitsPhrase(units: ReadonlyArray<{ unitNumber: string | null }>): { subject: string; verb: string } {
  const numbers = units.flatMap((u) => (u.unitNumber ? [u.unitNumber] : []));
  if (!numbers.length) return units.length === 1 ? { subject: "This unit", verb: "is" } : { subject: "These units", verb: "are" };
  return { subject: `${numbers.length === 1 ? "Unit" : "Units"} ${listed(numbers)}`, verb: numbers.length === 1 ? "is" : "are" };
}

/**
 * Refuses, by name, when any of `unitIds` is outside Property Management on `on` (today in the
 * Company's zone when omitted). Units in a Building that was never ticked pass, as before.
 * `sentence` receives the Units' phrase and writes the caller's own plain-words message.
 */
export async function assertUnitsInPm(
  db: unknown,
  args: { companyId: string; unitIds: readonly string[]; on?: PmDay; through?: Date | null; sentence: (who: { subject: string; verb: string }) => string },
): Promise<void> {
  const ids = [...new Set(args.unitIds)];
  if (!ids.length) return;
  const outside = await unitIdsOutsidePm(db, args.companyId, null, args.on, ids, args.through);
  if (!outside.length) return;
  const units = await namePmUnits(db, args.companyId, outside);
  throw new UnitNotInPropertyManagementError(args.sentence(pmUnitsPhrase(units)), { units });
}
