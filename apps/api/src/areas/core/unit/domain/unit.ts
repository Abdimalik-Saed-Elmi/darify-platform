/**
 * THE UNIT'S OWN RULES (core, issue #108) - pure, with nothing imported: the domain layer of the unit module.
 *
 * Every function here is an Express handler's helper, moved verbatim from the handlers deleted with their
 * registrations in the same PR (BuildingUnitController.ts and UnitCompanyController.ts at the pinned ref) and
 * the catalogue copy that lived in src/utils/unit-type-attrs.ts. No rule moves: the floor bounds, the size
 * conversion and its rounding, the keys a create writes and the keys an update writes, the bulk pattern's
 * numbering, the per-row merge and the attributes a catalogue Unit Type copies onto its Units are what Express
 * did, byte for byte.
 *
 * THE MONEY TERMS. A Unit's five rents and its serviceChargeOverride (the Management Charge override) are
 * MONEY-VERDICTS money; unitTypeId decides the rate a Unit without an override resolves to
 * (services/service-charge-rate.service.ts). They are written exactly as given - no rounding, no conversion,
 * `?? undefined` on create and `!== undefined` on update as before. A null Rent is a period not offered; 0 is a free
 * one (#170: the request schema reads a cleared Rent, "", as null - BuildingValidation.ts strictRent).
 *
 * #155 (the owner's unit-type rulings of 7 Dec extended to the Unit, RUN.md backlog row 15, on PostgreSQL from
 * Phase 3): each is null, or a finite number from 0 with AT MOST TWO DECIMALS - anything else is refused, never
 * rounded (`unitMoneyNotInCents` below; the request schemas are strictRent and strictServiceChargeRate). Still a
 * Float: the conversion to integer minor units is ADR-056's own phase. Rows that broke the rule before are not
 * rewritten here - production count 7 lists them.
 */

/** Why a unit request was refused. statusCode is the HTTP status the Express handler answered. */
export type UnitRuleCode =
  | "NOT_PERMITTED"
  | "BUILDING_ACCESS_DENIED"
  | "COMPANY_READ_ONLY"
  | "VALIDATION"
  | "BUILDING_NOT_FOUND"
  | "UNIT_NOT_FOUND"
  | "IDS_REQUIRED"
  | "REFUSED"
  | "DUPLICATE_NUMBER"
  | "PLAN_LIMIT"
  | "BULK_CONFLICT"
  | "UNIT_TYPE_NOT_FOUND"
  | "NO_MATCHING_UNITS"
  | "UPLOAD_FAILED"
  | "UPLOAD_NEEDS_USER";

export class UnitRuleError extends Error {
  constructor(
    readonly code: UnitRuleCode,
    message: string,
    readonly statusCode: number,
    /** The extra keys of the answer, in the order Express wrote them after `error` (plan limit, bulk conflict). */
    readonly extra?: Record<string, unknown>,
    /** VALIDATION only: zod's flattened fieldErrors, answered as `error`. */
    readonly fieldErrors?: Record<string, string[] | undefined>,
    /** COMPANY_READ_ONLY only: why. */
    readonly reason?: string,
  ) {
    super(message);
  }
}

export const BUILDING_ACCESS_DENIED_MESSAGE = "Building not in your assignments";
export const BUILDING_NOT_FOUND_MESSAGE = "Building not found";
export const UNIT_NOT_FOUND_MESSAGE = "Unit not found";
export const DUPLICATE_UNIT_NUMBER = "A unit with this number already exists in this building.";
export const BULK_DUPLICATE_UNIT_NUMBERS = "One or more unit numbers already exist in this building.";
/** The handlers' words for a catalogue type that is not a live, active Unit Type of the Company. */
export const UNIT_TYPE_UNAVAILABLE = "Unit type not found, inactive, or not part of your company.";

export const buildingAccessDenied = () => new UnitRuleError("BUILDING_ACCESS_DENIED", BUILDING_ACCESS_DENIED_MESSAGE, 403);
export const buildingNotFound = () => new UnitRuleError("BUILDING_NOT_FOUND", BUILDING_NOT_FOUND_MESSAGE, 404);
export const unitNotFound = () => new UnitRuleError("UNIT_NOT_FOUND", UNIT_NOT_FOUND_MESSAGE, 404);
/** A plain 400 `{ success: false, error: <message> }` - the handlers' string refusals. */
export const refused = (message: string) => new UnitRuleError("REFUSED", message, 400);
export const validationRefused = (fieldErrors: Record<string, string[] | undefined>) =>
  new UnitRuleError("VALIDATION", "Validation failed", 400, undefined, fieldErrors);

