import { firstString, type ColumnFilter } from "./building-export-query";

/**
 * THE UNITS EXPORT'S QUERY (item Z, ticket 04: "A unit list imports and exports the way buildings
 * do, except that a unit belongs to a building and may have a unit type").
 *
 * A SEPARATE FILE FROM THE BUILDINGS ONE, because the two servers' contracts are different and the
 * two screens filter on different things - and a single mapper taking a key set as an argument would
 * let one screen's filter be translated with the other's keys, which is the one mistake neither can
 * make while they are apart. `firstString` is imported rather than copied, so the two cannot disagree
 * about what a filter VALUE is.
 *
 * THE SERVER'S CONTRACT, from `parseUnitExportQuery` in the API's `src/business/core/excel/unit.rows.ts`,
 * which validates with `companyUnitListQuerySchema` and keeps: `search`, `buildingId`, `floorNumber`,
 * `unitType`, `unitTypeId`. Anything else is dropped there.
 *
 * WHAT THIS SCREEN ACTUALLY OFFERS is narrower than that, and the mapping says so rather than
 * pretending: the units list passes `searchColumn="search"` and `filterColumn="building"`, and its
 * building options carry **building ids** as their values (`{ label: name, value: id }`), which is
 * exactly what the server wants for `buildingId`. There is no floor or unit-type filter on that
 * screen today; when one arrives it is added here, and the test beside this file reddens until it is.
 */

/** The only keys the API's units export honours. Pinned by the test beside this file. */
export const UNIT_EXPORT_KEYS = [
  "search",
  "buildingId",
  "floorNumber",
  "unitType",
  "unitTypeId",
] as const;

/** Turn the units list's column filters into the export's query string (no leading `?`). */
export function unitExportQuery(filters: readonly ColumnFilter[]): string {
  const params = new URLSearchParams();

  for (const f of filters) {
    if (f.id === "search") {
      const search = firstString(f.value);
      if (search) params.set("search", search);
      continue;
    }
    if (f.id === "building") {
      // The option values are building ids, so this is the server's `buildingId` with no lookup.
      const values = Array.isArray(f.value) ? f.value : [f.value];
      const ids = values.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
      // The server takes ONE buildingId. Several chosen cannot be expressed, so it is not sent - the
      // export is then wider than the screen, which is visible, rather than one building of several,
      // which is not.
      if (ids.length === 1) params.set("buildingId", ids[0].trim());
      continue;
    }
    if (f.id === "floorNumber") {
      const floor = firstString(f.value);
      if (floor) params.set("floorNumber", floor);
      continue;
    }
    if (f.id === "unitType" || f.id === "unitTypeId") {
      const v = firstString(f.value);
      if (v) params.set(f.id, v);
      continue;
    }
    // Anything else: not a key the server honours. Dropped on purpose - see the header.
  }

  return params.toString();
}
