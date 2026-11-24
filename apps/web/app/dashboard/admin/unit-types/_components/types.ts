export interface UnitTypeRow {
  id: string;
  name: string;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  unitSizeSm?: number | null;
  /** Monthly Owner Service Charge for Units of this type (not the Service Fee). */
  serviceChargeRate?: number | null;
  isActive: boolean;
  isDeleted?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface UnitTypeFormValues {
  name: string;
  rooms: string;
  bathrooms: string;
  laundryRooms: string;
  kitchens: string;
  unitSizeSm: string;
  serviceChargeRate: string;
  isActive: boolean;
}

export const EMPTY_UNIT_TYPE_FORM: UnitTypeFormValues = {
  name: "",
  rooms: "",
  bathrooms: "",
  laundryRooms: "",
  kitchens: "",
  unitSizeSm: "",
  serviceChargeRate: "",
  isActive: true,
};

export function unitTypeToForm(row: UnitTypeRow): UnitTypeFormValues {
  return {
    name: row.name,
    rooms: row.rooms != null ? String(row.rooms) : "",
    bathrooms: row.bathrooms != null ? String(row.bathrooms) : "",
    laundryRooms: row.laundryRooms != null ? String(row.laundryRooms) : "",
    kitchens: row.kitchens != null ? String(row.kitchens) : "",
    unitSizeSm: row.unitSizeSm != null ? String(row.unitSizeSm) : "",
    serviceChargeRate:
      row.serviceChargeRate != null ? String(row.serviceChargeRate) : "",
    isActive: row.isActive,
  };
}

function parseOptionalInt(value: string): number | null | undefined {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = parseInt(trimmed, 10);
  return Number.isNaN(n) ? undefined : n;
}

function parseOptionalFloat(value: string): number | null | undefined {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = parseFloat(trimmed);
  return Number.isNaN(n) ? undefined : n;
}

export function unitTypeFormToPayload(
  form: UnitTypeFormValues,
  options?: { includeActive?: boolean },
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: form.name.trim(),
  };

  const rooms = parseOptionalInt(form.rooms);
  const bathrooms = parseOptionalInt(form.bathrooms);
  const laundryRooms = parseOptionalInt(form.laundryRooms);
  const kitchens = parseOptionalInt(form.kitchens);
  const unitSizeSm = parseOptionalFloat(form.unitSizeSm);
  const serviceChargeRate = parseOptionalFloat(form.serviceChargeRate);

  if (rooms !== undefined) payload.rooms = rooms;
  if (bathrooms !== undefined) payload.bathrooms = bathrooms;
  if (laundryRooms !== undefined) payload.laundryRooms = laundryRooms;
  if (kitchens !== undefined) payload.kitchens = kitchens;
  if (unitSizeSm !== undefined) payload.unitSizeSm = unitSizeSm;
  if (serviceChargeRate !== undefined) {
    payload.serviceChargeRate = serviceChargeRate;
  }
  if (options?.includeActive) payload.isActive = form.isActive;

  return payload;
}

export function formatUnitTypeLayout(row: {
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
}): string {
  const parts = [
    row.rooms != null ? `${row.rooms} room` : null,
    row.bathrooms != null ? `${row.bathrooms} bath` : null,
    row.laundryRooms != null ? `${row.laundryRooms} laundry` : null,
    row.kitchens != null ? `${row.kitchens} kitchen` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}

/** Catalog size is already m²; kept for any remaining sq ft display helpers. */
export function sqmToSqft(sqm: number): number {
  return Math.round(sqm / 0.092903);
}

export interface UnitTypeGroupRow {
  id: string;
  name: string;
  rooms: string;
  bathrooms: string;
  laundryRooms: string;
  kitchens: string;
  unitSizeSm: string;
}

export type UnitTypeGroupField = keyof Omit<UnitTypeGroupRow, "id">;

export type UnitTypeGroupRowErrors = Partial<Record<UnitTypeGroupField, string>>;

export interface UnitTypeBulkError {
  index: number;
  name: string;
  error: string;
}

export interface UnitTypeBulkResult {
  created: UnitTypeRow[];
  errors: UnitTypeBulkError[];
}

const MAX_GROUP_ROWS = 50;

let groupRowIdCounter = 0;

export function createEmptyUnitTypeGroupRow(): UnitTypeGroupRow {
  groupRowIdCounter += 1;
  return {
    id: `unit-type-row-${groupRowIdCounter}-${Date.now()}`,
    name: "",
    rooms: "",
    bathrooms: "",
    laundryRooms: "",
    kitchens: "",
    unitSizeSm: "",
  };
}

export function isBlankUnitTypeGroupRow(row: UnitTypeGroupRow): boolean {
  return (
    !row.name.trim() &&
    !row.rooms.trim() &&
    !row.bathrooms.trim() &&
    !row.laundryRooms.trim() &&
    !row.kitchens.trim() &&
    !row.unitSizeSm.trim()
  );
}

function optionalIntError(value: string, label: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/.test(trimmed)) return `${label} must be a whole number`;
  const n = parseInt(trimmed, 10);
  if (Number.isNaN(n) || n < 0) return `${label} must be 0 or greater`;
  return undefined;
}