/** The request schema's answer, handed in by the caller (the route's zod schema): the service applies it at the handler's step. */
export type Parsed<T> = { ok: true; data: T } | { ok: false; fieldErrors: Record<string, string[] | undefined> };
export type Parser<T> = (raw: unknown) => Parsed<T>;

/** A unique-index violation as the Prisma client reports it (P2002), told apart structurally. */
export function isUniqueConstraintViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2002";
}

// ---- the money rule (#155) -----------------------------------------------------------------------------------

/** The request schemas' words for an amount that is not a number from 0 with at most two decimals (STRICT_RATE_MESSAGE). */
export const UNIT_MONEY_NOT_CENTS = "Must be a number from 0 with at most two decimals";

/** #168 item 2: the request schemas' bound (UnitTypeValidation.ts STRICT_MONEY_MAX, where its reason is), stated once more. */
export const UNIT_MONEY_MAX = 999_999_999.99;
export const UNIT_MONEY_TOO_LARGE = "Must be 999,999,999.99 or less";

/** The Unit's money keys: the five rents and the Management Charge override. */
export const UNIT_MONEY_FIELDS = ["monthlyRent", "dailyRent", "weeklyRent", "biAnnualRent", "annualRent", "serviceChargeOverride"] as const;

/**
 * #155 (backlog row 15): the money keys of a Unit body that are NOT null, absent, or a finite number from 0 with at
 * most two decimals and (#168 item 2) at most UNIT_MONEY_MAX - as zod fieldErrors, empty when every one is fine. Checked, never changed: a caller refuses on a
 * non-empty answer and writes exactly what it was given otherwise. The request schemas refuse the same first on the
 * HTTP path; this is for a caller that passes no route (a job, an import) - and it is the services' own check.
 */
export function unitMoneyNotInCents(body: Partial<Record<(typeof UNIT_MONEY_FIELDS)[number], unknown>> | undefined | null, prefix = ""): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  if (!body) return errors;
  for (const key of UNIT_MONEY_FIELDS) {
    const v = body[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || Math.round(v * 100) / 100 !== v) errors[`${prefix}${key}`] = [UNIT_MONEY_NOT_CENTS];
    else if (v > UNIT_MONEY_MAX) errors[`${prefix}${key}`] = [UNIT_MONEY_TOO_LARGE];
  }
  return errors;
}

// ---- floors and sizes -------------------------------------------------------------------------------------

export function validateUnitFloor(floorNumber: number, buildingFloors: number | null): string | null {
  if (floorNumber < 1) return "Floor must be at least 1";
  if (buildingFloors != null && buildingFloors >= 1 && floorNumber > buildingFloors) {
    return `Floor must be between 1 and ${buildingFloors} for this building`;
  }
  return null;
}

export function sqftToSqm(sqft: number): number {
  return Math.round(sqft * 0.092903 * 100) / 100;
}

/** Catalogue m2 size to sq ft (the rounding src/utils/unit-type-attrs.ts used). */
export function sqmToSqft(sqm: number): number {
  return Math.round(sqm / 0.092903);
}

export function resolveSizeFields(body: { sizeSqm?: number | null; sizeSqft?: number | null }): { sizeSqm?: number; sizeSqft?: number } {
  if (body.sizeSqft != null && body.sizeSqft >= 0) {
    return { sizeSqft: body.sizeSqft, sizeSqm: body.sizeSqm ?? sqftToSqm(body.sizeSqft) };
  }
  if (body.sizeSqm != null && body.sizeSqm >= 0) {
    return { sizeSqm: body.sizeSqm };
  }
  return {};
}

// ---- the scalar columns a create and an update write ------------------------------------------------------

export type UnitScalarInput = {
  unitNumber: string;
  floorNumber: number;
  unitType?: string;
  sizeSqm?: number | null;
  sizeSqft?: number | null;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  monthlyRent?: number | null;
  dailyRent?: number | null;
  weeklyRent?: number | null;
  biAnnualRent?: number | null;
  annualRent?: number | null;
  usagePurpose?: string | null;
  serviceChargeOverride?: number | null;
  electricityMeterSerial?: string | null;
  waterMeterSerial?: string | null;
};

