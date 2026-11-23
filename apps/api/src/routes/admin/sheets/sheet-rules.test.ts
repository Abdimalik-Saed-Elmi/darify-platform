import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

import type { SwitchedModule } from "@/middlewares/module-switch";
import type { DeclarationModule, SheetDeclaration } from "@/kernel/excel/sheet-declaration";
import { importColumns, normaliseHeader, templateHeaders } from "@/kernel/excel/sheet-declaration";
import { sheet, sheets } from "@/areas/platform/excel/sheet-registry";

/**
 * EVERY SHEET OBEYS THESE RULES, WHATEVER AREA IT BELONGS TO (item Z).
 *
 * These rules used to live beside the registry in platform. They had to move here, and the reason is
 * the whole point of the file: platform reads kernel and core and nothing else
 * (`src/architecture/areas.ts`), so a Module's sheet - tenants is pm's, plots will be sales', the
 * quota basis will be assoc's - cannot be imported by the registry at all. The composition root
 * hands those in, and the composition root is the one place that may read every area, so it is the
 * only place a test can see the whole list.
 *
 * `Sheets.Routes` is imported first, in `beforeAll`, because importing it IS the wiring: it registers
 * the Module sheets. Without that these rules would enumerate core's two sheets and pass while
 * saying nothing about the rest - which is exactly the quiet failure a registration port invites, and
 * why the folder scan below exists.
 */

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

/*
 * `60_000` ON THE beforeAll, added 23 November 2026 after this file reported FOURTEEN SKIPPED TESTS
 * inside a loaded shard and passed 14 of 14 on its own.
 *
 * This import is the wiring, and it pulls in the whole router graph. When the machine is busy it can
 * take longer than the 5-second default, and a `beforeAll` that times out does not fail loudly - it
 * marks every test in the file SKIPPED. Before this run that looked like nothing at all; the suite
 * gate's new rule ("a suite that skips is not a suite that passed") is what surfaced it, which is
 * the rule working on a file nobody suspected.
 *
 * The deadline moves, not the assertions. One of the two slowest tests below also spawns a process.
 */
beforeAll(async () => {
  // Importing the router registers the Module sheets. Nothing below means anything without it.
  await import("@/routes/admin/sheets/Sheets.Routes");
}, 60_000);

