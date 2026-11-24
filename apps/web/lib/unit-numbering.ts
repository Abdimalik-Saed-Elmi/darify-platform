export type UnitNumberingScheme = "sequential" | "floor_based" | "floor_letter";

export const UNIT_PREFIX_OPTIONS = [
  { value: "UNIT", label: "UNIT" },
  { value: "Suite", label: "Suite" },
  { value: "Apartment", label: "Apartment" },
  { value: "None", label: "None" },
  { value: "custom", label: "Custom…" },
] as const;

export type UnitPrefixOption = (typeof UNIT_PREFIX_OPTIONS)[number]["value"];

export const NUMBERING_SCHEME_OPTIONS: {
  value: UnitNumberingScheme;
  label: string;
  description: string;
}[] = [
  {
    value: "sequential",
    label: "Sequential",
    description: "1, 2, 3… continuing across all floors",
  },
  {
    value: "floor_based",
    label: "Floor-based",
    description: "Floor 1 → 101–110, Floor 2 → 201–210 (floor × 100 + sequence)",
  },
  {
    value: "floor_letter",
    label: "Letter suffix",
    description: "1A, 1B, 1C on floor 1; 2A, 2B on floor 2…",
  },
];

export interface UnitGenerationConfig {
  numberingScheme: UnitNumberingScheme;
  unitPrefix: string;
  startNumber: number;
  padLength: number;
  unitsPerFloor: number[];
}

export interface GeneratedUnitRow {
  unitNumber: string;
  floorNumber: number;
}

const FLOOR_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function resolveUnitPrefix(
  option: UnitPrefixOption,
  customPrefix: string,
): string {
  if (option === "None") return "";
  if (option === "custom") return customPrefix.trim();
  return option;
}

export function formatUnitNumber(prefix: string, numPart: string): string {
  const p = prefix.trim();
  if (!p) return numPart;
  return `${p} ${numPart}`.trim();
}

export function parsePerFloorCounts(values: string[]): number[] {
  return values.map((v) => {
    const n = parseInt(v.trim(), 10);
    return Number.isNaN(n) || n < 0 ? 0 : n;
  });
}

export function totalUnitsFromPerFloor(unitsPerFloor: number[]): number {
  return unitsPerFloor.reduce((sum, n) => sum + Math.max(0, n), 0);
}

export function resizePerFloorCounts(
  current: string[],
  floorCount: number,
): string[] {
  if (floorCount < 1) return [];
  const next = current.slice(0, floorCount);
  while (next.length < floorCount) next.push("");
  return next;
}

export function parseTotalUnits(value: string | number | null | undefined): number {
  if (typeof value === "number") {
    return Number.isNaN(value) || value < 0 ? 0 : value;
  }
  const n = parseInt(String(value ?? "").trim(), 10);
  return Number.isNaN(n) || n < 0 ? 0 : n;
}

/** Sum of user-editable floors (all except the last). */
export function sumEditableFloorUnits(
  unitsPerFloor: number[],
  floors: number,
): number {
  if (floors <= 1) return 0;
  let sum = 0;
  for (let i = 0; i < floors - 1; i++) {
    sum += Math.max(0, unitsPerFloor[i] ?? 0);
  }
  return sum;
}

/** Last floor count = totalUnits minus editable floors (min 0). */
export function lastFloorUnitCount(
  unitsPerFloor: number[],
  floors: number,
  totalUnits: number,
): number {
  if (floors < 1) return 0;
  if (floors === 1) return Math.max(0, totalUnits);
  return Math.max(0, totalUnits - sumEditableFloorUnits(unitsPerFloor, floors));
}

/** Resolved per-floor counts with the last floor receiving the remainder. */
export function resolvePerFloorCounts(
  values: string[],
  floors: number,
  totalUnits: number,
): number[] {
  const sized = resizePerFloorCounts(values, floors);
  const parsed = parsePerFloorCounts(sized);
  if (totalUnits <= 0 || floors < 1) return parsed.slice(0, floors);

  const result = parsed.slice(0, floors);
  while (result.length < floors) result.push(0);

  if (floors === 1) {
    result[0] = totalUnits;
  } else {
    result[floors - 1] = lastFloorUnitCount(result, floors, totalUnits);
  }

  return result;
}

