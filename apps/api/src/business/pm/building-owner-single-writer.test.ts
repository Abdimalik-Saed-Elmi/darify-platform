import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * The building's owner (the owner's ruling of 18 November 2026, 21:10 section 5): pm's building
 * attachment service is the ONLY writer of `PmBuildingOwner` (`pm_building_owners`), so the rules it
 * goes through cannot be bypassed. The same scan as its sibling table's
 * (building-attachment-single-writer.test.ts), and it exists because the unique index is not enough:
 * the index holds "at most one OPEN row per building" and says nothing about an `update` that
 * rewrites a closed row's owner, or that puts a closed row's slot back to "OPEN".
 *
 * What the scan holds:
 *   - one open period per Building, a change closes the period on record and opens a new one, and the
 *     actor is the Company's administrator (core building-owner.ts, through its three callbacks);
 *   - no row is ever deleted;
 *   - a row's Building, Company, owner and start are never edited. The ONLY update is the close,
 *     which sets `effectiveTo`, the slot and who ended it - so who owned the building last March
 *     cannot be rewritten into somebody else, which is the whole reason the row is dated.
 *
 * The table has no declared relation (ADR-020), so there is no nested write to look for.
 */

const ROOT = path.resolve(__dirname, "..", "..", "..");
const ONLY_WRITER = "src/business/pm/building-attachment.service.ts";
const WRITE = String.raw`(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)`;
const DELETE = String.raw`(delete|deleteMany)`;
const MODEL = { delegate: "pmBuildingOwner", collection: "pm_building_owners" };
const patternsFor = (verbs: string): Array<[string, RegExp]> => [
  [`${MODEL.delegate} delegate write`, new RegExp(String.raw`\.${MODEL.delegate}\s*\.\s*${verbs}\s*\(`)],
  [`raw command on ${MODEL.collection}`, new RegExp(String.raw`(update|insert|delete|findAndModify|findandmodify)\s*:\s*["']${MODEL.collection}["']`)],
  [`mongodb driver on ${MODEL.collection}`, new RegExp(String.raw`collection\(\s*["']${MODEL.collection}["']\s*\)`)],
];
const PATTERNS = patternsFor(WRITE);
const DELETES = patternsFor(DELETE).slice(0, 1);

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

describe("PmBuildingOwner has one writer (the owner's ruling of 18 November 2026, 21:10 section 5)", () => {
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
    // The scan reads every file under src/ and scripts/, which takes longer than vitest's 5 s default
    // once a whole folder runs in parallel; its siblings have carried 120 s since Brief 9.
  }, 120_000);

  it("the service writes it, never deletes it, and never edits a row's owner, building, company or start", () => {
    const src = text(ONLY_WRITER);
    expect(/\.pmBuildingOwner\s*\.\s*create\s*\(/.test(src)).toBe(true);
    expect(DELETES.filter(([, re]) => re.test(src)).map(([w]) => w)).toEqual([]);
    const updates = [...src.matchAll(/pmBuildingOwner\s*\.\s*(update|updateMany|upsert)\s*\(\{[^]*?data: (\{[^;]*?\})\s*\}\)/g)];
    // Exactly one update exists: the close. It sets the end day, frees the slot and says who ended it.
    expect(updates.map((u) => [u[1], u[2]])).toEqual([["update", "{ effectiveTo, openSlot: id, endedByUserId: byUserId }"]]);
    for (const u of updates) expect(u[2]).not.toMatch(/\b(buildingId|companyId|ownerPersonId|effectiveFrom)\b/);
    // The open row takes the slot, and only the close gives it up (to the row's own id). Counted
    // inside THIS table's own writes: the same file writes `pm_building_attachments`, which has a slot
    // of its own, so a count over the whole file would be two tables added together.
    const creates = [...src.matchAll(/pmBuildingOwner\s*\.\s*create\s*\(\{[^]*?data: \{([^;]*?)\}\s*,?\s*\}\)/g)];
    expect(creates).toHaveLength(1);
    expect(creates[0][1]).toMatch(/effectiveTo: null, openSlot: OPEN_SLOT,/);
    expect([...creates.map((c) => c[1]), ...updates.map((u) => u[2])].filter((d) => /openSlot:/.test(d))).toHaveLength(2);
    // The three doors into it, and nothing else: the tick's first owner, a change, and the end.
    expect(src).toMatch(/export async function recordPmBuildingOwner\(/);
    expect(src).toMatch(/export async function changePmBuildingOwner\(/);
    expect(src).toMatch(/endBuildingOwner\(/);
  });

  /**
   * THE PAIR THE MARKER EXISTS TO MAKE IMPOSSIBLE (schema `BuildingOwnerOrigin`): an attachment row
   * saying RECORDED with no owner row behind it. Held statically here, as the field's own comment says
   * it is:
   *   - the period row's writer takes `ownerRecorded` as a PARAMETER and writes the constant nowhere,
   *     so a caller that opens a period without recording an owner cannot claim RECORDED;
   *   - the one caller that passes `ownerRecorded: true` is the one that writes the owner row, and both
   *     happen in the same function and so in the same transaction.
   * The runtime half is in building-attachment.bulk.test.ts ("a period opened without an owner says
   * NOT_ASKED") and at the route in routes/admin/building/pm-building-owner.test.ts.
   */
  it("RECORDED is never written beside no owner: the flag is a parameter, and its only true comes with the owner write", () => {
    const src = text(ONLY_WRITER);
    expect(src).toMatch(/ownerOrigin: args\.ownerRecorded \? "RECORDED" : "NOT_ASKED"/);
    // The WRITE takes it from the parameter and nowhere takes the constant: the other two mentions are
    // the read's own type and the read copying the row's value out (`ownerOrigin: p.ownerOrigin`).
    expect(src.match(/ownerOrigin: "RECORDED"/g)).toBeNull();
    expect(src.match(/ownerOrigin:/g)).toHaveLength(3);
    const trues = [...src.matchAll(/ownerRecorded: true/g)];
    expect(trues).toHaveLength(1);
    // That one `true` and the owner write are inside the same function body.
    const attach = src.slice(src.indexOf("export async function attachPmBuilding("), src.indexOf("export type ChangePmBuildingUnits"));
    expect(attach).toContain("ownerRecorded: true");
    expect(attach).toMatch(/await recordPmBuildingOwner\(/);
  });

  it("the patterns catch each kind of write (self-test)", () => {
    for (const s of [
      "await tx.pmBuildingOwner.create({})",
      "await db.pmBuildingOwner\n .deleteMany({})",
      'db.$runCommandRaw({ update: "pm_building_owners" })',
      'mc.db().collection("pm_building_owners")',
    ]) {
      expect(PATTERNS.some(([, re]) => re.test(s)), s).toBe(true);
    }
    expect(PATTERNS.some(([, re]) => re.test("await db.pmBuildingOwner.findMany({})"))).toBe(false);
  });
});
