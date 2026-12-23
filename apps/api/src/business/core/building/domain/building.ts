/**
 * THE BUILDING, AS THE DOMAIN SEES IT (issue #107, P2-09: the building edits move to NestJS).
 *
 * A Building is a structure on a Property (CONTEXT.md); it is part of the shared core. This file is the
 * domain layer of src/business/core/building: it imports nothing - no NestJS, no Prisma, no Express, nothing
 * HTTP (ADR-057's dependency rule, src/architecture/layer-rule.ts).
 */

/**
 * A stored Building row as the Prisma client returns it. Its columns are the schema's and its omissions
 * the client's (the ADR-018 omit, the PostgreSQL translation omit), so it is carried as the record it is:
 * the frozen responses and the audit images are exactly what the Express handler wrote.
 */
export type BuildingRecord = Record<string, unknown> & { id: string; name: string; isActive: boolean };

export type BuildingRuleCode =
  | "NOT_PERMITTED"
  | "BUILDING_ACCESS_DENIED"
  | "COMPANY_READ_ONLY"
  | "NOT_FOUND"
  | "HAS_DEPENDENCIES"
  | "EMPTY_EDIT"
  | "HEAD_OFFICE_TAKEN"
  | "PIN_INVALID"
  | "PIN_OUT_OF_COUNTRY"
  | "NO_PICTURE"
  | "PICTURE_TOO_LARGE"
  | "PICTURE_NOT_STORED"
  | "NO_UPLOADER"
  | "MANAGER_CREATE_BUILDING_FORBIDDEN"
  | "PLAN_LIMIT_EXCEEDED"
  | "AUTO_GENERATE_REFUSED";

/** A refusal by rule, with the HTTP status a caller that speaks HTTP answers it with. */
export class BuildingRuleError extends Error {
  constructor(
    readonly code: BuildingRuleCode,
    message: string,
    readonly statusCode = 400,
    readonly reason?: string,
  ) {
    super(message);
    this.name = "BuildingRuleError";
  }
}

/** The words of the manager-scope refusal, as denyIfManagerBuildingDenied (src/utils/manager-scope.ts) answers it. */
export const BUILDING_ACCESS_DENIED = "Building not in your assignments";

/** Toggling flips the status, and nothing else: an inactive Building becomes active and an active one inactive. */
export function toggledStatus(isActive: boolean): boolean {
  return !isActive;
}

/** What still stands on a Building: the live rows that keep it from being deleted (#107, B6). */
export type BuildingDependencies = { staffAssignments: number; units: number; maintenanceRequests: number };

/** A Building may be deleted only when nothing stands on it: no active staff assignment, no live unit, no live maintenance request. */
export function hasDependencies(d: BuildingDependencies): boolean {
  return d.staffAssignments > 0 || d.units > 0 || d.maintenanceRequests > 0;
}

/** The refusal of a delete while something stands on the Building, carrying the counts the answer names. */
export class BuildingHasDependenciesError extends BuildingRuleError {
  constructor(readonly dependencies: BuildingDependencies) {
    super("HAS_DEPENDENCIES", "remove dependencies first", 400);
    this.name = "BuildingHasDependenciesError";
  }
}

/** A map pin reading as an edit carries it (brief 17, R10-C5): set or replaced by a reading, cleared by null. */
export type BuildingPinReading = { latitude: number; longitude: number; accuracyM?: number | null; decimals?: number | null };

/**
 * AN EDIT OF A BUILDING (#107, B5): the request schema's output (buildingUpdateSchema) - every key optional,
 * a key present only when the request sent it. Strings arrive trimmed, a blank one as undefined.
 */
export type BuildingEdit = {
  name?: string;
  code?: string;
  description?: string;
  buildingKind?: string;
  location?: string;
  address?: string;
  streetAddress?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  phone?: string;
  email?: string;
  floors?: number;
  totalUnits?: number;
  yearBuilt?: number;
  yearRenovated?: number;
  parkingSpaces?: number;
  propertyManager?: string;
  managerPhone?: string;
  managerEmail?: string;
  notes?: string;
  amenities?: string[];
  imageUrl?: string;
  isActive?: boolean;
  isHeadOffice?: boolean;
  pin?: BuildingPinReading | null;
};

