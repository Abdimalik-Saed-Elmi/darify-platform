import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * Brief 16 item 4: pm's building attachment service is the only writer of `PmBuildingAttachment`
 * (`pm_building_attachments`), so the rules it goes through cannot be bypassed:
 *   - one open period per Building, no overlap with a closed one (core building-roles.ts);
 *   - no row is ever deleted, and a row's Building and Company are never edited;
 *   - a row's start date is edited by ONE write only: Brief 19's recorded correction
 *     (`changePmBuildingStart`; the owner's ruling of 13 November 2026, "CHANGE START DATE").
 * The same scan as the Association single-writer test (src/business/assoc/assoc-single-writer.test.ts).
 * The table has no declared relation (ADR-020), so there is no nested write to look for.
 */

const ROOT = path.resolve(__dirname, "..", "..", "..");
const ONLY_WRITER = "src/business/pm/building-attachment.service.ts";
const WRITE = String.raw`(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)`;
const DELETE = String.raw`(delete|deleteMany)`;
const MODELS = [{ delegate: "pmBuildingAttachment", collection: "pm_building_attachments" }];
const patternsFor = (m: (typeof MODELS)[number], verbs: string): Array<[string, RegExp]> => [
  [`${m.delegate} delegate write`, new RegExp(String.raw`\.${m.delegate}\s*\.\s*${verbs}\s*\(`)],
  [`raw command on ${m.collection}`, new RegExp(String.raw`(update|insert|delete|findAndModify|findandmodify)\s*:\s*["']${m.collection}["']`)],
  [`mongodb driver on ${m.collection}`, new RegExp(String.raw`collection\(\s*["']${m.collection}["']\s*\)`)],
];
const PATTERNS = MODELS.flatMap((m) => patternsFor(m, WRITE));
const DELETES = MODELS.flatMap((m) => patternsFor(m, DELETE).slice(0, 1));

function productionFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "golden-master-out") continue;
      out.push(...productionFiles(p));
    } else if (/\.(ts|js)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) out.push(p);
  }
  return out;
}

describe("PmBuildingAttachment has one writer (Brief 16 item 4)", () => {
  const files = [...productionFiles(path.join(ROOT, "src")), ...productionFiles(path.join(ROOT, "scripts"))].map((f) => path.relative(ROOT, f).split(path.sep).join("/"));
  const text = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

  it("no other file writes it", () => {
    const offenders: string[] = [];
    for (const file of files) {
      if (file === ONLY_WRITER) continue;
      const src = text(file);
      for (const [what, re] of PATTERNS) if (re.test(src)) offenders.push(`${file}: ${what}`);
    }
    expect(offenders).toEqual([]);
  }, 120_000);

  it("the service writes it, never deletes, never edits a row's Building or Company, and edits its start date in one place only", () => {
    const src = text(ONLY_WRITER);
    expect(/\.pmBuildingAttachment\s*\.\s*create\s*\(/.test(src)).toBe(true);
    expect(DELETES.filter(([, re]) => re.test(src)).map(([w]) => w)).toEqual([]);
    // Every update written inline: its data never names the row's identity or its start.
    const updates = [...src.matchAll(/pmBuildingAttachment\s*\.\s*(update|updateMany|upsert)\s*\(\{[^]*?data: (\{[^;]*?\})\s*\}\)/g)];
    expect(updates.length).toBeGreaterThanOrEqual(1);
    for (const u of updates) expect(u[2]).not.toMatch(/\b(buildingId|companyId)\b/);
    // Brief 19: the start date is written by exactly one update, the correction, and by nothing else
    // with it: that write sets the start and only the start.
    const startEdits = updates.filter((u) => /\beffectiveFrom\b/.test(u[2]));
    expect(startEdits.map((u) => [u[1], u[2]])).toEqual([["update", "{ effectiveFrom: to }"]]);
    expect(src).toMatch(/export async function changePmBuildingStart\(/);
    // The close is the detach core's detachBuildingRole calls: effectiveTo and who.
    expect(updates.some((u) => u[1] === "update" && /^\{ effectiveTo, openSlot: id, /.test(u[2]))).toBe(true);
    // Ledger review F1: the open row takes the slot, and only the close gives it up (to the row id).
    // Counted inside THIS table's own writes: since 19 November 2026 the same file writes the
    // building's owner (`pm_building_owners`), whose rows carry a slot of their own under their own
    // index, and a count over the whole file would have been two tables added together. That table has
    // its own pin (building-owner-single-writer.test.ts).
    const creates = [...src.matchAll(/pmBuildingAttachment\s*\.\s*create\s*\(\{[^]*?data: \{([^;]*?)\}\s*,?\s*\}\)/g)];
    expect(creates).toHaveLength(1);
    expect(creates[0][1]).toMatch(/effectiveTo: null,\s*openSlot: OPEN_SLOT,/);
    const slotWrites = [...creates.map((c) => c[1]), ...updates.map((u) => u[2])].filter((d) => /openSlot:/.test(d));
    expect(slotWrites).toHaveLength(2);
  });

  it("the patterns catch each kind of write (self-test)", () => {
    for (const s of ["await tx.pmBuildingAttachment.create({})", "await db.pmBuildingAttachment\n .deleteMany({})", 'db.$runCommandRaw({ delete: "pm_building_attachments" })', 'mc.db().collection("pm_building_attachments")']) {
      expect(PATTERNS.some(([, re]) => re.test(s)), s).toBe(true);
    }
    expect(PATTERNS.some(([, re]) => re.test("await db.pmBuildingAttachment.findMany({})"))).toBe(false);
  });
});
