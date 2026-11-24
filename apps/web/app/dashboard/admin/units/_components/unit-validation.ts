import type { UnitFormData } from "./types";

export type UnitStepId = "basic" | "pricing" | "gallery";

export const STEP_FIELD_KEYS: Record<UnitStepId, string[]> = {
  basic: [
    "buildingId",
    "unitNumber",
    "floorNumber",
    "rooms",
    "bathrooms",
    "kitchens",
    "sizeSqft",
    "status",
  ],
  pricing: [
    "monthlyRent",
    "dailyRent",
    "weeklyRent",
    "biAnnualRent",
    "annualRent",
    "serviceChargeOverride",
  ],
  gallery: ["imageFile", "galleryFiles"],
};

export const FIELD_LABELS: Record<string, string> = {
  buildingId: "Building",
  unitNumber: "Unit number",
  floorNumber: "Floor",
  rooms: "Rooms",
  bathrooms: "Bathrooms",
  kitchens: "Kitchens",
  sizeSqft: "Size (m²)",
  status: "Status",
  monthlyRent: "Monthly rent",
  dailyRent: "Daily rent",
  weeklyRent: "Weekly rent",
  biAnnualRent: "Bi-annually rent",
  annualRent: "Annually rent",
  serviceChargeOverride: "Owner service charge",
  imageFile: "Main image",
  galleryFiles: "Gallery images",
};

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

function parseFloorInt(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = parseInt(trimmed, 10);
  if (Number.isNaN(n) || n < 1) return null;
  return n;
}

function parseNonNegativeInt(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = parseInt(trimmed, 10);
  if (Number.isNaN(n) || n < 0) return null;
  return n;
}

function parseNonNegativeNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = parseFloat(trimmed);
  if (Number.isNaN(n) || n < 0) return null;
  return n;
}

export function collectUnitFormErrors(
  form: UnitFormData,
  options?: { mode?: "create" | "edit"; buildingFloors?: number | null },
): Record<string, string> {
  const errors: Record<string, string> = {};
  const mode = options?.mode ?? "create";
  const buildingFloors = options?.buildingFloors;

  if (mode === "create" && !form.buildingId.trim()) {
    errors.buildingId = "Building is required";
  }

  if (!form.unitNumber.trim()) {
    errors.unitNumber = "Unit number is required";
  }

  const floor = parseFloorInt(form.floorNumber);
  if (!form.floorNumber.trim()) {
    errors.floorNumber = "Floor is required";
  } else if (floor == null) {
    errors.floorNumber = "Enter a valid floor number (1 or higher)";
  } else if (
    buildingFloors != null &&
    buildingFloors >= 1 &&
    floor > buildingFloors
  ) {
    errors.floorNumber = `Floor must be between 1 and ${buildingFloors}`;
  }

  if (form.rooms.trim() && parseNonNegativeInt(form.rooms) == null) {
    errors.rooms = "Enter a valid number (0 or higher)";
  }
  if (form.bathrooms.trim() && parseNonNegativeInt(form.bathrooms) == null) {
    errors.bathrooms = "Enter a valid number (0 or higher)";
  }
  if (form.kitchens.trim() && parseNonNegativeInt(form.kitchens) == null) {
    errors.kitchens = "Enter a valid number (0 or higher)";
  }

  if (form.sizeSqft.trim() && parseNonNegativeNumber(form.sizeSqft) == null) {
    errors.sizeSqft = "Enter a valid size (0 or higher)";
  }

  if (!form.monthlyRent.trim()) {
    errors.monthlyRent = "Monthly rent is required";
  } else if (parseNonNegativeNumber(form.monthlyRent) == null) {
    errors.monthlyRent = "Enter a valid rent amount";
  }

  for (const key of ["dailyRent", "weeklyRent", "biAnnualRent", "annualRent"] as const) {
    if (form[key].trim() && parseNonNegativeNumber(form[key]) == null) {
      errors[key] = "Enter a valid amount";
    }
  }

  if (
    form.serviceChargeOverride.trim() &&
    parseNonNegativeNumber(form.serviceChargeOverride) == null
  ) {
    errors.serviceChargeOverride = "Enter a valid amount (0 or higher)";
  }

  if (form.imageFile && form.imageFile.size > MAX_IMAGE_BYTES) {
    errors.imageFile = "Main image must be 2MB or smaller";
  }

  for (const file of form.galleryFiles) {
    if (file.size > MAX_IMAGE_BYTES) {
      errors.galleryFiles = `${file.name} exceeds 2MB limit`;
      break;
    }
  }

  return errors;
}

export function errorsForStep(
  step: UnitStepId,
  allErrors: Record<string, string>,
): Record<string, string> {
  const keys = new Set(STEP_FIELD_KEYS[step]);
  return Object.fromEntries(
    Object.entries(allErrors).filter(([key]) => keys.has(key)),
  );
}

export function getFirstErrorStep(
  errors: Record<string, string>,
): UnitStepId {
  const steps: UnitStepId[] = ["basic", "pricing", "gallery"];
  for (const step of steps) {
    if (STEP_FIELD_KEYS[step].some((key) => errors[key])) return step;
  }
  return "basic";
}

export function formatErrorSummary(errors: Record<string, string>): string {
  const entries = Object.entries(errors);
  if (entries.length === 0) return "";
  const first = entries[0];
  const label = FIELD_LABELS[first[0]] ?? first[0];
  if (entries.length === 1) return `${label}: ${first[1]}`;
  return `${label}: ${first[1]} (+${entries.length - 1} more)`;
}

export function isStepComplete(
  step: UnitStepId,
  form: UnitFormData,
  options?: { mode?: "create" | "edit"; buildingFloors?: number | null },
): boolean {
  const stepErrors = Object.entries(
    collectUnitFormErrors(form, options),
  ).filter(([key]) => STEP_FIELD_KEYS[step].includes(key));
  return stepErrors.length === 0;
}
