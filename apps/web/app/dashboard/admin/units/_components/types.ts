import type { Occupancy } from "@/lib/occupancy";
import { formatMoney as formatCompanyMoney } from "@/lib/money";

/**
 * Legacy mirror of the Unit's Occupancy (AVAILABLE = vacant). Occupancy is
 * derived on the server from the active Lease and is never edited here.
 */
export type UnitStatus = "AVAILABLE" | "OCCUPIED";
export type { Occupancy } from "@/lib/occupancy";

/** Legacy enum keys still present in older DB rows */
const LEGACY_UNIT_TYPE_LABELS: Record<string, string> = {
  STUDIO: "Studio",
  ONE_BEDROOM: "1 BR",
  TWO_BEDROOM: "2 BR",
  THREE_BEDROOM: "3 BR",
  PENTHOUSE: "Penthouse",
  COMMERCIAL: "Commercial",
  OTHER: "Other",
};

export interface UnitBuildingRef {
  id: string;
  name: string;
}

export interface UnitFacilitySummary {
  id: string;
  name: string;
}

export interface UnitTypeCatalogSummary {
  id: string;
  name: string;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  unitSizeSm?: number | null;
  /** Monthly Owner Service Charge for this Unit Type. */
  serviceChargeRate?: number | null;
}

export interface UnitDocument {
  id: string;
  name: string;
  fileName: string;
  type: string;
  url: string;
  fileSize: number;
  fileType: string;
  uploadedAt: string;
}

/** Row from GET /api/v1/admin/units */
export interface UnitRow {
  id: string;
  unitNumber: string;
  floorNumber: number;
  unitType: string;
  unitTypeId?: string | null;
  unitTypeCatalog?: UnitTypeCatalogSummary | null;
  sizeSqm?: number | null;
  sizeSqft?: number | null;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  imageUrl?: string | null;
  monthlyRent?: number | null;
  dailyRent?: number | null;
  weeklyRent?: number | null;
  biAnnualRent?: number | null;
  annualRent?: number | null;
  status: UnitStatus;
  /** Derived from the active Lease: rented, owner-occupied, or vacant. */
  occupancy?: Occupancy;
  usagePurpose?: string | null;
  /** Per-Unit Owner Service Charge override (null = use the Unit Type rate). */
  serviceChargeOverride?: number | null;
  electricityMeterSerial?: string | null;
  waterMeterSerial?: string | null;
  facility?: UnitFacilitySummary | null;
  createdAt: string;
  updatedAt?: string;
  /**
   * null at runtime for a Unit with no Building (a Plot, ADR-028): the API selects the relation and
   * it is absent. The type stays non-null so that files outside the catalogue's Appendix B keep
   * type-checking; the files listed there guard every read (R9-1).
   */
  building: UnitBuildingRef;
}

/** GET /api/v1/admin/units/:unitId */
export interface UnitCurrentTenant {
  id: string;
  displayName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  user?: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
  } | null;
}

export interface UnitCurrentLease {
  id: string;
  contractNumber?: string | null;
  status: string;
  startDate: string;
  endDate?: string | null;
  rentAmount: number;
  securityDeposit?: number | null;
  currency?: string | null;
  paymentFrequency?: string | null;
  billingPeriodMonths?: number | null;
  tenants?: Array<{
    id: string;
    role: string;
    isActive: boolean;
    tenant: UnitCurrentTenant;
  }>;
}

export interface UnitOccupancyTenant {
  role: string;
  isActive: boolean;
  tenant: UnitCurrentTenant;
}

export interface UnitDetail extends Omit<UnitRow, "building"> {
  buildingId: string;
  building: UnitBuildingRef & {
    address?: string | null;
    city?: string | null;
    country?: string | null;
    floors?: number | null;
  };
  documents?: UnitDocument[];
  currency?: string | null;
  currentLease?: UnitCurrentLease | null;
  currentTenant?: UnitCurrentTenant | null;
  occupancyTenants?: UnitOccupancyTenant[];
  outstandingBalance?: number;
  rentOutstanding?: number;
  depositOutstanding?: number;
  _count?: {
    ownerships: number;
    maintenanceRequests: number;
  };
}

