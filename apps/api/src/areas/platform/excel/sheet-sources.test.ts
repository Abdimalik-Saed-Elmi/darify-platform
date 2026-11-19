import { describe, expect, it } from "vitest";

import { SHEET_DECLARATIONS } from "./sheet-registry";
import { SHEET_SOURCES, sheetSource } from "./sheet-sources";

/**
 * EVERY SHEET THAT CAN BE DECLARED CAN BE READ (item Z, ticket 02).
 *
 * The failure this exists for is an export that works: a declaration with no source behind it would
 * answer 200 with a workbook holding one header row and no records, and look like a company with no
 * buildings rather than like a bug.
 */
describe("declarations and sources are the same list", () => {
  it("PLANTED: every declaration has a source to read its rows from", () => {
    const missing = SHEET_DECLARATIONS.filter((d) => !sheetSource(d.key)).map((d) => d.key);
    expect(missing, "declared sheets with no source - their export would answer an empty workbook").toEqual([]);
  });

  it("PLANTED: no source exists for a sheet nobody declared", () => {
    /*
     * The other direction, which is the one that rots quietly: a declaration is renamed or removed
     * and its source stays behind, reachable by nothing and checked by none of the rules in
     * sheet-registry.test.ts.
     */
    const keys = SHEET_DECLARATIONS.map((d) => d.key);
    const orphans = SHEET_SOURCES.filter((s) => !keys.includes(s.key)).map((s) => s.key);
    expect(orphans, "sources with no declaration").toEqual([]);
  });

  it("an unknown key has no source, rather than falling back to the first one", () => {
    expect(sheetSource("no-such-sheet")).toBeNull();
    expect(sheetSource(undefined)).toBeNull();
    expect(sheetSource("")).toBeNull();
  });

  it("each key appears once, so one sheet cannot be read two ways", () => {
    const keys = SHEET_SOURCES.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