/** What a create writes, in the handler's key order. No status: a new Unit has no Lease, so it is vacant. */
export function unitScalarCreateData(body: UnitScalarInput) {
  const sizes = resolveSizeFields(body);
  return {
    unitNumber: body.unitNumber,
    floorNumber: body.floorNumber,
    unitType: body.unitType?.trim() || "Other",
    ...sizes,
    rooms: body.rooms ?? undefined,
    bathrooms: body.bathrooms ?? undefined,
    laundryRooms: body.laundryRooms ?? undefined,
    kitchens: body.kitchens ?? undefined,
    monthlyRent: body.monthlyRent ?? undefined,
    dailyRent: body.dailyRent ?? undefined,
    weeklyRent: body.weeklyRent ?? undefined,
    biAnnualRent: body.biAnnualRent ?? undefined,
    annualRent: body.annualRent ?? undefined,
    usagePurpose: body.usagePurpose ?? undefined,
    serviceChargeOverride: body.serviceChargeOverride ?? undefined,
    electricityMeterSerial: body.electricityMeterSerial ?? undefined,
    waterMeterSerial: body.waterMeterSerial ?? undefined,
  };
}
export type UnitScalarCreateData = ReturnType<typeof unitScalarCreateData>;

export type UnitScalarPatchInput = Partial<Omit<UnitScalarInput, "unitNumber" | "floorNumber">> & { unitNumber?: string; floorNumber?: number };

/** What an update writes: exactly the keys given, in the handler's order (the size pair as the handler resolved it). */
export function unitScalarUpdateData(body: UnitScalarPatchInput) {
  const sizes = body.sizeSqft !== undefined || body.sizeSqm !== undefined ? resolveSizeFields({ sizeSqm: body.sizeSqm, sizeSqft: body.sizeSqft }) : null;

  return {
    ...(body.unitNumber !== undefined && { unitNumber: body.unitNumber }),
    ...(body.floorNumber !== undefined && { floorNumber: body.floorNumber }),
    ...(body.unitType !== undefined && { unitType: body.unitType }),
    ...(sizes && {
      ...(sizes.sizeSqm !== undefined && { sizeSqm: sizes.sizeSqm }),
      ...(sizes.sizeSqft !== undefined && { sizeSqft: sizes.sizeSqft }),
      ...(body.sizeSqm === null && body.sizeSqft === null ? { sizeSqm: null, sizeSqft: null } : {}),
    }),
    ...(body.sizeSqm === null && body.sizeSqft === undefined && { sizeSqm: null, sizeSqft: null }),
    ...(body.rooms !== undefined && { rooms: body.rooms }),
    ...(body.bathrooms !== undefined && { bathrooms: body.bathrooms }),
    ...(body.laundryRooms !== undefined && { laundryRooms: body.laundryRooms }),
    ...(body.kitchens !== undefined && { kitchens: body.kitchens }),
    ...(body.monthlyRent !== undefined && { monthlyRent: body.monthlyRent }),
    ...(body.dailyRent !== undefined && { dailyRent: body.dailyRent }),
    ...(body.weeklyRent !== undefined && { weeklyRent: body.weeklyRent }),
    ...(body.biAnnualRent !== undefined && { biAnnualRent: body.biAnnualRent }),
    ...(body.annualRent !== undefined && { annualRent: body.annualRent }),
    ...(body.usagePurpose !== undefined && { usagePurpose: body.usagePurpose }),
    ...(body.serviceChargeOverride !== undefined && { serviceChargeOverride: body.serviceChargeOverride }),
    ...(body.electricityMeterSerial !== undefined && { electricityMeterSerial: body.electricityMeterSerial }),
    ...(body.waterMeterSerial !== undefined && { waterMeterSerial: body.waterMeterSerial }),
  };
}
export type UnitScalarPatch = ReturnType<typeof unitScalarUpdateData>;

// ---- the bulk create ----------------------------------------------------------------------------------------

export function expandBulkUnitPattern(pattern: { prefix?: string; startNumber: number; count: number; padLength?: number }): string[] {
  const prefix = (pattern.prefix ?? "").trim();
  const pad = pattern.padLength ?? 3;
  const numbers: string[] = [];
  for (let i = 0; i < pattern.count; i++) {
    const num = pattern.startNumber + i;
    const numStr = pad > 0 ? String(num).padStart(pad, "0") : String(num);
    numbers.push(prefix ? `${prefix} ${numStr}`.trim() : numStr);
  }
  return numbers;
}

export type BulkUnitDefaultsInput = {
  floorNumber?: number | null;
  unitType?: string;
  unitTypeId?: string;
  sizeSqm?: number | null;
  sizeSqft?: number | null;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  monthlyRent?: number | null;
  dailyRent?: number | null;
  weeklyRent?: number | null;
  biAnnualRent?: number | null;
  annualRent?: number | null;
  facilityId?: string;
  usagePurpose?: string | null;
  serviceChargeOverride?: number | null;
  electricityMeterSerial?: string | null;
  waterMeterSerial?: string | null;
};
export type BulkUnitScalarInput = BulkUnitDefaultsInput & { unitNumber: string };

