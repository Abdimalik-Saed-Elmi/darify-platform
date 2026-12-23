import { z } from "zod";
import {
  BuildingKind,
  MaintenancePriority,
  MaintenanceStatus,
} from "@prisma/client";
import { toOccupancy } from "@/utils/occupancy";
import { strictMoneyAround, strictServiceChargeRate } from "@/validation/admin/unit-type/UnitTypeValidation";
import { FACILITY_NAME_MAX, FACILITY_NAME_TOO_LONG } from "@/business/core/facility/domain/facility";

/**
 * Occupancy filter for unit lists (rented / owner-occupied / vacant, or
 * OCCUPIED for either). Derived from the active Lease, never a stored status;
 * legacy AVAILABLE is read as vacant and the retired MAINTENANCE is ignored.
 */
export const occupancyQueryParam = z
  .union([z.string(), z.undefined()])
  .optional()
  .transform((v) => toOccupancy(v) ?? undefined);

const optionalUnitType = z
  .union([z.string(), z.null(), z.undefined()])
  .optional()
  .transform((v) => {
    if (v === undefined || v === null) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s.slice(0, 100);
  });

const optionalTrimmed = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  });

export const buildingListQuerySchema = z.object({
  search: optionalTrimmed,
  buildingKind: z.nativeEnum(BuildingKind).optional(),
  isActive: z
    .union([
      z.boolean(),
      z.enum(["true", "false"]).transform((v) => v === "true"),
    ])
    .optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const optionalEmail = z
  .union([z.string(), z.undefined(), z.null()])
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim();
    if (s === "") return undefined;
    return s;
  })
  .pipe(z.union([z.string().email(), z.undefined()]));

// ----- brief 17 -----
// The building's map pin (R10-C5). A reading sets or replaces it, null clears it, absent changes
// nothing. Both axes are required inside it; a numeric string is read as a number (a blank or null is not 0).
const pinNumber = (min: number, max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v), z.number({ message: "must be a number" }).finite().min(min).max(max));
export const buildingPinSchema = z
  .object({
    latitude: pinNumber(-90, 90),
    longitude: pinNumber(-180, 180),
    accuracyM: z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v), z.number().finite().min(0).max(100000).nullable().optional()),
    decimals: z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v), z.number().int().min(0).max(8).nullable().optional()),
  })
  .nullable()
  .optional();
// ----- end brief 17 -----

export const buildingCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  code: optionalTrimmed,
  description: optionalTrimmed,
  buildingKind: z.nativeEnum(BuildingKind).optional(),
  location: optionalTrimmed,
  address: optionalTrimmed,
  streetAddress: optionalTrimmed,
  city: optionalTrimmed,
  state: optionalTrimmed,
  postalCode: optionalTrimmed,
  country: optionalTrimmed,
  phone: optionalTrimmed,
  email: optionalEmail.optional(),
  floors: z.coerce.number().int().min(1).optional(),
  totalUnits: z.coerce.number().int().min(1).optional(),
  yearBuilt: z.coerce.number().int().min(1800).max(2100).optional(),
  yearRenovated: z.coerce.number().int().min(1800).max(2100).optional(),
  parkingSpaces: z.coerce.number().int().min(0).optional(),
  propertyManager: optionalTrimmed,
  managerPhone: optionalTrimmed,
  managerEmail: optionalEmail.optional(),
  notes: optionalTrimmed,
  amenities: z.array(z.string().trim().min(1)).optional(),
  isHeadOffice: z.boolean().optional(),
  pin: buildingPinSchema,
  autoGenerate: z
    .object({
      enabled: z.boolean().optional(),
      unitPrefix: z.string().optional(),
      numberingScheme: z
        .enum(["sequential", "floor_based", "floor_letter"])
        .optional(),
      startNumber: z.coerce.number().int().min(1).optional(),
      padLength: z.coerce.number().int().min(0).max(6).optional(),
      unitsPerFloor: z.array(z.coerce.number().int().min(0)).optional(),
      defaultFloor: z.coerce.number().int().min(1).optional(),
      defaultSizeSqft: z.coerce.number().positive().optional(),
      // A building's default rent seeds a lease's rent, so a negative here becomes a negative charge
  // downstream. His ruling of 17 November 2026, 01:20: every money input gets a minimum.
  // #155 (backlog row 15): and at most two decimals - the rule a Unit's own rent follows.
  // #170 (owner ruling 13 Dec): a cleared default rent ("" or null) is NO rent - each generated Unit and its
  // RentalProfile get a null Rent (not offered); only 0 is free. The loose schema read both as 0.
  defaultMonthlyRent: strictMoneyAround(z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.number().min(0, "A default rent cannot be negative").optional())),
    })
    .optional(),
});

