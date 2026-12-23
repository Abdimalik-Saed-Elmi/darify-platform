import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * Phase 0 step 6 (ADR-004): the core Ownership service is the only writer of Ownership.
 * This scans every production file under src/ and scripts/ for any way of writing the collection:
 * a Prisma write on the `ownership` delegate, a nested write through an `ownerships` relation, or a
 * raw command naming the "Ownership" collection.
 */

const ROOT = path.resolve(__dirname, "..", "..", "..");
const ONLY_WRITER = "src/business/core/ownership.service.ts";

/**
 * Exceptions, each with its reason. Nothing else may write Ownership.
 * - The purge tool wipes a whole database on purpose (`db:purge --confirm`); it is not a business writer.
 * - The step 6 up/down scripts set and unset the two new fields once, by raw update, so that
 *   updatedAt is not touched (they are the migration, not application code).
 * - The step 9 cached-count check reads Ownership.occupancyType with the driver to compare it with its
 *   real value; it writes nothing (ADR-040 H10: disagreements are reported, not corrected).
 * - The A/B comparator's lane plan reads the collection to build the owner register it compares
 *   across the two databases; it writes nothing. Added 26 Nov 2026, when M2's tooling made `main`
 *   red on every commit for a day and nobody had named which assertion it was.
 */
const EXCEPTIONS: Record<string, string> = {
  "src/prisma/purge-company-data.ts": "database purge tool (deleteMany of everything)",
  "scripts/phase0-step6-ownership-up.ts": "step 6 backfill (raw $set of ownerShare and personId)",
  "scripts/phase0-step6-ownership-down.ts": "step 6 down (raw $unset of ownerShare and personId)",
  "scripts/phase0-step9-cached-counts.ts": "step 9 cached-count check (ADR-040 H10): read-only find() on the collection, never a write",
  "scripts/ab-comparator/lanes.ts":
    "A/B comparator lane plan (M2): read-only find() on the collection to build the owner register " +
    "a manager sees, so the two databases can be compared. It never writes. The fourth pattern is " +
    "deliberately broad - a raw driver handle cannot be told read from write without following the " +
    "expression - so a read is admitted by name, as the step 9 check already is.",
  "scripts/ab-comparator/lane-m2-core-admin.ts":
    "A/B comparator lane plan (M2 m2-core-admin, ported by ticket 66 byte-for-byte from its Nov-26 branch): read-only find() on the collection to plan the owner reads; it never writes.",
  "scripts/p2/core-writes/observe.ts":
    "P2-01 write observer (issue #99): its one driver handle on the collection by name is a read-only " +
    "find() that picks the fixture's active Ownerships to aim the ownership routes at. The Ownership " +
    "changes it records are made by the application's own routes over HTTP, i.e. by the core service. " +
    "Its only driver writes are freshCopy()'s clone of every collection (by variable, not by name) into " +
    "its own throwaway work database, which it drops first and which may never be 27017's fixture. " +
    "Added 6 Dec 2026: merged with P2-01 (PR #112) without the full suite run, and main was red until this.",
};

const WRITE = String.raw`(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)`;
const PATTERNS: Array<[string, RegExp]> = [
  ["ownership delegate write", new RegExp(String.raw`\.ownership\s*\.\s*${WRITE}\s*\(`)],
  ["nested write through an ownerships relation", new RegExp(String.raw`\bownerships\s*:\s*\{\s*${WRITE}\b`)],
  ["raw command on the Ownership collection", /(update|insert|delete|findAndModify|findandmodify)\s*:\s*["']Ownership["']/],
  ["mongodb driver on the Ownership collection", /collection\(\s*["']Ownership["']\s*\)/],
];

function productionFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "golden-master-out") continue;
      out.push(...productionFiles(p));
    } else if (/\.(ts|js)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
      out.push(p);
    }
  }
  return out;
}

describe("Ownership has one writer (ADR-004, Phase 0 step 6)", () => {
  const files = [...productionFiles(path.join(ROOT, "src")), ...productionFiles(path.join(ROOT, "scripts"))].map((f) =>
    path.relative(ROOT, f).split(path.sep).join("/"),
  );

  it("finds the files it scans", () => {
    expect(files).toContain(ONLY_WRITER);
    expect(files.length).toBeGreaterThan(100);
  });

  it("no file other than the core Ownership service writes Ownership", () => {
    const offenders: string[] = [];
    for (const file of files) {
      if (file === ONLY_WRITER || file in EXCEPTIONS) continue;
      const text = fs.readFileSync(path.join(ROOT, file), "utf8");
      for (const [what, re] of PATTERNS) if (re.test(text)) offenders.push(`${file}: ${what}`);
    }
    expect(offenders).toEqual([]);
    // The timeout, not the assertion: reading every file under src/ and scripts/ takes longer than
    // vitest's 5 s default once the whole folder runs in parallel. Its siblings in pm and assoc
    // (building-attachment-single-writer.test.ts) have carried 120 s since Brief 9 (RUN-DECISIONS
    // SW-10); this one was left at the default and tipped over when two suites were added beside it.
  }, 120_000);

  it("the core service does write it, and every exception still needs its exemption", () => {
    const writes = (file: string) => {
      const text = fs.readFileSync(path.join(ROOT, file), "utf8");
      return PATTERNS.some(([, re]) => re.test(text));
    };
    expect(writes(ONLY_WRITER)).toBe(true);
    for (const file of Object.keys(EXCEPTIONS)) expect(writes(file), `${file} no longer writes Ownership: delete its exception`).toBe(true);
  });

  it("the patterns catch each kind of write (self-test)", () => {
    const samples = [
      "await prisma.ownership.update({ where: { id } })",
      "await tx.ownership\n  .updateMany({})",
      "data: { ownerships: { create: { unitId } } }",
      'await db.$runCommandRaw({ update: "Ownership", updates: [] })',
      'mc.db().collection("Ownership")',
    ];
    for (const s of samples) expect(PATTERNS.some(([, re]) => re.test(s)), s).toBe(true);
    expect(PATTERNS.some(([, re]) => re.test("await prisma.ownership.findMany({})"))).toBe(false);
  });
});
