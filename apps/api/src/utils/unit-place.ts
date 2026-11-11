/**
 * Where a Unit is, for a screen, a report, a run or a document (round 10 H1).
 *
 * A Unit belongs to a Property and only optionally to a Building (ADR-028; a Plot has none,
 * ADR-006). Its place is named by its Building, otherwise by its Property, otherwise "—".
 * Units with no Building sort after every Building. Nothing here asserts that a Building exists,
 * so a leased Plot no longer breaks a report, the rent run or a receipt with a null read.
 *
 * Unit carries `propertyId` with no Prisma relation (ADR-006: hidden from responses), so the
 * Property's name is read here, in core, by `unitPlaceNamer`. That lookup runs only when some
 * Unit in hand lacks a Building: a Company whose Units all have Buildings makes no extra query,
 * and the golden master is unchanged.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { compareUnitNumbers } from "@/utils/unit-order";

export const NO_PLACE = "—";

export type UnitPlaceInput = {
  buildingId?: string | null;
  building?: { id?: string; name?: string } | null;
  propertyId?: string | null;
  property?: { name: string } | null;
};

type Db = PrismaClient | Prisma.TransactionClient;

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** The Building's name, otherwise the Property's name when it is loaded, otherwise "—". */
export function unitPlaceName(u: UnitPlaceInput | null | undefined): string {
  return u?.building?.name ?? u?.property?.name ?? NO_PLACE;
}

/** The Building's id, or null for a Unit with no Building. */
export function unitBuildingId(u: UnitPlaceInput | null | undefined): string | null {
  return u?.building?.id ?? u?.buildingId ?? null;
}

/** A grouping key: the Building's id, otherwise the Property's, otherwise "none". */
export function unitPlaceKey(u: UnitPlaceInput | null | undefined): string {
  const b = unitBuildingId(u);
  if (b) return b;
  if (u?.propertyId) return `property:${u.propertyId}`;
  return "none";
}

/** Buildings by name first; then Units with no Building, by Property name; then Units with neither. */
export function compareUnitPlaces(a: UnitPlaceInput | null | undefined, b: UnitPlaceInput | null | undefined): number {
  const ab = a?.building?.name ?? null;
  const bb = b?.building?.name ?? null;
  if (ab != null && bb != null) return collator.compare(ab, bb);
  if (ab != null) return -1;
  if (bb != null) return 1;
  const ap = a?.property?.name ?? null;
  const bp = b?.property?.name ?? null;
  if (ap != null && bp != null) return collator.compare(ap, bp);
  if (ap != null) return -1;
  if (bp != null) return 1;
  return 0;
}

/** Stable sort of rows by place (see compareUnitPlaces), then by unit number read naturally. */
export function sortByUnitPlace<T>(
  rows: readonly T[],
  placeOf: (row: T) => UnitPlaceInput | null | undefined,
  unitOf: (row: T) => string | null | undefined,
): T[] {
  return [...rows].sort((a, b) => compareUnitPlaces(placeOf(a), placeOf(b)) || compareUnitNumbers(unitOf(a), unitOf(b)));
}

/**
 * Names places for a set of Units in hand. Reads the Properties of the Units that have no
 * Building (one query, and none when every Unit has a Building), and returns a namer that
 * works for any Unit shaped like those, including one nested in a lease or an invoice.
 */
export async function unitPlaceNamer(
  db: Db,
  units: ReadonlyArray<UnitPlaceInput | null | undefined>,
): Promise<(u: UnitPlaceInput | null | undefined) => string> {
  const propertyIds = [
    ...new Set(
      units
        .filter((u): u is UnitPlaceInput => !!u && !unitBuildingId(u) && !u.property?.name && !!u.propertyId)
        .map((u) => u.propertyId as string),
    ),
  ];
  const names = new Map<string, string>();
  if (propertyIds.length) {
    const rows = await db.property.findMany({ where: { id: { in: propertyIds } }, select: { id: true, name: true } });
    for (const p of rows) names.set(p.id, p.name);
  }
  return (u) => u?.building?.name ?? u?.property?.name ?? (u?.propertyId ? names.get(u.propertyId) : undefined) ?? NO_PLACE;
}

/** The place of one Unit, read the same way (for a receipt, a reminder or a notice). */
export async function unitPlaceOf(db: Db, u: UnitPlaceInput | null | undefined): Promise<string> {
  return (await unitPlaceNamer(db, [u]))(u);
}
