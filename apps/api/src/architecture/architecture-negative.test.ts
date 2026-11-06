/**
 * Permanent negative tests: the architecture checker must FAIL on each kind of
 * violation. Each runs the checker over an in-memory, modified copy of the real
 * schema (or in-memory source files), never touching the files on disk.
 */
import { describe, expect, it } from "vitest";
import { AREA_REGISTER, OPAQUE_REFERENCE_MODELS } from "./area-register";
import { checkCode } from "./code-check";
import { CODE_AREA_MAP, globToRegExp, makeAreaResolver } from "./code-area-map";
import mirrorSnapshot from "./core-mirror-snapshot.json";
import { KNOWN_SCHEMA_VIOLATIONS } from "./known-violations";
import { readSchema } from "./load-repo";
import { parsePrismaSchema } from "./prisma-schema";
import { checkSchema, resolveIdFieldTarget } from "./schema-check";

const REAL_SCHEMA = readSchema();

/** Insert field lines just before the closing brace of `model <name> {`. */
function addToModel(schema: string, model: string, ...lines: string[]): string {
  const start = schema.search(new RegExp(`^model ${model} \\{`, "m"));
  if (start < 0) throw new Error(`no model ${model}`);
  const end = schema.indexOf("\n}", start);
  return `${schema.slice(0, end)}\n  ${lines.join("\n  ")}${schema.slice(end)}`;
}

/** Remove the one line matching `pattern` inside `model <name> { ... }`. */
function removeFromModel(schema: string, model: string, pattern: RegExp): string {
  const start = schema.search(new RegExp(`^model ${model} \\{`, "m"));
  if (start < 0) throw new Error(`no model ${model}`);
  const end = schema.indexOf("\n}", start);
  const lines = schema.slice(start, end).split("\n");
  const hits = lines.filter((l) => pattern.test(l));
  if (hits.length !== 1) throw new Error(`expected one line matching ${pattern} in ${model}, found ${hits.length}`);
  return schema.slice(0, start) + lines.filter((l) => !pattern.test(l)).join("\n") + schema.slice(end);
}

const run = (schemaText: string, overrides: Partial<Parameters<typeof checkSchema>[0]> = {}) =>
  checkSchema({ schemaText, register: AREA_REGISTER, allowlist: KNOWN_SCHEMA_VIOLATIONS, mirrorSnapshot, opaqueReferenceModels: OPAQUE_REFERENCE_MODELS, ...overrides });

describe("schema checker on today's schema", () => {
  it("passes", () => {
    expect(run(REAL_SCHEMA).failures).toEqual([]);
  });
});

describe("(a) a stored link from a core model to a pm model", () => {
  it("fails when a core Unit gains a relation that stores a Lease id", () => {
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "Unit", 'currentLeaseId String? @db.ObjectId', 'currentLease Lease? @relation("UnitCurrentLease", fields: [currentLeaseId], references: [id], onDelete: NoAction, onUpdate: NoAction)'),
      "Lease",
      'currentForUnits Unit[] @relation("UnitCurrentLease")',
    );
    const result = run(edited);
    expect(result.newViolations.map((v) => v.key)).toEqual(["Unit.currentLease -> Lease"]);
    expect(result.failures.join("\n")).toMatch(/New cross-area stored link: Unit\.currentLease -> Lease \(core -> pm\)/);
  });

  it("fails when a core Building gains a bare leaseId ObjectId with no declared relation", () => {
    const result = run(addToModel(REAL_SCHEMA, "Building", "leaseId String? @db.ObjectId"));
    expect(result.failures.join("\n")).toMatch(/New cross-area implied link: Building\.leaseId -> Lease \(core -> pm\)/);
  });

  it("does not flag the pm side holding a link to core", () => {
    const result = run(addToModel(addToModel(REAL_SCHEMA, "Lease", 'previousUnitId String? @db.ObjectId', 'previousUnit Unit? @relation("LeasePreviousUnit", fields: [previousUnitId], references: [id], onDelete: NoAction, onUpdate: NoAction)'), "Unit", 'previousLeases Lease[] @relation("LeasePreviousUnit")'));
    expect(result.newViolations).toEqual([]);
    // ...but the core-side back-relation is a new mirror (b).
    expect(result.newMirrors).toEqual(["Unit.previousLeases"]);
  });
});

