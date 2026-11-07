// ----- brief 9 GU -----
// ARCH-REVIEW-J-F J-1, J-2, J-3 on the kernel proof. Each negative test is an edit the review made
// that passed unseen on 345758a.
import { describe, expect, it } from "vitest";
import { AREA_REGISTER, OPAQUE_REFERENCE_MODELS, RESERVED_PLACEMENTS } from "./area-register";
import { mayRead } from "./areas";
import { CODE_AREA_MAP, isCompositionRoot, makeAreaResolver } from "./code-area-map";
import { KNOWN_UNMAPPED_HOPS } from "./known-hops";
import { KNOWN_UNMAPPED_FILES, unmappedFileFailures } from "./known-unmapped";
import { KNOWN_SCHEMA_VIOLATIONS } from "./known-violations";
import { kernelDynamicDelegateFailures } from "./kernel-dynamic-delegate";
import { readSchema, readSourceFiles } from "./load-repo";
import mirrorSnapshot from "./mirror-snapshot.json";
import { OPAQUE_REFERENCE_FIELDS } from "./opaque-references";
import { checkSchema } from "./schema-check";
import { unmappedHopViolations } from "./unmapped-hops";

const REAL_SCHEMA = readSchema();
const files = readSourceFiles();
const paths = files.map((f) => f.path);
const resolve = makeAreaResolver(CODE_AREA_MAP);
const root = (p: string) => isCompositionRoot(p);
const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
const real = (p: string) => files.find((f) => f.path === p)!;

function addToModel(schema: string, model: string, ...lines: string[]): string {
  const start = schema.search(new RegExp(`^model ${model} \\{`, "m"));
  const end = schema.indexOf("\n}", start);
  return `${schema.slice(0, end)}\n  ${lines.join("\n  ")}${schema.slice(end)}`;
}
const run = (schemaText: string, overrides: Partial<Parameters<typeof checkSchema>[0]> = {}) =>
  checkSchema({ schemaText, register: AREA_REGISTER, allowlist: KNOWN_SCHEMA_VIOLATIONS, mirrorSnapshot, opaqueReferenceModels: OPAQUE_REFERENCE_MODELS, reservedPlacements: RESERVED_PLACEMENTS, opaqueReferenceFields: OPAQUE_REFERENCE_FIELDS, ...overrides });
const hops = (fs: { path: string; text: string }[]) => unmappedHopViolations({ files: fs, areaOfFile: resolve, isCompositionRoot: root, mayRead, areaOfModel });

describe("J-1: the blanket opaque-model skip is gone; only AuditLog.userId is exempt", () => {
  it("the review's edit: AuditLog.archRevLeaseId (kernel -> pm) fails", () => {
    expect(run(addToModel(REAL_SCHEMA, "AuditLog", "archRevLeaseId String? @db.ObjectId")).failures).toEqual([
      expect.stringMatching(/^New cross-area implied link: AuditLog\.archRevLeaseId -> Lease \(kernel -> pm\)/),
    ]);
  });

  it("the review's failure scenario, on a model this base has: AuditLog.tenantId (kernel -> pm) fails", () => {
    expect(run(addToModel(REAL_SCHEMA, "AuditLog", "tenantId String? @db.ObjectId")).failures).toEqual([expect.stringMatching(/AuditLog\.tenantId -> Tenant \(kernel -> pm\)/)]);
  });

  it("exactly what the exemption covers: without the AuditLog.userId line, userId surfaces and nothing else does", () => {
    const result = run(REAL_SCHEMA, { opaqueReferenceFields: OPAQUE_REFERENCE_FIELDS.filter((o) => o.field !== "AuditLog.userId") });
    expect(result.failures).toEqual([expect.stringMatching(/^New cross-area implied link: AuditLog\.userId -> User \(kernel -> platform\)/)]);
  });
});