export const buildingUpdateSchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    code: optionalTrimmed,
    description: optionalTrimmed,
    buildingKind: z.nativeEnum(BuildingKind).optional(),
    location: optionalTrimmed,
    address: optionalTrimmed,
    streetAddress: optionalTrimmed,
    city: optionalTrimmed,
    state: optionalTrimmed,
    postalCode: optionalTrimmed,
    country: optionalTrimmed,
    phone: optionalTrimmed,
    email: optionalEmail.optional(),
    floors: z.preprocess(
      (val) =>
        val === null || val === undefined || val === "" ? undefined : val,
      z.coerce.number().int().min(1).optional(),
    ),
    totalUnits: z.preprocess(
      (val) =>
        val === null || val === undefined || val === "" ? undefined : val,
      z.coerce.number().int().min(1).optional(),
    ),
    yearBuilt: z.preprocess(
      (val) =>
        val === null || val === undefined || val === "" ? undefined : val,
      z.coerce.number().int().min(1800).max(2100).optional(),
    ),
    yearRenovated: z.preprocess(
      (val) =>
        val === null || val === undefined || val === "" ? undefined : val,
      z.coerce.number().int().min(1800).max(2100).optional(),
    ),
    parkingSpaces: z.preprocess(
      (val) =>
        val === null || val === undefined || val === "" ? undefined : val,
      z.coerce.number().int().min(0).optional(),
    ),
    propertyManager: optionalTrimmed,
    managerPhone: optionalTrimmed,
    managerEmail: optionalEmail.optional(),
    notes: optionalTrimmed,
    amenities: z.array(z.string().trim().min(1)).optional(),
    imageUrl: optionalTrimmed,
    isActive: z.boolean().optional(),
    isHeadOffice: z.boolean().optional(),
    pin: buildingPinSchema,
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

