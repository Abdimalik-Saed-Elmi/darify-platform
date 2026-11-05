import {
  generateUnitsFromConfig,
  parsePerFloorCounts,
  parseTotalUnits,
  resolvePerFloorCounts,
  resolveUnitPrefix,
  sumEditableFloorUnits,
  totalUnitsFromPerFloor,
  type UnitNumberingScheme,
  type UnitPrefixOption,
} from "@/lib/unit-numbering";

export type BulkNamingMode = "sequence" | "custom" | "per_floor";

export interface BulkUnitDefaults {
  floorNumber: string;
  unitType: string;
  rooms: string;
  bathrooms: string;
  sizeSqft: string;
  monthlyRent: string;
}

export interface SequencePattern {
  prefix: string;
  startNumber: string;
  count: string;
  padLength: string;
}

export interface BulkPreviewRow {
  unitNumber: string;
  floorNumber: number;
  rooms?: number;
  bathrooms?: number;
  sizeSqft?: number;
  monthlyRent?: number;
}

function parsePositiveInt(value: string, fallback: number): number {
  const n = parseInt(value.trim(), 10);
  return Number.isNaN(n) ? fallback : n;
}

function parseOptionalNumber(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const n = parseFloat(trimmed);
  return Number.isNaN(n) ? undefined : n;
}

export function expandSequencePattern(pattern: SequencePattern): string[] {
  const prefix = pattern.prefix.trim();
  const start = parsePositiveInt(pattern.startNumber, 1);
  const count = Math.min(Math.max(parsePositiveInt(pattern.count, 1), 1), 100);
  const pad = Math.min(Math.max(parsePositiveInt(pattern.padLength, 3), 0), 6);

  const numbers: string[] = [];
  for (let i = 0; i < count; i++) {
    const num = start + i;
    const numStr = pad > 0 ? String(num).padStart(pad, "0") : String(num);
    numbers.push(prefix ? `${prefix} ${numStr}`.trim() : numStr);
  }
  return numbers;
}

