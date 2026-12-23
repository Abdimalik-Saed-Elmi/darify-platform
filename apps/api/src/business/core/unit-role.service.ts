import type { Prisma } from "@prisma/client";
import { recordUnitRoleChange } from "@/business/core/unit-history.service";
import { assertMayAttach, assertMayDetach, type RolePeriod, type UnitRoleKind, UnitRoleRuleError } from "@/business/core/unit-roles";

/**
 * Core half of attaching and detaching a Unit role (brief 8 F; unit-roles.ts). Every Module's role
 * service calls these two functions and hands in its OWN table's reads and writes as callbacks, so:
 *   - the rules (one open period, no overlap, never deleted) and the Unit Event are written once;
 *   - core never names a module table (the callbacks are the Module's code, run in the Module's
 *     transaction), so core still reads only platform (ADR-019, ADR-041).
 * The Unit must exist in the Company and not be deleted. Its identity is never touched: a role
 * attaches by `unitId` and nothing on the Unit changes.
 */

type Db = Prisma.TransactionClient;

export type RoleTable<T extends RolePeriod> = {
  /** Every row of this role on this Unit, closed ones included. */
  periods: () => Promise<T[]>;
  /** Insert the new open row. */
  create: (effectiveFrom: Date) => Promise<T>;
  /** Close the row. */
  close: (id: string, effectiveTo: Date) => Promise<T>;
};

export class UnitNotFoundError extends Error {
  constructor() {
    super("Unit not found");
    this.name = "UnitNotFoundError";
  }
}

async function assertUnit(db: Db, companyId: string, unitId: string): Promise<void> {
  const unit = await db.unit.findFirst({ where: { id: unitId, companyId, isDeleted: false }, select: { id: true } });
  if (!unit) throw new UnitNotFoundError();
}

export async function attachUnitRole<T extends RolePeriod>(
  db: Db,
  args: { companyId: string; unitId: string; kind: UnitRoleKind; effectiveFrom: Date; authorisedByPersonId?: string | null; context?: Record<string, unknown> },
  table: Pick<RoleTable<T>, "periods" | "create">,
): Promise<T> {
  await assertUnit(db, args.companyId, args.unitId);
  assertMayAttach(args.kind, await table.periods(), args.effectiveFrom);
  const row = await table.create(args.effectiveFrom);
  await recordUnitRoleChange(db, { ...args, roleId: row.id, change: "ATTACHED", effectiveTo: null });
  return row;
}

export async function detachUnitRole<T extends RolePeriod>(
  db: Db,
  args: { companyId: string; unitId: string; kind: UnitRoleKind; effectiveTo: Date; authorisedByPersonId?: string | null; context?: Record<string, unknown> },
  table: Pick<RoleTable<T>, "periods" | "close">,
): Promise<T> {
  await assertUnit(db, args.companyId, args.unitId);
  const open = assertMayDetach(args.kind, await table.periods(), args.effectiveTo);
  const row = await table.close(open.id, args.effectiveTo);
  await recordUnitRoleChange(db, { ...args, roleId: row.id, change: "DETACHED", effectiveFrom: open.effectiveFrom });
  return row;
}

export { UnitRoleRuleError };
