export interface UnitTableRow {
  id: string;
  unitNumber: string;
  floorNumber: string;
  unitTypeId: string;
  unitType: string;
  rooms: string;
  bathrooms: string;
  laundryRooms: string;
  kitchens: string;
  monthlyRent: string;
  sizeSqft: string;
}

export type UnitTableField = keyof Omit<UnitTableRow, "id">;

export type UnitTableRowErrors = Partial<Record<UnitTableField, string>>;

let rowIdCounter = 0;

export function createEmptyUnitTableRow(): UnitTableRow {
  rowIdCounter += 1;
  return {
    id: `unit-row-${rowIdCounter}-${Date.now()}`,
    unitNumber: "",
    floorNumber: "",
    unitTypeId: "",
    unitType: "",
    rooms: "",
    bathrooms: "",
    laundryRooms: "",
    kitchens: "",
    monthlyRent: "",
    sizeSqft: "",
  };
}

function parsePositiveInt(value: string): number | null {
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

function parseOptionalNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = parseFloat(trimmed);
  if (Number.isNaN(n) || n < 0) return null;
  return n;
}

export function validateUnitTableRow(
  row: UnitTableRow,
  buildingFloors: number | null | undefined,
): UnitTableRowErrors {
  const errors: UnitTableRowErrors = {};

  if (!row.unitNumber.trim()) {
    errors.unitNumber = "Required";
  }

  const floor = parsePositiveInt(row.floorNumber);
  if (!row.floorNumber.trim()) {
    errors.floorNumber = "Required";
  } else if (floor == null) {
    errors.floorNumber = "Invalid";
  } else if (
    buildingFloors != null &&
    buildingFloors >= 1 &&
    floor > buildingFloors
  ) {
    errors.floorNumber = `Max ${buildingFloors}`;
  }

  if (row.rooms.trim() && parseNonNegativeInt(row.rooms) == null) {
    errors.rooms = "Invalid";
  }
  if (row.bathrooms.trim() && parseNonNegativeInt(row.bathrooms) == null) {
    errors.bathrooms = "Invalid";
  }
  if (row.monthlyRent.trim() && parseOptionalNumber(row.monthlyRent) == null) {
    errors.monthlyRent = "Invalid";
  }
  if (row.sizeSqft.trim() && parseOptionalNumber(row.sizeSqft) == null) {
    errors.sizeSqft = "Invalid";
  }

  return errors;
}

export function validateUnitTableForm(
  buildingId: string,
  rows: UnitTableRow[],
  buildingFloors: number | null | undefined,
): {
  buildingError?: string;
  rowErrors: Record<string, UnitTableRowErrors>;
  duplicateUnitNumbers?: string;
} {
  const result: {
    buildingError?: string;
    rowErrors: Record<string, UnitTableRowErrors>;
    duplicateUnitNumbers?: string;
  } = { rowErrors: {} };

  if (!buildingId.trim()) {
    result.buildingError = "Select a building";
  }

  if (rows.length === 0) {
    result.buildingError = result.buildingError ?? "Add at least one unit";
    return result;
  }

  if (rows.length > 100) {
    result.buildingError = "Maximum 100 units per submission";
    return result;
  }

  const seen = new Map<string, string>();

  for (const row of rows) {
    const errors = validateUnitTableRow(row, buildingFloors);
    if (Object.keys(errors).length > 0) {
      result.rowErrors[row.id] = errors;
    }

    const num = row.unitNumber.trim();
    if (num) {
      const firstId = seen.get(num);
      if (firstId && firstId !== row.id) {
        result.duplicateUnitNumbers = num;
        result.rowErrors[row.id] = {
          ...result.rowErrors[row.id],
          unitNumber: "Duplicate",
        };
        result.rowErrors[firstId] = {
          ...result.rowErrors[firstId],
          unitNumber: "Duplicate",
        };
      } else {
        seen.set(num, row.id);
      }
    }
  }

  return result;
}

export function buildTableBulkApiPayload(rows: UnitTableRow[]) {
  return {
    units: rows.map((row) => {
      const unit: Record<string, unknown> = {
        unitNumber: row.unitNumber.trim(),
        floorNumber: parsePositiveInt(row.floorNumber)!,
      };

      const unitType = row.unitType.trim();
      if (unitType) unit.unitType = unitType;
      if (row.unitTypeId.trim()) unit.unitTypeId = row.unitTypeId.trim();

      const rooms = parseNonNegativeInt(row.rooms);
      const bathrooms = parseNonNegativeInt(row.bathrooms);
      const laundryRooms = parseNonNegativeInt(row.laundryRooms);
      const kitchens = parseNonNegativeInt(row.kitchens);
      const monthlyRent = parseOptionalNumber(row.monthlyRent);
      const sizeSqm = parseOptionalNumber(row.sizeSqft);

      if (rooms !== null) unit.rooms = rooms;
      if (bathrooms !== null) unit.bathrooms = bathrooms;
      if (laundryRooms !== null) unit.laundryRooms = laundryRooms;
      if (kitchens !== null) unit.kitchens = kitchens;
      if (monthlyRent !== null) unit.monthlyRent = monthlyRent;
      if (sizeSqm !== null) unit.sizeSqm = sizeSqm;

      return unit;
    }),
    skipExisting: true,
  };
}
