import { describe, expect, it } from "vitest";
import { readSourceFiles } from "@/architecture/load-repo";
import { CODE_AREA_MAP, makeAreaResolver } from "@/architecture/code-area-map";
import { capabilityOfBookRef, MODULE_CATALOGUE, SWITCHED_CAPABILITIES } from "./catalogue";

/**
 * The catalogue names the traces each switched Module leaves in platform records (audit entity types,
 * SMS related types) and books (its Book prefix), so platform can hide them without importing the
 * Module. This proves the list is complete: it scans the Module's own code (every file the code map
 * puts in the Module) for the values it writes, and fails on one the catalogue does not name.
 */
const files = readSourceFiles();
const areaOf = makeAreaResolver(CODE_AREA_MAP);

function written(area: string): { audit: Set<string>; sms: Set<string> } {
  const audit = new Set<string>();
  const sms = new Set<string>();
  for (const f of files.filter((x) => areaOf(x.path) === area)) {
    // createAuditLog({ entityType: "X" }), AuditLogger.log({ entityType: EntityType.X }), and sales' audit(req, c, "ACTION", "X", ...)
    for (const m of f.text.matchAll(/entityType:\s*(?:EntityType\.([A-Z_]+)|["']([A-Z_]+)["'])/g)) audit.add(m[1] ?? m[2]);
    for (const m of f.text.matchAll(/\baudit\(\s*req\s*,\s*\w+\s*,\s*["'][A-Z_]+["']\s*,\s*["']([A-Z_]+)["']/g)) audit.add(m[1]);
    // SMS / message "related" types: an exported RELATED_ENTITY_* constant, or a literal.
    for (const m of f.text.matchAll(/RELATED_ENTITY_[A-Z_]+\s*=\s*["']([A-Z_]+)["']/g)) sms.add(m[1]);
    for (const m of f.text.matchAll(/relatedEntityType:\s*["']([A-Z_]+)["']/g)) sms.add(m[1]);
  }
  return { audit, sms };
}

describe("the module catalogue names every trace a switched Module writes", () => {
  for (const cap of SWITCHED_CAPABILITIES) {
    it(`${cap}: audit entity types and SMS related types`, () => {
      const w = written(cap);
      expect([...w.audit].filter((t) => !MODULE_CATALOGUE[cap].auditEntityTypes.includes(t))).toEqual([]);
      expect([...w.sms].filter((t) => !MODULE_CATALOGUE[cap].smsRelatedEntityTypes.includes(t))).toEqual([]);
    });
  }

  it("finds what it is looking for (the scan is not vacuous)", () => {
    expect([...written("assoc").audit]).toContain("ASSOCIATION");
    expect([...written("assoc").sms]).toContain("ASSOC_ASSOCIATION");
    expect([...written("sales").audit].sort()).toEqual(["SALES_BUILDING_ATTACHMENT", "SALES_INVENTORY_ITEM", "SALES_LISTING"]);
  });

  it("the association Book prefix is the one books writes (association-accounts.ts)", () => {
    const text = files.find((f) => f.path === "src/services/books/association-accounts.ts")!.text;
    expect(text).toMatch(/`assoc:\$\{/);
    expect(capabilityOfBookRef("assoc:665f0000000000000000b001")).toBe("assoc");
    expect(capabilityOfBookRef(null)).toBeNull();
    expect(capabilityOfBookRef("someday:1")).toBe("unknown");
  });

  it("pm is catalogued but not switched (ADR-027)", () => {
    expect(MODULE_CATALOGUE.pm.switched).toBe(false);
    expect(SWITCHED_CAPABILITIES).toEqual(["assoc", "sales"]);
  });
});
