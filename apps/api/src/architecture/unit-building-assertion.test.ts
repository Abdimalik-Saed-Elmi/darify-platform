// ----- brief 14 H, R10-R13 -----
// A Unit's Building is optional (ADR-028): a Plot has none. Brief 14 H replaced 42 `building!`
// assertions with `src/utils/unit-place.ts`, and the ledger review then found a `NonNullable`
// cast (F1, the rent run's 500) and `buildingId!` sites (F2) that the sweep's grep missed. This
// rule stops the next one: outside unit-place.ts, no file in src, tests included, may assert a
// Building present with `building!` or `buildingId!`, or cast it present with `NonNullable<…>`.
// Read a Unit's place through unit-place.ts (`unitBuildingId`, `unitPlaceName`, `unitPlaceKey`).
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./load-repo";

const THIS_FILE = "src/architecture/unit-building-assertion.test.ts";
/** The one place that may decide what a Unit with no Building is called and grouped by. */
const ALLOWED = new Set(["src/utils/unit-place.ts"]);

const FORMS: { re: RegExp; what: string }[] = [
  // `unit.building!.name`, `lease.unit.buildingId!`, `u["building"]!` (not `building !== x`).
  { re: /\bbuilding(Id)?\s*["'`]?\s*\]?\s*!(?!=)/g, what: "asserts a Building present with !" },
  // `NonNullable<typeof unit.building>`, `NonNullable<Unit["buildingId"]>`, `NonNullable<Building | null>`.
  { re: /NonNullable\s*<[^>;]*building/gi, what: "casts a Building present with NonNullable<…>" },
  // `& { building: NonNullable<…> }`, `{ buildingId?: NonNullable<…> }`.
  { re: /\bbuilding(Id)?\s*\??\s*:\s*NonNullable\s*</g, what: "types a Building as present with NonNullable<…>" },
];

/** The text with every comment blanked to spaces (newlines kept, so line numbers hold); strings are kept. */
function codeOnly(text: string): string {
  const out = text.split("");
  let state: "code" | "line" | "block" | '"' | "'" | "`" = "code";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (state === "code") {
      if (c === "/" && next === "/") { state = "line"; out[i] = " "; }
      else if (c === "/" && next === "*") { state = "block"; out[i] = " "; }
      else if (c === '"' || c === "'" || c === "`") state = c;
    } else if (state === "line") {
      if (c === "\n") state = "code";
      else out[i] = " ";
    } else if (state === "block") {
      if (c === "*" && next === "/") { out[i] = " "; out[i + 1] = " "; i++; state = "code"; }
      else if (c !== "\n") out[i] = " ";
    } else if (c === "\\") i++;
    else if (c === state || (c === "\n" && state !== "`")) state = "code";
  }
  return out.join("");
}

/** One line per forbidden assertion or cast on a Unit's Building, outside unit-place.ts. */
export function buildingAssertionFailures(files: readonly { path: string; text: string }[]): string[] {
  const out: string[] = [];
  for (const f of files) {
    if (ALLOWED.has(f.path)) continue;
    // Comments may name the forms; only code is checked.
    codeOnly(f.text).split("\n").forEach((line, i) => {
      for (const { re, what } of FORMS) {
        for (const m of line.matchAll(re)) {
          out.push(`${f.path}:${i + 1} ${what} (\`${m[0].trim()}\`); a Unit may have no Building (ADR-028): read it through src/utils/unit-place.ts`);
        }
      }
    });
  }
  return out;
}

function srcFiles(): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.name.endsWith(".ts")) {
        const rel = path.relative(REPO_ROOT, abs).split(path.sep).join("/");
        if (rel !== THIS_FILE) out.push({ path: rel, text: fs.readFileSync(abs, "utf8") });
      }
    }
  };
  walk(path.join(REPO_ROOT, "src"));
  return out;
}

describe("R10-R13: a Unit's Building is never asserted present outside unit-place.ts (ADR-028)", { timeout: 120_000 }, () => {
  it("no file in src, tests included, uses building!, buildingId! or a NonNullable Building cast", () => {
    const failures = buildingAssertionFailures(srcFiles());
    expect(failures, failures.join("\n")).toEqual([]);
  });

  it("the helper the rule points at exists (the rule is not vacuous)", () => {
    const helper = srcFiles().find((f) => f.path === "src/utils/unit-place.ts");
    expect(helper?.text).toMatch(/export function unitBuildingId\b/);
  });

  it("fails on each forbidden form", () => {
    const bad = [
      "const n = unit.building!.name;",
      "const n = unit.building !.name;",
      "createLeaseInvoice({ buildingId: lease.unit.buildingId! });",
      "const ids = units.map((u) => u.buildingId!);",
      'const b = u["building"]!;',
      "unit: lease.unit as typeof lease.unit & { building: NonNullable<typeof lease.unit.building> },",
      "type Row = { building: NonNullable<Row0['building']> };",
      "const b = x as NonNullable<Unit['buildingId']>;",
      "const b = x as NonNullable<Building | null>;",
      "type Row = Unit & { buildingId?: NonNullable<string | null> };",
      'const url = "https://example.test/a"; const n = unit.building!.name;',
      'const g = "src/services/**"; const n = unit.building!.name; const h = "**/x";',
    ];
    for (const text of bad) expect(buildingAssertionFailures([{ path: "src/x.ts", text }]), text).not.toEqual([]);
  });

  it("allows the safe forms, comments and unit-place.ts itself", () => {
    const good = [
      "const n = unit.building?.name ?? null;",
      "if (unit.building !== null) use(unit.building.name);",
      "if (unit.buildingId != null) ids.push(unit.buildingId);",
      "const id = unitBuildingId(unit);",
      "const done = !unit.buildingId;",
      "// the old code read `building!` and threw on a Plot",
      "/**\n * a `NonNullable<typeof unit.building>` cast hid the null from tsc\n */",
      "/* building! */ const n = 1;",
      "/*\n unit.building!.name\n*/ const n = 1;",
      "const t: NonNullable<Lease> = lease;",
    ];
    for (const text of good) expect(buildingAssertionFailures([{ path: "src/x.ts", text }]), text).toEqual([]);
    expect(buildingAssertionFailures([{ path: "src/utils/unit-place.ts", text: "const n = unit.building!.name;" }])).toEqual([]);
  });
});
// ----- end brief 14 H, R10-R13 -----
