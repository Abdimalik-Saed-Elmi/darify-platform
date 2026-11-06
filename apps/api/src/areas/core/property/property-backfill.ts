/**
 * Phase 0 step 3: one Property per Building (1:1), and every Unit's propertyId (ADR-006, ADR-028).
 *
 * Shared by the up/down scripts (`scripts/p0-step3-property-up.ts`, `-down.ts`), the golden-master
 * hook (GM_BEFORE_EXERCISE) and the tests, so all three run the same code.
 *
 * - Additive: it creates Property records and sets `Building.propertyId` / `Unit.propertyId`.
 *   Nothing else changes, and no existing field is read differently.
 * - Soft-deleted rows are included (ADR-030). A Property carries its Building's `isDeleted` flag,
 *   and every count is reported twice, for live and for deleted rows.
 * - Idempotent: a Building that already has a Property and a Unit that already has a propertyId are
 *   skipped. Each Property is created and linked to its Building in one transaction, so a crash can
 *   not leave a Property no Building points at.
 * - Linking writes the record's own `updatedAt` back, so a backfill is not an edit: list ordering
 *   and the `updatedAt` the frozen responses show (ADR-018) are unchanged.
 */
import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

/** A client that can open its own transaction (the app client, the harness client, FakePrisma). */
export type BackfillClient = Tx & {
  $transaction<T>(work: (tx: Tx) => Promise<T>, options?: unknown): Promise<T>;
};

export type LiveDeleted = { live: number; deleted: number };

const zero = (): LiveDeleted => ({ live: 0, deleted: 0 });
const bump = (c: LiveDeleted, isDeleted: boolean | null | undefined) => {
  if (isDeleted) c.deleted++;
  else c.live++;
};

export interface PropertyBackfillReport {
  dryRun: boolean;
  buildings: LiveDeleted;
  /** Buildings given a new Property by this run (or that would be, on a dry run). */
  propertiesCreated: LiveDeleted;
  buildingsAlreadyLinked: LiveDeleted;
  units: LiveDeleted;
  /** Units whose propertyId was set by this run (or would be, on a dry run). */
  unitsLinked: LiveDeleted;
  unitsAlreadyLinked: LiveDeleted;
}

/** The state the step promises once the backfill has run. Every count must be zero. */
export interface PropertyLinkCheck {
  /** ADR-028: the schema allows a null Building, but no existing Unit may have one. */
  unitsWithoutBuilding: LiveDeleted;
  /** Unit.buildingId names a Building that does not exist (no Property can be derived). */
  unitsWithMissingBuilding: LiveDeleted;
  buildingsWithoutProperty: LiveDeleted;
  /** Building.propertyId names a Property that does not exist. */
  buildingsWithMissingProperty: LiveDeleted;
  unitsWithoutProperty: LiveDeleted;
  /** Unit.propertyId differs from its Building's propertyId. */
  unitsOnOtherProperty: LiveDeleted;
  /** A Property's isDeleted differs from its Building's (ADR-030 carries the flag). */
  propertiesWithWrongDeletedFlag: LiveDeleted;
  /** Properties no Building points at. */
  propertiesWithoutBuilding: LiveDeleted;
}

type BuildingRow = { id: string; companyId: string; name: string; isDeleted: boolean; propertyId: string | null; updatedAt: Date };
type UnitRow = { id: string; buildingId: string | null; propertyId: string | null; isDeleted: boolean; updatedAt: Date };

const BUILDING_SELECT = { id: true, companyId: true, name: true, isDeleted: true, propertyId: true, updatedAt: true } as const;
const UNIT_SELECT = { id: true, buildingId: true, propertyId: true, isDeleted: true, updatedAt: true } as const;

/** Every Building (live and deleted) gets its Property; every Unit gets its Building's. */
export async function backfillProperties(
  db: BackfillClient,
  opts: { dryRun?: boolean; companyId?: string } = {},
): Promise<PropertyBackfillReport> {
  const dryRun = opts.dryRun ?? false;
  const scope = opts.companyId ? { companyId: opts.companyId } : {};
  const report: PropertyBackfillReport = {
    dryRun,
    buildings: zero(),
    propertiesCreated: zero(),
    buildingsAlreadyLinked: zero(),
    units: zero(),
    unitsLinked: zero(),
    unitsAlreadyLinked: zero(),
  };

  // Creation order, so Property ids follow Building ids.
  const buildings = (await db.building.findMany({ where: scope, select: BUILDING_SELECT, orderBy: { id: "asc" } })) as BuildingRow[];
  const propertyOf = new Map<string, string | null>();
  for (const b of buildings) {
    bump(report.buildings, b.isDeleted);
    if (b.propertyId) {
      bump(report.buildingsAlreadyLinked, b.isDeleted);
      propertyOf.set(b.id, b.propertyId);
      continue;
    }
    bump(report.propertiesCreated, b.isDeleted);
    if (dryRun) {
      propertyOf.set(b.id, null);
      continue;
    }
    const propertyId = await db.$transaction(async (tx) => {
      // Re-read inside the transaction: a concurrent run (or the write path) may have linked it.
      const current = (await tx.building.findFirst({ where: { id: b.id }, select: BUILDING_SELECT })) as BuildingRow | null;
      if (current?.propertyId) return current.propertyId;
      const property = await tx.property.create({
        data: { companyId: b.companyId, name: b.name, isDeleted: b.isDeleted },
        select: { id: true },
      });
      await tx.building.update({
        where: { id: b.id },
        data: { propertyId: property.id, updatedAt: b.updatedAt },
        select: { id: true },
      });
      return property.id;
    });
    propertyOf.set(b.id, propertyId);
  }

  const units = (await db.unit.findMany({ where: scope, select: UNIT_SELECT, orderBy: { id: "asc" } })) as UnitRow[];
  for (const u of units) {
    bump(report.units, u.isDeleted);
    if (u.propertyId) {
      bump(report.unitsAlreadyLinked, u.isDeleted);
      continue;
    }
    // A Unit with no Building, or with a Building that does not exist, is left alone and shows
    // in checkPropertyLinks; inventing a Property for it would hide a data problem.
    if (!u.buildingId || !propertyOf.has(u.buildingId)) continue;
    bump(report.unitsLinked, u.isDeleted);
    if (dryRun) continue;
    await db.unit.update({
      where: { id: u.id },
      data: { propertyId: propertyOf.get(u.buildingId)!, updatedAt: u.updatedAt },
      select: { id: true },
    });
  }
  return report;
}

