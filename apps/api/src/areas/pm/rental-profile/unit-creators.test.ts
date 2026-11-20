import fs from "fs";
import path from "path";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Phase 0 step 9 (ADR-005), ledger review S7 D1/D4 gate: every Unit has exactly one RentalProfile.
 * The runtime half of that gate is the backfill's check, which the golden-master hook runs on every
 * run; this is the static half, so a branch merged at integration cannot add a Unit creator that
 * leaves the Unit without a profile, or create Units outside the transaction that gives them one.
 */
const ROOT = path.resolve(__dirname, "..", "..", "..", "..");

/** Files allowed to create Units without creating a profile, each with its reason. */
const EXCEPTIONS: Record<string, string> = {};

const CREATES = /\.unit\s*\.\s*(create|createMany|createManyAndReturn|upsert)\s*\(/;
const GIVES_PROFILE = /\b(createRentalProfile|createRentalProfileForNewUnit)\s*\(/;

function productionFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "golden-master-out") continue;
      out.push(...productionFiles(p));
    } else if (/\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) {
      out.push(p);
    }
  }
  return out;
}

/**
 * Ledger review S7 N1 (integration, Brief 12): the walk over src/ and scripts/ is done once, in
 * beforeAll, and every file is read once into memory; the tests then only look at the strings.
 * Reading the tree again for each test timed out at vitest's 5 s default under a parallel run.
 * The suite also carries an explicit timeout, so a slow disk fails loudly instead of flaking.
 */
const SUITE_TIMEOUT_MS = 60_000;

describe("every Unit creator gives the Unit its RentalProfile (Phase 0 step 9; ledger review S7)", { timeout: SUITE_TIMEOUT_MS }, () => {
  let files: string[] = [];
  const contents = new Map<string, string>();
  const read = (f: string): string => {
    const text = contents.get(f);
    if (text === undefined) throw new Error(`unit-creators: ${f} was not read in beforeAll`);
    return text;
  };

  beforeAll(() => {
    files = [...productionFiles(path.join(ROOT, "src")), ...productionFiles(path.join(ROOT, "scripts"))]
      .map((f) => path.relative(ROOT, f).split(path.sep).join("/"))
      .filter((f) => !f.startsWith("src/test-support/") && !f.startsWith("src/architecture/"));
    for (const f of files) contents.set(f, fs.readFileSync(path.join(ROOT, f), "utf8"));
  }, SUITE_TIMEOUT_MS);

  it("finds the known creators", () => {
    /*
     * The sentinel: it proves the scan below is looking at something, so "no offenders" cannot be
     * an empty list quietly agreeing with itself.
     *
     * BuildingUnitController.ts was named here until 20 November and is not any more. Item Z ticket
     * 04 moved what a Unit cannot be created without into
     * src/areas/core/unit-create.service.ts - the Property, the floor rule, the unit type, and the
     * Unit with its RentalProfile in one transaction - so the form, the bulk screen and the
     * spreadsheet import run one path instead of three. The controller now calls it and creates
     * nothing itself. This pin broke on that change, before anything was believed, which is what it
     * is for.
     */
    const creators = files.filter((f) => CREATES.test(read(f)));
    expect(creators).toContain("src/areas/core/unit-create.service.ts");
    // Auto-generation still writes its own createMany: five hundred units in one insert.
    expect(creators).toContain("src/controller/admin/building/BuildingController.ts");
    expect(creators).toContain("src/prisma/demo-company.ts");
    expect(
      creators,
      "the controller stopped creating Units when ticket 04 moved the rules into core",
    ).not.toContain("src/controller/admin/building/BuildingUnitController.ts");
  });

  it("no production file creates a Unit without also creating its RentalProfile", () => {
    const offenders = files.filter((f) => !(f in EXCEPTIONS) && CREATES.test(read(f)) && !GIVES_PROFILE.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it("every exception still creates Units (no stale exemption)", () => {
    for (const f of Object.keys(EXCEPTIONS)) expect(CREATES.test(read(f)), f).toBe(true);
  });

  it("D4: auto-generated Units and their profiles are created inside one transaction, never on the global client", () => {
    const text = read("src/controller/admin/building/BuildingController.ts");
    expect(text).not.toMatch(/prisma\s*\.\s*unit\s*\.\s*createMany\s*\(/);
    expect(text).toMatch(/tx\s*\.\s*unit\s*\.\s*createMany\s*\(/);
    expect(text).toMatch(/createRentalProfileForNewUnit\(\s*tx\b/);
  });
});