/** The columns an edit writes, keyed as the Building row's. */
export type BuildingEditColumns = Record<string, unknown>;

/** An edit must carry at least one field (the schema's refine, stated once more for callers without it). */
export function isEmptyEdit(edit: BuildingEdit): boolean {
  return Object.keys(edit).length === 0;
}

const blankToNull = (v: string | undefined): string | null | undefined => (v !== undefined ? (v === "" || v === undefined ? null : String(v).trim()) : undefined);

/**
 * The columns an edit writes - updateBuilding's patch (BuildingController.ts at the pinned ref), key for key:
 * a field is written only when the edit carries a value for it; the street is written to both `address` and
 * `streetAddress` (streetAddress winning over address); the emails are trimmed; the pin is NOT a column (it
 * is kept on the Building's Address, applied after).
 */
export function buildingEditColumns(body: BuildingEdit): BuildingEditColumns {
  const emailPatch = blankToNull(body.email);
  const managerEmailPatch = blankToNull(body.managerEmail);
  const streetPatch = body.streetAddress !== undefined ? body.streetAddress : body.address !== undefined ? body.address : undefined;
  return {
    ...(body.name !== undefined && { name: body.name }),
    ...(body.code !== undefined && { code: body.code ?? null }),
    ...(body.description !== undefined && { description: body.description ?? null }),
    ...(body.buildingKind !== undefined && { buildingKind: body.buildingKind }),
    ...(body.location !== undefined && { location: body.location ?? null }),
    ...(streetPatch !== undefined && { address: streetPatch ?? null, streetAddress: streetPatch ?? null }),
    ...(body.city !== undefined && { city: body.city ?? null }),
    ...(body.state !== undefined && { state: body.state ?? null }),
    ...(body.postalCode !== undefined && { postalCode: body.postalCode ?? null }),
    ...(body.country !== undefined && { country: body.country ?? null }),
    ...(body.phone !== undefined && { phone: body.phone ?? null }),
    ...(emailPatch !== undefined && { email: emailPatch }),
    ...(body.floors !== undefined && { floors: body.floors }),
    ...(body.totalUnits !== undefined && { totalUnits: body.totalUnits ?? null }),
    ...(body.yearBuilt !== undefined && { yearBuilt: body.yearBuilt ?? null }),
    ...(body.yearRenovated !== undefined && { yearRenovated: body.yearRenovated ?? null }),
    ...(body.parkingSpaces !== undefined && { parkingSpaces: body.parkingSpaces ?? null }),
    ...(body.propertyManager !== undefined && { propertyManager: body.propertyManager ?? null }),
    ...(body.managerPhone !== undefined && { managerPhone: body.managerPhone ?? null }),
    ...(managerEmailPatch !== undefined && { managerEmail: managerEmailPatch }),
    ...(body.notes !== undefined && { notes: body.notes ?? null }),
    ...(body.amenities !== undefined && { amenities: body.amenities }),
    ...(body.imageUrl !== undefined && { imageUrl: body.imageUrl ?? null }),
    ...(body.isActive !== undefined && { isActive: body.isActive }),
    ...(body.isHeadOffice !== undefined && { isHeadOffice: body.isHeadOffice }),
  };
}

/** The words of the head-office refusal: a Company has at most one live head office Building. */
export const HEAD_OFFICE_TAKEN = "Company already has a head office building";

/** The country a pin is checked against: the one the Building will have after the edit. */
export function countryAfterEdit(edit: BuildingEdit, current: string | null | undefined): string | null | undefined {
  return edit.country !== undefined ? edit.country : current;
}

/** A pin change as the audit row's metadata records it: the reading before and after. */
export type BuildingPinChange = { before: { latitude: number; longitude: number; accuracyM: number | null } | null; after: { latitude: number; longitude: number; accuracyM: number | null } | null };

