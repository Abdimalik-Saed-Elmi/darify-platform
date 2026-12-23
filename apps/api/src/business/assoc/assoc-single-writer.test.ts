import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * Brief 8 B: the Association service is the only writer of the role table (AssocUnit) and of
 * Participation Quotas, so the two rules it enforces cannot be bypassed:
 *   - quotas in force always sum to exactly 10000 and cover exactly the attached Units;
 *   - no role or quota row is ever deleted, and a quota row's basis points are never edited.
 * Same scan as the Ownership single-writer test (ownership-single-writer.test.ts). It also pins
 * that the service itself never deletes, and never updates a quota row by id (only closes them).
 */

const ROOT = path.resolve(__dirname, "..", "..", "..");
const ONLY_WRITER = "src/business/assoc/association.service.ts";
const WRITE = String.raw`(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)`;
const DELETE = String.raw`(delete|deleteMany)`;
const MODELS = [
  { delegate: "assocUnit", relation: "assocUnits", collection: "assoc_units" },
  { delegate: "participationQuota", relation: "participationQuotas", collection: "assoc_quotas" },
];
const patternsFor = (m: (typeof MODELS)[number], verbs: string): Array<[string, RegExp]> => [
  [`${m.delegate} delegate write`, new RegExp(String.raw`\.${m.delegate}\s*\.\s*${verbs}\s*\(`)],
  [`nested write through ${m.relation}`, new RegExp(String.raw`\b${m.relation}\s*:\s*\{\s*${verbs}\b`)],
  [`raw command on ${m.collection}`, new RegExp(String.raw`(update|insert|delete|findAndModify|findandmodify)\s*:\s*["']${m.collection}["']`)],
  [`mongodb driver on ${m.collection}`, new RegExp(String.raw`collection\(\s*["']${m.collection}["']\s*\)`)],
];
const PATTERNS = MODELS.flatMap((m) => patternsFor(m, WRITE));
const DELETES = MODELS.flatMap((m) => patternsFor(m, DELETE).slice(0, 2));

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

describe("AssocUnit and ParticipationQuota have one writer (brief 8 B)", () => {
  const files = [...productionFiles(path.join(ROOT, "src")), ...productionFiles(path.join(ROOT, "scripts"))].map((f) => path.relative(ROOT, f).split(path.sep).join("/"));
  const text = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

  it("no other file writes them", () => {
    const offenders: string[] = [];
    for (const file of files) {
      if (file === ONLY_WRITER) continue;
      const src = text(file);
      for (const [what, re] of PATTERNS) if (re.test(src)) offenders.push(`${file}: ${what}`);
    }
    expect(offenders).toEqual([]);
  }, 120_000);

  it("the service writes both, deletes neither, and edits a quota row only to close it", () => {
    const src = text(ONLY_WRITER);
    expect(PATTERNS.filter(([, re]) => re.test(src)).length).toBeGreaterThanOrEqual(2);
    expect(DELETES.filter(([, re]) => re.test(src)).map(([w]) => w)).toEqual([]);
    // The only quota update is the close: updateMany setting effectiveTo alone.
    const quotaUpdates = src.match(/participationQuota\s*\.\s*(update|updateMany|upsert)\s*\([^;]*;/g) ?? [];
    expect(quotaUpdates).toHaveLength(1);
    expect(quotaUpdates[0]).toMatch(/updateMany\(\{ where: \{ associationId: association\.id, \.\.\.OPEN \}, data: \{ effectiveTo: at \} \}\)/);
    // The only role update is the detach (core's detachUnitRole calls it): its data sets effectiveTo
    // and who, never unitId or effectiveFrom.
    const roleUpdates = [...src.matchAll(/assocUnit\s*\.\s*(update|updateMany|upsert)\s*\(\{[^]*?data: (\{[^}]*\})/g)];
    expect(roleUpdates).toHaveLength(1);
    expect(roleUpdates[0][1]).toBe("update");
    expect(roleUpdates[0][2]).toMatch(/^\{ effectiveTo, detachedById: [^}]*\}$/);
    expect(roleUpdates[0][2]).not.toMatch(/unitId|effectiveFrom/);
  });

  it("the patterns catch each kind of write (self-test)", () => {
    for (const s of ["await tx.assocUnit.create({})", "await db.participationQuota\n .deleteMany({})", 'db.$runCommandRaw({ delete: "assoc_quotas" })', 'mc.db().collection("assoc_units")']) {
      expect(PATTERNS.some(([, re]) => re.test(s)), s).toBe(true);
    }
    expect(PATTERNS.some(([, re]) => re.test("await db.participationQuota.findMany({})"))).toBe(false);
  });
});
