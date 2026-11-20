import { afterEach, describe, expect, it } from "vitest";

import { BUILDING_SHEET } from "@/areas/core/excel/building.sheet";
import {
  clearModuleSheets,
  modulesForSheet,
  registerModuleSheet,
  sheet,
  sheetDeclaration,
  sheetDeclarations,
  sheets,
  type RegisteredSheet,
} from "./sheet-registry";

/**
 * THE REGISTRY'S OWN MECHANICS (item Z, tickets 01 and 05).
 *
 * The rules every sheet must obey - no money column, no id column, a source and an importer, the
 * Module tripwire - are NOT here. They moved to `src/routes/admin/sheets/sheet-rules.test.ts`,
 * because platform reads kernel and core and nothing else (`src/architecture/areas.ts`): a Module's
 * sheet cannot be imported here, so a test in this file cannot see the whole list and would check
 * core's sheets while saying nothing about the rest.
 *
 * What is left is what this file is responsible for: looking a sheet up, and the port that lets the
 * composition root hand in the sheets platform may not import.
 */
/**
 * The sheets platform imports for itself. Named once: it was written out twice and went stale
 * the moment unit types were added - the file passed on its own and the FULL suite caught it,
 * which is the right way round but not the cheap way.
 */
const CORE_KEYS = ["buildings", "units", "unit-types"];

afterEach(() => clearModuleSheets());

const FAKE: RegisteredSheet = {
  declaration: { ...BUILDING_SHEET, key: "pretend", title: "Pretend" },
  source: { readRows: async () => ({ ok: true, rows: [] }) },
  importer: {
    allowanceResource: null,
    prepare: async () => ({ rows: [], willCreate: 0, rejected: 0, commit: async () => [] }),
    audit: () => ({ entityType: "PRETEND", description: "", metadata: {} }),
  },
};

describe("looking a sheet up", () => {
  it("finds core's sheets, which are there by construction", () => {
    expect(sheets().map((s) => s.declaration.key)).toEqual(CORE_KEYS);
    expect(sheet("buildings")?.declaration.key).toBe("buildings");
    expect(sheetDeclaration("units")?.title).toBe("Units");
  });

  it("an unknown key finds nothing, rather than the first one", () => {
    expect(sheet("no-such-sheet")).toBeNull();
    expect(sheet(undefined)).toBeNull();
    expect(sheet("")).toBeNull();
    expect(sheetDeclaration("no-such-sheet")).toBeNull();
  });

  it("the declarations are derived from the sheets, never a second list", () => {
    expect(sheetDeclarations().map((d) => d.key)).toEqual(sheets().map((s) => s.declaration.key));
  });
});

describe("the port the composition root hands a Module's sheet to", () => {
  it("PLANTED: a handed-in sheet is found exactly like core's", () => {
    /*
     * The mechanism tickets 05, 07 and 08 all depend on: tenants are pm's, plots will be sales', the
     * quota basis will be assoc's, and platform may read none of them.
     */
    expect(sheet("pretend")).toBeNull();
    registerModuleSheet(FAKE);

    expect(sheet("pretend")?.declaration.title).toBe("Pretend");
    expect(sheets().map((s) => s.declaration.key)).toContain("pretend");
    expect(sheetDeclarations().map((d) => d.key)).toContain("pretend");
  });

  it("the last registration of a key wins, so loading the wiring twice is harmless", () => {
    registerModuleSheet(FAKE);
    registerModuleSheet({ ...FAKE, declaration: { ...FAKE.declaration, title: "Pretend again" } });

    expect(sheets().filter((s) => s.declaration.key === "pretend")).toHaveLength(1);
    expect(sheet("pretend")?.declaration.title).toBe("Pretend again");
  });

  it("clearing leaves core's sheets alone", () => {
    registerModuleSheet(FAKE);
    clearModuleSheets();
    expect(sheets().map((s) => s.declaration.key)).toEqual(CORE_KEYS);
  });
});

describe("the Module a sheet sits behind", () => {
  it("is read from the declaration, not from a second list", () => {
    for (const s of sheets()) {
      expect(modulesForSheet(s.declaration.key)).toEqual(s.declaration.module ? [s.declaration.module] : []);
    }
  });

  it("an unknown sheet names no Module, so a refusal cannot tell an outsider what this deployment sells", () => {
    expect(modulesForSheet("no-such-sheet")).toEqual([]);
    expect(modulesForSheet(undefined)).toEqual([]);
  });

  it("a handed-in sheet behind a Module is reported as behind it", () => {
    registerModuleSheet({ ...FAKE, declaration: { ...FAKE.declaration, module: "assoc" } });
    expect(modulesForSheet("pretend")).toEqual(["assoc"]);
  });
});
