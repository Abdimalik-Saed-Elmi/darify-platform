/**
 * Phase 0 step 4: Address becomes a core record (ADR-029).
 *
 * Each Building's address fields are copied into one Address, and `Building.addressId` points at it.
 * Units hold no address fields in this schema; a Unit's address is its Building's, reached through
 * its Building, so the Building and its Units already share the one record. Two Buildings with
 * identical fields are NOT merged into one Address: today editing one Building's address never
 * changes another's, and a shared record would (see docs/plans/SPIKE-steps-3-4.md).
 *
 * Shared by the up/down scripts, the golden-master hook and the tests. Additive, idempotent, deleted
 * rows included with their flag (ADR-030), and linking keeps each Building's updatedAt.
 */
import type { Prisma } from "@prisma/client";
import type { BackfillClient, LiveDeleted } from "../property/property-backfill";
import {
  ADDRESS_VALUES_SELECT,
  addressValuesFromBuilding,
  buildingAddressMismatches,
  LEGACY_BUILDING_ADDRESS_SELECT,
  type LegacyBuildingAddressKey,
} from "./address";

type Tx = Prisma.TransactionClient;

const zero = (): LiveDeleted => ({ live: 0, deleted: 0 });
const bump = (c: LiveDeleted, isDeleted: boolean | null | undefined) => {
  if (isDeleted) c.deleted++;
  else c.live++;
};

const BUILDING_SELECT = {
  id: true,
  companyId: true,
  isDeleted: true,
  addressId: true,
  updatedAt: true,
  ...LEGACY_BUILDING_ADDRESS_SELECT,
} as const;

type BuildingRow = { id: string; companyId: string; isDeleted: boolean; addressId: string | null; updatedAt: Date } & Record<
  LegacyBuildingAddressKey,
  string | null
>;

export interface AddressBackfillReport {
  dryRun: boolean;
  buildings: LiveDeleted;
  addressesCreated: LiveDeleted;
  buildingsAlreadyLinked: LiveDeleted;
  /** Buildings with no address value at all; they still get an (empty) Address, so every reader can be repointed. */
  buildingsWithEmptyAddress: LiveDeleted;
}

export async function backfillBuildingAddresses(
  db: BackfillClient,
  opts: { dryRun?: boolean; companyId?: string } = {},
): Promise<AddressBackfillReport> {
  const dryRun = opts.dryRun ?? false;
  const scope = opts.companyId ? { companyId: opts.companyId } : {};
  const report: AddressBackfillReport = {
    dryRun,
    buildings: zero(),
    addressesCreated: zero(),
    buildingsAlreadyLinked: zero(),
    buildingsWithEmptyAddress: zero(),
  };
  const buildings = (await db.building.findMany({ where: scope, select: BUILDING_SELECT, orderBy: { id: "asc" } })) as BuildingRow[];
  for (const b of buildings) {
    bump(report.buildings, b.isDeleted);
    if (Object.values(addressValuesFromBuilding(b)).every((v) => v === null)) bump(report.buildingsWithEmptyAddress, b.isDeleted);
    if (b.addressId) {
      bump(report.buildingsAlreadyLinked, b.isDeleted);
      continue;
    }
    bump(report.addressesCreated, b.isDeleted);
    if (dryRun) continue;
    await db.$transaction(async (tx) => {
      const current = (await tx.building.findFirst({ where: { id: b.id }, select: BUILDING_SELECT })) as BuildingRow | null;
      if (!current || current.addressId) return;
      const address = await tx.address.create({
        data: { companyId: current.companyId, isDeleted: current.isDeleted, ...addressValuesFromBuilding(current) },
        select: { id: true },
      });
      await tx.building.update({
        where: { id: current.id },
        data: { addressId: address.id, updatedAt: current.updatedAt },
        select: { id: true },
      });
    });
  }
  return report;
}

/** The step's promise: every count zero. `fieldMismatches` counts Buildings per differing field. */
export interface AddressCheck {
  buildingsWithoutAddress: LiveDeleted;
  buildingsWithMissingAddress: LiveDeleted;
  /** Buildings where at least one old address field differs from its Address. */
  buildingsWhoseAddressDiffers: LiveDeleted;
  addressesWithWrongDeletedFlag: LiveDeleted;
  addressesWithWrongCompany: LiveDeleted;
  addressesWithoutBuilding: LiveDeleted;
  /** One Address pointed at by more than one Building (this step never does that). */
  addressesSharedByBuildings: LiveDeleted;
  fieldMismatches: Partial<Record<LegacyBuildingAddressKey, number>>;
  /** Up to 20 examples, `<buildingId>.<field>`. */
  examples: string[];
}

