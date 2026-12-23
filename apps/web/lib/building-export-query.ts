/**
 * THE BUILDINGS EXPORT'S QUERY, built from what the screen is actually filtered to (item Z, ticket
 * 02: "From the Buildings list, WITH FILTERS APPLIED, the user downloads a workbook holding exactly
 * the rows and columns the screen is showing").
 *
 * THE SERVER DECIDES WHAT IT UNDERSTANDS, and this maps onto that rather than inventing it.
 * `parseBuildingExportQuery` in the API's `src/business/core/excel/building.rows.ts` validates the
 * query with `buildingListQuerySchema` and keeps exactly three keys: `search`, `buildingKind` and
 * `isActive`. Anything else it is sent, it drops.
 *
 * SO AN UNKNOWN FILTER IS DROPPED HERE TOO, DELIBERATELY. If somebody adds a column filter to that
 * list tomorrow and it is not in the three the server honours, the export would quietly stop matching
 * the screen - a workbook that claims to be "what you are looking at" and is not. Dropping it here
 * makes the mismatch a VISIBLE one (the export is wider than the screen) rather than a silent
 * mistranslation, and the test beside this file pins the three names so adding a fourth reddens
 * rather than drifts.
 *
 * It is a pure function in `lib/` on purpose: `vitest.config.ts` includes `lib/**` and
 * `components/**` only, so a mapping written inside the screen component would be covered by nothing.
 */

/** The shape TanStack Table hands back; `value` is whatever the filter put there. */
export type ColumnFilter = { id: string; value: unknown };

/** The only keys the API's export honours. Pinned by the test beside this file. */
export const BUILDING_EXPORT_KEYS = ["search", "buildingKind", "isActive"] as const;

/**
 * The table's filter id for free-text search. The list passes `searchColumn="name"`, so the search
 * box lands on a column filter called `name` - and the server calls the same thing `search`.
 */
const SEARCH_COLUMN = "name";

/** Shared with lib/unit-export-query.ts: one reader of a filter value, so the two cannot differ. */
export function firstString(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (Array.isArray(value)) {
    const first = value.find((v) => typeof v === "string" && v.trim());
    return typeof first === "string" ? first.trim() : null;
  }
  return null;
}

/**
 * Turn the list's column filters into the export's query string (no leading `?`).
 *
 * A filter set to several values cannot be expressed: the server takes one `isActive`, so "Active and
 * Inactive" is the same as no filter at all - which is true, and is why that case returns nothing for
 * the key rather than guessing one of them.
 */
export function buildingExportQuery(filters: readonly ColumnFilter[]): string {
  const params = new URLSearchParams();

  for (const f of filters) {
    if (f.id === SEARCH_COLUMN) {
      const search = firstString(f.value);
      if (search) params.set("search", search);
      continue;
    }
    if (f.id === "buildingKind") {
      const kind = firstString(f.value);
      // One value only: several kinds cannot be asked for, so several means "no filter".
      if (kind && !(Array.isArray(f.value) && f.value.length > 1)) params.set("buildingKind", kind);
      continue;
    }
    if (f.id === "isActive") {
      const values = Array.isArray(f.value) ? f.value : [f.value];
      const picked = values.filter((v) => v === "true" || v === "false" || typeof v === "boolean");
      // Both chosen is the same set as neither, so it is not sent.
      if (picked.length === 1) params.set("isActive", String(picked[0]));
      continue;
    }
    // Anything else: not a key the server honours. See the header - dropped on purpose.
  }

  return params.toString();
}
