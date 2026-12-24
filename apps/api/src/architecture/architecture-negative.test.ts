/**
 * Permanent negative tests: the architecture checker must FAIL on each kind of
 * violation. Each runs the checker over an in-memory, modified copy of the real
 * schema (or in-memory source files), never touching the files on disk.
 */
import { describe, expect, it } from "vitest";
import { ALLOWED_READS, ruleInvariantFailures } from "./areas";
import { AREA_REGISTER, OPAQUE_REFERENCE_MODELS, RESERVED_PLACEMENTS } from "./area-register";
import { checkCode } from "./code-check";
import { CODE_AREA_MAP, globToRegExp, makeAreaResolver, unmappedMachineryFiles } from "./code-area-map";
import mirrorSnapshot from "./mirror-snapshot.json";
import { KNOWN_SCHEMA_VIOLATIONS } from "./known-violations";
import { readSchema, readSourceFiles } from "./load-repo";
import { OPAQUE_REFERENCE_FIELDS } from "./opaque-references";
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
  checkSchema({
    schemaText,
    register: AREA_REGISTER,
    allowlist: KNOWN_SCHEMA_VIOLATIONS,
    mirrorSnapshot,
    opaqueReferenceModels: OPAQUE_REFERENCE_MODELS,
    reservedPlacements: RESERVED_PLACEMENTS,
    opaqueReferenceFields: OPAQUE_REFERENCE_FIELDS,
    ...overrides,
  });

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
    expect(text).toMatch(/New cross-area stored link: AuditLog\.unit -> Unit \(kernel -> core\)/);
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

  it("fails for a transaction client and for a future src/business/core file too", () => {
    const result = check([
      { path: "src/business/core/unit.service.ts", text: "export async function g(tx: any) { return tx.tenant.count({}); }" },
      { path: "src/business/core/other.ts", text: 'import { x } from "../pm/lease";\nexport const y = x;' },
      { path: "src/business/pm/lease.ts", text: "export const x = 1;" },
    ]);
    expect(result.newViolations.map((v) => v.key).sort()).toEqual(["src/business/core/other.ts -> import:src/business/pm/lease.ts", "src/business/core/unit.service.ts -> model:Tenant"]);
  });

  it("fails when core code loads module records through a core mirror list", () => {
    const result = check([{ path: "src/business/core/u.ts", text: "export const q = (db: any) => db.unit.findMany({ include: { leases: true } });" }]);
    expect(result.newViolations.map((v) => v.key)).toEqual(["src/business/core/u.ts -> mirror:Unit.leases"]);
  });

  it("ignores comments and lets pm code read core", () => {
    const result = check([
      { path: "src/business/core/c.ts", text: "// prisma.lease.findMany()\n/* tx.invoice.create() */\nexport const s = 'prisma.lease.findMany()';" },
      { path: "src/business/pm/p.ts", text: "export const q = (db: any) => db.unit.findMany({});" },
    ]);
    expect(result.failures).toEqual([]);
  });

  it("fails when an allowlisted code violation no longer exists", () => {
    const result = check([{ path: "src/business/core/c.ts", text: "export const n = 1;" }], [{ key: "src/business/core/c.ts -> model:Lease", reason: "test" }]);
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

// ------------------------------------------------------------------ ADR-041

/** A bare model block for a test-only model. */
const model = (name: string, ...lines: string[]) => `\nmodel ${name} {\n  id String @id @default(auto()) @map("_id") @db.ObjectId\n  ${lines.join("\n  ")}\n}\n`;
const reg = (name: string, area: (typeof AREA_REGISTER)[number]["area"]) => ({ model: name, area, collection: name, basis: "test" });

describe("ADR-041(c), (d): Modules, Shared Capabilities and the empty assoc and sales areas", () => {
  const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
  const coreMirrors = run(REAL_SCHEMA).coreMirrors;
  const check = (files: { path: string; text: string }[]) => checkCode({ files, areaOfFile: makeAreaResolver(CODE_AREA_MAP), areaOfModel, coreMirrors, allowlist: [] });
  const target = { path: "src/business/sales/instalment.ts", text: "export const i = 1;" };

  it("fails when assoc code imports sales code", () => {
    const result = check([{ path: "src/business/assoc/levy.ts", text: 'import { i } from "../sales/instalment";\nexport const l = i;' }, target]);
    expect(result.failures).toEqual([expect.stringMatching(/src\/business\/assoc\/levy\.ts:1 \(assoc\) imports src\/business\/sales\/instalment\.ts \(sales\)\. assoc may not read sales/)]);
  });

  it("fails when sales code uses a pm model", () => {
    const result = check([{ path: "src/business/sales/s.ts", text: "export const q = (db: any) => db.lease.findMany({});" }]);
    expect(result.failures).toEqual([expect.stringMatching(/\(sales\) uses the Lease model \(pm\)\. sales may not read pm/)]);
  });

  it("fails when pm code imports assoc code", () => {
    const result = check([
      { path: "src/services/lease.service.ts", text: 'import { a } from "@/business/assoc/levy";\nexport const b = a;' },
      { path: "src/business/assoc/levy.ts", text: "export const a = 1;" },
    ]);
    expect(result.failures).toEqual([expect.stringMatching(/src\/services\/lease\.service\.ts:1 \(pm\) imports src\/business\/assoc\/levy\.ts \(assoc\)\. pm may not read assoc/)]);
  });

  it("still fails when stock code uses a pm model", () => {
    const result = check([{ path: "src/services/stock/new-thing.ts", text: "export const q = (tx: any) => tx.lease.count({});" }]);
    expect(result.failures).toEqual([expect.stringMatching(/\(stock\) uses the Lease model \(pm\)\. stock may not read pm/)]);
  });

  it("still fails when hr code uses a pm model", () => {
    const result = check([{ path: "src/services/hrm/new-thing.ts", text: "export const q = (prisma: any) => prisma.tenant.findMany({});" }]);
    expect(result.failures).toEqual([expect.stringMatching(/\(hr\) uses the Tenant model \(pm\)\. hr may not read pm/)]);
  });

  it("still fails when stock code uses an hr model (stock <-> hr undecided, restrictive)", () => {
    const result = check([{ path: "src/services/stock/x.ts", text: "export const q = (db: any) => db.employee.findMany({});" }]);
    expect(result.failures).toEqual([expect.stringMatching(/\(stock\) uses the Employee model \(hr\)\. stock may not read hr/)]);
  });

  it("lets pm, assoc, sales, utility and shop read stock and hr", () => {
    const text = "export const q = (db: any) => Promise.all([db.supplier.findMany({}), db.employee.findMany({})]);";
    const result = check(["src/business/pm/a.ts", "src/business/assoc/a.ts", "src/business/sales/a.ts", "src/business/utility/a.ts", "src/business/shop/a.ts"].map((path) => ({ path, text })));
    expect(result.violations).toEqual([]);
  });

  it("fails on schema links assoc -> sales, sales -> pm and pm -> assoc", () => {
    const edited = addToModel(`${REAL_SCHEMA}${model("AssocLevy", "salesInstalmentId String? @db.ObjectId")}${model("SalesInstalment", "leaseId String? @db.ObjectId")}`, "Lease", "assocLevyId String? @db.ObjectId");
    const result = run(edited, { register: [...AREA_REGISTER, reg("AssocLevy", "assoc"), reg("SalesInstalment", "sales")] });
    expect(result.newViolations.map((v) => `${v.key} (${v.fromArea} -> ${v.toArea})`).sort()).toEqual([
      "AssocLevy.salesInstalmentId -> SalesInstalment (assoc -> sales)",
      "Lease.assocLevyId -> AssocLevy (pm -> assoc)",
      "SalesInstalment.leaseId -> Lease (sales -> pm)",
    ]);
  });

  it("rule invariants fail when the table is loosened", () => {
    expect(ruleInvariantFailures({ ...ALLOWED_READS, stock: [...ALLOWED_READS.stock, "pm"] })).toEqual([expect.stringMatching(/^stock may read pm, but a Shared Capability may not read a Module/)]);
    expect(ruleInvariantFailures({ ...ALLOWED_READS, hr: [...ALLOWED_READS.hr, "stock"] })).toEqual([expect.stringMatching(/^hr may read stock, but stock <-> hr is not decided/)]);
    expect(ruleInvariantFailures({ ...ALLOWED_READS, pm: [...ALLOWED_READS.pm, "assoc"] })).toEqual([expect.stringMatching(/^pm may read assoc, but a Module never reads another Module/)]);
    expect(ruleInvariantFailures({ ...ALLOWED_READS, assoc: [...ALLOWED_READS.assoc, "sales"] })).toEqual([expect.stringMatching(/^assoc may read sales/)]);
    expect(ruleInvariantFailures({ ...ALLOWED_READS, books: [...ALLOWED_READS.books, "pm"] })).toEqual([expect.stringMatching(/^books may read pm/)]);
    expect(ruleInvariantFailures({ ...ALLOWED_READS, platform: [...ALLOWED_READS.platform, "pm"] })).toEqual([expect.stringMatching(/^platform may read pm, but platform reads only kernel and core/)]);
    expect(ruleInvariantFailures({ ...ALLOWED_READS, core: [...ALLOWED_READS.core, "platform"] })).toEqual([expect.stringMatching(/^core may read platform, but core reads only kernel/)]);
    expect(ruleInvariantFailures({ ...ALLOWED_READS, kernel: ["core"] })).toEqual([expect.stringMatching(/^kernel may read core, but kernel reads nothing/)]);
    expect(ruleInvariantFailures({ ...ALLOWED_READS, pm: ALLOWED_READS.pm.filter((a) => a !== "kernel") })).toEqual([expect.stringMatching(/^pm may not read kernel/)]);
    expect(ruleInvariantFailures({ ...ALLOWED_READS, hr: [...ALLOWED_READS.hr, "billing"] })).toEqual([expect.stringMatching(/^hr may read billing/)]);
  });
});

describe("ADR-041(i): mirror lists on platform and books models are snapshotted", () => {
  it("fails when a platform model (Company) gains a mirror list not in the snapshot", () => {
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "Tenant", "probeCompanyId String? @db.ObjectId", 'probeCompany Company? @relation("TenantProbeCompany", fields: [probeCompanyId], references: [id], onDelete: NoAction, onUpdate: NoAction)'),
      "Company",
      'probeTenants Tenant[] @relation("TenantProbeCompany")',
    );
    const result = run(edited);
    expect(result.newViolations).toEqual([]); // pm -> platform is allowed
    expect(result.failures).toEqual([expect.stringMatching(/^Platform model gained a mirror list not in the snapshot: Company\.probeTenants -> Tenant\. ADR-020, ADR-041\(i\)/)]);
  });

  it("fails when a books model (JournalEntry) gains a mirror list not in the snapshot", () => {
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "Invoice", "probeJournalEntryId String? @db.ObjectId", 'probeJournalEntry JournalEntry? @relation("InvoiceProbeJournal", fields: [probeJournalEntryId], references: [id], onDelete: NoAction, onUpdate: NoAction)'),
      "JournalEntry",
      'probeInvoices Invoice[] @relation("InvoiceProbeJournal")',
    );
    const result = run(edited);
    expect(result.newViolations).toEqual([]); // pm -> books is allowed
    expect(result.failures).toEqual([expect.stringMatching(/^Books model gained a mirror list not in the snapshot: JournalEntry\.probeInvoices -> Invoice/)]);
  });

  it("still fails on a new core mirror with the core message", () => {
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "Invoice", "probeBuildingId String? @db.ObjectId", 'probeBuilding Building? @relation("InvoiceProbeBuilding", fields: [probeBuildingId], references: [id], onDelete: NoAction, onUpdate: NoAction)'),
      "Building",
      'probeInvoices Invoice[] @relation("InvoiceProbeBuilding")',
    );
    expect(run(edited).failures).toEqual([expect.stringMatching(/^Core model gained a mirror list not in the snapshot: Building\.probeInvoices -> Invoice\. ADR-020:/)]);
  });

  it("fails on a platform snapshot entry whose mirror is gone", () => {
    const result = run(REAL_SCHEMA, { mirrorSnapshot: { ...(mirrorSnapshot as Record<string, string>), "User.ghosts": "Tenant" } });
    expect(result.failures).toEqual([expect.stringMatching(/^Snapshot lists platform mirror User\.ghosts -> Tenant, which no longer exists/)]);
  });
});

