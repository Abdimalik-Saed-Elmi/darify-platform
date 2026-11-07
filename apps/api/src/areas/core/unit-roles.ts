/**
 * Unit roles: the role-object pattern's shared rules (brief 8 F; CONTEXT.md "Unit"; ADR-005,
 * ADR-012). One core Unit; each Module keeps its own role table keyed on `unitId`
 * (`pm_rental_units`, `sales_inventory_items`, `assoc_units`). `unitId` never changes. A Module
 * attaches its role and later detaches it. A role row is effective-dated and never deleted: a detach
 * sets `effectiveTo`, and attaching again is a new row.
 *
 * Pure: no Prisma here. Each Module writes its own table and calls these rules first, so the rules
 * are written once for every Module (none of them reads another's table). The Unit Event a role
 * change writes goes through `recordUnitRoleChange` in unit-history.service.ts.
 *
 * Periods are half-open, [effectiveFrom, effectiveTo): a role detached on day D is not active on D,
 * so a detach and the next attach may share a date without overlapping.
 */

/** The role tables that exist, by the opaque kind their Unit Events carry (UnitEvent.sourceKind). */
export const UNIT_ROLE_KINDS = {
  /** pm's role table (`RentalUnit`, `pm_rental_units`). Minimal until step 9 moves the rental fields. */
  PM_RENTAL_UNIT: { module: "pm", label: "rental unit" },
  /** sales's role table (`SalesInventoryItem`, `sales_inventory_items`). */
  SALES_INVENTORY_ITEM: { module: "sales", label: "sales inventory" },
  /** assoc's role table (`AssocUnit`, `assoc_units`, section B). Reserved here so the kind is one list. */
  ASSOC_UNIT: { module: "assoc", label: "association unit" },
} as const;
export type UnitRoleKind = keyof typeof UNIT_ROLE_KINDS;
export type UnitRoleModule = (typeof UNIT_ROLE_KINDS)[UnitRoleKind]["module"];

export type RolePeriod = { id: string; effectiveFrom: Date; effectiveTo: Date | null };

export class UnitRoleRuleError extends Error {
  constructor(
    readonly code: "ALREADY_ATTACHED" | "NOT_ATTACHED" | "ALREADY_DETACHED" | "DETACH_BEFORE_ATTACH" | "ATTACH_INSIDE_PAST_PERIOD",
    message: string,
  ) {
    super(message);
    this.name = "UnitRoleRuleError";
  }
}

const t = (d: Date) => d.getTime();

/** True when the period covers `at` (half-open). */
export function isActiveAt(p: Pick<RolePeriod, "effectiveFrom" | "effectiveTo">, at: Date): boolean {
  return t(p.effectiveFrom) <= t(at) && (p.effectiveTo === null || t(at) < t(p.effectiveTo));
}

/** The period of one role on one Unit that covers `at`, if any. */
export function activePeriod<T extends RolePeriod>(periods: readonly T[], at: Date): T | null {
  return periods.find((p) => isActiveAt(p, at)) ?? null;
}

/** The open period (no effectiveTo), if any. At most one exists when every write goes through these rules. */
export function openPeriod<T extends RolePeriod>(periods: readonly T[]): T | null {
  return periods.find((p) => p.effectiveTo === null) ?? null;
}

/**
 * May this role be attached to the Unit from `from`? `periods` are every row of THIS role on THIS
 * Unit. Refused while a period is open, or when `from` falls inside a closed period (history is
 * never rewritten; ADR-012).
 */
export function assertMayAttach(kind: UnitRoleKind, periods: readonly RolePeriod[], from: Date): void {
  const label = UNIT_ROLE_KINDS[kind].label;
  if (openPeriod(periods)) throw new UnitRoleRuleError("ALREADY_ATTACHED", `This unit already holds an active ${label} role. Detach it first.`);
  // A new open period [from, ∞) overlaps every closed period that ends after `from`.
  const clash = periods.find((p) => p.effectiveTo !== null && t(from) < t(p.effectiveTo));
  if (clash) throw new UnitRoleRuleError("ATTACH_INSIDE_PAST_PERIOD", `The ${label} role of this unit was attached until a later date. Choose a date on or after it ended.`);
}

/** May the open period be detached at `to`? Returns the period to close. */
export function assertMayDetach<T extends RolePeriod>(kind: UnitRoleKind, periods: readonly T[], to: Date): T {
  const label = UNIT_ROLE_KINDS[kind].label;
  const open = openPeriod(periods);
  if (!open) {
    throw periods.length
      ? new UnitRoleRuleError("ALREADY_DETACHED", `The ${label} role of this unit is already detached.`)
      : new UnitRoleRuleError("NOT_ATTACHED", `This unit holds no ${label} role.`);
  }
  if (t(to) < t(open.effectiveFrom)) throw new UnitRoleRuleError("DETACH_BEFORE_ATTACH", `The ${label} role cannot end before it began.`);
  return open;
}
