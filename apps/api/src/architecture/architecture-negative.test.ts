/**
 * Permanent negative tests: the architecture checker must FAIL on each kind of
 * violation. Each runs the checker over an in-memory, modified copy of the real
 * schema (or in-memory source files), never touching the files on disk.
 */
import { describe, expect, it } from "vitest";
import { ALLOWED_READS, ruleInvariantFailures } from "./areas";
import { AREA_REGISTER, OPAQUE_REFERENCE_MODELS, RESERVED_PLACEMENTS } from "./area-register";
import { checkCode } from "./code-check";
import { CODE_AREA_MAP, globToRegExp, makeAreaResolver } from "./code-area-map";
import mirrorSnapshot from "./mirror-snapshot.json";
import { KNOWN_SCHEMA_VIOLATIONS } from "./known-violations";
import { readSchema, readSourceFiles } from "./load-repo";
import { KNOWN_CODE_VIOLATIONS } from "./known-code-violations";
import { PERSON_IDENTITY_PORT, PRE_PORT_PLATFORM_TO_CORE, RULED_EDGES, ruledEdgeFailures } from "./ruled-edges";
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

// ------------------------------------------------------------------ ADR-041

/** A bare model block for a test-only model. */
const model = (name: string, ...lines: string[]) => `\nmodel ${name} {\n  id String @id @default(auto()) @map("_id") @db.ObjectId\n  ${lines.join("\n  ")}\n}\n`;
const reg = (name: string, area: (typeof AREA_REGISTER)[number]["area"]) => ({ model: name, area, collection: name, basis: "test" });