/** Max units allowed on an editable floor without exceeding totalUnits. */
export function maxUnitsForEditableFloor(
  values: string[],
  floorIdx: number,
  floors: number,
  totalUnits: number,
): number {
  if (totalUnits <= 0 || floors < 2 || floorIdx < 0 || floorIdx >= floors - 1) {
    return Number.POSITIVE_INFINITY;
  }

  const parsed = parsePerFloorCounts(resizePerFloorCounts(values, floors));
  let otherSum = 0;
  for (let i = 0; i < floors - 1; i++) {
    if (i !== floorIdx) otherSum += Math.max(0, parsed[i] ?? 0);
  }
  return Math.max(0, totalUnits - otherSum);
}

/** Update an editable floor and auto-fill the last floor with the remainder. */
export function setEditableFloorCount(
  values: string[],
  floors: number,
  totalUnits: number,
  floorIdx: number,
  count: string,
): string[] {
  const next = resizePerFloorCounts(values, floors);
  if (totalUnits <= 0 || floorIdx < 0 || floorIdx >= floors) {
    next[floorIdx] = count;
    return next;
  }

  if (floors === 1) {
    next[0] = String(totalUnits);
    return next;
  }

  if (floorIdx >= floors - 1) {
    return next;
  }

  const trimmed = count.trim();
  if (trimmed === "") {
    next[floorIdx] = "";
  } else {
    const n = parseInt(trimmed, 10);
    if (Number.isNaN(n)) {
      next[floorIdx] = count;
    } else {
      const max = maxUnitsForEditableFloor(next, floorIdx, floors, totalUnits);
      next[floorIdx] = String(Math.min(Math.max(0, n), max));
    }
  }

  const resolved = resolvePerFloorCounts(next, floors, totalUnits);
  next[floors - 1] = String(resolved[floors - 1] ?? 0);
  return next;
}

/** Clamp editable floors when totalUnits or floor count changes; last floor gets remainder. */
export function syncUnitsPerFloorToTotal(
  values: string[],
  floors: number,
  totalUnits: number,
): string[] {
  if (floors < 1) return [];
  if (totalUnits <= 0) return resizePerFloorCounts(values, floors);

  const next = resizePerFloorCounts(values, floors);
  let parsed = parsePerFloorCounts(next).slice(0, floors);
  while (parsed.length < floors) parsed.push(0);

  if (floors === 1) {
    return [String(totalUnits)];
  }

  let editableSum = sumEditableFloorUnits(parsed, floors);
  if (editableSum > totalUnits) {
    for (let i = floors - 2; i >= 0 && editableSum > totalUnits; i--) {
      const excess = editableSum - totalUnits;
      const current = parsed[i] ?? 0;
      const reduction = Math.min(current, excess);
      parsed[i] = current - reduction;
      editableSum -= reduction;
    }
  }

  const result: string[] = [];
  for (let i = 0; i < floors - 1; i++) {
    const n = parsed[i] ?? 0;
    result.push(n > 0 ? String(n) : "");
  }

  const lastCount = Math.max(0, totalUnits - sumEditableFloorUnits(parsed, floors));
  result.push(String(lastCount));
  return result;
}

export function generateUnitsFromConfig(
  config: UnitGenerationConfig,
): GeneratedUnitRow[] {
  const { numberingScheme, unitPrefix, startNumber, padLength, unitsPerFloor } =
    config;
  const rows: GeneratedUnitRow[] = [];
  let globalSeq = 0;

  for (let floorIdx = 0; floorIdx < unitsPerFloor.length; floorIdx++) {
    const floor = floorIdx + 1;
    const count = Math.max(0, unitsPerFloor[floorIdx] ?? 0);

    for (let seq = 0; seq < count; seq++) {
      let numPart: string;

      if (numberingScheme === "floor_based") {
        const num = floor * 100 + (seq + 1);
        numPart =
          padLength > 0
            ? String(num).padStart(padLength, "0")
            : String(num);
      } else if (numberingScheme === "floor_letter") {
        const letter = FLOOR_LETTERS[seq];
        if (!letter) break;
        numPart = `${floor}${letter}`;
      } else {
        const num = startNumber + globalSeq;
        globalSeq++;
        numPart =
          padLength > 0
            ? String(num).padStart(padLength, "0")
            : String(num);
      }

      rows.push({
        unitNumber: formatUnitNumber(unitPrefix, numPart),
        floorNumber: floor,
      });
    }
  }

  return rows;
}
