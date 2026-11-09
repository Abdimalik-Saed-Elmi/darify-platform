/**
 * Phase 0 step 9 (ADR-005): one RentalProfile per Unit, copied from the Unit's own columns.
 *
 * Shared by the up/down scripts (`scripts/phase0-step9-rental-profile-up.ts`, `-down.ts`), the
 * golden-master hook (`scripts/phase0-through-step9.ts`) and the tests, so all run the same code.
 *
 * - Additive: it creates RentalProfile rows and writes nothing on Unit. The Unit columns stay as
 *   the ADR-018 mirror (rental-profile.service.ts), so no `updatedAt` moves and no frozen response
 *   changes.
 * - Soft-deleted Units are included (ADR-030): a restored Unit must find its rents. Every count is
 *   reported twice, live and deleted.
 * - Idempotent: a Unit that already has a profile is skipped, whatever the profile holds.
 * - Checked: afterwards every Unit has exactly one profile, no profile points at a missing Unit,
 *   and every profile equals its Unit's mirror columns.
 *
 * Down: copies each profile back onto its Unit's mirror columns where they differ (a raw update, so
 * `updatedAt` is untouched, as in step 6), then deletes every profile. On a database where the
 * mirror was always written this repairs nothing and the round trip is byte-identical.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { pickRentalValues, RENTAL_PROFILE_FIELDS, rentalValuesEqual, type RentalProfileValues } from "./rental-profile.service";

export type LiveDeleted = { live: number; deleted: number };
const zero = (): LiveDeleted => ({ live: 0, deleted: 0 });
const bump = (c: LiveDeleted, isDeleted: boolean | null | undefined) => {
  if (isDeleted) c.deleted++;
  else c.live++;
};

/** The client the backfill needs: the two delegates plus raw commands for the down's silent repair. */
export type BackfillDb = Pick<Prisma.TransactionClient, "rentalProfile" | "unit"> & Partial<Pick<PrismaClient, "$runCommandRaw">>;

const unitSelect = {
  id: true,
  companyId: true,
  isDeleted: true,
  monthlyRent: true,
  dailyRent: true,
  weeklyRent: true,
  biAnnualRent: true,
  annualRent: true,
  status: true,
  serviceChargeOverride: true,
} satisfies Prisma.UnitSelect;

export interface RentalProfileBackfillReport {
  dryRun: boolean;
  units: LiveDeleted;
  profilesCreated: LiveDeleted;
  alreadyPresent: LiveDeleted;
}

export interface RentalProfileCheck {
  units: LiveDeleted;
  profiles: number;
  unitsWithoutProfile: LiveDeleted;
  /** More than one profile for one Unit (the unique index should make this impossible). */
  duplicateProfiles: number;
  /** Profiles whose unitId names no Unit. */
  orphanProfiles: number;
  /** Profiles that differ from their Unit's ADR-018 mirror columns. */
  mirrorMismatches: LiveDeleted;
  mirrorMismatchUnitIds: string[];
}

export async function backfillRentalProfiles(db: BackfillDb, opts: { dryRun: boolean; log: (m: string) => void }): Promise<RentalProfileBackfillReport> {
  const units = await db.unit.findMany({ select: unitSelect, orderBy: { id: "asc" } });
  const existing = new Set((await db.rentalProfile.findMany({ select: { unitId: true } })).map((p) => p.unitId));
  const report: RentalProfileBackfillReport = { dryRun: opts.dryRun, units: zero(), profilesCreated: zero(), alreadyPresent: zero() };
  const toCreate = [] as typeof units;
  for (const u of units) {
    bump(report.units, u.isDeleted);
    if (existing.has(u.id)) bump(report.alreadyPresent, u.isDeleted);
    else {
      bump(report.profilesCreated, u.isDeleted);
      toCreate.push(u);
    }
  }
  const fmt = (c: LiveDeleted) => `${c.live} live, ${c.deleted} deleted`;
  opts.log(
    `${opts.dryRun ? "[dry run] " : ""}step 9 RentalProfile: Units ${fmt(report.units)}; profiles to create ${fmt(report.profilesCreated)}; already present ${fmt(report.alreadyPresent)}`,
  );
  if (opts.dryRun) return report;
  // One create per Unit (not createMany), so the golden-master harness assigns its deterministic ids.
  for (const u of toCreate) {
    await db.rentalProfile.create({ data: { unitId: u.id, companyId: u.companyId, ...pickRentalValues(u) } });
  }
  return report;
}

