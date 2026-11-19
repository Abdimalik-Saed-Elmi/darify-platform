import { describe, expect, it } from "vitest";

import { sheet, SHEETS } from "./sheet-registry";

/**
 * EVERY SHEET CAN BE READ AND WRITTEN (item Z, tickets 02 and 03).
 *
 * This file used to assert that every declaration had a source and that no source was an orphan,
 * because declarations, sources and importers lived in three parallel lists keyed by the same bare
 * string. They are now one entry per sheet, so the type carries what those two cases asserted - and
 * what is left here is what a type cannot say.
 *
 * The failure still worth guarding is an export that WORKS: a sheet whose source is present but
 * hollow would answer 200 with a workbook holding one header row and no records, and look like a
 * company with no buildings rather than like a bug.
 */
describe("every registered sheet is whole", () => {
  it("PLANTED: each one has a real source and a real importer, not a placeholder", () => {
    /*
     * `source: null as never` typechecks. This is the case that does not.
     */
    for (const s of SHEETS) {
      const key = s.declaration.key;
      expect(typeof s.source?.readRows, `${key} has no way to read its rows`).toBe("function");
      expect(typeof s.importer?.prepare, `${key} has no way to plan an import`).toBe("function");
      expect(typeof s.importer?.audit, `${key} has no way to record what it created`).toBe("function");
    }
  });

  it("each importer says what its records count against in the plan, or says null deliberately", () => {
    for (const s of SHEETS) {
      const resource = s.importer.allowanceResource;
      expect(
        resource === null || resource === "buildings",
        `${s.declaration.key} names an allowance resource nothing can check: ${String(resource)}`,
      ).toBe(true);
    }
  });

  it("the audit entry an importer writes names an entity and says what happened", () => {
    /*
     * The controller is generic by design, so what goes in the trail is the importer's to say. An
     * entry with an empty entityType would leave a created record unfindable by the only column
     * anybody searches the trail by.
     */
    for (const s of SHEETS) {
      const entry = s.importer.audit(
        { id: "665f0000000000000000b001", name: "A Name", rowNumber: 7 },
        { fileName: "their-file.xlsx", importRunId: "665f0000000000000000r001" },
      );
      expect(entry.entityType, `${s.declaration.key} writes an empty entityType`).toMatch(/^[A-Z_]+$/);
      expect(entry.description).toContain("A Name");
      expect(entry.metadata.importedFromRow, "the row of their file, so a question can be traced back").toBe(7);
      expect(entry.metadata.fileName).toBe("their-file.xlsx");
      expect(entry.metadata.importRunId).toBe("665f0000000000000000r001");
    }
  });

  it("one key per sheet, and an unknown key finds nothing rather than the first one", () => {
    const keys = SHEETS.map((s) => s.declaration.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(sheet(key)?.declaration.key).toBe(key);
    expect(sheet("no-such-sheet")).toBeNull();
    expect(sheet(undefined)).toBeNull();
    expect(sheet("")).toBeNull();
  });
});