describe("ADR-041(a), (b): reserved placements of planned models", () => {
  it("fails when a reserved model is registered in the wrong area", () => {
    const edited = `${REAL_SCHEMA}${model("RoleAssignment", "userId String @db.ObjectId")}`;
    const result = run(edited, { register: [...AREA_REGISTER, reg("RoleAssignment", "pm")] });
    expect(result.failures).toEqual([expect.stringMatching(/^Reserved model RoleAssignment is registered in pm, but it is reserved for platform/)]);
  });

  // ----- brief 9 SW ----- Entitlement and EntitlementChange now exist (SW-RD-1), so these two cases run
  // on the schema and register as they were before SW's block, keeping their intent.
  const PRE_SW_SCHEMA = REAL_SCHEMA.replace(/\/\/ ----- brief 9 SW -----[\s\S]*?\/\/ ----- end brief 9 SW -----\r?\n?/, "");
  const PRE_SW_REGISTER = AREA_REGISTER.filter((e) => !["Entitlement", "EntitlementChange", "UserModuleAccess"].includes(e.model));
  it("SW's block is what the two cases below strip", () => {
    expect(PRE_SW_SCHEMA).not.toMatch(/^model Entitlement \{/m);
    expect(REAL_SCHEMA).toMatch(/^model Entitlement \{/m);
  });
  // ----- end brief 9 SW -----
  it("fails for Entitlement in billing too, even before the model is in the schema", () => {
    const result = run(PRE_SW_SCHEMA, { register: [...PRE_SW_REGISTER, reg("Entitlement", "billing")] });
    expect(result.failures.join("\n")).toMatch(/Reserved model Entitlement is registered in billing, but it is reserved for platform/);
  });

  it("names the reserved area when the model arrives unregistered", () => {
    const result = run(`${PRE_SW_SCHEMA}${model("EntitlementChange")}`, { register: PRE_SW_REGISTER }); // brief 9 SW
    expect(result.failures).toEqual([
      expect.stringMatching(/^Model EntitlementChange is in schema\.prisma but not in the area register/),
      expect.stringMatching(/^Reserved model EntitlementChange is in schema\.prisma; register it in platform/),
    ]);
  });

  it("passes when the reserved model is registered in its reserved area", () => {
    const edited = `${REAL_SCHEMA}${model("RoleAssignment", "userId String @db.ObjectId")}`;
    expect(run(edited, { register: [...AREA_REGISTER, reg("RoleAssignment", "platform")] }).failures).toEqual([]);
  });
});

describe("ADR-041(e), (g): declared opaque references", () => {
  it("fails when an opaque-listed field does not exist (stale)", () => {
    const result = run(REAL_SCHEMA, { opaqueReferenceFields: [...OPAQUE_REFERENCE_FIELDS, { field: "JournalLine.vendorId", rationale: "test" }] });
    expect(result.failures).toEqual([expect.stringMatching(/^Opaque reference JournalLine\.vendorId no longer exists in schema\.prisma\. Delete it/)]);
  });

  it("fails when the listed field is removed from the schema", () => {
    const edited = removeFromModel(REAL_SCHEMA, "JournalLine", /^\s+supplierId\s+String\?/);
    expect(run(edited).failures).toEqual([expect.stringMatching(/^Opaque reference JournalLine\.supplierId no longer exists/)]);
  });

  it("exempts only listed fields: without the list, JournalLine.supplierId is a books -> stock implied link", () => {
    // brief 9 GU: keep the other entries (AuditLog.userId), drop only supplierId.
    const result = run(REAL_SCHEMA, { opaqueReferenceFields: OPAQUE_REFERENCE_FIELDS.filter((o) => o.field !== "JournalLine.supplierId") });
    expect(result.failures).toEqual([expect.stringMatching(/^New cross-area implied link: JournalLine\.supplierId -> Supplier \(books -> stock\)/)]);
  });

  it("fails when an opaque field gains a declared relation", () => {
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "JournalLine", 'supplier Supplier? @relation("JournalLineSupplier", fields: [supplierId], references: [id], onDelete: NoAction, onUpdate: NoAction)'),
      "Supplier",
      'journalLines JournalLine[] @relation("JournalLineSupplier")',
    );
    const text = run(edited).failures.join("\n");
    expect(text).toMatch(/Opaque reference JournalLine\.supplierId declares or backs a relation, so it is not opaque/);
    expect(text).toMatch(/New cross-area stored link: JournalLine\.supplier -> Supplier \(books -> stock\)/);
  });

  it("fails when an opaque entry is not needed (target readable, or name resolves to no model)", () => {
    const result = run(REAL_SCHEMA, {
      opaqueReferenceFields: [...OPAQUE_REFERENCE_FIELDS, { field: "JournalLine.unitId", rationale: "test" }, { field: "JournalEntry.createdById", rationale: "test" }],
    });
    expect(result.failures).toEqual([
      expect.stringMatching(/^Opaque reference JournalLine\.unitId would not be flagged/),
      expect.stringMatching(/^Opaque reference JournalEntry\.createdById would not be flagged/),
    ]);
  });

  it("fails when an opaque entry has no rationale", () => {
    const result = run(REAL_SCHEMA, { opaqueReferenceFields: OPAQUE_REFERENCE_FIELDS.map((o) => (o.field === "JournalLine.supplierId" ? { ...o, rationale: " " } : o)) }); // brief 9 GU: keep AuditLog.userId
    expect(result.failures).toEqual([expect.stringMatching(/^Opaque reference JournalLine\.supplierId has no rationale/)]);
  });
});

