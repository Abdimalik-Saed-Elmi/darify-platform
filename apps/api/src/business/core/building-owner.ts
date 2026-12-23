/**
 * The building's owner: the shared rules (the owner's ruling of 18 November 2026, 21:10 section 5;
 * `docs/plans/BUILDINGS-AND-OWNERS.md` section 10). The sibling of building-roles.ts, which holds the
 * rules of the attachment itself.
 *
 * ONE OWNER RECORD, AND THE KIND IS THE ATTACHMENT (§10.2). The owner is a core `Person`, searched
 * across the whole Company (person-directory.service.ts) and recorded inline from the building form.
 * There is no owner type, no owner model and no field on the Person saying which kind of owner they
 * are: a Person attached to a managed building IS that building's owner, attached to an association
 * its head owner, attached to a sale its seller. *"The moment it is a field, the same man is in the
 * registry three times."* So the kind here is nothing but the attachment the row hangs on, and this
 * file turns a `BuildingRoleKind` into the word the screens and the refusals use.
 *
 * DATES ONLY WHERE MONEY IS COMPUTED FROM IT (§10.4). The Property Management owner is dated: *"the
 * rent belonged to somebody last March and the fee was taken from somebody's money."* The
 * association's head owner and the seller are recorded and shown, and a change is carried by the
 * record's own history. The dated side reuses unit-roles.ts's period arithmetic through
 * building-roles.ts, so there is ONE definition of a half-open period and of a UTC day key.
 *
 * Owner roles of their own, dated per business, are stage (b) of §10.3 and are NOT in this cycle.
 * Nothing here computes money, and no money path reads an owner recorded through it: what the books
 * do differently when the owner is the Company is the expensive half, named and left out (§10.7).
 *
 * Pure: no Prisma. The service half is building-owner.service.ts.
 */
import { BUILDING_ROLE_KINDS, type BuildingRoleKind, openPeriod, type RolePeriod, toUtcDayKey } from "@/business/core/building-roles";

export { openPeriod, type RolePeriod, toUtcDayKey } from "@/business/core/building-roles";

/**
 * What one owner attachment is CALLED, per business, and whether it carries dates. The key is the
 * attachment's own kind (building-roles.ts): there is no fourth kind, because the kind is the
 * attachment. `dated` is §10.4, not a preference: Property Management is the only business whose
 * money is computed from who the owner was on a day.
 */
export const BUILDING_OWNER_KINDS = {
  PM_BUILDING_ATTACHMENT: { business: "pm", label: "Property Management", role: "owner", dated: true },
  ASSOC_BUILDING_ATTACHMENT: { business: "assoc", label: "Association Management", role: "head owner", dated: false },
  SALES_BUILDING_ATTACHMENT: { business: "sales", label: "Real Estate", role: "seller", dated: false },
} as const satisfies Record<BuildingRoleKind, { business: string; label: string; role: string; dated: boolean }>;

export type BuildingOwnerKind = keyof typeof BUILDING_OWNER_KINDS;
/** True only for the Property Management owner (§10.4). */
export const isDatedOwner = (kind: BuildingOwnerKind): boolean => BUILDING_OWNER_KINDS[kind].dated;
/** "owner", "head owner", "seller": the word this business uses for the same record. */
export const ownerWord = (kind: BuildingOwnerKind): string => BUILDING_OWNER_KINDS[kind].role;

export type BuildingOwnerRuleCode =
  /** The field is required (the owner's point 2): neither a person nor "this company owns it" was given. */
  | "OWNER_REQUIRED"
  /** Both were given at once: the one click and a named person say two different things. */
  | "OWNER_AMBIGUOUS"
  /** No such live Person in this Company (another Company's id, or a deleted one). */
  | "OWNER_NOT_FOUND"
  /** The change names the owner already on record. */
  | "OWNER_UNCHANGED"
  /** A change of owner dated before the owner on record began: history is never rewritten. */
  | "OWNER_CHANGE_BEFORE_START"
  /** There is no owner on record to change (nothing was ever recorded for this business). */
  | "NO_OWNER_RECORDED"
  /** Only the Property Management owner is dated (§10.4). */
  | "OWNER_NOT_DATED";

export class BuildingOwnerRuleError extends Error {
  readonly statusCode = 409;
  constructor(
    readonly code: BuildingOwnerRuleCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "BuildingOwnerRuleError";
  }
}

/**
 * The caller may not record an owner: not this Company's administrator (403). The same shape and the
 * same code as the neighbouring building write (pm/building-attachment.service.ts's
 * `PmBuildingAttachmentForbiddenError`, Brief 19), so a caller maps both the same way. Checked in the
 * service and not only at the route, because a job, an import or a bulk upload bypasses routes.
 */
