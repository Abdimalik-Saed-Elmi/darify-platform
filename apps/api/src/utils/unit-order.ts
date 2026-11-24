/**
 * The order Units are listed everywhere: by Building, then by unit number read
 * naturally (G01, G02, 99, 101, 102, 201, 1001). Numbers that start with letters
 * (ground-floor shops such as G01) come before purely numeric ones.
 * Kept in step with frontend/lib/unit-order.ts.
 */
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function startsWithDigit(s: string): boolean {
  return /^\d/.test(s);
}

export function compareUnitNumbers(a: string | null | undefined, b: string | null | undefined): number {
  const x = (a ?? "").trim();
  const y = (b ?? "").trim();
  const dx = startsWithDigit(x);
  const dy = startsWithDigit(y);
  if (dx !== dy) return dx ? 1 : -1;
  return collator.compare(x, y);
}

/** Building names in order; a Unit with no Building (null or undefined) comes after every Building. */
function compareBuildingNames(a: string | null | undefined, b: string | null | undefined): number {
  if (a != null && b != null) return collator.compare(a, b);
  if (a != null) return -1;
  if (b != null) return 1;
  return 0;
}

/** Stable sort of rows by building name (Units with no Building last), then unit number. */
export function sortByUnit<T>(
  rows: T[],
  buildingOf: (row: T) => string | null | undefined,
  unitOf: (row: T) => string | null | undefined,
): T[] {
  return [...rows].sort(
    (a, b) =>
      compareBuildingNames(buildingOf(a), buildingOf(b)) ||
      compareUnitNumbers(unitOf(a), unitOf(b)),
  );
}