/** Reads the current state and counts every way it falls short of the step's promise. */
export async function checkPropertyLinks(db: Tx, opts: { companyId?: string } = {}): Promise<PropertyLinkCheck> {
  const scope = opts.companyId ? { companyId: opts.companyId } : {};
  const [buildings, units, properties] = await Promise.all([
    db.building.findMany({ where: scope, select: BUILDING_SELECT }) as Promise<BuildingRow[]>,
    db.unit.findMany({ where: scope, select: UNIT_SELECT }) as Promise<UnitRow[]>,
    db.property.findMany({ where: scope, select: { id: true, isDeleted: true } }),
  ]);
  const check: PropertyLinkCheck = {
    unitsWithoutBuilding: zero(),
    unitsWithMissingBuilding: zero(),
    buildingsWithoutProperty: zero(),
    buildingsWithMissingProperty: zero(),
    unitsWithoutProperty: zero(),
    unitsOnOtherProperty: zero(),
    propertiesWithWrongDeletedFlag: zero(),
    propertiesWithoutBuilding: zero(),
  };
  const buildingById = new Map(buildings.map((b) => [b.id, b]));
  const propertyById = new Map(properties.map((p) => [p.id, p]));
  const linked = new Set<string>();
  for (const b of buildings) {
    if (!b.propertyId) {
      bump(check.buildingsWithoutProperty, b.isDeleted);
      continue;
    }
    linked.add(b.propertyId);
    const p = propertyById.get(b.propertyId);
    if (!p) bump(check.buildingsWithMissingProperty, b.isDeleted);
    else if (p.isDeleted !== b.isDeleted) bump(check.propertiesWithWrongDeletedFlag, b.isDeleted);
  }
  for (const p of properties) if (!linked.has(p.id)) bump(check.propertiesWithoutBuilding, p.isDeleted);
  for (const u of units) {
    if (!u.buildingId) bump(check.unitsWithoutBuilding, u.isDeleted);
    else if (!buildingById.has(u.buildingId)) bump(check.unitsWithMissingBuilding, u.isDeleted);
    if (!u.propertyId) {
      bump(check.unitsWithoutProperty, u.isDeleted);
      continue;
    }
    const b = u.buildingId ? buildingById.get(u.buildingId) : undefined;
    if (b && b.propertyId !== u.propertyId) bump(check.unitsOnOtherProperty, u.isDeleted);
  }
  return check;
}

/** One line per non-zero count; empty means the step's promise holds. */
export function propertyLinkProblems(check: PropertyLinkCheck): string[] {
  return Object.entries(check)
    .filter(([, c]) => c.live + c.deleted > 0)
    .map(([k, c]) => `${k}: ${c.live} live, ${c.deleted} deleted`);
}

export interface PropertyRollbackReport {
  dryRun: boolean;
  buildingsUnlinked: LiveDeleted;
  unitsUnlinked: LiveDeleted;
  propertiesDeleted: LiveDeleted;
}

/**
 * The down half: removes `Unit.propertyId` and `Building.propertyId` (the fields are unset, as
 * before the step) and deletes every Property. Run it only after the step's code is reverted,
 * because that code creates Properties for new Buildings.
 */
export async function rollbackProperties(db: Tx, opts: { dryRun?: boolean; companyId?: string } = {}): Promise<PropertyRollbackReport> {
  const dryRun = opts.dryRun ?? false;
  const scope = opts.companyId ? { companyId: opts.companyId } : {};
  const report: PropertyRollbackReport = { dryRun, buildingsUnlinked: zero(), unitsUnlinked: zero(), propertiesDeleted: zero() };
  const units = (await db.unit.findMany({ where: scope, select: UNIT_SELECT, orderBy: { id: "asc" } })) as UnitRow[];
  for (const u of units) {
    if (!u.propertyId) continue;
    bump(report.unitsUnlinked, u.isDeleted);
    if (!dryRun) await db.unit.update({ where: { id: u.id }, data: { propertyId: { unset: true }, updatedAt: u.updatedAt }, select: { id: true } });
  }
  const buildings = (await db.building.findMany({ where: scope, select: BUILDING_SELECT, orderBy: { id: "asc" } })) as BuildingRow[];
  for (const b of buildings) {
    if (!b.propertyId) continue;
    bump(report.buildingsUnlinked, b.isDeleted);
    if (!dryRun) await db.building.update({ where: { id: b.id }, data: { propertyId: { unset: true }, updatedAt: b.updatedAt }, select: { id: true } });
  }
  const properties = await db.property.findMany({ where: scope, select: { id: true, isDeleted: true } });
  for (const p of properties) bump(report.propertiesDeleted, p.isDeleted);
  if (!dryRun) await db.property.deleteMany({ where: scope });
  return report;
}