export async function checkRentalProfiles(db: BackfillDb): Promise<RentalProfileCheck> {
  const units = await db.unit.findMany({ select: unitSelect });
  const profiles = await db.rentalProfile.findMany({
    select: { unitId: true, monthlyRent: true, dailyRent: true, weeklyRent: true, biAnnualRent: true, annualRent: true, status: true, serviceChargeOverride: true },
  });
  const byUnit = new Map<string, RentalProfileValues[]>();
  for (const p of profiles) byUnit.set(p.unitId, [...(byUnit.get(p.unitId) ?? []), pickRentalValues(p)]);
  const check: RentalProfileCheck = {
    units: zero(),
    profiles: profiles.length,
    unitsWithoutProfile: zero(),
    duplicateProfiles: 0,
    orphanProfiles: 0,
    mirrorMismatches: zero(),
    mirrorMismatchUnitIds: [],
  };
  const unitIds = new Set<string>();
  for (const u of units) {
    unitIds.add(u.id);
    bump(check.units, u.isDeleted);
    const found = byUnit.get(u.id) ?? [];
    if (!found.length) bump(check.unitsWithoutProfile, u.isDeleted);
    if (found.length > 1) check.duplicateProfiles += found.length - 1;
    if (found[0] && !rentalValuesEqual(found[0], pickRentalValues(u))) {
      bump(check.mirrorMismatches, u.isDeleted);
      check.mirrorMismatchUnitIds.push(u.id);
    }
  }
  for (const unitId of byUnit.keys()) if (!unitIds.has(unitId)) check.orphanProfiles += byUnit.get(unitId)!.length;
  return check;
}

/** The step's promise: one line per broken count. Empty means the check passed. */
export function rentalProfileProblems(check: RentalProfileCheck): string[] {
  const out: string[] = [];
  const total = (c: LiveDeleted) => c.live + c.deleted;
  if (total(check.unitsWithoutProfile)) out.push(`${total(check.unitsWithoutProfile)} Units without a RentalProfile`);
  if (check.duplicateProfiles) out.push(`${check.duplicateProfiles} duplicate RentalProfiles`);
  if (check.orphanProfiles) out.push(`${check.orphanProfiles} RentalProfiles whose Unit does not exist`);
  if (total(check.mirrorMismatches)) out.push(`${total(check.mirrorMismatches)} RentalProfiles that differ from their Unit's mirror columns`);
  return out;
}

export interface RentalProfileDownReport {
  dryRun: boolean;
  profiles: number;
  /** Units whose mirror columns were rewritten from their profile before the delete. */
  mirrorRepaired: LiveDeleted;
  deleted: number;
}

export async function rentalProfilesDown(db: BackfillDb, opts: { dryRun: boolean; log: (m: string) => void }): Promise<RentalProfileDownReport> {
  const units = await db.unit.findMany({ select: unitSelect });
  const unitById = new Map(units.map((u) => [u.id, u]));
  const profiles = await db.rentalProfile.findMany({
    select: { id: true, unitId: true, monthlyRent: true, dailyRent: true, weeklyRent: true, biAnnualRent: true, annualRent: true, status: true, serviceChargeOverride: true },
  });
  const report: RentalProfileDownReport = { dryRun: opts.dryRun, profiles: profiles.length, mirrorRepaired: zero(), deleted: 0 };
  const repairs: { unitId: string; values: RentalProfileValues }[] = [];
  for (const p of profiles) {
    const u = unitById.get(p.unitId);
    if (!u) continue;
    const values = pickRentalValues(p);
    if (!rentalValuesEqual(values, pickRentalValues(u))) {
      bump(report.mirrorRepaired, u.isDeleted);
      repairs.push({ unitId: u.id, values });
    }
  }
  opts.log(
    `${opts.dryRun ? "[dry run] " : ""}step 9 down: ${profiles.length} RentalProfiles; Unit mirrors to repair from their profile ${report.mirrorRepaired.live} live, ${report.mirrorRepaired.deleted} deleted`,
  );
  if (opts.dryRun) return report;
  if (repairs.length) {
    if (!db.$runCommandRaw) throw new Error("step 9 down needs $runCommandRaw to repair Unit mirrors without touching updatedAt");
    const BATCH = 500;
    for (let i = 0; i < repairs.length; i += BATCH) {
      await db.$runCommandRaw({
        update: "Unit",
        updates: repairs.slice(i, i + BATCH).map((r) => {
          const $set: Record<string, string | number | null> = {};
          for (const f of RENTAL_PROFILE_FIELDS) $set[f] = r.values[f];
          return { q: { _id: { $oid: r.unitId } }, u: { $set } };
        }) as Prisma.InputJsonValue,
      });
    }
  }
  const del = await db.rentalProfile.deleteMany({});
  report.deleted = del.count;
  return report;
}
