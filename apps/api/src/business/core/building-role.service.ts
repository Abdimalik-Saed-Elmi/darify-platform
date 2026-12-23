import type { Prisma } from "@prisma/client";
import { alreadyAttached, assertMayAttach, assertMayDetach, type BuildingRoleKind, BuildingRoleRuleError, isOpenSlotConflict, type RolePeriod, toUtcDayKey } from "@/business/core/building-roles";

/**
 * Core half of attaching and detaching a building attachment (Brief 16 item 4; building-roles.ts).
 * The sibling of unit-role.service.ts. Every Module's building-attachment service calls these two
 * functions and hands in its OWN table's reads and writes as callbacks, so:
 *   - the rules (one open period per Building per business, no overlap, never deleted) are written once;
 *   - core never names a module table (the callbacks are the Module's code, run in the Module's
 *     transaction), so core still reads only kernel.
 * The Building must exist in the Company and not be deleted. Nothing on the Building changes.
 *
 * Unlike a Unit role, NO Unit Event is written: a Unit Event needs a Unit, and the Units of the
 * Building get theirs from the per-unit attach the Module's bulk action calls. There is no building
 * event stream.
 *
 * One open period per Building per business is also held by the database (ledger review F1): the
 * module's row carries `openSlot` under a unique index, and an insert the index refuses is answered
 * here with the rule's own `ALREADY_ATTACHED`.
 *
 * The transaction is always the caller's. Dates are stored as UTC-midnight day keys: the day is taken
 * here, so the three Modules cannot differ.
 */

type Db = Prisma.TransactionClient;

export type BuildingRoleTable<T extends RolePeriod> = {
  /** Every row of this business on this Building, closed ones included. */
  periods: () => Promise<T[]>;
  /**
   * Insert the new open row, with `openSlot: OPEN_SLOT` (building-roles.ts). `effectiveFrom` is
   * already a UTC-midnight day key. It must be the transaction's FIRST write: when the index refuses
   * it, nothing else has been written.
   */
  create: (effectiveFrom: Date) => Promise<T>;
  /** Close the row: `effectiveTo` (already a UTC-midnight day key) and `openSlot: id`, in ONE write. */
  close: (id: string, effectiveTo: Date) => Promise<T>;
};

export class BuildingNotFoundError extends Error {
  constructor() {
    super("Building not found");
    this.name = "BuildingNotFoundError";
  }
}

export type BuildingFacts = { id: string; name: string; propertyId: string | null };
export type BuildingUnit = { id: string; unitNumber: string };

/** The Building, in the Company and not deleted; otherwise `BuildingNotFoundError`. */
export async function assertBuilding(db: Db, companyId: string, buildingId: string): Promise<BuildingFacts> {
  const building = await db.building.findFirst({ where: { id: buildingId, companyId, isDeleted: false }, select: { id: true, name: true, propertyId: true } });
  if (!building) throw new BuildingNotFoundError();
  return { id: building.id, name: building.name, propertyId: building.propertyId ?? null };
}

/**
 * The live Units of the Building (`Unit.buildingId` equals it, same Company, not deleted), by Unit
 * number. A unit id that is not in this list is not in the Building: that is the check behind
 * `UNIT_NOT_IN_BUILDING`. Does not check the Building itself: call `assertBuilding` first.
 */
export async function unitsOfBuilding(db: Db, companyId: string, buildingId: string): Promise<BuildingUnit[]> {
  return db.unit.findMany({ where: { companyId, buildingId, isDeleted: false }, select: { id: true, unitNumber: true }, orderBy: [{ unitNumber: "asc" }, { id: "asc" }] });
}

export async function attachBuildingRole<T extends RolePeriod>(
  db: Db,
  args: { companyId: string; buildingId: string; kind: BuildingRoleKind; effectiveFrom: Date },
  table: Pick<BuildingRoleTable<T>, "periods" | "create">,
): Promise<T> {
  await assertBuilding(db, args.companyId, args.buildingId);
  const from = toUtcDayKey(args.effectiveFrom);
  assertMayAttach(args.kind, await table.periods(), from);
  try {
    return await table.create(from);
  } catch (error) {
    // Ledger review F1: another tick's open row got there between the read above and this insert. The
    // unique index on (companyId, buildingId, openSlot) refused it: the same refusal as the rule's.
    // The caller's transaction is finished by this failure and rolls back whatever it wrote.
    if (isOpenSlotConflict(error)) throw alreadyAttached(args.kind);
    throw error;
  }
}

export async function detachBuildingRole<T extends RolePeriod>(
  db: Db,
  args: { companyId: string; buildingId: string; kind: BuildingRoleKind; effectiveTo: Date },
  table: Pick<BuildingRoleTable<T>, "periods" | "close">,
): Promise<T> {
  await assertBuilding(db, args.companyId, args.buildingId);
  const to = toUtcDayKey(args.effectiveTo);
  const open = assertMayDetach(args.kind, await table.periods(), to);
  return table.close(open.id, to);
}

export { BuildingRoleRuleError };