describe("ADR-041(c), (d): Modules, Shared Capabilities and the empty assoc and sales areas", () => {
  const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
  const coreMirrors = run(REAL_SCHEMA).coreMirrors;
  const check = (files: { path: string; text: string }[]) => checkCode({ files, areaOfFile: makeAreaResolver(CODE_AREA_MAP), areaOfModel, coreMirrors, allowlist: [] });
  const target = { path: "src/areas/sales/instalment.ts", text: "export const i = 1;" };

  it("fails when assoc code imports sales code", () => {
    const result = check([{ path: "src/areas/assoc/levy.ts", text: 'import { i } from "../sales/instalment";\nexport const l = i;' }, target]);
    expect(result.failures).toEqual([expect.stringMatching(/src\/areas\/assoc\/levy\.ts:1 \(assoc\) imports src\/areas\/sales\/instalment\.ts \(sales\)\. assoc may not read sales/)]);
  });

  it("fails when sales code uses a pm model", () => {
    const result = check([{ path: "src/areas/sales/s.ts", text: "export const q = (db: any) => db.lease.findMany({});" }]);
    expect(result.failures).toEqual([expect.stringMatching(/\(sales\) uses the Lease model \(pm\)\. sales may not read pm/)]);
  });

  it("fails when pm code imports assoc code", () => {
    const result = check([
      { path: "src/services/lease.service.ts", text: 'import { a } from "@/areas/assoc/levy";\nexport const b = a;' },
      { path: "src/areas/assoc/levy.ts", text: "export const a = 1;" },
    ]);
    expect(result.failures).toEqual([expect.stringMatching(/src\/services\/lease\.service\.ts:1 \(pm\) imports src\/areas\/assoc\/levy\.ts \(assoc\)\. pm may not read assoc/)]);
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
    const result = check(["src/areas/pm/a.ts", "src/areas/assoc/a.ts", "src/areas/sales/a.ts", "src/areas/utility/a.ts", "src/areas/shop/a.ts"].map((path) => ({ path, text })));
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
    expect(ruleInvariantFailures({ ...ALLOWED_READS, platform: ["core"] })).toEqual([expect.stringMatching(/^platform may read core/)]);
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

  it("fails for Entitlement in billing too, even before the model is in the schema", () => {
    const result = run(REAL_SCHEMA, { register: [...AREA_REGISTER, reg("Entitlement", "billing")] });
    expect(result.failures.join("\n")).toMatch(/Reserved model Entitlement is registered in billing, but it is reserved for platform/);
  });

  it("names the reserved area when the model arrives unregistered", () => {
    const result = run(`${REAL_SCHEMA}${model("EntitlementChange")}`);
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
    const result = run(REAL_SCHEMA, { opaqueReferenceFields: [] });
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
    const result = run(REAL_SCHEMA, { opaqueReferenceFields: [{ field: "JournalLine.supplierId", rationale: " " }] });
    expect(result.failures).toEqual([expect.stringMatching(/^Opaque reference JournalLine\.supplierId has no rationale/)]);
  });
});

describe("Q4-14: the Person identity port is the one platform -> core edge (ADR-019, ADR-041 amendments)", { timeout: 120_000 }, () => {
  // Real source files, with one file added or changed in memory per case.
  const files = readSourceFiles();
  const areaOfFile = makeAreaResolver(CODE_AREA_MAP);
  const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
  const PLATFORM_PROBE = "src/controller/admin/setting/ProbePortCaller.ts";
  const withFile = (path: string, text: string) => [...files.filter((f) => f.path !== path), { path, text }];
  const code = (fs: typeof files) => checkCode({ files: fs, areaOfFile, areaOfModel, coreMirrors: run(REAL_SCHEMA).coreMirrors, allowlist: KNOWN_CODE_VIOLATIONS, ruledEdges: RULED_EDGES });
  const ruled = (fs: typeof files, edges = RULED_EDGES, keys: string[] = [...PRE_PORT_PLATFORM_TO_CORE], prePort?: string[]) =>
    ruledEdgeFailures({ edges, files: fs, areaOfFile, platformToCoreKeys: keys, prePort });

  it("passes on today's code", () => {
    expect(code(files).failures).toEqual([]);
    expect(ruled(files)).toEqual([]);
  });

  it("fails when a second platform file imports the port", () => {
    const fs = withFile(PLATFORM_PROBE, 'import { loginIdentityChanged } from "@/areas/core/person-identity.port";\nexport const x = loginIdentityChanged;\n');
    expect(code(fs).failures.join("\n")).toMatch(/ProbePortCaller\.ts:1 \(platform\) imports src\/areas\/core\/person-identity\.port\.ts \(core\)\. platform may not read core/);
    expect(ruled(fs).join("\n")).toMatch(/ProbePortCaller\.ts:1 \(platform\) imports the Person identity port .* is not one of its named callers/);
  });

  it("fails when a named caller imports core other than the port, or uses Person directly", () => {
    const caller = "src/controller/global/user/UserController.ts";
    const text = files.find((f) => f.path === caller)!.text;
    const fs = withFile(caller, `import { createPerson } from "@/areas/core/person.service";\n${text}\nexport const probe = (db: any) => db.person.findMany({});\n`);
    const msgs = code(fs).failures.join("\n");
    expect(msgs).toMatch(/UserController\.ts:1 \(platform\) imports src\/areas\/core\/person\.service\.ts \(core\)/);
    expect(msgs).toMatch(/UserController\.ts:\d+ \(platform\) uses the Person model \(core\)/);
    const r = ruled(fs).join("\n");
    expect(r).toMatch(/Named caller .*UserController\.ts:1 imports src\/areas\/core\/person\.service\.ts \(core\)/);
    expect(r).toMatch(/UserController\.ts uses the Person model directly/);
  });

  it("fails when the unmapped caller reaches Person except through the port", () => {
    const caller = "src/controller/admin/branch/BranchUsers.Controller.ts";
    const text = files.find((f) => f.path === caller)!.text;
    const fs = withFile(caller, `${text}\nexport const probe = (db: any) => db.$runCommandRaw({ update: "core_persons", updates: [] });\n`);
    expect(ruled(fs).join("\n")).toMatch(/BranchUsers\.Controller\.ts names the core_persons collection/);
  });

  it("fails when platform reaches core through an unmapped file", () => {
    const hop = "src/types/probe-hop.ts";
    const fs = [...withFile(hop, 'export { createPerson } from "@/areas/core/person.service";\n'), { path: PLATFORM_PROBE, text: 'import { createPerson } from "@/types/probe-hop";\nexport const x = createPerson;\n' }];
    expect(code(fs).failures).toEqual([]); // the code check cannot see through an unmapped file
    expect(ruled(fs).join("\n")).toMatch(/platform reaches core through unmapped files: src\/controller\/admin\/setting\/ProbePortCaller\.ts -> src\/types\/probe-hop\.ts -> src\/areas\/core\/person\.service\.ts/);
  });

  it("fails on a second ruled edge, on a widened port, and on a new allowlisted platform -> core crossing", () => {
    const second = { ...RULED_EDGES[0], name: "probe", port: "src/areas/core/ownership.service.ts", callers: [] };
    expect(ruled(files, [...RULED_EDGES, second]).join("\n")).toMatch(/There are 2 ruled edges; exactly one is allowed/);
    const port = files.find((f) => f.path === PERSON_IDENTITY_PORT)!;
    const widened = withFile(PERSON_IDENTITY_PORT, `${port.text}\nexport async function probeWiden() {}\n`);
    expect(ruled(widened).join("\n")).toMatch(/exports \[.*probeWiden.*\], but the decided surface is/);
    expect(ruled(files, RULED_EDGES, [...PRE_PORT_PLATFORM_TO_CORE, "src/controller/admin/sms/SmsAdminController.ts -> model:Unit"]).join("\n")).toMatch(
      /New platform -> core crossing: src\/controller\/admin\/sms\/SmsAdminController\.ts -> model:Unit/,
    );
  });

  it("fails on a stale caller (the caller list may only shrink)", () => {
    const edges = [{ ...RULED_EDGES[0], callers: [...RULED_EDGES[0].callers, "src/controller/admin/setting/CompanyProfileController.ts"] }];
    expect(ruled(files, edges).join("\n")).toMatch(/Named caller src\/controller\/admin\/setting\/CompanyProfileController\.ts no longer imports/);
  });

  // Revision 4a: the two lists are pinned to ruled-edge-decision.ts, so they cannot grow.
  it("fails when a caller is added to the edge, even an unmapped one that imports the port (gap 4d2)", () => {
    const unmapped = "src/services/report/probe-unmapped-report.ts";
    const fs = withFile(unmapped, 'import { loginReleased } from "@/areas/core/person-identity.port";\nexport const x = loginReleased;\n');
    expect(areaOfFile(unmapped)).toBeUndefined();
    const edges = [{ ...RULED_EDGES[0], callers: [...RULED_EDGES[0].callers, unmapped] }];
    expect(ruled(fs, edges)).toEqual([
      expect.stringMatching(/^Caller added to the Person identity port \(Q4-14\): src\/services\/report\/probe-unmapped-report\.ts is in RULED_EDGES but not in DECIDED_CALLERS/),
    ]);
    // Removal is allowed, and the decision then has to shrink with it.
    const shrunk = [{ ...RULED_EDGES[0], callers: RULED_EDGES[0].callers.slice(0, 2) }];
    expect(ruled(files, shrunk).join("\n")).toMatch(/Decided caller src\/controller\/admin\/branch\/BranchUsers\.Controller\.ts was removed from RULED_EDGES\. Delete it from DECIDED_CALLERS/);
  });

  it("fails when an entry is added to PRE_PORT_PLATFORM_TO_CORE, even with the crossing allowlisted (gap 4c2)", () => {
    const key = "src/services/sms/sms-recipient-resolve.service.ts -> model:Building";
    expect(ruled(files, RULED_EDGES, [...PRE_PORT_PLATFORM_TO_CORE, key], [...PRE_PORT_PLATFORM_TO_CORE, key])).toEqual([
      expect.stringMatching(/^Entry added to PRE_PORT_PLATFORM_TO_CORE: src\/services\/sms\/sms-recipient-resolve\.service\.ts -> model:Building is not one of the 8 decided/),
    ]);
  });

  it("exempts only the decided edge in the code check: a second ruled edge's import is an ordinary crossing", () => {
    const lease = "src/services/lease.service.ts";
    const caller = "src/controller/admin/sms/SmsAdminController.ts";
    const text = files.find((f) => f.path === caller)!.text;
    const fs = withFile(caller, `import * as probeLease from "@/services/lease.service";\n${text}\nexport const probe = probeLease;\n`);
    const second = { ...RULED_EDGES[0], name: "probe", to: "pm" as const, port: lease, callers: [caller] };
    const result = checkCode({ files: fs, areaOfFile, areaOfModel, coreMirrors: run(REAL_SCHEMA).coreMirrors, allowlist: KNOWN_CODE_VIOLATIONS, ruledEdges: [...RULED_EDGES, second] });
    expect(result.failures.join("\n")).toMatch(/SmsAdminController\.ts:1 \(platform\) imports src\/services\/lease\.service\.ts \(pm\)\. platform may not read pm/);
    expect(result.ruledEdgeUses.some((u) => u.includes(lease))).toBe(false);
  });
});