export const unitListQuerySchema = z.object({
  search: optionalTrimmed,
  /** Occupancy filter (legacy name). */
  status: occupancyQueryParam,
  occupancy: occupancyQueryParam,
  unitType: optionalUnitType,
  unitTypeId: z.string().trim().optional(),
  forLeaseAssignment: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  /** With forLeaseAssignment: also return this unit (current lease unit). */
  includeUnitId: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const optionalFacilityId = z
  .union([z.string(), z.null(), z.undefined()])
  .optional()
  .transform((v) => {
    if (v === undefined || v === null) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  });

/**
 * A UNIT'S RENT, STRICT (#155; the owner's unit-type rulings of 7 Dec extended to the Unit, RUN.md backlog row 15,
 * on the recommendation in #155): null, or a finite number from 0 with at most two decimals - `true`, `[5]`, `[]`,
 * `"0x10"`, `"1e2"` and `"450.555"`, each of which the loose `z.coerce.number()` turned into a number, are 400. Built
 * around the loose rent schema by strictMoneyAround (UnitTypeValidation.ts), so every other answer is the loose
 * schema's own - a negative still answers zod's own words - except "", which is null (#170, below). The five rents
 * of create, bulk (defaults and rows) and update use it; the Management Charge override uses
 * strictServiceChargeRate, the unit type's own strict rate (#146).
 *
 * #170 (owner ruling 13 Dec 2026, on the recommendation in the #155 grilling; CONTEXT.md **Rent**): A CLEARED RENT IS
 * NULL - that period is not offered. Only an explicit 0 (or "0") is a free Rent. Before #170 the loose
 * `z.coerce.number()` read "" as 0, so clearing a Rent made the period free. Existing zeros are not rewritten: they
 * cannot be told apart from cleared rents (#170's cutover), so only new writes change.
 */
const clearedRentIsNull = (v: unknown) => (v === "" ? null : v);
const strictRent = strictMoneyAround(z.preprocess(clearedRentIsNull, z.coerce.number().min(0).optional().nullable()));

const optionalUnitTypeId = z
  .union([z.string(), z.null(), z.undefined()])
  .optional()
  .transform((v) => {
    if (v === undefined || v === null) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  });

const nullableUsagePurpose = z
  .union([z.string(), z.null(), z.undefined()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (v === null) return null;
    const s = String(v).trim();
    return s === "" ? null : s;
  });

export const unitCreateSchema = z.object({
  unitNumber: z.string().trim().min(1, "Unit number is required"),
  floorNumber: z.coerce.number().int().min(1, "Floor must be at least 1"),
  unitType: optionalUnitType,
  unitTypeId: optionalUnitTypeId,
  sizeSqm: z.coerce.number().positive().optional().nullable(),
  sizeSqft: z.coerce.number().min(0).optional().nullable(),
  rooms: z.coerce.number().int().min(0).optional().nullable(),
  bathrooms: z.coerce.number().int().min(0).optional().nullable(),
  laundryRooms: z.coerce.number().int().min(0).optional().nullable(),
  kitchens: z.coerce.number().int().min(0).optional().nullable(),
  monthlyRent: strictRent,
  dailyRent: strictRent,
  weeklyRent: strictRent,
  biAnnualRent: strictRent,
  annualRent: strictRent,
  facilityId: optionalFacilityId,
  usagePurpose: optionalTrimmed,
  /** Owner Service Charge override for this Unit (empty clears). */
  serviceChargeOverride: strictServiceChargeRate,
  electricityMeterSerial: optionalTrimmed,
  waterMeterSerial: optionalTrimmed,
});

export const unitUpdateSchema = z
  .object({
    unitNumber: z.string().trim().min(1).optional(),
    floorNumber: z.coerce.number().int().min(1).optional(),
    unitType: optionalUnitType,
    unitTypeId: z
      .union([z.string(), z.null(), z.undefined()])
      .optional()
      .transform((v) => {
        if (v === undefined) return undefined;
        if (v === null) return null;
        const s = String(v).trim();
        return s === "" ? null : s;
      }),
    sizeSqm: z.coerce.number().positive().optional().nullable(),
    sizeSqft: z.coerce.number().min(0).optional().nullable(),
    rooms: z.coerce.number().int().min(0).optional().nullable(),
    bathrooms: z.coerce.number().int().min(0).optional().nullable(),
    laundryRooms: z.coerce.number().int().min(0).optional().nullable(),
    kitchens: z.coerce.number().int().min(0).optional().nullable(),
    monthlyRent: strictRent,
    dailyRent: strictRent,
    weeklyRent: strictRent,
    biAnnualRent: strictRent,
    annualRent: strictRent,
    facilityId: z
      .union([z.string(), z.null(), z.undefined()])
      .optional()
      .transform((v) => {
        if (v === undefined) return undefined;
        if (v === null) return null;
        const s = String(v).trim();
        return s === "" ? null : s;
      }),
    usagePurpose: nullableUsagePurpose,
    /** Owner Service Charge override for this Unit (empty clears). */
    serviceChargeOverride: strictServiceChargeRate,
    /** Meter serial numbers (null clears). */
    electricityMeterSerial: nullableUsagePurpose,
    waterMeterSerial: nullableUsagePurpose,
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

/**
 * Issue #117 (owner ruling 6 Dec 2026): a facility name is at most 200 characters, counted after
 * trimming, on every door that writes it (create, bulk create, update) - the name Facility's
 * (company_id, name) unique index holds. A 3,005-character name answered 201 on MongoDB and 500 on
 * PostgreSQL (a btree entry is capped near 2,704 bytes); the cap is a deliberate, recorded product
 * change, the same on the live Express app (docs/docs/findings/ISSUE-117-name-cap/LIVE-PATCH.md).
 */
// One source for the cap: the facility domain (src/business/core/facility/domain/facility.ts), which the
// NestJS create service checks again for callers that pass no request schema.
export { FACILITY_NAME_MAX, FACILITY_NAME_TOO_LONG };

export const facilityCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(FACILITY_NAME_MAX, FACILITY_NAME_TOO_LONG),
  description: optionalTrimmed,
});

export const facilityUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(FACILITY_NAME_MAX, FACILITY_NAME_TOO_LONG).optional(),
    description: optionalTrimmed,
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

/** Company-wide facility list (admin module) */
export const facilityListQuerySchema = z.object({
  search: optionalTrimmed,
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

/** Alias — facilities are company-scoped only */
export const facilityCompanyCreateSchema = facilityCreateSchema;

const facilityBulkItemSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(FACILITY_NAME_MAX, FACILITY_NAME_TOO_LONG),
  description: optionalTrimmed,
});

export const facilityBulkCreateSchema = z.object({
  items: z.array(facilityBulkItemSchema).min(1).max(50),
});

const bulkUnitScalarDefaultsSchema = z.object({
  floorNumber: z.coerce.number().int().optional(),
  unitType: optionalUnitType,
  unitTypeId: optionalUnitTypeId,
  sizeSqm: z.coerce.number().positive().optional().nullable(),
  sizeSqft: z.coerce.number().min(0).optional().nullable(),
  rooms: z.coerce.number().int().min(0).optional().nullable(),
  bathrooms: z.coerce.number().int().min(0).optional().nullable(),
  laundryRooms: z.coerce.number().int().min(0).optional().nullable(),
  kitchens: z.coerce.number().int().min(0).optional().nullable(),
  monthlyRent: strictRent,
  dailyRent: strictRent,
  weeklyRent: strictRent,
  biAnnualRent: strictRent,
  annualRent: strictRent,
  facilityId: optionalFacilityId,
  usagePurpose: optionalTrimmed,
  /** Owner Service Charge override for this Unit (empty clears). */
  serviceChargeOverride: strictServiceChargeRate,
  electricityMeterSerial: optionalTrimmed,
  waterMeterSerial: optionalTrimmed,
});

const bulkUnitRowSchema = bulkUnitScalarDefaultsSchema.extend({
  unitNumber: z.string().trim().min(1, "Unit number is required"),
  floorNumber: z.coerce.number().int().optional(),
});

const bulkUnitPatternSchema = z.object({
  prefix: z.string().optional(),
  startNumber: z.coerce.number().int().default(1),
  count: z.coerce.number().int().min(1).max(100),
  padLength: z.coerce.number().int().min(0).max(6).optional().default(3),
});

export const bulkUnitCreateSchema = z
  .object({
    defaults: bulkUnitScalarDefaultsSchema.optional(),
    pattern: bulkUnitPatternSchema.optional(),
    units: z.array(bulkUnitRowSchema).max(100).optional(),
    skipExisting: z.boolean().optional().default(false),
  })
  .refine(
    (data) =>
      Boolean(data.pattern) ||
      Boolean(data.units && data.units.length > 0),
    { message: "Provide either pattern or at least one unit" },
  );

export const maintenanceListQuerySchema = z.object({
  status: z.nativeEnum(MaintenanceStatus).optional(),
  priority: z.nativeEnum(MaintenancePriority).optional(),
  unitId: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

/** Company-wide maintenance list (admin module) */
export const maintenanceCompanyListQuerySchema =
  maintenanceListQuerySchema.merge(
    z.object({
      search: optionalTrimmed,
      buildingId: z.string().trim().optional(),
    })
  );

export const maintenanceCreateSchema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  description: optionalTrimmed,
  priority: z.nativeEnum(MaintenancePriority).optional(),
  unitId: z.string().trim().optional(),
  scheduledAt: z.coerce.date().optional().nullable(),
});

export const maintenanceCompanyCreateSchema = maintenanceCreateSchema.extend({
  buildingId: z.string().trim().min(1, "Building is required"),
});

export const maintenanceUpdateSchema = z
  .object({
    title: z.string().trim().min(1).optional(),
    description: optionalTrimmed,
    status: z.nativeEnum(MaintenanceStatus).optional(),
    priority: z.nativeEnum(MaintenancePriority).optional(),
    unitId: z.string().trim().optional().nullable(),
    assignedToId: z.string().trim().optional().nullable(),
    scheduledAt: z.coerce.date().optional().nullable(),
    completedAt: z.coerce.date().optional().nullable(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });
