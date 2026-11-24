import {
  resolveUnitPrefix,
  resolvePerFloorCounts,
  parseTotalUnits,
  totalUnitsFromPerFloor,
  type UnitNumberingScheme,
  type UnitPrefixOption,
  parsePerFloorCounts,
} from "@/lib/unit-numbering";

import { typedDecimals } from "@/app/dashboard/admin/real-estate/titles/_components/CoordinateFields";
import { BUILDING_AMENITIES } from "./constants";

export type BuildingKind = "RESIDENTIAL" | "COMMERCIAL" | "MIXED_USE";

export interface BuildingMetrics {
  totalUsers: number;
  activeUsers: number;
  totalUnits: number;
  propertyOwners: number;
  totalWarehouses: number;
}

/** Minimal row for selects (matches list API fields used in admin forms) */
export interface BuildingOption {
  id: string;
  name: string;
}

export interface BuildingDocument {
  id: string;
  name: string;
  fileName: string;
  description?: string | null;
  type: string;
  url: string;
  fileSize: number;
  fileType: string;
  uploadedAt: string;
}

export interface Building {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  buildingKind: BuildingKind;
  location?: string | null;
  address?: string | null;
  streetAddress?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
  phone?: string | null;
  email?: string | null;
  imageUrl?: string | null;
  floors?: number | null;
  totalUnits?: number | null;
  yearBuilt?: number | null;
  yearRenovated?: number | null;
  parkingSpaces?: number | null;
  propertyManager?: string | null;
  managerPhone?: string | null;
  managerEmail?: string | null;
  notes?: string | null;
  amenities?: string[];
  isHeadOffice: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
  documents?: BuildingDocument[];
  /** Present on list responses; may be absent on single-building GET */
  metrics?: BuildingMetrics;
  units?: { id: string }[];
  staffAssignments?: BuildingStaffAssignment[];
}

export interface BuildingStaffAssignment {
  id: string;
  role: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    phone?: string | null;
    isActive: boolean;
  };
}

/** Full building record from GET /buildings/:id */
export type BuildingDetail = Building;

export const BUILDING_KIND_LABELS: Record<BuildingKind, string> = {
  RESIDENTIAL: "Residential",
  COMMERCIAL: "Commercial",
  MIXED_USE: "Mixed use",
};

export type BuildingFormData = {
  name: string;
  code: string;
  description: string;
  buildingKind: BuildingKind;
  location: string;
  streetAddress: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  floors: string;
  totalUnits: string;
  yearBuilt: string;
  yearRenovated: string;
  parkingSpaces: string;
  propertyManager: string;
  managerPhone: string;
  managerEmail: string;
  notes: string;
  amenities: string[];
  extraAmenities: string;
  isHeadOffice: boolean;
  isActive: boolean;
  imageFile: File | null;
  galleryFiles: File[];
  autoGenerateEnabled: boolean;
  unitPrefixOption: UnitPrefixOption;
  unitPrefix: string;
  numberingScheme: UnitNumberingScheme;
  startNumber: string;
  padLength: string;
  unitsPerFloor: string[];
  defaultFloor: string;
  defaultSizeSqft: string;
  defaultMonthlyRent: string;
  /** The optional map pin, held as typed text (R10-C5). Sent only once the person has touched it (pinTouched). */
  pinLatitude: string;
  pinLongitude: string;
  pinAccuracy: string;
  pinTouched: boolean;
};

export const INITIAL_BUILDING_FORM: BuildingFormData = {
  name: "",
  code: "",
  description: "",
  buildingKind: "MIXED_USE",
  location: "",
  streetAddress: "",
  city: "",
  state: "",
  postalCode: "",
  country: "Somalia",
  floors: "",
  totalUnits: "",
  yearBuilt: "",
  yearRenovated: "",
  parkingSpaces: "",
  propertyManager: "",
  managerPhone: "",
  managerEmail: "",
  notes: "",
  amenities: [],
  extraAmenities: "",
  isHeadOffice: false,
  isActive: true,
  imageFile: null,
  galleryFiles: [],
  autoGenerateEnabled: false,
  unitPrefixOption: "UNIT",
  unitPrefix: "",
  numberingScheme: "sequential",
  startNumber: "1",
  padLength: "0",
  unitsPerFloor: [],
  defaultFloor: "1",
  defaultSizeSqft: "",
  defaultMonthlyRent: "",
  pinLatitude: "",
  pinLongitude: "",
  pinAccuracy: "",
  pinTouched: false,
};

const BUILDING_AMENITY_SET = new Set<string>(BUILDING_AMENITIES);

export function buildingToFormData(building: Building): BuildingFormData {
  const amenities = building.amenities ?? [];
  const selected = amenities.filter((a) => BUILDING_AMENITY_SET.has(a));
  const extras = amenities.filter((a) => !BUILDING_AMENITY_SET.has(a));

  return {
    name: building.name,
    code: building.code ?? "",
    description: building.description ?? "",
    buildingKind: building.buildingKind ?? "MIXED_USE",
    location: building.location ?? "",
    streetAddress: building.streetAddress ?? building.address ?? "",
    city: building.city ?? "",
    state: building.state ?? "",
    postalCode: building.postalCode ?? "",
    // Empty when the building has none: the wizard then fills the Company's default country from GET /buildings/:id/location.
    country: building.country ?? "",
    floors: building.floors != null ? String(building.floors) : "",
    totalUnits:
      building.totalUnits != null ? String(building.totalUnits) : "",
    yearBuilt: building.yearBuilt != null ? String(building.yearBuilt) : "",
    yearRenovated:
      building.yearRenovated != null ? String(building.yearRenovated) : "",
    parkingSpaces:
      building.parkingSpaces != null ? String(building.parkingSpaces) : "",
    propertyManager: building.propertyManager ?? "",
    managerPhone: building.managerPhone ?? "",
    managerEmail: building.managerEmail ?? "",
    notes: building.notes ?? "",
    amenities: selected,
    extraAmenities: extras.join(", "),
    isHeadOffice: building.isHeadOffice,
    isActive: building.isActive,
    imageFile: null,
    galleryFiles: [],
    autoGenerateEnabled: false,
    unitPrefixOption: "UNIT",
    unitPrefix: "",
    numberingScheme: "sequential",
    startNumber: "1",
    padLength: "0",
    unitsPerFloor: [],
    defaultFloor: "1",
    defaultSizeSqft: "",
    defaultMonthlyRent: "",
    // The building GET does not carry the pin; the wizard fills it from GET /buildings/:id/location.
    pinLatitude: "",
    pinLongitude: "",
    pinAccuracy: "",
    pinTouched: false,
  };
}

/** GET /admin/buildings/:id/location (the pin contract, R10-C5). */
export type BuildingLocation = {
  country: string | null;
  pin: { latitude: number; longitude: number; accuracyM: number | null } | null;
  defaultCountry: string;
};

export function mergeAmenities(form: BuildingFormData): string[] {
  const extras = form.extraAmenities
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set([...form.amenities, ...extras])];
}

export function formToApiPayload(
  form: BuildingFormData,
  options?: { includeAutoGenerate?: boolean },
) {
  const body: Record<string, unknown> = {
    name: form.name.trim(),
    buildingKind: form.buildingKind,
    isHeadOffice: form.isHeadOffice,
    amenities: mergeAmenities(form),
  };

  if (form.code.trim()) body.code = form.code.trim();
  if (form.description.trim()) body.description = form.description.trim();
  if (form.location.trim()) body.location = form.location.trim();
  if (form.streetAddress.trim()) body.streetAddress = form.streetAddress.trim();
  if (form.city.trim()) body.city = form.city.trim();
  if (form.state.trim()) body.state = form.state.trim();
  if (form.postalCode.trim()) body.postalCode = form.postalCode.trim();
  if (form.country.trim()) body.country = form.country.trim();
  if (form.propertyManager.trim())
    body.propertyManager = form.propertyManager.trim();
  if (form.managerPhone.trim()) body.managerPhone = form.managerPhone.trim();
  if (form.managerEmail.trim()) body.managerEmail = form.managerEmail.trim();
  if (form.notes.trim()) body.notes = form.notes.trim();

  if (form.floors.trim()) {
    body.floors = parseInt(form.floors, 10);
  }
  if (form.totalUnits.trim()) {
    body.totalUnits = parseInt(form.totalUnits, 10);
  }
  if (form.yearBuilt.trim()) {
    body.yearBuilt = parseInt(form.yearBuilt, 10);
  }
  if (form.yearRenovated.trim()) {
    body.yearRenovated = parseInt(form.yearRenovated, 10);
  }
  if (form.parkingSpaces.trim()) {
    body.parkingSpaces = parseInt(form.parkingSpaces, 10);
  }

  // The pin is sent only when the person placed, typed or cleared it; absent means "change nothing" (pin contract, section 4).
  if (form.pinTouched) {
    if (form.pinLatitude.trim() && form.pinLongitude.trim()) {
      const accuracy = form.pinAccuracy.trim();
      body.pin = {
        latitude: Number(form.pinLatitude),
        longitude: Number(form.pinLongitude),
        ...(accuracy ? { accuracyM: Number(accuracy) } : {}),
        decimals: typedDecimals(form.pinLatitude, form.pinLongitude),
      };
    } else if (!form.pinLatitude.trim() && !form.pinLongitude.trim()) {
      body.pin = null;
    }
  }

  if (options?.includeAutoGenerate && form.autoGenerateEnabled) {
    const floors = parseInt(form.floors, 10) || 0;
    const totalUnits = parseTotalUnits(form.totalUnits);
    const unitsPerFloor = resolvePerFloorCounts(
      form.unitsPerFloor,
      floors,
      totalUnits,
    );
    const computedTotal = totalUnitsFromPerFloor(unitsPerFloor);

    body.autoGenerate = {
      enabled: true,
      unitPrefix: resolveUnitPrefix(form.unitPrefixOption, form.unitPrefix),
      numberingScheme: form.numberingScheme,
      startNumber: parseInt(form.startNumber, 10) || 1,
      padLength: parseInt(form.padLength, 10) || 0,
      unitsPerFloor,
      ...(form.defaultSizeSqft.trim()
        ? { defaultSizeSqft: parseFloat(form.defaultSizeSqft) }
        : {}),
      ...(form.defaultMonthlyRent.trim()
        ? { defaultMonthlyRent: parseFloat(form.defaultMonthlyRent) }
        : {}),
    };
    if (computedTotal > 0 && totalUnits > 0) {
      body.totalUnits = totalUnits;
    }
  }

  return body;
}
