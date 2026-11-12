/**
 * Building attachments: the shared rules (Brief 16 item 4; BRIEF-16-contracts.md section 2). The
 * sibling of unit-roles.ts, one level up: one core Building; each Module keeps its own dated
 * attachment table keyed on `buildingId` (`pm_building_attachments`, `sales_building_attachments`,
 * `assoc_building_attachments`). `buildingId` never changes. A Module attaches and later detaches.
 * A row is effective-dated and never deleted: a detach sets `effectiveTo`, and attaching again is a
 * new row.
 *
 * An attachment says "this Building is in this business over this period" and nothing about its
 * Units: which Units are in the business is always the per-unit role table (unit-roles.ts).
 *
 * Pure: no Prisma here. The period arithmetic is unit-roles.ts's own (`RolePeriod`, `isActiveAt`,
 * `activePeriod`, `openPeriod`), imported, so there is one definition of a half-open period. The two
 * assertions are written again here only because unit-roles.ts's take a `UnitRoleKind` and say "this
 * unit": the rule and the error codes are the same.
 *
 * No Unit Event is written for a building attachment (Unit Events are per Unit and are written by the
 * per-unit attach), and there is no building event stream.
 */
import { openPeriod, type RolePeriod, type UnitRoleRuleError } from "@/areas/core/unit-roles";

export { activePeriod, isActiveAt, openPeriod, type RolePeriod } from "@/areas/core/unit-roles";

/** The building attachment tables that exist, one per Module. */
export const BUILDING_ROLE_KINDS = {
  /** pm's table (`PmBuildingAttachment`, `pm_building_attachments`). */
  PM_BUILDING_ATTACHMENT: { module: "pm", label: "Property Management" },
  /** sales's table (`SalesBuildingAttachment`, `sales_building_attachments`). */
  SALES_BUILDING_ATTACHMENT: { module: "sales", label: "Real Estate" },
  /** assoc's table (`AssocBuildingAttachment`, `assoc_building_attachments`). */
  ASSOC_BUILDING_ATTACHMENT: { module: "assoc", label: "Association Management" },
} as const;
export type BuildingRoleKind = keyof typeof BUILDING_ROLE_KINDS;
export type BuildingRoleModule = (typeof BUILDING_ROLE_KINDS)[BuildingRoleKind]["module"];

/** The same codes as a Unit role refusal (unit-roles.ts), so a caller maps both the same way. */
export type BuildingRoleRuleCode = UnitRoleRuleError["code"];

export class BuildingRoleRuleError extends Error {
  constructor(
    readonly code: BuildingRoleRuleCode,
    message: string,
  ) {
    super(message);
    this.name = "BuildingRoleRuleError";
  }
}

const t = (d: Date) => d.getTime();

/** Effective dates are calendar days: the UTC midnight of the day given (as assoc's `toUtcDay`). */
export function toUtcDayKey(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/**
 * May this business be attached to the Building from `from`? `periods` are every row of THIS
 * business on THIS Building. Refused while a period is open, or when `from` falls inside or before a
 * closed period (history is never rewritten).
 */
export function assertMayAttach(kind: BuildingRoleKind, periods: readonly RolePeriod[], from: Date): void {
  const label = BUILDING_ROLE_KINDS[kind].label;
  if (openPeriod(periods)) throw new BuildingRoleRuleError("ALREADY_ATTACHED", `This building is already in ${label}. End that period first.`);
  // A new open period [from, ∞) overlaps every closed period that ends after `from`.
  const clash = periods.find((p) => p.effectiveTo != null && t(from) < t(p.effectiveTo));
  if (clash) throw new BuildingRoleRuleError("ATTACH_INSIDE_PAST_PERIOD", `This building was in ${label} until a later date. Choose a date on or after that period ended.`);
}

/** May the open period be ended at `to`? Returns the period to close. */
export function assertMayDetach<T extends RolePeriod>(kind: BuildingRoleKind, periods: readonly T[], to: Date): T {
  const label = BUILDING_ROLE_KINDS[kind].label;
  const open = openPeriod(periods);
  if (!open) {
    throw periods.length
      ? new BuildingRoleRuleError("ALREADY_DETACHED", `This building's period in ${label} has already ended.`)
      : new BuildingRoleRuleError("NOT_ATTACHED", `This building is not in ${label}.`);
  }
  if (t(to) < t(open.effectiveFrom)) throw new BuildingRoleRuleError("DETACH_BEFORE_ATTACH", `A period in ${label} cannot end before it began.`);
  return open;
}
