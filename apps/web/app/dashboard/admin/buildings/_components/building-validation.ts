import {
  parsePerFloorCounts,
  parseTotalUnits,
  resolvePerFloorCounts,
  sumEditableFloorUnits,
  totalUnitsFromPerFloor,
} from "@/lib/unit-numbering";

import { coordinateError } from "@/app/dashboard/admin/real-estate/titles/_components/CoordinateFields";
import type { BuildingFormData } from "./types";

export type BuildingStepId =
  | "basic"
  | "location"
  | "details"
  | "amenities"
  | "gallery"
  | "auto-generate"
  | "businesses";

export const STEP_FIELD_KEYS: Record<BuildingStepId, string[]> = {
  basic: ["name", "imageFile"],
  location: ["location", "pin"],
  details: ["managerEmail", "totalUnits", "floors"],
  amenities: [],
  gallery: [],
  "auto-generate": ["totalUnits", "floors", "unitsPerFloor"],
  businesses: [],
};

export const STEP_ORDER: BuildingStepId[] = [
  "basic",
  "location",
  "details",
  "amenities",
  "gallery",
  "auto-generate",
  "businesses",
];

export const FIELD_LABELS: Record<string, string> = {
  name: "Building name",
  location: "Location",
  pin: "Map pin",
  managerEmail: "Manager email",
  totalUnits: "Total units",
  floors: "Number of floors",
  unitsPerFloor: "Units per floor",
  imageFile: "Building image",
};

type ValidateOptions = {
  autoGenerateEnabled?: boolean;
  isCreate?: boolean;
  hasExistingUnits?: boolean;
};

export function collectBuildingFormErrors(
  form: BuildingFormData,
  options: ValidateOptions = {},
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!form.name.trim()) {
    errors.name = "Building name is required";
  }

  if (!form.location.trim()) {
    errors.location = "Location is required";
  }

  if (
    form.managerEmail.trim() &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.managerEmail)
  ) {
    errors.managerEmail = "Enter a valid manager email";
  }

  // The map pin is optional; a pin that is given needs both axes as plain numbers in range, and an accuracy of 0 or more.
  const lat = form.pinLatitude.trim();
  const lng = form.pinLongitude.trim();
  if (lat || lng) {
    const pinError =
      lat && lng
        ? coordinateError(lat, 90, "Latitude") ??
          coordinateError(lng, 180, "Longitude") ??
          (form.pinAccuracy.trim() && !(Number.isFinite(Number(form.pinAccuracy)) && Number(form.pinAccuracy) >= 0)
            ? "Accuracy must be a number of metres, 0 or more"
            : null)
        : "Give both the latitude and the longitude, or clear the pin";
    if (pinError) errors.pin = pinError;
  }

  const floors = parseInt(form.floors, 10);
  if (form.floors.trim() && (Number.isNaN(floors) || floors < 1)) {
    errors.floors = "Number of floors must be at least 1";
  }

  if (options.autoGenerateEnabled && options.isCreate && !options.hasExistingUnits) {
    if (!form.floors.trim() || Number.isNaN(floors) || floors < 1) {
      errors.floors = "Set the number of floors before auto-generating units";
    }

    const totalUnits = parseTotalUnits(form.totalUnits);
    if (!form.totalUnits.trim() || totalUnits < 1) {
      errors.totalUnits =
        "Total units is required when auto-generating apartments";
    }

    const perFloor = parsePerFloorCounts(form.unitsPerFloor);
    const resolvedPerFloor = resolvePerFloorCounts(
      form.unitsPerFloor,
      floors,
      totalUnits,
    );
    const computedTotal = totalUnitsFromPerFloor(resolvedPerFloor);
    const editableSum = sumEditableFloorUnits(perFloor, floors);

    if (totalUnits > 0 && editableSum > totalUnits) {
      errors.unitsPerFloor =
        "Floor unit counts cannot exceed total units";
    }

    if (computedTotal < 1) {
      errors.unitsPerFloor =
        "Enter at least one unit count across floors";
    }

    if (computedTotal > 500) {
      errors.unitsPerFloor = "Maximum 500 units per auto-generation batch";
    }
  }

  return errors;
}

export function getFirstErrorStep(
  errors: Record<string, string>,
): BuildingStepId {
  for (const step of STEP_ORDER) {
    if (STEP_FIELD_KEYS[step].some((key) => errors[key])) {
      return step;
    }
  }
  return "basic";
}

export function errorsForStep(
  step: BuildingStepId,
  allErrors: Record<string, string>,
): Record<string, string> {
  const keys = STEP_FIELD_KEYS[step];
  return Object.fromEntries(
    Object.entries(allErrors).filter(([key]) => keys.includes(key)),
  );
}

export function formatErrorSummary(errors: Record<string, string>): string {
  return Object.entries(errors)
    .map(([key, msg]) => {
      const label = FIELD_LABELS[key] ?? key;
      return `${label}: ${msg}`;
    })
    .join(" · ");
}
