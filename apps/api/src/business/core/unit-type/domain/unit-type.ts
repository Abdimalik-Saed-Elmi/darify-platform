/**
 * THE UNIT TYPE, AS THE DOMAIN SEES IT (issue #105, P2-07).
 *
 * A Unit Type is an entry of the Company's catalogue of kinds of Unit (rooms, size) that carries the
 * Management Charge rate - `serviceChargeRate`, the monthly Owner Service Charge every Unit of the type is
 * charged when it has no override of its own (services/service-charge-rate.service.ts; ADR-002 names it a
 * Management Charge; MONEY-VERDICTS.md:80 calls the column MONEY). The unit-type catalogue is core (ADR-019).
 *
 * THE RATE (#146, ruled 7 Dec; RUN.md backlog rows 14-16). On PostgreSQL, from Phase 3: a rate is null ("no rate":
 * the Unit resolves to NONE) or a finite number from 0 with at most two decimals - anything else is refused, never
 * rounded (`serviceChargeRate` below; the request schema is strictServiceChargeRate). It is stored as given, still a
 * Float: converting it to integer minor units is ADR-056's own phase (tickets 34-39), not this one. A type that live
 * Units still use cannot be deleted (409, `unitTypeInUse`): deleting it would leave them charging a rate no screen
 * lists. Rows that broke these rules before are not rewritten here - production counts 5 and 6 list them.
 *
 * This file is the domain layer of src/business/core/unit-type: it imports nothing - no NestJS, no Prisma, no
 * Express, nothing HTTP (ADR-057's dependency rule, src/architecture/layer-rule.ts).
 */

/** The request schemas' own cap (UnitTypeValidation.ts: name .max(100)), stated once more for callers without them. */
export const UNIT_TYPE_NAME_MAX = 100;

/** A stored UnitType row, as the Prisma client returns it (field order is the schema's). */
export type UnitTypeRecord = {
  id: string;
  name: string;
  rooms: number | null;
  bathrooms: number | null;
  laundryRooms: number | null;
  kitchens: number | null;
  unitSizeSm: number | null;
  /** The Management Charge rate (a Float, money). null = no rate. */
  serviceChargeRate: number | null;
  isActive: boolean;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
  companyId: string;
};

/** What a create writes, every key present: absent numbers as null and isActive true, as the Express handlers wrote them. */
export type NewUnitType = {
  name: string;
  rooms: number | null;
  bathrooms: number | null;
  laundryRooms: number | null;
  kitchens: number | null;
  unitSizeSm: number | null;
  serviceChargeRate: number | null;
  isActive: boolean;
  companyId: string;
};

/** What an edit may change. A key that is absent is left alone; null clears a nullable field. */
export type UnitTypePatch = {
  name?: string;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  unitSizeSm?: number | null;
  serviceChargeRate?: number | null;
  isActive?: boolean;
};

/** The fields a request may carry for one Unit Type (create, one item of a batch). */
export type UnitTypeFields = {
  name: string;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  unitSizeSm?: number | null;
  serviceChargeRate?: number | null;
  isActive?: boolean;
};

export type UnitTypeRuleCode =
  | "NOT_PERMITTED"
  | "COMPANY_READ_ONLY"
  | "NAME_REQUIRED"
  | "NAME_TOO_LONG"
  | "BAD_COUNT"
  | "BAD_SIZE"
  | "BAD_RATE"
  | "DUPLICATE_NAME"
  | "BATCH_SIZE"
  | "IN_USE"
  | "NOT_FOUND"
  | "EMPTY_PATCH"
  | "BAD_PAGE";

/** A refusal by rule, with the HTTP status a caller that speaks HTTP answers it with. */
export class UnitTypeRuleError extends Error {
  constructor(
    readonly code: UnitTypeRuleCode,
    message: string,
    readonly statusCode = 400,
    readonly reason?: string,
  ) {
    super(message);
    this.name = "UnitTypeRuleError";
  }
}

/** The Express handlers' words for a name already used in the Company (create, edit, and an item of a batch). */
export const UNIT_TYPE_NAME_TAKEN = "A unit type with this name already exists for your company.";
export const unitTypeNameTaken = (): UnitTypeRuleError => new UnitTypeRuleError("DUPLICATE_NAME", UNIT_TYPE_NAME_TAKEN, 409);
/** The Express handlers' words for an id that is not a live Unit Type of the Company. */
export const unitTypeNotFound = (): UnitTypeRuleError => new UnitTypeRuleError("NOT_FOUND", "Unit type not found", 404);

/**
 * #146 item 1 (backlog row 14): a type that live Units (isDeleted false) still use is not deleted. 409, with the
 * number of those Units; the way a Building with dependents is refused. The Units are never re-pointed for the user.
 */
export const UNIT_TYPE_IN_USE = "UNIT_TYPE_IN_USE";
export class UnitTypeInUseError extends UnitTypeRuleError {
  constructor(readonly liveUnits: number) {
    super("IN_USE", `This unit type is used by ${liveUnits} unit${liveUnits === 1 ? "" : "s"}. Reassign ${liveUnits === 1 ? "it" : "them"} to another unit type first.`, 409);
    this.name = "UnitTypeInUseError";
  }
}

/** The name as stored: trimmed, present, and within the cap. */
export function unitTypeName(raw: string): string {
  const name = String(raw).trim();
  if (!name) throw new UnitTypeRuleError("NAME_REQUIRED", "Name is required");
  if (name.length > UNIT_TYPE_NAME_MAX) throw new UnitTypeRuleError("NAME_TOO_LONG", `Name must be ${UNIT_TYPE_NAME_MAX} characters or fewer`);
  return name;
}

/** A count (rooms, bathrooms, laundry rooms, kitchens): a whole number from 0, or null. */
function count(field: string, v: number | null | undefined): number | null | undefined {
  if (v === undefined || v === null) return v;
  if (!Number.isInteger(v) || v < 0) throw new UnitTypeRuleError("BAD_COUNT", `${field} must be a whole number from 0`);
  return v;
}

/** The size in square metres: a positive number, or null. */
function size(v: number | null | undefined): number | null | undefined {
  if (v === undefined || v === null) return v;
  if (!Number.isFinite(v) || v <= 0) throw new UnitTypeRuleError("BAD_SIZE", "unitSizeSm must be a positive number");
  return v;
}

/** The request schema's words for a rate that is not a number from 0 with at most two decimals (strictServiceChargeRate). */
export const UNIT_TYPE_RATE_NOT_CENTS = "Must be a number from 0 with at most two decimals";

/** #168 item 2: the request schema's bound (UnitTypeValidation.ts STRICT_MONEY_MAX, where its reason is), stated once more. */
export const UNIT_TYPE_RATE_MAX = 999_999_999.99;
export const UNIT_TYPE_RATE_TOO_LARGE = "Must be 999,999,999.99 or less";

/**
 * The Management Charge rate: a finite number from 0 with at most two decimals and at most UNIT_TYPE_RATE_MAX
 * (#168 item 2), or null (no rate) - #146 item 2, backlog row 15. Checked, NEVER rounded or converted: the value
 * given is the value stored, except that -0 is stored as 0 (#168 item 2). The request schema checks the same first;
 * this is for a caller that passes no route (a job, an import).
 */
export function serviceChargeRate(v: number | null | undefined): number | null | undefined {
  if (v === undefined || v === null) return v;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw new UnitTypeRuleError("BAD_RATE", "Must be 0 or more");
  if (Math.round(v * 100) / 100 !== v) throw new UnitTypeRuleError("BAD_RATE", UNIT_TYPE_RATE_NOT_CENTS);
  if (v > UNIT_TYPE_RATE_MAX) throw new UnitTypeRuleError("BAD_RATE", UNIT_TYPE_RATE_TOO_LARGE);
  return v === 0 ? 0 : v;
}

/** The row a create writes for these fields: every absent number null, isActive true (the Express handlers' defaults). */
export function newUnitType(companyId: string, f: UnitTypeFields): NewUnitType {
  return {
    name: unitTypeName(f.name),
    rooms: count("rooms", f.rooms) ?? null,
    bathrooms: count("bathrooms", f.bathrooms) ?? null,
    laundryRooms: count("laundryRooms", f.laundryRooms) ?? null,
    kitchens: count("kitchens", f.kitchens) ?? null,
    unitSizeSm: size(f.unitSizeSm) ?? null,
    serviceChargeRate: serviceChargeRate(f.serviceChargeRate) ?? null,
    isActive: f.isActive ?? true,
    companyId,
  };
}

/**
 * The patch an edit writes: exactly the keys the request named with a value other than undefined (the Express
 * handler's `body.x !== undefined`), null kept as null. At least one key must be NAMED, as the update schema's
 * refine asks of the parsed body.
 */
export function unitTypePatch(raw: UnitTypePatch): UnitTypePatch {
  if (Object.keys(raw).length === 0) throw new UnitTypeRuleError("EMPTY_PATCH", "At least one field is required");
  const patch: UnitTypePatch = {};
  if (raw.name !== undefined) patch.name = unitTypeName(raw.name);
  if (raw.rooms !== undefined) patch.rooms = count("rooms", raw.rooms);
  if (raw.bathrooms !== undefined) patch.bathrooms = count("bathrooms", raw.bathrooms);
  if (raw.laundryRooms !== undefined) patch.laundryRooms = count("laundryRooms", raw.laundryRooms);
  if (raw.kitchens !== undefined) patch.kitchens = count("kitchens", raw.kitchens);
  if (raw.unitSizeSm !== undefined) patch.unitSizeSm = size(raw.unitSizeSm);
  if (raw.serviceChargeRate !== undefined) patch.serviceChargeRate = serviceChargeRate(raw.serviceChargeRate);
  if (raw.isActive !== undefined) patch.isActive = raw.isActive;
  return patch;
}

/** A name as the batch compares it with the Company's names and with the batch's own: trimmed, lower-cased. */
export const foldedName = (name: string): string => name.trim().toLowerCase();