describe("J-2: no unmapped file anywhere outside the composition roots, and no hop through one", { timeout: 120_000 }, () => {
  it("passes on today's repository: every file maps, is a root, or is on the shrink-only list", () => {
    const failures = unmappedFileFailures(paths, resolve, root);
    expect(failures, failures.join("\n")).toEqual([]);
    expect(KNOWN_UNMAPPED_FILES).toHaveLength(55);
  });

  it("the review's edit d2b: a new src/types/archrev-hop.ts fails as unmapped", () => {
    expect(unmappedFileFailures([...paths, "src/types/archrev-hop.ts"], resolve, root)).toEqual([expect.stringMatching(/^src\/types\/archrev-hop\.ts maps to no area/)]);
  });

  it("the hop check finds exactly the snapshot on today's repository (no new hop, none stale)", () => {
    const found = hops(files).map((v) => v.key).sort();
    expect(found).toEqual(KNOWN_UNMAPPED_HOPS.map((h) => h.key).sort());
    expect(KNOWN_UNMAPPED_HOPS.filter((h) => !h.basis.trim())).toEqual([]);
  });

  it("d2b through a file that IS listed: core reaching platform through an edited src/types file fails as a hop", () => {
    const edited = [
      ...files.filter((f) => f.path !== "src/types/companySettings.ts" && f.path !== "src/areas/core/person.service.ts"),
      { path: "src/types/companySettings.ts", text: 'export * from "@/utils/company-settings";' },
      { ...real("src/areas/core/person.service.ts"), text: `import { getCompanySettings } from "@/types/companySettings";\nexport const archRev = getCompanySettings;\n${real("src/areas/core/person.service.ts").text}` },
    ];
    const known = new Set(KNOWN_UNMAPPED_HOPS.map((h) => h.key));
    expect(hops(edited).filter((v) => !known.has(v.key)).map((v) => `${v.key} (${v.fromArea} -> ${v.toArea})`)).toEqual([
      "src/areas/core/person.service.ts -> hop:src/utils/company-settings.ts (core -> platform)",
    ]);
  });

  it("a model used inside an unmapped file counts: core importing an unmapped helper that reads Lease fails", () => {
    const fs = [
      { path: "src/areas/core/probe.ts", text: 'import { h } from "@/types/archrev";\nexport const p = h;' },
      { path: "src/types/archrev.ts", text: "export const h = (db: any) => db.lease.findMany({});" },
    ];
    expect(hops(fs).map((v) => v.key)).toEqual(["src/areas/core/probe.ts -> hop:model:Lease"]);
  });
});

describe("J-3: no dynamic Prisma delegate in a kernel file", { timeout: 120_000 }, () => {
  it("passes on today's repository", () => {
    const failures = kernelDynamicDelegateFailures(files, resolve);
    expect(failures, failures.join("\n")).toEqual([]);
  });

  it("the review's edit d3b: db[model].count({}) in src/utils/validators.ts fails", () => {
    const edited = { ...real("src/utils/validators.ts"), text: `${real("src/utils/validators.ts").text}\nexport const archRevCount = (db: any, model: string) => db[model].count({});\n` };
    expect(kernelDynamicDelegateFailures([edited], resolve)).toEqual([expect.stringMatching(/^src\/utils\/validators\.ts:\d+ \(kernel\) reaches a Prisma delegate by key/)]);
  });

  it("also: a cast receiver, and a client indexed without a call; pm and sales files are not this rule's", () => {
    expect(kernelDynamicDelegateFailures([{ path: "src/utils/money.ts", text: "export const f = (x: any, m: string) => (x[m] as any).findMany({});" }], resolve)).toHaveLength(1);
    expect(kernelDynamicDelegateFailures([{ path: "src/utils/money.ts", text: "export const f = (prisma: any, m: string) => prisma[m];" }], resolve)).toHaveLength(1);
    expect(kernelDynamicDelegateFailures([{ path: "src/utils/money.ts", text: "export const f = (o: Record<string, number>, k: string) => o[k] + 1;" }], resolve)).toEqual([]);
    expect(kernelDynamicDelegateFailures([{ path: "src/areas/sales/x.ts", text: "export const f = (db: any, m: string) => db[m].count({});" }], resolve)).toEqual([]);
  });
});
// ----- end brief 9 GU -----