/** Parse comma-separated values and numeric ranges (e.g. "1-5, 10, Suite 12") */
export function parseCustomUnitList(input: string): string[] {
  const tokens = input
    .split(/[,;\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const result: string[] = [];
  for (const token of tokens) {
    const rangeMatch = token.match(/^(.+?)(\d+)\s*[-–]\s*(\d+)$/);
    if (rangeMatch) {
      const [, prefixPart, startStr, endStr] = rangeMatch;
      const start = parseInt(startStr, 10);
      const end = parseInt(endStr, 10);
      if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
        const pad = startStr.length;
        const prefix = prefixPart?.trim() ?? "";
        for (let n = start; n <= end && result.length < 100; n++) {
          const numStr = pad > 0 ? String(n).padStart(pad, "0") : String(n);
          result.push(prefix ? `${prefix}${numStr}`.trim() : numStr);
        }
        continue;
      }
    }
    result.push(token);
  }

  return result.slice(0, 100);
}

export function buildPreviewRows(
  unitNumbers: string[],
  defaults: BulkUnitDefaults,
): BulkPreviewRow[] {
  const floor = parsePositiveInt(defaults.floorNumber, 0);
  const rooms = parseOptionalNumber(defaults.rooms);
  const bathrooms = parseOptionalNumber(defaults.bathrooms);
  const monthlyRent = parseOptionalNumber(defaults.monthlyRent);

  return unitNumbers.map((unitNumber) => ({
    unitNumber,
    floorNumber: floor,
    ...(rooms !== undefined ? { rooms } : {}),
    ...(bathrooms !== undefined ? { bathrooms } : {}),
    ...(monthlyRent !== undefined ? { monthlyRent } : {}),
  }));
}

export function buildBulkApiPayload(
  unitNumbers: string[],
  defaults: BulkUnitDefaults,
  mode: BulkNamingMode,
  pattern: SequencePattern,
) {
  const floorNumber = parsePositiveInt(defaults.floorNumber, 0);
  // No status: new Units are vacant; Occupancy is derived from Leases.
  const defaultsPayload: Record<string, unknown> = {
    floorNumber,
  };

  const unitType = defaults.unitType.trim();
  if (unitType) defaultsPayload.unitType = unitType;

  const rooms = parseOptionalNumber(defaults.rooms);
  const bathrooms = parseOptionalNumber(defaults.bathrooms);
  const sizeSqm = parseOptionalNumber(defaults.sizeSqft);
  const monthlyRent = parseOptionalNumber(defaults.monthlyRent);

  if (rooms !== undefined) defaultsPayload.rooms = rooms;
  if (bathrooms !== undefined) defaultsPayload.bathrooms = bathrooms;
  if (sizeSqm !== undefined) defaultsPayload.sizeSqm = sizeSqm;
  if (monthlyRent !== undefined) defaultsPayload.monthlyRent = monthlyRent;

  if (mode === "sequence") {
    return {
      defaults: defaultsPayload,
      pattern: {
        prefix: pattern.prefix.trim() || undefined,
        startNumber: parsePositiveInt(pattern.startNumber, 1),
        count: Math.min(Math.max(parsePositiveInt(pattern.count, 1), 1), 100),
        padLength: Math.min(Math.max(parsePositiveInt(pattern.padLength, 3), 0), 6),
      },
      skipExisting: true,
    };
  }

  return {
    defaults: defaultsPayload,
    units: unitNumbers.map((unitNumber) => ({ unitNumber })),
    skipExisting: true,
  };
}

export interface PerFloorBulkConfig {
  unitPrefixOption: UnitPrefixOption;
  unitPrefix: string;
  numberingScheme: UnitNumberingScheme;
  startNumber: string;
  padLength: string;
  unitsPerFloor: string[];
}

export function generatePerFloorUnitRows(
  floors: number,
  config: PerFloorBulkConfig,
  defaults: BulkUnitDefaults,
  totalUnits?: number | null,
): BulkPreviewRow[] {
  const total = parseTotalUnits(totalUnits ?? 0);
  const unitsPerFloor =
    total > 0
      ? resolvePerFloorCounts(config.unitsPerFloor, floors, total)
      : parsePerFloorCounts(config.unitsPerFloor).slice(0, floors);

  const generated = generateUnitsFromConfig({
    numberingScheme: config.numberingScheme,
    unitPrefix: resolveUnitPrefix(config.unitPrefixOption, config.unitPrefix),
    startNumber: parsePositiveInt(config.startNumber, 1),
    padLength: Math.min(Math.max(parsePositiveInt(config.padLength, 0), 0), 6),
    unitsPerFloor,
  });

  const rooms = parseOptionalNumber(defaults.rooms);
  const bathrooms = parseOptionalNumber(defaults.bathrooms);
  const monthlyRent = parseOptionalNumber(defaults.monthlyRent);
  const sizeSqm = parseOptionalNumber(defaults.sizeSqft);

  return generated.map((row) => ({
    unitNumber: row.unitNumber,
    floorNumber: row.floorNumber,
    ...(rooms !== undefined ? { rooms } : {}),
    ...(bathrooms !== undefined ? { bathrooms } : {}),
    ...(monthlyRent !== undefined ? { monthlyRent } : {}),
    ...(sizeSqm !== undefined ? { sizeSqft: sizeSqm } : {}),
  }));
}

export function buildPerFloorBulkApiPayload(
  previewRows: BulkPreviewRow[],
  defaults: BulkUnitDefaults,
) {
  const defaultsPayload: Record<string, unknown> = {};

  const unitType = defaults.unitType.trim();
  if (unitType) defaultsPayload.unitType = unitType;

  const rooms = parseOptionalNumber(defaults.rooms);
  const bathrooms = parseOptionalNumber(defaults.bathrooms);
  const sizeSqm = parseOptionalNumber(defaults.sizeSqft);
  const monthlyRent = parseOptionalNumber(defaults.monthlyRent);

  if (rooms !== undefined) defaultsPayload.rooms = rooms;
  if (bathrooms !== undefined) defaultsPayload.bathrooms = bathrooms;
  if (sizeSqm !== undefined) defaultsPayload.sizeSqm = sizeSqm;
  if (monthlyRent !== undefined) defaultsPayload.monthlyRent = monthlyRent;

  return {
    defaults: defaultsPayload,
    units: previewRows.map((row) => ({
      unitNumber: row.unitNumber,
      floorNumber: row.floorNumber,
    })),
    skipExisting: true,
  };
}

export function validatePerFloorBulkForm(
  buildingId: string,
  previewRows: BulkPreviewRow[],
  buildingFloors: number | null | undefined,
  options?: {
    totalUnits?: number | null;
    unitsPerFloor?: string[];
  },
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!buildingId.trim()) errors.buildingId = "Select a building";

  const totalUnits = parseTotalUnits(options?.totalUnits ?? 0);
  if (
    totalUnits > 0 &&
    buildingFloors != null &&
    buildingFloors >= 1 &&
    options?.unitsPerFloor
  ) {
    const editableSum = sumEditableFloorUnits(
      parsePerFloorCounts(options.unitsPerFloor),
      buildingFloors,
    );
    if (editableSum > totalUnits) {
      errors.unitsPerFloor = "Floor unit counts cannot exceed total units";
    }

    const resolvedTotal = totalUnitsFromPerFloor(
      resolvePerFloorCounts(options.unitsPerFloor, buildingFloors, totalUnits),
    );
    if (resolvedTotal < 1) {
      errors.unitsPerFloor = "Enter at least one unit count across floors";
    }
  } else if (previewRows.length === 0) {
    errors.unitsPerFloor = "Enter at least one unit count across floors";
  }

  if (previewRows.length > 100) {
    errors.unitsPerFloor = "Maximum 100 units per batch";
  }

  const seen = new Set<string>();
  for (const row of previewRows) {
    if (seen.has(row.unitNumber)) {
      errors.unitsPerFloor = `Duplicate in preview: ${row.unitNumber}`;
      break;
    }
    seen.add(row.unitNumber);
    if (
      buildingFloors != null &&
      buildingFloors >= 1 &&
      row.floorNumber > buildingFloors
    ) {
      errors.unitsPerFloor = `Floor ${row.floorNumber} exceeds building floor count`;
      break;
    }
  }

  return errors;
}

export function validateBulkForm(
  buildingId: string,
  unitNumbers: string[],
  defaults: BulkUnitDefaults,
  buildingFloors: number | null | undefined,
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!buildingId.trim()) errors.buildingId = "Select a building";
  if (unitNumbers.length === 0) errors.unitNumbers = "Add at least one unit number";
  if (unitNumbers.length > 100) errors.unitNumbers = "Maximum 100 units per batch";

  const floor = parsePositiveInt(defaults.floorNumber, 0);
  if (!defaults.floorNumber.trim() || floor < 1) {
    errors.floorNumber = "Floor is required";
  } else if (buildingFloors != null && buildingFloors >= 1 && floor > buildingFloors) {
    errors.floorNumber = `Floor must be between 1 and ${buildingFloors}`;
  }

  const seen = new Set<string>();
  for (const num of unitNumbers) {
    if (seen.has(num)) {
      errors.unitNumbers = `Duplicate in preview: ${num}`;
      break;
    }
    seen.add(num);
  }

  return errors;
}