/**
 * A PICTURE AS A REQUEST CARRIES IT (#107, B2/B3): one file part of the form, as multer read it. The bytes
 * travel with it, because the store keeps them (or, with no object store, the browser URL is made of them).
 */
export type BuildingPicture = { fieldname: string; originalname: string; mimetype: string; size: number; buffer: Buffer };

/** The cover is the first part named image, file or logo (uploadBuildingImage at the pinned ref). */
export function coverPictureOf(parts: readonly BuildingPicture[]): BuildingPicture | undefined {
  return parts.find((f) => f.fieldname === "image" || f.fieldname === "file" || f.fieldname === "logo");
}

/** Gallery pictures are every part named gallery or file, or starting gallery_ or document_, in part order. */
export function galleryPicturesOf(parts: readonly BuildingPicture[]): BuildingPicture[] {
  return parts.filter((f) => f.fieldname === "gallery" || f.fieldname === "file" || f.fieldname.startsWith("gallery_") || f.fieldname.startsWith("document_"));
}

export const COVER_MAX_BYTES = 5 * 1024 * 1024;
export const GALLERY_PICTURE_MAX_BYTES = 2 * 1024 * 1024;
export const NO_COVER_PICTURE = "No image file uploaded";
export const NO_GALLERY_PICTURES = "No gallery files uploaded";
export const COVER_TOO_LARGE = "Building image must be 5MB or smaller";

export function isCoverTooLarge(p: BuildingPicture): boolean {
  return p.size > COVER_MAX_BYTES;
}

/** The first gallery picture over the limit, if any. */
export function galleryPictureTooLarge(pictures: readonly BuildingPicture[]): BuildingPicture | undefined {
  return pictures.find((f) => f.size > GALLERY_PICTURE_MAX_BYTES);
}

/*
 * ---- #109 (P2-11, B1): REGISTERING A BUILDING ----------------------------------------------------------------
 */

/** How a registration asks for its Units to be made (the request schema's autoGenerate). */
export type UnitAutoGeneration = {
  enabled?: boolean;
  unitPrefix?: string;
  numberingScheme?: "sequential" | "floor_based" | "floor_letter";
  startNumber?: number;
  padLength?: number;
  unitsPerFloor?: number[];
  defaultFloor?: number;
  defaultSizeSqft?: number;
  /** MONEY: the rent every generated Unit and its pm RentalProfile start with, written as given (no rounding); from #155 at most two decimals, else refused. */
  defaultMonthlyRent?: number;
};

/**
 * A REGISTRATION OF A BUILDING: the request schema's output (buildingCreateSchema). Strings arrive trimmed, a blank
 * optional one as undefined; the numbers coerced.
 */
export type BuildingRegistration = Omit<BuildingEdit, "name" | "imageUrl" | "isActive"> & { name: string; autoGenerate?: UnitAutoGeneration };

/** The words and code of the manager router's create stub (Building.Routes.ts at the pinned ref). */
export const MANAGER_CREATE_FORBIDDEN = "Building managers cannot create buildings";

/**
 * The columns a registration writes - buildingDataFromBody and the create's own data (BuildingController.ts at the
 * pinned ref), key for key: the street to both `address` and `streetAddress` (streetAddress winning over address),
 * every absent optional as null, the floors defaulted (to the auto-generation's default floor, else 1), an empty
 * email stored null and a sent one trimmed, active, no head office unless asked. The pin is NOT a column (it is
 * kept on the Building's Address).
 */