describe("(b) a new mirror list on a core model", () => {
  it("fails when Unit gains a back-relation list not in the snapshot", () => {
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "StaffAssignment", 'unitId String? @db.ObjectId', 'unit Unit? @relation("StaffAssignmentUnit", fields: [unitId], references: [id])'),
      "Unit",
      'staffAssignments StaffAssignment[] @relation("StaffAssignmentUnit")',
    );
    const result = run(edited);
    expect(result.newViolations).toEqual([]); // pm -> core is allowed
    expect(result.failures).toEqual([expect.stringMatching(/Core model gained a mirror list not in the snapshot: Unit\.staffAssignments -> StaffAssignment/)]);
  });

  it("tells you to delete a snapshot entry whose mirror is gone, and passes once it is deleted", () => {
    // Remove both ends of the relation so the edited schema stays valid Prisma.
    let edited = removeFromModel(REAL_SCHEMA, "Unit", /^\s+supplyUsages\s+InventoryUsage\[\]/);
    edited = removeFromModel(edited, "InventoryUsage", /^\s+unit\s+Unit\?\s+@relation\("SupplyUsageUnit"/);
    expect(run(edited).failures).toEqual([
      expect.stringMatching(/Snapshot lists core mirror Unit\.supplyUsages -> InventoryUsage, which no longer exists\. Delete that line/),
    ]);
    const { ["Unit.supplyUsages"]: _gone, ...trimmed } = mirrorSnapshot as Record<string, string>;
    expect(run(edited, { mirrorSnapshot: trimmed }).failures).toEqual([]);
  });
});

describe("(c) register and schema disagree", () => {
  it("fails when a model is in the schema but not in the register", () => {
    const edited = `${REAL_SCHEMA}\nmodel Brand {\n  id   String @id @default(auto()) @map("_id") @db.ObjectId\n  name String\n}\n`;
    expect(run(edited).failures).toEqual([expect.stringMatching(/Model Brand is in schema\.prisma but not in the area register/)]);
  });

  it("fails when the register lists a model the schema no longer has", () => {
    const register = [...AREA_REGISTER, { model: "Ghost", area: "core" as const, collection: "Ghost", basis: "test" }];
    expect(run(REAL_SCHEMA, { register }).failures).toEqual([expect.stringMatching(/Register lists Ghost, but schema\.prisma has no such model/)]);
  });

  it("fails when a model's collection name changes (ADR-021)", () => {
    const edited = REAL_SCHEMA.replace('@@map("email_templates")', '@@map("platform_email_templates_v2")');
    expect(run(edited).failures.join("\n")).toMatch(/EmailTemplate is stored in "email_templates", but the schema maps it to "platform_email_templates_v2"/);
  });
});

describe("shrink-only schema allowlist", () => {
  it("fails when an allowlisted violation has been fixed but its entry is still listed", () => {
    // Model the step-10 fix of ADR-014: Document loses its lease link entirely.
    let edited = removeFromModel(REAL_SCHEMA, "Document", /^\s+lease\s+Lease\?/);
    edited = removeFromModel(edited, "Document", /^\s+leaseId\s+String\?/);
    edited = removeFromModel(edited, "Document", /^\s+@@index\(\[leaseId\]\)/);
    edited = removeFromModel(edited, "Lease", /^\s+documents\s+Document\[\]/);
    expect(run(edited).failures).toEqual([expect.stringMatching(/Allowlisted schema violation no longer exists: Document\.lease -> Lease\. Delete it/)]);
  });
});

describe("audit log stays opaque (ADR-019)", () => {
  it("fails when AuditLog declares a relation", () => {
    const edited = addToModel(addToModel(REAL_SCHEMA, "AuditLog", 'unitId String? @db.ObjectId', 'unit Unit? @relation("AuditUnit", fields: [unitId], references: [id])'), "Unit", 'auditLogs AuditLog[] @relation("AuditUnit")');
    const text = run(edited).failures.join("\n");
    expect(text).toMatch(/AuditLog\.unit declares a relation to Unit/);
    expect(text).toMatch(/New cross-area stored link: AuditLog\.unit -> Unit \(platform -> core\)/);
  });
});

