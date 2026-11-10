/**
 * Phase 0 step 9 (ADR-005): the pm rental profile of a Unit, and the ADR-018 mirror.
 *
 * One RentalProfile per Unit (collection `pm_rental_profiles`, 1:1 on a plain `unitId`, no
 * relation) holds what ADR-005 moves out of core Unit: the five rents, the Occupancy cache
 * (`status`) and the per-Unit Management Charge override (`serviceChargeOverride`). It is the
 * source of truth for those seven values. Every reader that USES one of them reads it here, and
 * every writer writes it here: this module is their single writer.
 *
 * ADR-018 compatibility shim, part 3 (the mirror). The same seven columns still exist on Unit,
 * because many frozen responses return whole Unit records (`include: { unit: true }` and the like)
 * and must keep showing them. Those Unit columns are a read-only MIRROR: nothing reads them for a
 * decision any more, and only this module writes them (`unitMirrorColumns`, `writeRentalFields`).
 * Step 13 drops the mirror once every raw-record response goes through a shim. Until then a
 * mismatch between a profile and its Unit's mirror is a defect the backfill check reports.
 *
 * Exit condition (ADR-018): at the end of Phase 1 the human decides whether the frontend moves to
 * the new shape (`GET /units/:id/rental-profile` or similar) or the mirror stays.
 */
import type { Prisma, UnitStatus } from "@prisma/client";

/** The delegates this module needs; satisfied by the app client, a transaction and the harness. */
export type RentalDb = Pick<Prisma.TransactionClient, "rentalProfile" | "unit">;
/** A client that can also open a transaction (the app client, the harness client); a transaction cannot. */
type MaybeTransactional = RentalDb & { $transaction?: <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T> };

/**
 * A live Unit has no RentalProfile. Ledger review S7, D1: "no profile" is never read as "defaults",
 * because that would silently change a Management Charge (a Unit Type rate charged where an override
 * was held). Readers throw this; the owner-invoice draft turns it into a refusal. The cure is the
 * step 9 backfill (`scripts/phase0-step9-rental-profile-up.ts`), whose check the golden-master hook
 * and `unit-creators.test.ts` keep as a gate.
 */
export class RentalProfileMissingError extends Error {
  constructor(public readonly unitIds: readonly string[]) {
    super(`No RentalProfile for Unit(s) ${unitIds.join(", ")}: the Phase 0 step 9 backfill has not run for them`);
    this.name = "RentalProfileMissingError";
  }
}

export const RENTAL_PROFILE_FIELDS = [
  "monthlyRent",
  "dailyRent",
  "weeklyRent",
  "biAnnualRent",
  "annualRent",
  "status",
  "serviceChargeOverride",
] as const;
export type RentalProfileField = (typeof RENTAL_PROFILE_FIELDS)[number];

export type RentalProfileValues = {
  monthlyRent: number | null;
  dailyRent: number | null;
  weeklyRent: number | null;
  biAnnualRent: number | null;
  annualRent: number | null;
  /** Derived Occupancy cache, written only by syncUnitOccupancy() (utils/occupancy.ts). */
  status: UnitStatus;
  serviceChargeOverride: number | null;
};
export type RentalProfilePatch = Partial<RentalProfileValues>;

/** What a Unit without a profile means: no rents, vacant, no override (the Unit column defaults). */
export const RENTAL_PROFILE_DEFAULTS: Readonly<RentalProfileValues> = Object.freeze({
  monthlyRent: null,
  dailyRent: null,
  weeklyRent: null,
  biAnnualRent: null,
  annualRent: null,
  status: "AVAILABLE",
  serviceChargeOverride: null,
});

const isRentalField = (k: string): k is RentalProfileField => (RENTAL_PROFILE_FIELDS as readonly string[]).includes(k);

/**
 * Split a Unit create/update `data` object into the core scalars and the rental fields. Only keys
 * that are present and not `undefined` count as rental values, so a partial update stays partial.
 */
export function splitRentalFields<T extends Record<string, unknown>>(data: T): { core: Omit<T, RentalProfileField>; rental: RentalProfilePatch } {
  const core: Record<string, unknown> = {};
  const rental: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (isRentalField(k)) {
      if (v !== undefined) rental[k] = v;
    } else core[k] = v;
  }
  return { core: core as Omit<T, RentalProfileField>, rental: rental as RentalProfilePatch };
}

/** Pick the seven rental values off any record that carries them (a Unit row, a profile row). */
export function pickRentalValues(row: Partial<RentalProfileValues>): RentalProfileValues {
  return {
    monthlyRent: row.monthlyRent ?? null,
    dailyRent: row.dailyRent ?? null,
    weeklyRent: row.weeklyRent ?? null,
    biAnnualRent: row.biAnnualRent ?? null,
    annualRent: row.annualRent ?? null,
    status: row.status ?? RENTAL_PROFILE_DEFAULTS.status,
    serviceChargeOverride: row.serviceChargeOverride ?? null,
  };
}

/** True when two sets of rental values agree on every field (null and undefined are the same). */
export function rentalValuesEqual(a: Partial<RentalProfileValues>, b: Partial<RentalProfileValues>): boolean {
  return RENTAL_PROFILE_FIELDS.every((f) => (a[f] ?? null) === (b[f] ?? null));
}

/**
 * The ADR-018 mirror: the Unit columns a rental patch is also written to. Today they are the same
 * names and values; this function exists so the mirror has one named place to be removed from.
 */
