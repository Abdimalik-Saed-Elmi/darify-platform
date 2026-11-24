import type { AssociationDetail, OwnerRegisterRow, OwnerRegisterUnit } from "@/app/dashboard/admin/associations/_components/types";

/**
 * THE ASSOCIATION'S OWNER REGISTER, GROUPED BY BUILDING (item §10.5).
 *
 * The owner, 23 November 2026: "the association list grouped by building - one change to a list
 * component. No new route, no new screen - the structure is already in the data." It is: every
 * `AssociationUnit` already carries `buildingId`, and `useBuildingsById` already turns those into
 * names for the detail view. Nothing new is fetched.
 *
 * WHY THE REGISTER NEEDED IT AT ALL. It listed an owner's holdings as "Unit 5, Unit 12" with no
 * building anywhere on the row. In an association that spans two buildings, two units can carry the
 * SAME number - that is the exact case ADR-050 had to add an id tie-break for - so "Unit 5" named no
 * particular unit, on the one screen whose purpose is to say who owns what.
 *
 * AND THE BUILDING IS A COLUMN, NOT ONLY A GROUP HEADER, because the owner already ruled this for
 * this family of screens (18 November 2026, item 4): "grouping is navigation, the column is the
 * fact". A group header is a property of WHERE a row sits, and it is lost the moment the row is read
 * on its own, copied out, or re-sorted by another column - and this table IS sortable. So the
 * building travels on the row and on every unit label; the grouping is only the order.
 *
 * ONE HONEST LIMIT, WRITTEN DOWN RATHER THAN HIDDEN BEHIND A TIDY HEADING: an OWNER can hold units in
 * several buildings, so owner rows cannot be partitioned by building the way the unit roster can.
 * Grouping here means ORDER - an owner sorts under the building he holds in, and an owner spanning
 * two appears once, under the first of them, with every building named on his row. Splitting him into
 * one row per building would double his quota down the column and read as if he owned twice.
 *
 * It is display only. It computes no money and decides nothing: ADR-050's largest-remainder tie-break
 * (`LARGEST_REMAINDER_TIES_BY_UNIT_NUMBER_ASCENDING`) is the API's, is unchanged, and is not this
 * order. The two are allowed to differ and ADR-050 says so.
 */

/** The label a unit carries when its building is unknown or it has none. Matches the detail view. */
export const NO_BUILDING = "No building";

/** Where units with no building sort: after every building, as "Plots" does on the unit roster. */
const LAST = "￿";

export type BuildingNamer = (buildingId: string) => string;

/** Every building id the register needs a name for, in no particular order, de-duplicated. */
export function registerBuildingIds(association: AssociationDetail): string[] {
  return Array.from(
    new Set(association.units.map((u) => u.buildingId).filter((b): b is string => !!b)),
  );
}

/**
 * True when at least one unit sits in a building. When false the register is exactly the flat,
 * name-ordered list it has always been - the same "only when it has something to say" condition the
 * unit roster uses, so an association of plots gains no empty scaffolding.
 */
export function isGroupedByBuilding(association: AssociationDetail): boolean {
  return association.units.some((u) => !!u.buildingId);
}

/** The buildings an owner holds in, named and sorted; `NO_BUILDING` last when some unit has none. */
export function ownerBuildings(row: OwnerRegisterRow, nameOf: BuildingNamer): string[] {
  const named = new Set<string>();
  let anyWithout = false;
  for (const u of row.units) {
    if (u.buildingId) named.add(nameOf(u.buildingId));
    else anyWithout = true;
  }
  const out = [...named].sort((a, b) => a.localeCompare(b));
  if (anyWithout) out.push(NO_BUILDING);
  return out;
}

/** The key an owner sorts under: his first building by name, or last when he holds no building. */
export function ownerBuildingSortKey(row: OwnerRegisterRow, nameOf: BuildingNamer): string {
  const buildings = ownerBuildings(row, nameOf);
  const first = buildings.find((b) => b !== NO_BUILDING);
  return first ?? LAST;
}

/**
 * The register's rows: one per owner, his units collected, ordered by building and then by name.
 *
 * `nameOf` is passed in rather than read here because the names arrive from a React query the
 * component owns, and because it makes every branch below testable without a network or a hook.
 */
export function buildOwnerRows(
  association: AssociationDetail,
  nameOf: BuildingNamer = () => "Building",
): OwnerRegisterRow[] {
  const byOwner = new Map<string, OwnerRegisterRow>();
  for (const u of association.units) {
    for (const o of u.owners) {
      // An owner with no Person is keyed by the ownership, so two such owners never merge.
      const key = o.personId ?? o.ownershipId;
      const row =
        byOwner.get(key) ?? { id: key, name: o.name ?? "Unnamed owner", since: o.since, units: [] };
      if (new Date(o.since).getTime() < new Date(row.since).getTime()) row.since = o.since;
      const unit: OwnerRegisterUnit = {
        unitId: u.unitId,
        unitNumber: u.unitNumber,
        buildingId: u.buildingId,
        quotaBasisPoints: u.quotaBasisPoints,
        ownerShare: o.ownerShare,
      };
      row.units.push(unit);
      byOwner.set(key, row);
    }
  }

  const grouped = isGroupedByBuilding(association);
  const rows = [...byOwner.values()];
  for (const row of rows) {
    // A unit with no number sorts last within its building rather than crashing the comparator.
    row.units.sort(
      (a, b) =>
        (a.buildingId ? nameOf(a.buildingId) : LAST).localeCompare(
          b.buildingId ? nameOf(b.buildingId) : LAST,
        ) || (a.unitNumber ?? LAST).localeCompare(b.unitNumber ?? LAST),
    );
  }
  return rows.sort(
    (a, b) =>
      (grouped
        ? ownerBuildingSortKey(a, nameOf).localeCompare(ownerBuildingSortKey(b, nameOf))
        : 0) || a.name.localeCompare(b.name),
  );
}
