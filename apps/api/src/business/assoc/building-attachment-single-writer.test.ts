import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * Brief 16 item 4: assoc's building attachment service is the only writer of
 * `AssocBuildingAttachment` (`assoc_building_attachments`) and of its two child tables,
 * `AssocSharedPart` (`assoc_shared_parts`) and `AssocCommitteeMember` (`assoc_committee_members`),
 * so the rules it goes through cannot be bypassed:
 *   - one open period per Building, in any Association, and no overlap with a closed one
 *     (core building-roles.ts);
 *   - no row of the three is ever deleted: a period, a shared part and a term of office end by
 *     effectiveTo, and an attachment's Building, Association and start date are never edited.
 * The same scan as the Association single-writer test (assoc-single-writer.test.ts). The tables have
 * no declared relation (ADR-020), so there is no nested write to look for.
 */

const ROOT = path.resolve(__dirname, "..", "..", "..");
const ONLY_WRITER = "src/business/assoc/building-attachment.service.ts";
const WRITE = String.raw`(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)`;
const DELETE = String.raw`(delete|deleteMany)`;
const MODELS = [
  { delegate: "assocBuildingAttachment", collection: "assoc_building_attachments" },
  { delegate: "assocSharedPart", collection: "assoc_shared_parts" },
  { delegate: "assocCommitteeMember", collection: "assoc_committee_members" },
];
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

describe("AssocBuildingAttachment, AssocSharedPart and AssocCommitteeMember have one writer (Brief 16 item 4)", () => {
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

  it("the service writes the attachment, deletes none of the three, and never edits an attachment's Building, Association, Company or start date", () => {
    const src = text(ONLY_WRITER);
    expect(/\.assocBuildingAttachment\s*\.\s*create\s*\(/.test(src)).toBe(true);
    expect(DELETES.filter(([, re]) => re.test(src)).map(([w]) => w)).toEqual([]);
    // Every attachment update written inline: its data never names the row's identity or its start.
    const updates = [...src.matchAll(/assocBuildingAttachment\s*\.\s*(update|updateMany|upsert)\s*\(\{[^]*?data: (\{[^;]*?\})\s*\}\)/g)];
    expect(updates.length).toBeGreaterThanOrEqual(1);
    for (const u of updates) expect(u[2]).not.toMatch(/\b(buildingId|associationId|companyId|effectiveFrom)\b/);
    // The close is the detach core's detachBuildingRole calls: effectiveTo and who.
    expect(updates.some((u) => u[1] === "update" && /^\{ effectiveTo, openSlot: id, detachedById: [^}]*\}$/.test(u[2]))).toBe(true);
    // Ledger review F1: the open row takes the slot, and only the close gives it up (to the row id).
    expect(src).toMatch(/effectiveTo: null,\s*openSlot: OPEN_SLOT,/);
    expect(src.match(/openSlot:/g)).toHaveLength(2);
  });

  it("the patterns catch each kind of write (self-test)", () => {
    for (const s of [
      "await tx.assocBuildingAttachment.create({})",
      "await db.assocSharedPart\n .deleteMany({})",
      "await db.assocCommitteeMember.updateMany({})",
      'db.$runCommandRaw({ delete: "assoc_shared_parts" })',
      'mc.db().collection("assoc_committee_members")',
    ]) {
      expect(PATTERNS.some(([, re]) => re.test(s)), s).toBe(true);
    }
    expect(PATTERNS.some(([, re]) => re.test("await db.assocBuildingAttachment.findMany({})"))).toBe(false);
  });
});