export interface UnitFormData {
  buildingId: string;
  unitNumber: string;
  floorNumber: string;
  unitTypeId: string;
  unitType: string;
  rooms: string;
  bathrooms: string;
  laundryRooms: string;
  kitchens: string;
  sizeSqft: string;
  monthlyRent: string;
  dailyRent: string;
  weeklyRent: string;
  biAnnualRent: string;
  annualRent: string;
  serviceChargeOverride: string;
  electricityMeterSerial: string;
  waterMeterSerial: string;
  imageFile: File | null;
  galleryFiles: File[];
}

export const INITIAL_UNIT_FORM: UnitFormData = {
  buildingId: "",
  unitNumber: "",
  floorNumber: "",
  unitTypeId: "",
  unitType: "",
  rooms: "",
  bathrooms: "",
  laundryRooms: "",
  kitchens: "",
  sizeSqft: "",
  monthlyRent: "",
  dailyRent: "",
  weeklyRent: "",
  biAnnualRent: "",
  annualRent: "",
  serviceChargeOverride: "",
  electricityMeterSerial: "",
  waterMeterSerial: "",
  imageFile: null,
  galleryFiles: [],
};

export const UNIT_STATUS_LABELS: Record<UnitStatus, string> = {
  AVAILABLE: "Vacant",
  OCCUPIED: "Occupied",
};

/** Display helper — maps legacy enum values, otherwise shows free text as-is */
export function formatUnitType(value: string | null | undefined): string {
  if (!value) return "—";
  return LEGACY_UNIT_TYPE_LABELS[value] ?? value;
}

/** @deprecated Use formatUnitType — kept for any remaining imports */
export const UNIT_TYPE_LABELS = LEGACY_UNIT_TYPE_LABELS;

function parseOptionalInt(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const n = parseInt(trimmed, 10);
  return Number.isNaN(n) ? undefined : n;
}

function parseOptionalFloat(value: string): number | null | undefined {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = parseFloat(trimmed);
  return Number.isNaN(n) ? undefined : n;
}

export type UnitTypeCatalogOption = {
  id: string;
  name: string;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  unitSizeSm?: number | null;
  /** Monthly Owner Service Charge for this Unit Type. */
  serviceChargeRate?: number | null;
};

function catalogFieldToString(
  value: number | string | null | undefined,
): string {
  if (value == null || value === "") return "";
  const n = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(n)) return "";
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/** Copy catalog layout onto the unit form. Always overwrites, including empty values. */
export function layoutFieldsFromCatalog(catalog: UnitTypeCatalogOption) {
  return {
    unitTypeId: catalog.id,
    unitType: catalog.name,
    rooms: catalogFieldToString(catalog.rooms),
    bathrooms: catalogFieldToString(catalog.bathrooms),
    laundryRooms: catalogFieldToString(catalog.laundryRooms),
    kitchens: catalogFieldToString(catalog.kitchens),
    sizeSqft: catalogFieldToString(catalog.unitSizeSm),
  };
}

/** Prefer stored m²; fall back to sizeSqft with an m² label (no numeric conversion). */
export function formatAreaM2(unit: {
  sizeSqm?: number | null;
  sizeSqft?: number | null;
}): string | null {
  if (unit.sizeSqm != null) return `${unit.sizeSqm} m²`;
  if (unit.sizeSqft != null) return `${unit.sizeSqft} m²`;
  return null;
}