export function registrationColumns(body: BuildingRegistration): BuildingEditColumns {
  const street = body.streetAddress ?? body.address;
  const floors = body.floors ?? (body.autoGenerate?.defaultFloor != null ? Math.max(body.autoGenerate.defaultFloor, 1) : 1);
  const email = body.email === undefined || body.email === "" ? null : String(body.email).trim();
  return {
    name: body.name,
    code: body.code ?? null,
    description: body.description ?? null,
    buildingKind: body.buildingKind ?? undefined,
    location: body.location ?? null,
    address: street ?? null,
    streetAddress: body.streetAddress ?? body.address ?? null,
    city: body.city ?? null,
    state: body.state ?? null,
    postalCode: body.postalCode ?? null,
    country: body.country ?? null,
    phone: body.phone ?? null,
    email,
    floors,
    totalUnits: body.totalUnits ?? null,
    yearBuilt: body.yearBuilt ?? null,
    yearRenovated: body.yearRenovated ?? null,
    parkingSpaces: body.parkingSpaces ?? null,
    propertyManager: body.propertyManager ?? null,
    managerPhone: body.managerPhone ?? null,
    managerEmail: body.managerEmail ?? null,
    notes: body.notes ?? null,
    amenities: body.amenities ?? [],
    isHeadOffice: body.isHeadOffice ?? false,
  };
}

/** The most Units one registration may generate. */
export const MAX_GENERATED_UNITS = 500;
export const AUTO_GENERATE_NEEDS_COUNTS = "Total units or per-floor unit counts are required to auto-generate apartments";
export const AUTO_GENERATE_NEEDS_FLOORS = "Building floor count is required for auto-generation";
export const AUTO_GENERATE_TOO_MANY = "Maximum 500 units per auto-generation batch";

/** #155: the words for a default rent that is not an amount from 0 with at most two decimals (the request schema's own). */
export const AUTO_GENERATE_RENT_NOT_CENTS = "Must be a number from 0 with at most two decimals";
/** #168 item 2: the request schema's bound (UnitTypeValidation.ts STRICT_MONEY_MAX, where its reason is), stated once more. */
export const AUTO_GENERATE_RENT_MAX = 999_999_999.99;
export const AUTO_GENERATE_RENT_TOO_LARGE = "Must be 999,999,999.99 or less";

/**
 * Whether a registration's unit generation may go ahead, checked before anything is saved (createBuilding at the
 * pinned ref, in its order): unit counts are required, then a floor count, then at most 500 Units. Returns the
 * refusal's words, or the number of Units it will make. Only asked when autoGenerate is enabled.
 */
export function autoGenerationCheck(body: BuildingRegistration): { refusal: string } | { unitCount: number } {
  const perFloor = body.autoGenerate?.unitsPerFloor;
  const perFloorTotal = perFloor ? perFloor.reduce((sum, n) => sum + Math.max(0, n), 0) : 0;
  if (!body.totalUnits && perFloorTotal < 1) return { refusal: AUTO_GENERATE_NEEDS_COUNTS };
  if (!body.floors || body.floors < 1) return { refusal: AUTO_GENERATE_NEEDS_FLOORS };
  const unitCount = perFloorTotal > 0 ? perFloorTotal : (body.totalUnits ?? 0);
  if (unitCount > MAX_GENERATED_UNITS) return { refusal: AUTO_GENERATE_TOO_MANY };
  // #155 (RUN.md backlog row 15): the default rent every generated Unit starts with is a rent - at most two decimals,
  // refused and never rounded. The request schema refuses it first on the HTTP path; this is for a caller that passes
  // no route (a job, an import).
  const rent = body.autoGenerate?.defaultMonthlyRent;
  if (rent !== undefined && rent !== null && !(Number.isFinite(rent) && rent >= 0 && Math.round(rent * 100) / 100 === rent)) {
    return { refusal: AUTO_GENERATE_RENT_NOT_CENTS };
  }
  if (rent !== undefined && rent !== null && rent > AUTO_GENERATE_RENT_MAX) return { refusal: AUTO_GENERATE_RENT_TOO_LARGE };
  return { unitCount };
}

/** A plan's refusal as the 403 carries it (the subscription's limit, billing's to compute). */
export type PlanLimitRefusal = { message: string; code: string; limit: number; current: number; planName: string | null; requested: number };

/** Refused by the subscription's limit: the refusal is carried whole, because the 403 answers every field of it. */
export class BuildingPlanLimitError extends BuildingRuleError {
  constructor(readonly refusal: PlanLimitRefusal) {
    super("PLAN_LIMIT_EXCEEDED", refusal.message, 403);
    this.name = "BuildingPlanLimitError";
  }
}