/** One bulk row with the batch defaults under it: a key the row HAS (even undefined) wins over the defaults. */
export function mergeBulkUnitRow(
  row: BulkUnitScalarInput,
  defaults: BulkUnitDefaultsInput | undefined,
  label: string,
): { ok: true; data: UnitScalarCreateData } | { ok: false; error: string } {
  const floorNumber = row.floorNumber !== undefined && row.floorNumber !== null ? row.floorNumber : defaults?.floorNumber;
  if (floorNumber === undefined || floorNumber === null) {
    return { ok: false, error: `${label}: floor number is required (set defaults.floorNumber or per-row floorNumber).` };
  }

  const pick = <T>(key: keyof BulkUnitDefaultsInput): T | undefined | null => {
    if (Object.prototype.hasOwnProperty.call(row, key)) return row[key] as T | undefined | null;
    if (defaults && Object.prototype.hasOwnProperty.call(defaults, key)) return defaults[key] as T | undefined | null;
    return undefined;
  };

  return {
    ok: true,
    data: unitScalarCreateData({
      unitNumber: row.unitNumber.trim(),
      floorNumber,
      unitType: pick<string>("unitType") ?? "Other",
      sizeSqm: pick<number | null>("sizeSqm") ?? undefined,
      sizeSqft: pick<number | null>("sizeSqft") ?? undefined,
      rooms: pick<number | null>("rooms") ?? undefined,
      bathrooms: pick<number | null>("bathrooms") ?? undefined,
      laundryRooms: pick<number | null>("laundryRooms") ?? undefined,
      kitchens: pick<number | null>("kitchens") ?? undefined,
      monthlyRent: pick<number | null>("monthlyRent") ?? undefined,
      dailyRent: pick<number | null>("dailyRent") ?? undefined,
      weeklyRent: pick<number | null>("weeklyRent") ?? undefined,
      biAnnualRent: pick<number | null>("biAnnualRent") ?? undefined,
      annualRent: pick<number | null>("annualRent") ?? undefined,
      usagePurpose: pick<string | null>("usagePurpose") ?? undefined,
      serviceChargeOverride: pick<number | null>("serviceChargeOverride") ?? undefined,
      electricityMeterSerial: pick<string | null>("electricityMeterSerial") ?? undefined,
      waterMeterSerial: pick<string | null>("waterMeterSerial") ?? undefined,
    }),
  };
}

// ---- the catalogue Unit Type --------------------------------------------------------------------------------

export type CatalogUnitType = {
  id: string;
  name: string;
  rooms: number | null;
  bathrooms: number | null;
  laundryRooms: number | null;
  kitchens: number | null;
  unitSizeSm: number | null;
};

/**
 * What POST /units/bulk-assign-type copies from the Unit Type onto each Unit (src/utils/unit-type-attrs.ts at the
 * pinned ref). The Management Charge RATE is not copied: the Unit points at the type (unitTypeId) and the rate is
 * resolved through it when charged, so a reassignment changes the rate every Unit without an override resolves to.
 */
export function unitAttributesFromType(unitType: CatalogUnitType) {
  return {
    unitType: unitType.name,
    rooms: unitType.rooms,
    bathrooms: unitType.bathrooms,
    laundryRooms: unitType.laundryRooms,
    kitchens: unitType.kitchens,
    ...(unitType.unitSizeSm != null ? { sizeSqm: unitType.unitSizeSm, sizeSqft: sqmToSqft(unitType.unitSizeSm) } : {}),
  };
}
export type UnitTypeAttributes = ReturnType<typeof unitAttributesFromType>;

// ---- the picture uploads ------------------------------------------------------------------------------------

/** A file part as multer left it on the request: only what the rules read. */
export type UploadedPicture = { fieldname: string; originalname: string; size: number; mimetype: string };

export const MAX_UNIT_PICTURE_BYTES = 2 * 1024 * 1024;

/** The cover: the first part named image, file or logo. */
export function pickCoverFile<F extends UploadedPicture>(files: readonly F[]): F | undefined {
  return files.find((f) => f.fieldname === "image" || f.fieldname === "file" || f.fieldname === "logo");
}

/** The gallery: every part named gallery or file, or starting gallery_ or document_. */
export function pickGalleryFiles<F extends UploadedPicture>(files: readonly F[]): F[] {
  return files.filter((f) => f.fieldname === "gallery" || f.fieldname === "file" || f.fieldname.startsWith("gallery_") || f.fieldname.startsWith("document_"));
}