describe("(d) code in a core-mapped location", () => {
  const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
  const coreMirrors = run(REAL_SCHEMA).coreMirrors;
  const check = (files: { path: string; text: string }[], allowlist: { key: string; reason: string }[] = []) =>
    checkCode({ files, areaOfFile: makeAreaResolver(CODE_AREA_MAP), areaOfModel, coreMirrors, allowlist });

  it("fails when it accesses a pm model through a Prisma delegate", () => {
    const result = check([{ path: "src/controller/admin/unit/NewUnitThing.ts", text: 'import prisma from "@/lib/prisma";\nexport const f = () =>\n  prisma.lease\n    .findMany({ where: {} });\n' }]);
    expect(result.failures).toEqual([expect.stringMatching(/src\/controller\/admin\/unit\/NewUnitThing\.ts:3 \(core\) uses the Lease model \(pm\)/)]);
  });

  it("fails for a transaction client and for a future src/areas/core file too", () => {
    const result = check([
      { path: "src/areas/core/unit.service.ts", text: "export async function g(tx: any) { return tx.tenant.count({}); }" },
      { path: "src/areas/core/other.ts", text: 'import { x } from "../pm/lease";\nexport const y = x;' },
      { path: "src/areas/pm/lease.ts", text: "export const x = 1;" },
    ]);
    expect(result.newViolations.map((v) => v.key).sort()).toEqual(["src/areas/core/other.ts -> import:src/areas/pm/lease.ts", "src/areas/core/unit.service.ts -> model:Tenant"]);
  });

  it("fails when core code loads module records through a core mirror list", () => {
    const result = check([{ path: "src/areas/core/u.ts", text: "export const q = (db: any) => db.unit.findMany({ include: { leases: true } });" }]);
    expect(result.newViolations.map((v) => v.key)).toEqual(["src/areas/core/u.ts -> mirror:Unit.leases"]);
  });

  it("ignores comments and lets pm code read core", () => {
    const result = check([
      { path: "src/areas/core/c.ts", text: "// prisma.lease.findMany()\n/* tx.invoice.create() */\nexport const s = 'prisma.lease.findMany()';" },
      { path: "src/areas/pm/p.ts", text: "export const q = (db: any) => db.unit.findMany({});" },
    ]);
    expect(result.failures).toEqual([]);
  });

  it("fails when an allowlisted code violation no longer exists", () => {
    const result = check([{ path: "src/areas/core/c.ts", text: "export const n = 1;" }], [{ key: "src/areas/core/c.ts -> model:Lease", reason: "test" }]);
    expect(result.failures).toEqual([expect.stringMatching(/Allowlisted code violation no longer exists/)]);
  });
});

describe("helpers", () => {
  it("resolves id-like scalars by their trailing words and leaves opaque ones alone", () => {
    const models = new Set(["Company", "Building", "Account", "User", "StockBatch"]);
    expect(resolveIdFieldTarget("parentCompanyId", models)).toBe("Company");
    expect(resolveIdFieldTarget("assignedBuildingIds", models)).toBe("Building");
    expect(resolveIdFieldTarget("defaultAccountId", models)).toBe("Account");
    expect(resolveIdFieldTarget("stockBatchId", models)).toBe("StockBatch");
    expect(resolveIdFieldTarget("createdById", models)).toBeUndefined();
    expect(resolveIdFieldTarget("sourceId", models)).toBeUndefined();
    expect(resolveIdFieldTarget("batchId", models)).toBeUndefined();
  });

  it("parses relation arguments, maps and comments", () => {
    const s = parsePrismaSchema(`
      /// doc
      model A {
        id  String @id @map("_id") // trailing
        bId String @db.ObjectId
        b   B      @relation("AB", fields: [bId], references: [id])
        /** block
            comment */
        @@map("a_things")
      }
      model B {
        id String @id
        as A[] @relation(name: "AB")
      }`);
    expect(s.models.get("A")?.collection).toBe("a_things");
    expect(s.models.get("A")?.fields.find((f) => f.name === "b")).toMatchObject({ relationName: "AB", relationFields: ["bId"], relationReferences: ["id"] });
    expect(s.models.get("B")?.fields.find((f) => f.name === "as")).toMatchObject({ isList: true, relationName: "AB" });
    expect(s.models.get("B")?.fields.find((f) => f.name === "as")?.relationFields).toBeUndefined();
  });

  it("matches globs by segment", () => {
    expect(globToRegExp("src/services/books/**").test("src/services/books/a/b.ts")).toBe(true);
    expect(globToRegExp("src/utils/unit-*.ts").test("src/utils/unit-access.ts")).toBe(true);
    expect(globToRegExp("src/utils/unit-*.ts").test("src/utils/x/unit-access.ts")).toBe(false);
  });
});