/**
 * The kernel split (round 5 R5-B-6; docs/plans/KERNEL-SPLIT-design.md). Re-proves the two
 * failure modes the layering flip proved on 454dada (ARCHITECTURE-TEST-report.md, Revision 3,
 * "Failure modes re-proved", edits (a) and (b)) under the kernel rules, and pins what the kernel
 * makes legal and what it does not.
 */
describe("kernel split: kernel -> nothing, core -> kernel, platform -> kernel + core", () => {
  const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
  const coreMirrors = run(REAL_SCHEMA).coreMirrors;
  const check = (files: { path: string; text: string }[]) =>
    checkCode({ files, areaOfFile: makeAreaResolver(CODE_AREA_MAP), areaOfModel, coreMirrors, allowlist: [] });

  it("failure mode (a): a core model re-acquiring its Company relation fails on the link and on the mirror", () => {
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "Facility", 'company Company @relation("ProbeFacilityCompany", fields: [companyId], references: [id])'),
      "Company",
      'facilities Facility[] @relation("ProbeFacilityCompany")',
    );
    const text = run(edited).failures.join("\n");
    expect(text).toMatch(/New cross-area stored link: Facility\.company -> Company \(core -> platform\) at schema\.prisma:\d+\. core may not read platform/);
    expect(text).toMatch(/Platform model gained a mirror list not in the snapshot: Company\.facilities -> Facility\./);
  });

  it("failure mode (b): a new mirror list on a core model fails", () => {
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "Supplier", "probeFacilityId String? @db.ObjectId", 'probeFacility Facility? @relation("ProbeFacilitySuppliers", fields: [probeFacilityId], references: [id], onDelete: NoAction, onUpdate: NoAction)'),
      "Facility",
      'probeSuppliers Supplier[] @relation("ProbeFacilitySuppliers")',
    );
    const result = run(edited);
    expect(result.newViolations).toEqual([]); // stock -> core is allowed
    expect(result.failures).toEqual([expect.stringMatching(/^Core model gained a mirror list not in the snapshot: Facility\.probeSuppliers -> Supplier\. ADR-020/)]);
  });

  it("the tenancy key is exactly `companyId`: any other id naming Company on a core model is still a link", () => {
    expect(run(REAL_SCHEMA).newViolations).toEqual([]); // core's ten companyId fields pass
    const edited = addToModel(REAL_SCHEMA, "Property", "managingCompanyId String? @db.ObjectId");
    expect(run(edited).failures).toEqual([expect.stringMatching(/^New cross-area implied link: Property\.managingCompanyId -> Company \(core -> platform\)/)]);
  });

  it("a stored link from a kernel model fails (kernel reads nothing)", () => {
    const edited = addToModel(addToModel(REAL_SCHEMA, "AuditLog", 'probeUser User? @relation("ProbeAuditUser", fields: [userId], references: [id])'), "User", 'probeAuditLogs AuditLog[] @relation("ProbeAuditUser")');
    expect(run(edited).failures.join("\n")).toMatch(/New cross-area stored link: AuditLog\.probeUser -> User \(kernel -> platform\)/);
  });

  it("kernel code may import nothing outside the kernel", () => {
    const result = check([
      { path: "src/lib/prisma.ts", text: 'import { ensureOwnerPerson } from "@/business/core/person.service";\nexport default ensureOwnerPerson;\n' },
      { path: "src/business/core/person.service.ts", text: "export const ensureOwnerPerson = 1;\n" },
      { path: "src/utils/money.ts", text: 'import { getCompanySettings } from "@/utils/company-settings";\nexport const m = getCompanySettings;\n' },
      { path: "src/utils/company-settings.ts", text: "export const getCompanySettings = 1;\n" },
    ]);
    expect(result.failures).toEqual([
      expect.stringMatching(/src\/lib\/prisma\.ts:1 \(kernel\) imports src\/business\/core\/person\.service\.ts \(core\)\. kernel may not read core\./),
      expect.stringMatching(/src\/utils\/money\.ts:1 \(kernel\) imports src\/utils\/company-settings\.ts \(platform\)\. kernel may not read platform\./),
    ]);
  });

  it("core still may not read platform: a core file importing platform code or the User model fails", () => {
    const result = check([
      { path: "src/business/core/probe.ts", text: 'import prisma from "@/lib/prisma";\nimport { send } from "@/services/sms/sms.service";\nexport const f = () => prisma.user.findMany({});\nexport const g = send;\n' },
      { path: "src/lib/prisma.ts", text: "export default {} as any;\n" },
      { path: "src/services/sms/sms.service.ts", text: "export const send = 1;\n" },
    ]);
    expect(result.failures).toEqual([
      expect.stringMatching(/src\/business\/core\/probe\.ts:3 \(core\) uses the User model \(platform\)\. core may not read platform\./),
      expect.stringMatching(/src\/business\/core\/probe\.ts:2 \(core\) imports src\/services\/sms\/sms\.service\.ts \(platform\)\. core may not read platform\./),
    ]);
  });

  it("makes the machinery and platform -> core legal: core reaching kernel files and platform reading core pass", () => {
    const result = check([
      { path: "src/business/core/probe.ts", text: 'import prisma from "@/lib/prisma";\nimport logger from "@/utils/logger";\nimport { getCompanyIdOrRespond } from "@/utils/company-context";\nimport { createAuditLog } from "@/lib/audit-log-writer";\nimport { uploadFile } from "@/lib/digitalocean-spaces";\nexport const f = () => prisma.auditLog.create({});\n' },
      { path: "src/lib/prisma.ts", text: "export default {} as any;\n" },
      { path: "src/utils/logger.ts", text: "export default 1;\n" },
      { path: "src/utils/company-context.ts", text: "export const getCompanyIdOrRespond = 1;\n" },
      { path: "src/lib/audit-log-writer.ts", text: "export const createAuditLog = 1;\n" },
      { path: "src/lib/digitalocean-spaces.ts", text: "export const uploadFile = 1;\n" },
      { path: "src/controller/global/company/probe-lists.ts", text: 'import prisma from "@/lib/prisma";\nimport { ensureOwnerPerson } from "@/business/core/person.service";\nexport const f = () => prisma.building.findMany({});\n' },
      { path: "src/business/core/person.service.ts", text: "export const ensureOwnerPerson = 1;\n" },
    ]);
    expect(result.failures).toEqual([]);
  });

  it("still fails when platform reads a Module (platform reads only kernel and core)", () => {
    const result = check([
      { path: "src/controller/global/company/probe-lists.ts", text: 'import prisma from "@/lib/prisma";\nexport const f = () => prisma.lease.findMany({});\n' },
      { path: "src/lib/prisma.ts", text: "export default {} as any;\n" },
    ]);
    expect(result.failures).toEqual([expect.stringMatching(/probe-lists\.ts:2 \(platform\) uses the Lease model \(pm\)\. platform may not read pm\./)]);
  });

  it("fails when a new file in a machinery folder is left unmapped (contract amendment A2; the probe name is one no file has: Brief 8 C lifted a real src/utils/apportion.ts)", () => {
    const resolve = makeAreaResolver(CODE_AREA_MAP);
    expect(unmappedMachineryFiles(["src/utils/probe-unmapped.ts", "src/utils/money.ts", "src/kernel/clock.ts", "src/routes/x.ts"], resolve)).toEqual([
      expect.stringMatching(/^src\/utils\/probe-unmapped\.ts is in a machinery folder but maps to no area/),
    ]);
    expect(resolve("src/kernel/clock.ts")).toBe("kernel");
  });
});

