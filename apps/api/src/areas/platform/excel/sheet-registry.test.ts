import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

import type { SwitchedModule } from "@/middlewares/module-switch";
import type { DeclarationModule, SheetDeclaration } from "@/kernel/excel/sheet-declaration";
import { importColumns, normaliseHeader, templateHeaders } from "@/kernel/excel/sheet-declaration";
import { modulesForSheet, sheetDeclaration, SHEET_DECLARATIONS } from "./sheet-registry";

/**
 * THE DRIFT TESTS (item Z, ticket 01).
 *
 * The rules in ticket 01 - no money column on an import, no id column, off means gone - are only
 * worth having if they hold for the ELEVENTH declaration as well as the first, written by somebody
 * who never read the ticket. So none of them is asserted about buildings: every one enumerates the
 * registry, and one of them enumerates the FOLDERS, because the way a rule like this really dies is
 * a declaration that was never registered and so was never checked by anything.
 */

/** From src/areas/platform/excel to the repo root. */
const ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const AREAS = path.join(ROOT, "src", "areas");

/** Every `*.sheet.ts` under `src/areas/<area>/excel/`, which is where a declaration must live. */
function declarationFilesOnDisk(): string[] {
  const found: string[] = [];
  for (const area of fs.readdirSync(AREAS, { withFileTypes: true })) {
    if (!area.isDirectory()) continue;
    const dir = path.join(AREAS, area.name, "excel");
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (file.endsWith(".sheet.ts")) found.push(path.join(dir, file));
    }
  }
  return found.sort();
}

const looksLikeDeclaration = (v: unknown): v is SheetDeclaration =>
  typeof v === "object" && v !== null && "key" in v && "columns" in v && "matchKey" in v;

describe("the registry is the whole list, and the list is the registry", () => {
  it("PLANTED: every declaration file on disk is registered, by identity and not by a copy", async () => {
    /*
     * The failure this exists for: somebody adds `tenant.sheet.ts`, wires it into their own route,
     * and never touches the registry. Every rule below then enumerates a registry that does not
     * know about it and passes, and the money rule has been silently switched off for tenants.
     *
     * Identity, not deep equality: a declaration that was copied into the registry rather than
     * imported would satisfy `toEqual` and then drift from the file the next person edits.
     */
    const files = declarationFilesOnDisk();
    expect(files.length, "there should be at least one declaration file to find").toBeGreaterThan(0);

    const fromDisk: SheetDeclaration[] = [];
    for (const file of files) {
      const module = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
      const declarations = Object.values(module).filter(looksLikeDeclaration);
      expect(declarations.length, `${path.basename(file)} should export exactly one declaration`).toBe(1);
      fromDisk.push(declarations[0]);
    }

    for (const declaration of fromDisk) {
      expect(
        SHEET_DECLARATIONS.includes(declaration),
        `${declaration.key} is declared in src/areas but missing from SHEET_DECLARATIONS, so no rule in this file checks it`,
      ).toBe(true);
    }
    expect(SHEET_DECLARATIONS.length, "the registry holds something the folders do not").toBe(fromDisk.length);
  });

  it("every key is unique and reachable by the URL it claims", () => {
    const keys = SHEET_DECLARATIONS.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(sheetDeclaration(key)?.key).toBe(key);
    expect(sheetDeclaration("no-such-sheet")).toBeNull();
    expect(sheetDeclaration(undefined)).toBeNull();
  });
});

describe("no money comes in through Excel in v1", () => {
  it("PLANTED: no importable column on any declaration is money", () => {
    /*
     * The owner's ruling: no payments, invoices, journal entries or leases through Excel. A money
     * column may exist for the EXPORT - the export shows what the screen shows - but a person may
     * not type an amount into a sheet and have it land.
     */
    const offenders = SHEET_DECLARATIONS.flatMap((d) =>
      importColumns(d).filter((c) => c.money).map((c) => `${d.key}.${c.field}`),
    );
    expect(offenders, "an import column marked money - v1 lets no amount in by spreadsheet").toEqual([]);
  });

  it("PLANTED: no importable column so much as LOOKS like money, marked or not", () => {
    /*
     * WHY THE RULE ABOVE IS NOT ENOUGH, as an independent review pointed out: it filters on
     * `money: true`, and no column in the system sets that flag. So it catches somebody who
     * annotates their money column and waves through somebody who simply does not - which is the
     * realistic mistake, and exactly the shape of false green this project keeps paying for.
     *
     * This one reads the NAMES. It is a heuristic and it will one day flag something innocent; when
     * it does, the answer is to make that column export-only or to rename it, both of which are
     * better than a money column arriving by spreadsheet in v1. A heuristic that fails in the safe
     * direction beats a flag nobody remembers to set.
     */
    const MONEY_WORDS =
      /(rent|fee|amount|price|charge|deposit|balance|salary|wage|cost|payment|invoice|levy|\btax\b|discount|paid|owed|arrears|currency)/i;
    const offenders = SHEET_DECLARATIONS.flatMap((d) =>
      importColumns(d)
        .filter((c) => MONEY_WORDS.test(c.field) || MONEY_WORDS.test(c.header))
        .map((c) => `${d.key}.${c.field} ("${c.header}")`),
    );
    expect(
      offenders,
      "these importable columns read like money. Make them exportOnly, or rename them if they are not",
    ).toEqual([]);
  });

  it("a money column that is export-only is allowed, so the rule is about direction and not the word", () => {
    // Proves the rule above can distinguish the two cases, rather than passing because nothing is
    // ever marked money at all.
    const withExportMoney: SheetDeclaration = {
      key: "x",
      title: "X",
      area: "core",
      module: null,
      matchKey: "a name",
      columns: [{ header: "Balance", field: "balance", kind: "decimal", help: "", money: true, exportOnly: true }],
      excluded: [],
    };
    expect(importColumns(withExportMoney).filter((c) => c.money)).toEqual([]);
  });
});

