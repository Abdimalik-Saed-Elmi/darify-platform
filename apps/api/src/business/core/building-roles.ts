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
import { openPeriod, type RolePeriod, type UnitRoleRuleError } from "@/business/core/unit-roles";

export { activePeriod, isActiveAt, openPeriod, type RolePeriod } from "@/business/core/unit-roles";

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

/** The refusal of a second open period: thrown by the rule, and by core when the index refuses the insert. */
export function alreadyAttached(kind: BuildingRoleKind): BuildingRoleRuleError {
  return new BuildingRoleRuleError("ALREADY_ATTACHED", `This building is already in ${BUILDING_ROLE_KINDS[kind].label}. End that period first.`);
}

/**
 * The database guard for "one open attachment per Building per business" (Brief 16 ledger review
 * F1). Each attachment table has a field `openSlot` that exists only for a unique index on
 * (companyId, buildingId, openSlot): an open row holds this constant, and a closed row holds its own
 * id (set in the write that sets `effectiveTo`), so one open row and any number of closed ones fit.
 * The rule above is a read then a write: two ticks at once both pass the read. The index refuses the
 * second insert, and its transaction rolls back with everything it wrote.
 */
export const OPEN_SLOT = "OPEN";

/**
 * True when a failed insert of an open row was refused by that index: Prisma's P2002 naming the
 * `openSlot` unique, the driver's E11000 naming it, or MongoDB's write conflict (Prisma P2034), which
 * is how MongoDB answers an insert that meets a key another transaction has written and not yet
 * committed. The insert of a new period row can conflict with nothing else: the table has no other
 * unique. Pure; the same tests as `isRetryableWriteConflict` (cash-and-bank-rules.ts), which core
 * may not import.
 */
export function isOpenSlotConflict(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown; meta?: { target?: unknown } };
  const message = typeof e.message === "string" ? e.message : "";
  if (e.code === "P2034" || /write conflict|WriteConflict|TransientTransactionError/i.test(message)) return true;
  const raw = e.meta?.target;
  const target = Array.isArray(raw) ? raw.join("_") : typeof raw === "string" ? raw : "";
  const namesSlot = /openSlot/.test(target) || /openSlot/.test(message);
  if (namesSlot && (e.code === "P2002" || /E11000|Unique constraint/i.test(message))) return true;
  // F2: PostgreSQL's P2002 names the COLUMNS, ["company_id", "building_id", "open_slot"] (measured), not the
  // field or MongoDB's index name, so the test above answered false and a second tick was a 500, not
  // ALREADY_ATTACHED. On MongoDB this adds nothing: its P2002 target is the index NAME, a string. (Spelled here,
  // not through lib/unique-violation.ts: core may not import platform.)
  return e.code === "P2002" && Array.isArray(raw) && raw.map(String).includes("open_slot");
}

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
  if (openPeriod(periods)) throw alreadyAttached(kind);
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
