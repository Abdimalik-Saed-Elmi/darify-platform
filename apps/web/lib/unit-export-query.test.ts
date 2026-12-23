import { describe, expect, it } from "vitest";
import { UNIT_EXPORT_KEYS, unitExportQuery } from "./unit-export-query";

/**
 * TICKET 04's testable half: a unit list exports the way buildings do. The names the server honours
 * come from `parseUnitExportQuery` in the API's `src/business/core/excel/unit.rows.ts`
 * (`companyUnitListQuerySchema`), and the filter ids come from the units list screen, which passes
 * `searchColumn="search"` and `filterColumn="building"` with **building ids** as its option values.
 *
 * The twin of lib/building-export-query.test.ts, deliberately separate: two different server
 * contracts, and a single mapper taking a key set as an argument would let one screen's filter be
 * translated with the other's keys.
 */

describe("the units export asks for what the screen is showing (ticket 04)", () => {
  it("no filters: no query", () => {
    expect(unitExportQuery([])).toBe("");
  });

  it("the search box becomes `search` — the column is already called that here", () => {
    expect(unitExportQuery([{ id: "search", value: "block b" }])).toBe("search=block+b");
  });

  it("the building filter carries an id, so it is the server's buildingId with no lookup", () => {
    expect(unitExportQuery([{ id: "building", value: ["665f0000000000000000b001"] }])).toBe(
      "buildingId=665f0000000000000000b001",
    );
  });

  it("SEVERAL buildings cannot be asked for, so none is sent rather than one of them", () => {
    // The export is then wider than the screen, which is visible. One of several is not.
    expect(unitExportQuery([{ id: "building", value: ["a".repeat(24), "b".repeat(24)] }])).toBe("");
  });

  it("whitespace is not a filter", () => {
    expect(unitExportQuery([{ id: "search", value: "  " }])).toBe("");
    expect(unitExportQuery([{ id: "building", value: ["   "] }])).toBe("");
  });

  it("search and building together", () => {
    const q = new URLSearchParams(
      unitExportQuery([
        { id: "search", value: "101" },
        { id: "building", value: ["665f0000000000000000b001"] },
      ]),
    );
    expect(q.get("search")).toBe("101");
    expect(q.get("buildingId")).toBe("665f0000000000000000b001");
    expect([...q.keys()].sort()).toEqual(["buildingId", "search"]);
  });

  it("a filter the server does not honour is dropped, not mistranslated", () => {
    expect(unitExportQuery([{ id: "status", value: ["OCCUPIED"] }])).toBe("");
    expect(unitExportQuery([{ id: "unitSize", value: "40" }])).toBe("");
  });

  it("every key it can emit is one the server honours, and a new filter must come here first", () => {
    expect([...UNIT_EXPORT_KEYS]).toEqual([
      "search",
      "buildingId",
      "floorNumber",
      "unitType",
      "unitTypeId",
    ]);
    const everything = unitExportQuery([
      { id: "search", value: "x" },
      { id: "building", value: ["c".repeat(24)] },
      { id: "floorNumber", value: "3" },
      { id: "unitType", value: "2 Bed Deluxe" },
      { id: "unitTypeId", value: "d".repeat(24) },
      { id: "inventedTomorrow", value: "y" },
    ]);
    for (const key of new URLSearchParams(everything).keys()) {
      expect(UNIT_EXPORT_KEYS as readonly string[]).toContain(key);
    }
  });
});