// ------------------------------------------------------------------ brief 8 F

describe("brief 8 F: sales cannot read pm, and pm cannot read sales (ADR-041(c)), on the real models and files", { timeout: 120_000 }, () => {
  const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
  const coreMirrors = run(REAL_SCHEMA).coreMirrors;
  const check = (files: { path: string; text: string }[]) => checkCode({ files, areaOfFile: makeAreaResolver(CODE_AREA_MAP), areaOfModel, coreMirrors, allowlist: [] });
  let source: ReturnType<typeof readSourceFiles> | undefined;
  const real = (path: string) => ({ path, text: (source ??= readSourceFiles()).find((f) => f.path === path)!.text });
  const prepend = (file: { path: string; text: string }, line: string) => ({ path: file.path, text: `${line}\n${file.text}` });
  const append = (file: { path: string; text: string }, line: string) => ({ path: file.path, text: `${file.text}\n${line}\n` });

  it("registers the role tables and the listing in their areas, with prefixed collections", () => {
    const byModel = new Map(AREA_REGISTER.map((e) => [e.model, e]));
    expect(byModel.get("RentalUnit")).toMatchObject({ area: "pm", collection: "pm_rental_units" });
    expect(byModel.get("SalesInventoryItem")).toMatchObject({ area: "sales", collection: "sales_inventory_items" });
    expect(byModel.get("Listing")).toMatchObject({ area: "sales", collection: "sales_listings" });
    // stock's InventoryItem is a different model, and stays stock's.
    expect(byModel.get("InventoryItem")?.area).toBe("stock");
  });

  it("schema: a Listing storing a Lease id (implied link) fails, sales -> pm", () => {
    const result = run(addToModel(REAL_SCHEMA, "Listing", "leaseId String? @db.ObjectId"));
    expect(result.failures).toEqual([expect.stringMatching(/^New cross-area implied link: Listing\.leaseId -> Lease \(sales -> pm\)/)]);
  });

  it("schema: a SalesInventoryItem declaring a relation to RentalUnit fails, sales -> pm", () => {
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "SalesInventoryItem", "rentalUnitId String? @db.ObjectId", 'rentalUnit RentalUnit? @relation("InventoryRental", fields: [rentalUnitId], references: [id], onDelete: NoAction, onUpdate: NoAction)'),
      "RentalUnit",
      'inventoryItems SalesInventoryItem[] @relation("InventoryRental")',
    );
    expect(run(edited).newViolations.map((v) => `${v.key} (${v.fromArea} -> ${v.toArea})`)).toEqual(["SalesInventoryItem.rentalUnit -> RentalUnit (sales -> pm)"]);
  });

  it("schema: a RentalUnit storing a Listing id, or a Lease declaring a relation to a Listing, fails, pm -> sales", () => {
    expect(run(addToModel(REAL_SCHEMA, "RentalUnit", "listingId String? @db.ObjectId")).failures).toEqual([
      expect.stringMatching(/^New cross-area implied link: RentalUnit\.listingId -> Listing \(pm -> sales\)/),
    ]);
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "Lease", "saleListingId String? @db.ObjectId", 'saleListing Listing? @relation("LeaseSaleListing", fields: [saleListingId], references: [id], onDelete: NoAction, onUpdate: NoAction)'),
      "Listing",
      'leases Lease[] @relation("LeaseSaleListing")',
    );
    expect(run(edited).newViolations.map((v) => `${v.key} (${v.fromArea} -> ${v.toArea})`)).toEqual(["Lease.saleListing -> Listing (pm -> sales)"]);
  });

  it("code: the real listing service importing pm's tenancy reader fails, sales -> pm", () => {
    const edited = prepend(real("src/business/sales/listing.service.ts"), 'import { readTenancyEncumbrance } from "@/business/pm/tenancy-encumbrance";');
    const result = check([edited, real("src/business/pm/tenancy-encumbrance.ts")]);
    expect(result.failures).toEqual([expect.stringMatching(/: src\/business\/sales\/listing\.service\.ts:1 \(sales\) imports src\/business\/pm\/tenancy-encumbrance\.ts \(pm\)\. sales may not read pm/)]);
  });

  it("code: sales reaching the occupancy reader (utils/occupancy.ts, pm) or a Lease or RentalUnit fails", () => {
    const occupancy = check([prepend(real("src/business/sales/listing.service.ts"), 'import { pickActiveLease } from "@/utils/occupancy";'), real("src/utils/occupancy.ts")]);
    expect(occupancy.failures).toEqual([expect.stringMatching(/\(sales\) imports src\/utils\/occupancy\.ts \(pm\)\. sales may not read pm/)]);
    const models = check([append(real("src/business/sales/inventory-item.service.ts"), "export const leak = (db: any) => Promise.all([db.lease.findMany({}), db.rentalUnit.count({})]);")]);
    expect(models.newViolations.map((v) => v.key).sort()).toEqual([
      "src/business/sales/inventory-item.service.ts -> model:Lease",
      "src/business/sales/inventory-item.service.ts -> model:RentalUnit",
    ]);
  });

  it("code: pm's role service using a sales model, or pm code importing sales code, fails, pm -> sales", () => {
    const models = check([append(real("src/business/pm/rental-unit.service.ts"), "export const peek = (db: any) => Promise.all([db.listing.count({}), db.salesInventoryItem.findMany({})]);")]);
    expect(models.newViolations.map((v) => `${v.key} (${v.fromArea} -> ${v.toArea})`).sort()).toEqual([
      "src/business/pm/rental-unit.service.ts -> model:Listing (pm -> sales)",
      "src/business/pm/rental-unit.service.ts -> model:SalesInventoryItem (pm -> sales)",
    ]);
    const imports = check([prepend(real("src/services/unit-occupancy.service.ts"), 'import { activeInventoryItem } from "@/business/sales/inventory-item.service";'), real("src/business/sales/inventory-item.service.ts")]);
    expect(imports.failures).toEqual([expect.stringMatching(/: src\/services\/unit-occupancy\.service\.ts:1 \(pm\) imports src\/business\/sales\/inventory-item\.service\.ts \(sales\)\. pm may not read sales/)]);
  });

  it("code: the composition root may import both (it is where they meet), and the real sales and pm files pass", () => {
    // The composition root's text is a sample: Sales.Routes.ts as it was, importing both.
    const root = {
      path: "src/routes/admin/sales/Sales.Routes.ts",
      text: 'import { makeSalesController } from "@/business/sales/sales.controller";\nimport { readTenancyEncumbrance } from "@/business/pm/tenancy-encumbrance";\nexport const salesController = makeSalesController({ readEncumbrance: (unit) => readTenancyEncumbrance(unit) });',
    };
    const files = ["src/business/sales/listing.service.ts", "src/business/sales/inventory-item.service.ts", "src/business/sales/sales.controller.ts", "src/business/pm/tenancy-encumbrance.ts", "src/business/pm/rental-unit.service.ts"].map(real);
    const result = check([root, ...files]);
    expect(result.failures).toEqual([]);
    expect(result.unmappedFiles).toEqual(["src/routes/admin/sales/Sales.Routes.ts"]);
  });
});