export function formToApiPayload(form: UnitFormData): Record<string, unknown> {
  const floor = parseInt(form.floorNumber.trim(), 10);
  const payload: Record<string, unknown> = {
    unitNumber: form.unitNumber.trim(),
    floorNumber: floor,
    unitType: form.unitType.trim() || "Other",
  };

  if (form.unitTypeId.trim()) {
    payload.unitTypeId = form.unitTypeId.trim();
  } else {
    payload.unitTypeId = null;
  }

  const rooms = parseOptionalInt(form.rooms);
  const bathrooms = parseOptionalInt(form.bathrooms);
  const laundryRooms = parseOptionalInt(form.laundryRooms);
  const kitchens = parseOptionalInt(form.kitchens);
  if (rooms !== undefined) payload.rooms = rooms;
  if (bathrooms !== undefined) payload.bathrooms = bathrooms;
  if (laundryRooms !== undefined) payload.laundryRooms = laundryRooms;
  if (kitchens !== undefined) payload.kitchens = kitchens;

  const sizeSqm = parseOptionalFloat(form.sizeSqft);
  if (sizeSqm !== undefined) payload.sizeSqm = sizeSqm;

  const monthlyRent = parseOptionalFloat(form.monthlyRent);
  if (monthlyRent !== undefined && monthlyRent !== null) {
    payload.monthlyRent = monthlyRent;
  }

  for (const [key, field] of [
    ["dailyRent", form.dailyRent],
    ["weeklyRent", form.weeklyRent],
    ["biAnnualRent", form.biAnnualRent],
    ["annualRent", form.annualRent],
  ] as const) {
    const val = parseOptionalFloat(field);
    if (val !== undefined) payload[key] = val;
  }

  // Owner Service Charge override: blank clears it (falls back to the Unit Type rate).
  const serviceChargeOverride = parseOptionalFloat(form.serviceChargeOverride);
  if (serviceChargeOverride !== undefined) {
    payload.serviceChargeOverride = serviceChargeOverride;
  }

  // Meter serials: blank clears on update (null) and is ignored on create.
  payload.electricityMeterSerial = form.electricityMeterSerial.trim() || null;
  payload.waterMeterSerial = form.waterMeterSerial.trim() || null;

  return payload;
}

export function unitToFormData(unit: UnitDetail): UnitFormData {
  const typeLabel = formatUnitType(unit.unitType);
  return {
    buildingId: unit.buildingId ?? unit.building?.id ?? "",
    unitNumber: unit.unitNumber,
    floorNumber: String(unit.floorNumber),
    unitTypeId: unit.unitTypeId ?? unit.unitTypeCatalog?.id ?? "",
    unitType: typeLabel === "—" ? "" : typeLabel,
    rooms: unit.rooms != null ? String(unit.rooms) : "",
    bathrooms: unit.bathrooms != null ? String(unit.bathrooms) : "",
    laundryRooms: unit.laundryRooms != null ? String(unit.laundryRooms) : "",
    kitchens: unit.kitchens != null ? String(unit.kitchens) : "",
    sizeSqft:
      unit.sizeSqm != null
        ? catalogFieldToString(unit.sizeSqm)
        : unit.sizeSqft != null
          ? catalogFieldToString(unit.sizeSqft)
          : "",
    monthlyRent:
      unit.monthlyRent != null ? String(unit.monthlyRent) : "",
    dailyRent: unit.dailyRent != null ? String(unit.dailyRent) : "",
    weeklyRent: unit.weeklyRent != null ? String(unit.weeklyRent) : "",
    biAnnualRent: unit.biAnnualRent != null ? String(unit.biAnnualRent) : "",
    annualRent: unit.annualRent != null ? String(unit.annualRent) : "",
    serviceChargeOverride:
      unit.serviceChargeOverride != null ? String(unit.serviceChargeOverride) : "",
    electricityMeterSerial: unit.electricityMeterSerial ?? "",
    waterMeterSerial: unit.waterMeterSerial ?? "",
    imageFile: null,
    galleryFiles: [],
  };
}

export function formatCurrency(
  value: number | null | undefined,
  currency?: string | null,
): string {
  if (value == null) return "—";
  return formatCompanyMoney(value, currency);
}