describe("the registry is the whole list, and the list is the registry", () => {
  it("PLANTED: every declaration file on disk is registered, by identity and not by a copy", async () => {
    /*
     * The failure this exists for: somebody adds `tenant.sheet.ts`, wires it into their own route,
     * and never hands it to the registry. Every rule below then enumerates a list that does not know
     * about it and passes, and the money rule has been silently switched off for tenants.
     *
     * Identity, not deep equality: a declaration copied into the registry rather than imported would
     * satisfy `toEqual` and then drift from the file the next person edits.
     */
    const files = declarationFilesOnDisk();
    expect(files.length, "there should be at least one declaration file to find").toBeGreaterThan(0);

    const registered = sheets().map((s) => s.declaration);
    for (const file of files) {
      const module = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
      const declarations = Object.values(module).filter(looksLikeDeclaration);
      expect(declarations.length, `${path.basename(file)} should export exactly one declaration`).toBe(1);
      expect(
        registered.includes(declarations[0]),
        `${declarations[0].key} is declared in src/areas but is not registered, so no rule here checks it`,
      ).toBe(true);
    }
    expect(registered.length, "the registry holds something the folders do not").toBe(files.length);
  });

  it("every key is unique and reachable by the URL it claims", () => {
    const keys = sheets().map((s) => s.declaration.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(sheet(key)?.declaration.key).toBe(key);
  });
});

describe("no money comes in through Excel in v1", () => {
  it("PLANTED: no importable column on any sheet is marked money", () => {
    const offenders = sheets().flatMap((s) =>
      importColumns(s.declaration)
        .filter((c) => c.money)
        .map((c) => `${s.declaration.key}.${c.field}`),
    );
    expect(offenders, "an import column marked money - v1 lets no amount in by spreadsheet").toEqual([]);
  });

  it("PLANTED: no importable column so much as LOOKS like money, marked or not", () => {
    /*
     * The rule above filters on a flag, and a flag is only set by somebody who remembered. This one
     * reads the NAMES, which is the realistic mistake. It is a heuristic and it will one day flag
     * something innocent; when it does, make that column export-only or rename it. A heuristic that
     * fails in the safe direction beats a flag nobody sets.
     */
    const MONEY_WORDS =
      /(rent|fee|amount|price|charge|deposit|balance|salary|wage|cost|payment|invoice|levy|\btax\b|discount|paid|owed|arrears|currency)/i;
    const offenders = sheets().flatMap((s) =>
      importColumns(s.declaration)
        .filter((c) => MONEY_WORDS.test(c.field) || MONEY_WORDS.test(c.header))
        .map((c) => `${s.declaration.key}.${c.field} ("${c.header}")`),
    );
    expect(
      offenders,
      "these importable columns read like money. Make them exportOnly, or rename them if they are not",
    ).toEqual([]);
  });
});

describe("a template is not a back door", () => {
  it("PLANTED: no sheet offers an id column", () => {
    /*
     * Create-only means there is nothing to address by id, and an id column is how an import quietly
     * becomes an update - the one thing ruled out, because it can overwrite a figure a person typed.
     */
    const idish = /^(id|_id|.*\bid)$/i;
    const offenders = sheets().flatMap((s) =>
      importColumns(s.declaration)
        .filter((c) => idish.test(c.field) || normaliseHeader(c.header) === "id")
        .map((c) => `${s.declaration.key}.${c.field}`),
    );
    expect(offenders, "an id column on an import sheet is an update path in disguise").toEqual([]);
  });

  it("every sheet says what a duplicate is matched on, in a sentence a person can read", () => {
    for (const s of sheets()) {
      expect(s.declaration.matchKey.length, `${s.declaration.key} has no match key`).toBeGreaterThan(8);
      expect(
        s.declaration.matchKey,
        `${s.declaration.key}'s match key reads like a field name, not a sentence`,
      ).not.toMatch(/^[a-z]+[A-Z]/);
    }
  });

  it("every sheet has a required column, and no two columns claim the same heading or alias", () => {
    for (const s of sheets()) {
      const d = s.declaration;
      expect(
        importColumns(d).some((c) => c.required),
        `${d.key} has no required column, so an empty row would import`,
      ).toBe(true);

      const headers = templateHeaders(d).map(normaliseHeader);
      expect(new Set(headers).size, `${d.key} has two columns with the same header`).toBe(headers.length);

      const claimed = new Map<string, string>();
      for (const column of importColumns(d)) {
        for (const name of [column.header, ...(column.aliases ?? [])]) {
          const key = normaliseHeader(name);
          const already = claimed.get(key);
          expect(
            already === undefined || already === column.field,
            `${d.key}: "${key}" is claimed by both ${already} and ${column.field}`,
          ).toBe(true);
          claimed.set(key, column.field);
        }
      }
    }
  });

  it("every enum column says what a person may type, and every exclusion says why", () => {
    for (const s of sheets()) {
      for (const c of s.declaration.columns) {
        if (c.kind === "enum") {
          expect((c.values ?? []).length, `${s.declaration.key}.${c.field} is an enum with no values`).toBeGreaterThan(0);
        }
        expect(typeof c.help, `${s.declaration.key}.${c.field} has no help line`).toBe("string");
      }
      for (const x of s.declaration.excluded) {
        expect(x.because.length, `${s.declaration.key} excludes ${x.field} without saying why`).toBeGreaterThan(20);
      }
    }
  });
});

describe("every sheet is whole", () => {
  it("PLANTED: each one has a real source and a real importer, not a placeholder", () => {
    // `source: null as never` typechecks. This is the case that does not.
    for (const s of sheets()) {
      const key = s.declaration.key;
      expect(typeof s.source?.readRows, `${key} has no way to read its rows`).toBe("function");
      expect(typeof s.importer?.prepare, `${key} has no way to plan an import`).toBe("function");
      expect(typeof s.importer?.audit, `${key} has no way to record what it created`).toBe("function");
    }
  });

  it("each importer names an allowance resource something can check, or null deliberately", () => {
    for (const s of sheets()) {
      const resource = s.importer.allowanceResource;
      expect(
        resource === null || resource === "buildings",
        `${s.declaration.key} names an allowance resource nothing can check: ${String(resource)}`,
      ).toBe(true);
    }
  });

  it("the audit entry an importer writes names an entity and says what happened", () => {
    for (const s of sheets()) {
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
});

describe("off means gone, and the day it starts to matter", () => {
  /**
   * The union in the kernel is written out by hand, because kernel may not import platform. This
   * makes tsc fail if the two ever disagree. It is a compile-time join; the runtime assert is only
   * so the case appears in the report.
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
     * Everything registered today is core or pm, and pm has no switch - it is on for every Company
     * (ADR-027). So there is nothing to gate, and `Sheets.Routes.ts` deliberately carries no Module
     * gate: adding one would have meant weakening the live pin in `module-switch-proof.test.ts`
     * ("no route outside assoc, sales, the handover and Property Management's own mounts may carry a
     * gate at all") to make room for a gate with nothing behind it.
     *
     * The first sheet with a Module on it - the quota basis, ticket 08, is assoc's - must land
     * together with BOTH of these, in one change, reviewed by somebody who did not write it:
     *   1. `requireModulesFrom((req) => modulesForSheet(req.params.key))` mounted in Sheets.Routes.ts;
     *   2. that pin in module-switch-proof.test.ts amended to expect this router's gate.
     * Then replace this case with one that drives the route and proves the refusal.
     */
    const switched = sheets()
      .filter((s) => s.declaration.module !== null)
      .map((s) => `${s.declaration.key} (${s.declaration.module})`);
    expect(switched, "a sheet is now behind a Module - read the comment above this assertion").toEqual([]);
  });
});

describe("the gate's own runner", { timeout: 120_000 }, () => {
  it("PLANTED: scripts/sheet-engine-plants.py parses", () => {
    /*
     * READ THIS WHEN IT FAILS. The runner that proves every guard in this engine can fail was
     * COMMITTED BROKEN once: a multi-line string literal came apart when the file was copied out of
     * a scratchpad, so what sat in the repository for a ticket was a Python syntax error nobody had
     * run. The 46 results reported from it were real - they came from the working copy - but the
     * thing handed on was not a gate at all.
     *
     * A gate nobody runs is a claim. This is the cheapest possible mechanism against that: the file
     * must at least be parseable, checked by the suite rather than by somebody remembering to run
     * it. If `python` is not on the machine the case says so and skips, because failing a build for
     * a missing interpreter would teach people to delete the test.
     */
    const runner = path.join(ROOT, "scripts", "sheet-engine-plants.py");
    expect(fs.existsSync(runner), "the plant runner is part of the engine, not a scratch file").toBe(true);

    const probe = spawnSync("python", ["-c", "import ast,io,sys; ast.parse(io.open(sys.argv[1],encoding='utf-8').read())", runner], {
      encoding: "utf8",
    });
    if (probe.error) {
      // No interpreter here. Said out loud rather than passed in silence.
      expect(probe.error.message).toMatch(/ENOENT|not recognized/i);
      return;
    }
    expect(probe.status, `the plant runner does not parse:\n${probe.stderr}`).toBe(0);
  });
});
