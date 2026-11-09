import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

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

describe("every Unit creator gives the Unit its RentalProfile (Phase 0 step 9; ledger review S7)", () => {
  const files = [...productionFiles(path.join(ROOT, "src")), ...productionFiles(path.join(ROOT, "scripts"))]
    .map((f) => path.relative(ROOT, f).split(path.sep).join("/"))
    .filter((f) => !f.startsWith("src/test-support/") && !f.startsWith("src/architecture/"));
  const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8");

  it("finds the known creators", () => {
    const creators = files.filter((f) => CREATES.test(read(f)));
    expect(creators).toContain("src/controller/admin/building/BuildingUnitController.ts");
    expect(creators).toContain("src/controller/admin/building/BuildingController.ts");
    expect(creators).toContain("src/prisma/demo-company.ts");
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
