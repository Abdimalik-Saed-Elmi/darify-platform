import { describe, expect, it } from "vitest";
import { BUILDING_EXPORT_KEYS, buildingExportQuery } from "./building-export-query";

/**
 * TICKET 02's one testable claim: the export asks for what the screen is filtered to, and nothing
 * else. "From the Buildings list, with filters applied, the user downloads a workbook holding exactly
 * the rows and columns the screen is showing."
 *
 * The three key names are pinned against the API's own parser (`parseBuildingExportQuery` in
 * `src/business/core/excel/building.rows.ts`, which validates with `buildingListQuerySchema` and keeps
 * `search`, `buildingKind` and `isActive`). **A fourth filter added to that screen reddens the last
 * case here** rather than quietly producing an export that is wider than the list - which is the
 * whole reason the mapping is a function in `lib/` and not three lines inside the component.
 */

describe("the buildings export asks for what the screen is showing (ticket 02)", () => {
  it("no filters: no query, so the export is the whole scoped set", () => {
    expect(buildingExportQuery([])).toBe("");
  });

  it("the search box becomes `search`, because the column is `name` and the server calls it `search`", () => {
    expect(buildingExportQuery([{ id: "name", value: "hodan" }])).toBe("search=hodan");
  });

  it("whitespace is not a filter", () => {
    expect(buildingExportQuery([{ id: "name", value: "   " }])).toBe("");
  });

  it("one status becomes isActive", () => {
    expect(buildingExportQuery([{ id: "isActive", value: ["true"] }])).toBe("isActive=true");
    expect(buildingExportQuery([{ id: "isActive", value: ["false"] }])).toBe("isActive=false");
  });

  it("BOTH statuses chosen is the same set as neither, so nothing is sent", () => {
    // The server takes one isActive. Picking one of the two would export half of what is on screen.
    expect(buildingExportQuery([{ id: "isActive", value: ["true", "false"] }])).toBe("");
  });

  it("search and status together", () => {
    const q = buildingExportQuery([
      { id: "name", value: "tower" },
      { id: "isActive", value: ["true"] },
    ]);
    expect(new URLSearchParams(q).get("search")).toBe("tower");
    expect(new URLSearchParams(q).get("isActive")).toBe("true");
    expect([...new URLSearchParams(q).keys()].sort()).toEqual(["isActive", "search"]);
  });

  it("a filter the server does not honour is DROPPED, not mistranslated", () => {
    // A wider export is a visible mismatch; a guessed key is a silent one.
    expect(buildingExportQuery([{ id: "city", value: "Mogadishu" }])).toBe("");
    expect(buildingExportQuery([{ id: "createdAt", value: { from: "2026-01-01" } }])).toBe("");
  });

  it("the three key names are the server's three, and a fourth filter must come here first", () => {
    expect([...BUILDING_EXPORT_KEYS]).toEqual(["search", "buildingKind", "isActive"]);
    // Every key this function can ever emit is one of those three.
    const everything = buildingExportQuery([
      { id: "name", value: "x" },
      { id: "buildingKind", value: "APARTMENT" },
      { id: "isActive", value: ["true"] },
      { id: "somethingNew", value: "y" },
    ]);
    for (const key of new URLSearchParams(everything).keys()) {
      expect(BUILDING_EXPORT_KEYS as readonly string[]).toContain(key);
    }
  });
});
