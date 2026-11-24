/**
 * The order Units are listed everywhere: by Building, then by unit number read
 * naturally (G01, G02, 99, 101, 102, 201, 1001). Numbers starting with letters
 * (ground-floor shops such as G01) come before purely numeric ones.
 * Kept in step with server/src/utils/unit-order.ts.
 */
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function startsWithDigit(s: string): boolean {
  return /^\d/.test(s);
}

export function compareUnitNumbers(
  a: string | null | undefined,
  b: string | null | undefined,
): number {
  const x = (a ?? "").trim();
  const y = (b ?? "").trim();
  const dx = startsWithDigit(x);
  const dy = startsWithDigit(y);
  if (dx !== dy) return dx ? 1 : -1;
  return collator.compare(x, y);
}

/** Stable sort of rows by building name, then unit number. */
export function sortByUnit<T>(
  rows: readonly T[],
  buildingOf: (row: T) => string | null | undefined,
  unitOf: (row: T) => string | null | undefined,
): T[] {
  return [...rows].sort(
    (a, b) =>
      collator.compare(buildingOf(a) ?? "", buildingOf(b) ?? "") ||
      compareUnitNumbers(unitOf(a), unitOf(b)),
  );
}