export function unitMirrorColumns(patch: RentalProfilePatch): RentalProfilePatch {
  const out: Record<string, unknown> = {};
  for (const f of RENTAL_PROFILE_FIELDS) if (patch[f] !== undefined) out[f] = patch[f];
  return out as RentalProfilePatch;
}

const profileSelect = {
  unitId: true,
  monthlyRent: true,
  dailyRent: true,
  weeklyRent: true,
  biAnnualRent: true,
  annualRent: true,
  status: true,
  serviceChargeOverride: true,
} satisfies Prisma.RentalProfileSelect;

/** The profiles of several Units, by unitId. A Unit with no profile is absent from the map. */
export async function readRentalProfiles(db: RentalDb, unitIds: readonly string[]): Promise<Map<string, RentalProfileValues>> {
  const ids = [...new Set(unitIds)];
  if (!ids.length) return new Map();
  const rows = await db.rentalProfile.findMany({ where: { unitId: { in: ids } }, select: profileSelect });
  return new Map(rows.map((r) => [r.unitId, pickRentalValues(r)]));
}

/** A Unit's rental values from a map read by readRentalProfiles. A Unit with no profile throws (D1). */
export function rentalValuesFor(profiles: ReadonlyMap<string, RentalProfileValues>, unitId: string): RentalProfileValues {
  const values = profiles.get(unitId);
  if (!values) throw new RentalProfileMissingError([unitId]);
  return values;
}

export async function readRentalProfile(db: RentalDb, unitId: string): Promise<RentalProfileValues> {
  return rentalValuesFor(await readRentalProfiles(db, [unitId]), unitId);
}

/**
 * Reader helper: copy the named rental fields of each row's Unit onto the row, from one query for
 * all of them. `unitIdOf` says which Unit a row is about. Throws RentalProfileMissingError naming
 * every Unit without a profile (D1: fail closed, all of them at once).
 */
export async function attachRentalFields<T, F extends RentalProfileField>(
  db: RentalDb,
  rows: readonly T[],
  unitIdOf: (row: T) => string,
  fields: readonly F[],
): Promise<(T & Pick<RentalProfileValues, F>)[]> {
  const profiles = await readRentalProfiles(db, rows.map(unitIdOf));
  const missing = [...new Set(rows.map(unitIdOf).filter((id) => !profiles.has(id)))];
  if (missing.length) throw new RentalProfileMissingError(missing);
  return rows.map((row) => {
    const values = rentalValuesFor(profiles, unitIdOf(row));
    const picked = {} as Pick<RentalProfileValues, F>;
    for (const f of fields) picked[f] = values[f];
    return { ...row, ...picked };
  });
}

/**
 * Create the profile of a Unit that has none (a Unit just created, or the backfill). Throws on a
 * second profile for the same Unit (unique unitId).
 */
export async function createRentalProfile(db: RentalDb, unit: { id: string; companyId: string }, values: RentalProfilePatch): Promise<RentalProfileValues> {
  const data = { ...RENTAL_PROFILE_DEFAULTS, ...unitMirrorColumns(values) };
  const row = await db.rentalProfile.create({ data: { unitId: unit.id, companyId: unit.companyId, ...data }, select: profileSelect });
  return pickRentalValues(row);
}

const unitMirrorSelect = {
  id: true,
  companyId: true,
  monthlyRent: true,
  dailyRent: true,
  weeklyRent: true,
  biAnnualRent: true,
  annualRent: true,
  status: true,
  serviceChargeOverride: true,
} satisfies Prisma.UnitSelect;

/**
 * The profile of a Unit, created from the Unit's own mirror columns when it has none (the backfill's
 * copy rule; ledger review S7, D2: the source of truth never invents values). For the single writer
 * and the occupancy sync, which must work on a Unit the backfill has not reached.
 */
export async function ensureRentalProfile(db: RentalDb, unitId: string): Promise<RentalProfileValues> {
  const existing = await db.rentalProfile.findUnique({ where: { unitId }, select: profileSelect });
  if (existing) return pickRentalValues(existing);
  const unit = await db.unit.findUniqueOrThrow({ where: { id: unitId }, select: unitMirrorSelect });
  const row = await db.rentalProfile.create({ data: { unitId: unit.id, companyId: unit.companyId, ...pickRentalValues(unit) }, select: profileSelect });
  return pickRentalValues(row);
}

/**
 * The single writer. Writes a patch of rental values to the Unit's profile (created from the Unit's
 * own mirror columns when it has none, D2), then to the Unit's mirror columns (ADR-018), unless the
 * caller has already put `unitMirrorColumns(patch)` into its own Unit write (`mirror: false`).
 * Given a client that can open a transaction, both writes happen in one (D3); given a transaction,
 * they join it. Returns the profile after the write. An empty patch writes nothing and returns the
 * current values (which must exist).
 */
export async function writeRentalFields(
  db: MaybeTransactional,
  unit: { id: string; companyId: string },
  patch: RentalProfilePatch,
  opts: { mirror?: boolean } = {},
): Promise<RentalProfileValues> {
  const values = unitMirrorColumns(patch);
  if (!Object.keys(values).length) return readRentalProfile(db, unit.id);
  const write = async (tx: RentalDb): Promise<RentalProfileValues> => {
    await ensureRentalProfile(tx, unit.id);
    const row = await tx.rentalProfile.update({ where: { unitId: unit.id }, data: values, select: profileSelect });
    if (opts.mirror !== false) {
      await tx.unit.update({ where: { id: unit.id }, data: values });
    }
    return pickRentalValues(row);
  };
  return typeof db.$transaction === "function" ? db.$transaction((tx) => write(tx)) : write(db);
}
