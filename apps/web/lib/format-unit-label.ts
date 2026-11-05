/**
 * Building + unit display. Uses unitNumber as stored (e.g. "UNIT 101" or "101")
 * without prepending an extra "Unit" word.
 */
export function formatUnitContext(
  buildingName: string,
  unitNumber: string,
): string {
  return `${buildingName} — ${unitNumber}`;
}

/** True when unitNumber already starts with "Unit" / "UNIT" as a word. */
export function unitNumberHasUnitPrefix(
  unitNumber: string | null | undefined,
): boolean {
  return /^unit\b/i.test((unitNumber ?? "").trim());
}

/**
 * Display label for a unit number.
 * - "UNIT 1004" / "Unit 1004" → as stored (no double prefix)
 * - "1004" → "Unit 1004"
 */
export function formatUnitDisplay(
  unitNumber: string | null | undefined,
): string {
  const trimmed = (unitNumber ?? "").trim();
  if (!trimmed) return "";
  if (unitNumberHasUnitPrefix(trimmed)) return trimmed;
  return `Unit ${trimmed}`;
}

/**
 * Reference / filename token without doubling UNIT.
 * - "UNIT 1004" → "UNIT-1004"
 * - "1004" → "UNIT-1004"
 */
export function formatUnitReference(
  unitNumber: string | null | undefined,
): string {
  const trimmed = (unitNumber ?? "").trim();
  if (!trimmed) return "UNIT";
  const core = trimmed.replace(/^unit[\s-]*/i, "").trim() || trimmed;
  return `UNIT-${core.replace(/\s+/g, "-")}`;
}

/** Unit number with floor, e.g. "UNIT 101 · Floor 3". */
export function formatUnitWithFloor(
  unitNumber: string,
  floorNumber: string | number,
): string {
  return `${unitNumber} · Floor ${floorNumber}`;
}