/** Compares every old address field of every Building (live and deleted) with its Address. */
export async function checkBuildingAddresses(db: Tx, opts: { companyId?: string } = {}): Promise<AddressCheck> {
  const scope = opts.companyId ? { companyId: opts.companyId } : {};
  const [buildings, addresses] = await Promise.all([
    db.building.findMany({ where: scope, select: BUILDING_SELECT }) as Promise<BuildingRow[]>,
    db.address.findMany({ where: scope, select: { id: true, companyId: true, isDeleted: true, ...ADDRESS_VALUES_SELECT } }),
  ]);
  const check: AddressCheck = {
    buildingsWithoutAddress: zero(),
    buildingsWithMissingAddress: zero(),
    buildingsWhoseAddressDiffers: zero(),
    addressesWithWrongDeletedFlag: zero(),
    addressesWithWrongCompany: zero(),
    addressesWithoutBuilding: zero(),
    addressesSharedByBuildings: zero(),
    fieldMismatches: {},
    examples: [],
  };
  const byId = new Map(addresses.map((a) => [a.id, a]));
  const users = new Map<string, number>();
  for (const b of buildings) {
    if (!b.addressId) {
      bump(check.buildingsWithoutAddress, b.isDeleted);
      continue;
    }
    users.set(b.addressId, (users.get(b.addressId) ?? 0) + 1);
    const a = byId.get(b.addressId);
    if (!a) {
      bump(check.buildingsWithMissingAddress, b.isDeleted);
      continue;
    }
    const diff = buildingAddressMismatches(b, a);
    if (diff.length) {
      bump(check.buildingsWhoseAddressDiffers, b.isDeleted);
      for (const k of diff) {
        check.fieldMismatches[k] = (check.fieldMismatches[k] ?? 0) + 1;
        if (check.examples.length < 20) check.examples.push(`${b.id}.${k}`);
      }
    }
    if (a.isDeleted !== b.isDeleted) bump(check.addressesWithWrongDeletedFlag, b.isDeleted);
    if (a.companyId !== b.companyId) bump(check.addressesWithWrongCompany, b.isDeleted);
  }
  for (const a of addresses) {
    const n = users.get(a.id) ?? 0;
    if (n === 0) bump(check.addressesWithoutBuilding, a.isDeleted);
    if (n > 1) bump(check.addressesSharedByBuildings, a.isDeleted);
  }
  return check;
}

export function addressProblems(check: AddressCheck): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(check)) {
    if (k === "fieldMismatches" || k === "examples") continue;
    const c = v as LiveDeleted;
    if (c.live + c.deleted > 0) out.push(`${k}: ${c.live} live, ${c.deleted} deleted`);
  }
  for (const [k, n] of Object.entries(check.fieldMismatches)) out.push(`Building.${k} differs from its Address on ${n} Building(s)`);
  if (check.examples.length) out.push(`examples: ${check.examples.join(", ")}`);
  return out;
}

export interface AddressRollbackReport {
  dryRun: boolean;
  buildingsUnlinked: LiveDeleted;
  addressesDeleted: LiveDeleted;
}

/**
 * The down half: unsets Building.addressId (keeping updatedAt) and deletes every Address. The old
 * fields were never removed, so nothing else needs restoring. Run it only after the step 4 code is
 * reverted: that code writes Addresses for new and edited Buildings and reads them.
 */
export async function rollbackBuildingAddresses(db: Tx, opts: { dryRun?: boolean; companyId?: string } = {}): Promise<AddressRollbackReport> {
  const dryRun = opts.dryRun ?? false;
  const scope = opts.companyId ? { companyId: opts.companyId } : {};
  const report: AddressRollbackReport = { dryRun, buildingsUnlinked: zero(), addressesDeleted: zero() };
  const buildings = (await db.building.findMany({ where: scope, select: BUILDING_SELECT, orderBy: { id: "asc" } })) as BuildingRow[];
  for (const b of buildings) {
    if (!b.addressId) continue;
    bump(report.buildingsUnlinked, b.isDeleted);
    if (!dryRun) await db.building.update({ where: { id: b.id }, data: { addressId: { unset: true }, updatedAt: b.updatedAt }, select: { id: true } });
  }
  const addresses = await db.address.findMany({ where: scope, select: { id: true, isDeleted: true } });
  for (const a of addresses) bump(report.addressesDeleted, a.isDeleted);
  if (!dryRun) await db.address.deleteMany({ where: scope });
  return report;
}