describe("brief 8 B: assoc in the register, and the checker failing on each way assoc could cross a line", () => {
  const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
  const coreMirrors = run(REAL_SCHEMA).coreMirrors;
  const check = (files: { path: string; text: string }[]) => checkCode({ files, areaOfFile: makeAreaResolver(CODE_AREA_MAP), areaOfModel, coreMirrors, allowlist: [] });

  it("registers Association, AssocUnit and ParticipationQuota in assoc, in assoc_ collections (ADR-021)", () => {
    const byModel = new Map(AREA_REGISTER.map((e) => [e.model, e]));
    expect(byModel.get("Association")).toMatchObject({ area: "assoc", collection: "assoc_associations" });
    expect(byModel.get("AssocUnit")).toMatchObject({ area: "assoc", collection: "assoc_units" });
    expect(byModel.get("ParticipationQuota")).toMatchObject({ area: "assoc", collection: "assoc_quotas" });
  });

  it("maps the Association controller and validation folders to assoc, and section F's module switch to platform", () => {
    const resolve = makeAreaResolver(CODE_AREA_MAP);
    expect(resolve("src/controller/admin/association/AssociationController.ts")).toBe("assoc");
    expect(resolve("src/validation/admin/association/AssociationValidation.ts")).toBe("assoc");
    expect(resolve("src/business/assoc/association.service.ts")).toBe("assoc");
    expect(resolve("src/middlewares/module-switch.ts")).toBe("platform");
    // The route table stays a composition root.
    expect(resolve("src/routes/admin/association/Association.Routes.ts")).toBeUndefined();
  });

  it("fails when assoc domain code uses a pm model (the invoice run's Invoice)", () => {
    const result = check([{ path: "src/business/assoc/levy-run.ts", text: "export const q = (db: any) => db.invoice.findMany({});" }]);
    expect(result.failures).toEqual([expect.stringMatching(/src\/business\/assoc\/levy-run\.ts:1 \(assoc\) uses the Invoice model \(pm\)\. assoc may not read pm/)]);
  });

  it("fails when assoc domain code imports PM's money machinery (src/services/financial/**)", () => {
    const result = check([
      { path: "src/business/assoc/levy-run.ts", text: 'import { run } from "@/services/financial/invoice-run";\nexport const r = run;' },
      { path: "src/services/financial/invoice-run.ts", text: "export const run = 1;" },
    ]);
    expect(result.failures).toEqual([expect.stringMatching(/\(assoc\) imports src\/services\/financial\/invoice-run\.ts \(pm\)\. assoc may not read pm/)]);
  });

  it("fails when the assoc controller reads a pm model (the controller folder is checked, not a hole)", () => {
    const result = check([{ path: "src/controller/admin/association/AssociationController.ts", text: "export const h = (prisma: any) => prisma.lease.findMany({});" }]);
    expect(result.failures).toEqual([expect.stringMatching(/AssociationController\.ts:1 \(assoc\) uses the Lease model \(pm\)\. assoc may not read pm/)]);
  });

  it("fails when the assoc controller imports pm's manager scope helper (as the Ownership controller does)", () => {
    const result = check([
      { path: "src/controller/admin/association/AssociationController.ts", text: 'import { denyIfManagerBuildingDenied } from "@/utils/manager-scope";\nexport const d = denyIfManagerBuildingDenied;' },
      { path: "src/utils/manager-scope.ts", text: "export const denyIfManagerBuildingDenied = 1;" },
    ]);
    expect(result.failures).toEqual([expect.stringMatching(/imports src\/utils\/manager-scope\.ts \(pm\)\. assoc may not read pm/)]);
  });

  it("fails when assoc code uses a sales model, and when pm or core code uses an assoc model", () => {
    const result = check([
      { path: "src/business/assoc/x.ts", text: "export const q = (db: any) => db.inventoryItem.findMany({});" },
      { path: "src/services/lease.service.ts", text: "export const q = (tx: any) => tx.participationQuota.findMany({});" },
      { path: "src/business/core/unit.service.ts", text: "export const q = (db: any) => db.assocUnit.findMany({});" },
    ]);
    // InventoryItem is stock's today (assoc may read stock); the sales role table arrives with section F.
    expect(result.failures).toEqual([
      expect.stringMatching(/lease\.service\.ts:1 \(pm\) uses the ParticipationQuota model \(assoc\)\. pm may not read assoc/),
      expect.stringMatching(/unit\.service\.ts:1 \(core\) uses the AssocUnit model \(assoc\)\. core may not read assoc/),
    ]);
  });

  it("lets assoc code read core (Unit, Ownership, Person, Property) and platform (User, AuditLog, errors)", () => {
    const result = check([
      {
        path: "src/business/assoc/ok.ts",
        text: 'import { NotFoundError } from "@/utils/errors";\nexport const q = (db: any) => Promise.all([db.unit.findMany({}), db.ownership.findMany({}), db.person.findMany({}), db.property.findMany({}), db.auditLog.create({}), NotFoundError]);',
      },
      { path: "src/utils/errors.ts", text: "export class NotFoundError {}" },
    ]);
    expect(result.violations).toEqual([]);
  });

  it("fails on a stored link from an assoc model to pm (Association gains a Lease id)", () => {
    const result = run(addToModel(REAL_SCHEMA, "Association", "leaseId String? @db.ObjectId"));
    expect(result.failures.join("\n")).toMatch(/New cross-area implied link: Association\.leaseId -> Lease \(assoc -> pm\)/);
  });

  it("fails when core Unit gains a mirror list of its assoc role rows (the role table is reached from assoc only)", () => {
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "AssocUnit", 'unit Unit @relation("AssocUnitUnit", fields: [unitId], references: [id])'),
      "Unit",
      'assocUnits AssocUnit[] @relation("AssocUnitUnit")',
    );
    const result = run(edited);
    expect(result.newViolations).toEqual([]); // assoc -> core is allowed
    expect(result.failures).toEqual([expect.stringMatching(/Core model gained a mirror list not in the snapshot: Unit\.assocUnits -> AssocUnit/)]);
  });

  it("fails when an assoc model is moved to another area or collection", () => {
    const register = AREA_REGISTER.map((e) => (e.model === "ParticipationQuota" ? { ...e, collection: "ParticipationQuota" } : e));
    expect(run(REAL_SCHEMA, { register }).failures.join("\n")).toMatch(/ParticipationQuota is stored in "ParticipationQuota", but the schema maps it to "assoc_quotas"/);
  });
});