export class BuildingOwnerForbiddenError extends Error {
  readonly statusCode = 403;
  readonly code = "NOT_COMPANY_ADMIN";
  constructor(message: string) {
    super(message);
    this.name = "BuildingOwnerForbiddenError";
  }
}

/** Who is asking. The routes are ADMIN-only; the service checks again. */
export type BuildingOwnerActor = { userId: string; role: string; companyId?: string | null; name?: string | null };

export function assertCompanyAdmin(actor: BuildingOwnerActor | null | undefined, companyId: string, kind: BuildingOwnerKind): void {
  if (!actor || actor.role !== "ADMIN" || !actor.companyId || actor.companyId !== companyId) {
    throw new BuildingOwnerForbiddenError(`Only the company's administrator can record a building's ${ownerWord(kind)}.`);
  }
}

/**
 * What a caller may say about the owner: a Person of this Company, or "This company owns it" (the
 * owner's point 4), which attaches the Company's own Person. One row, no new concept.
 */
export type BuildingOwnerChoice = { ownerPersonId?: string | null; companyOwnsIt?: boolean | null };

/**
 * THE FIELD IS REQUIRED (point 2). One of the two must be given, and not both: the one click and a
 * named person would otherwise say two different things and the row would record the loser.
 * Returns which was chosen. The refusal names the business's own word for the owner.
 */
export function assertOwnerGiven(kind: BuildingOwnerKind, choice: BuildingOwnerChoice): { companyOwnsIt: boolean; ownerPersonId: string | null } {
  const named = typeof choice.ownerPersonId === "string" ? choice.ownerPersonId.trim() : "";
  const self = choice.companyOwnsIt === true;
  const word = ownerWord(kind);
  if (!named && !self) {
    throw new BuildingOwnerRuleError(
      "OWNER_REQUIRED",
      `Name this building's ${word}. Search for them by name, phone or ID; if they are not on record yet, add them here. If the company owns the building itself, choose "This company owns it".`,
      { kind },
    );
  }
  if (named && self) {
    throw new BuildingOwnerRuleError("OWNER_AMBIGUOUS", `Choose either a person as the ${word} or "This company owns it", not both.`, { kind });
  }
  return { companyOwnsIt: self, ownerPersonId: self ? null : named };
}

/** One owner period: a `RolePeriod` that also says whose it is. The dated side only (§10.4). */
export type OwnerPeriod = RolePeriod & { ownerPersonId: string };

/**
 * May the owner on record be changed to `personId` from `on`? `periods` is every owner period of
 * THIS business on THIS building, closed ones included. Returns the period to close.
 *
 * The shape is ADR-025's, the system's own answer to a change of owner: the period on record is
 * ENDED and a new one OPENS on the same day, so who the rent belonged to last March stays
 * answerable. Nothing is edited and nothing is deleted. Half-open, so the day the old period ends is
 * the first day of the new one.
 */
export function assertMayChangeOwner<T extends OwnerPeriod>(kind: BuildingOwnerKind, periods: readonly T[], personId: string, on: Date): T {
  if (!isDatedOwner(kind)) {
    throw new BuildingOwnerRuleError("OWNER_NOT_DATED", `The ${ownerWord(kind)} of a building in ${BUILDING_OWNER_KINDS[kind].label} is not dated: record the change on the attachment itself.`, { kind });
  }
  const open = openPeriod(periods);
  if (!open) {
    throw new BuildingOwnerRuleError("NO_OWNER_RECORDED", `This building has no ${ownerWord(kind)} on record, so there is nothing to change.`, { kind });
  }
  if (open.ownerPersonId === personId) {
    throw new BuildingOwnerRuleError("OWNER_UNCHANGED", `That is already this building's ${ownerWord(kind)}. Nothing was changed.`, { kind, ownerPersonId: personId });
  }
  const day = toUtcDayKey(on);
  if (day.getTime() < toUtcDayKey(open.effectiveFrom).getTime()) {
    throw new BuildingOwnerRuleError(
      "OWNER_CHANGE_BEFORE_START",
      `The ${ownerWord(kind)} on record holds this building from ${toUtcDayKey(open.effectiveFrom).toISOString().slice(0, 10)}. A change cannot be dated before that: choose a later day. Nothing was changed.`,
      { kind, effectiveFrom: open.effectiveFrom.toISOString(), requested: day.toISOString() },
    );
  }
  return open;
}

/** The owner on record today, or null: the open period's Person (§10.4's "show them"). */
export function ownerOnRecord<T extends OwnerPeriod>(periods: readonly T[]): T | null {
  return openPeriod(periods);
}

/** The business's catalogue name, for a sentence or a screen ("Property Management"). */
export const businessLabel = (kind: BuildingOwnerKind): string => BUILDING_ROLE_KINDS[kind].label;