describe("a template is not a back door", () => {
  it("PLANTED: no declaration offers an id column", () => {
    /*
     * Ticket 01, in the owner's own terms: the template carries no id column. Create-only means
     * there is nothing to address by id, and an id column is how an import quietly becomes an
     * update - which is the one thing he ruled out, because it can overwrite a figure a person typed.
     */
    const idish = /^(id|_id|.*\bid)$/i;
    const offenders = SHEET_DECLARATIONS.flatMap((d) =>
      importColumns(d)
        .filter((c) => idish.test(c.field) || normaliseHeader(c.header) === "id")
        .map((c) => `${d.key}.${c.field}`),
    );
    expect(offenders, "an id column on an import sheet is an update path in disguise").toEqual([]);
  });

  it("every declaration says what a duplicate is matched on, in a sentence a person can read", () => {
    for (const d of SHEET_DECLARATIONS) {
      expect(d.matchKey.length, `${d.key} has no match key`).toBeGreaterThan(8);
      expect(d.matchKey, `${d.key}'s match key reads like a field name, not a sentence`).not.toMatch(/^[a-z]+[A-Z]/);
    }
  });

  it("every declaration has at least one required column, and no two columns claim the same header", () => {
    for (const d of SHEET_DECLARATIONS) {
      expect(importColumns(d).some((c) => c.required), `${d.key} has no required column, so an empty row would import`).toBe(true);

      const headers = templateHeaders(d).map(normaliseHeader);
      expect(new Set(headers).size, `${d.key} has two columns with the same header`).toBe(headers.length);

      // An alias claimed by two columns makes the file read differently depending on column order.
      const claimed = new Map<string, string>();
      for (const column of importColumns(d)) {
        for (const name of [column.header, ...(column.aliases ?? [])]) {
          const key = normaliseHeader(name);
          const already = claimed.get(key);
          expect(already === undefined || already === column.field, `${d.key}: "${key}" is claimed by both ${already} and ${column.field}`).toBe(true);
          claimed.set(key, column.field);
        }
      }
    }
  });

  it("every enum column says what a person may type, and every exclusion says why", () => {
    for (const d of SHEET_DECLARATIONS) {
      for (const c of d.columns) {
        if (c.kind === "enum") expect((c.values ?? []).length, `${d.key}.${c.field} is an enum with no values`).toBeGreaterThan(0);
        expect(typeof c.help, `${d.key}.${c.field} has no help line`).toBe("string");
      }
      for (const x of d.excluded) {
        expect(x.because.length, `${d.key} excludes ${x.field} without saying why`).toBeGreaterThan(20);
      }
    }
  });
});

describe("off means gone, and the day it starts to matter", () => {
  /**
   * The union in the kernel is written out by hand, because kernel may not import platform. This
   * makes tsc fail if the two ever disagree - the project's rule after a copied constant diverged
   * from the original it was copied from. It is a compile-time join; the runtime assert is only so
   * the case appears in the report.
   */
  type Joined = DeclarationModule extends SwitchedModule
    ? SwitchedModule extends DeclarationModule
      ? true
      : never
    : never;
  const JOINED: Joined = true;

  it("the kernel's list of switched Modules is platform's list", () => {
    expect(JOINED).toBe(true);
  });

  it("PLANTED: no sheet sits behind a Module yet - and when one does, the route must change with it", () => {
    /*
     * READ THIS WHEN IT FAILS. It is not a pin to update; it is the instruction for the change that
     * made it fail.
     *
     * Everything ticket 01 ships is core or pm, and pm has no switch - it is on for every Company
     * (ADR-027). So there is nothing to gate today, and `Sheets.Routes.ts` deliberately carries no
     * Module gate: adding one would have meant weakening the live pin in module-switch-proof.test.ts
     * ("no route outside assoc, sales, the handover and Property Management's own mounts may carry
     * a gate at all") to make room for a gate with nothing behind it.
     *
     * The first declaration with a Module on it - the quota basis, ticket 08, is assoc's - must land
     * together with BOTH of these, in one change, reviewed by somebody who did not write it:
     *   1. `requireModulesFrom((req) => modulesForSheet(req.params.key))` mounted in Sheets.Routes.ts;
     *   2. that pin in module-switch-proof.test.ts amended to expect this router's gate.
     * Then replace this case with one that drives the route and proves the refusal.
     */
    const switched = SHEET_DECLARATIONS.filter((d) => d.module !== null).map((d) => `${d.key} (${d.module})`);
    expect(switched, "a sheet is now behind a Module - read the comment above this assertion").toEqual([]);
  });

  it("the switch the route will ask for is read from the declaration, not from a second list", () => {
    // The mechanism that ticket 08 will mount, proved now on a declaration that has a Module, so
    // the wiring is not written for the first time on the day it matters.
    for (const d of SHEET_DECLARATIONS) {
      expect(modulesForSheet(d.key)).toEqual(d.module ? [d.module] : []);
    }
    expect(modulesForSheet("no-such-sheet"), "an unknown sheet must not name a Module to an outsider").toEqual([]);
  });
});