function optionalSizeError(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const n = parseFloat(trimmed);
  if (Number.isNaN(n)) return "Size must be a number";
  if (n <= 0) return "Size must be greater than 0";
  return undefined;
}

export function validateUnitTypeGroupRow(
  row: UnitTypeGroupRow,
): UnitTypeGroupRowErrors {
  const errors: UnitTypeGroupRowErrors = {};
  if (!row.name.trim()) {
    errors.name = "Name is required";
  } else if (row.name.trim().length > 100) {
    errors.name = "Name must be 100 characters or less";
  }

  const rooms = optionalIntError(row.rooms, "Rooms");
  if (rooms) errors.rooms = rooms;
  const bathrooms = optionalIntError(row.bathrooms, "Bathrooms");
  if (bathrooms) errors.bathrooms = bathrooms;
  const laundryRooms = optionalIntError(row.laundryRooms, "Laundry rooms");
  if (laundryRooms) errors.laundryRooms = laundryRooms;
  const kitchens = optionalIntError(row.kitchens, "Kitchens");
  if (kitchens) errors.kitchens = kitchens;
  const unitSizeSm = optionalSizeError(row.unitSizeSm);
  if (unitSizeSm) errors.unitSizeSm = unitSizeSm;

  return errors;
}

export function validateUnitTypeGroupRows(rows: UnitTypeGroupRow[]): {
  formError?: string;
  rowErrors: Record<string, UnitTypeGroupRowErrors>;
  items: Record<string, unknown>[];
} {
  const filled = rows.filter((row) => !isBlankUnitTypeGroupRow(row));
  if (filled.length === 0) {
    return {
      formError: "Add at least one unit type",
      rowErrors: {},
      items: [],
    };
  }
  if (filled.length > MAX_GROUP_ROWS) {
    return {
      formError: `You can create at most ${MAX_GROUP_ROWS} unit types at once`,
      rowErrors: {},
      items: [],
    };
  }

  const rowErrors: Record<string, UnitTypeGroupRowErrors> = {};
  const nameOwners = new Map<string, string>();

  for (const row of filled) {
    const errors = validateUnitTypeGroupRow(row);
    const key = row.name.trim().toLowerCase();
    if (key) {
      const firstId = nameOwners.get(key);
      if (firstId) {
        errors.name = "Name must be unique in this list";
      } else {
        nameOwners.set(key, row.id);
      }
    }
    if (Object.keys(errors).length > 0) {
      rowErrors[row.id] = errors;
    }
  }

  if (Object.keys(rowErrors).length > 0) {
    return { rowErrors, items: [] };
  }

  return {
    rowErrors: {},
    items: filled.map((row) =>
      unitTypeFormToPayload({
        ...EMPTY_UNIT_TYPE_FORM,
        name: row.name,
        rooms: row.rooms,
        bathrooms: row.bathrooms,
        laundryRooms: row.laundryRooms,
        kitchens: row.kitchens,
        unitSizeSm: row.unitSizeSm,
      }),
    ),
  };
}

export const UNIT_TYPE_GROUP_MAX_ROWS = MAX_GROUP_ROWS;
