// ----- brief 9 GU -----
// ARCH-REVIEW-J-F J-1 and J-3 on the kernel proof, cherry-picked from spike/b9-gu-kernel 23c0f2f by
// Brief 11 section 5. J-2 (the all-folder unmapped list and the hop check with known-hops.ts) is held
// by round 7 R7-GU-1 and is not taken. Each negative test is an edit the review made that passed
// unseen on 345758a.
import { describe, expect, it } from "vitest";
import { AREA_REGISTER, OPAQUE_REFERENCE_MODELS, RESERVED_PLACEMENTS } from "./area-register";
import { CODE_AREA_MAP, makeAreaResolver } from "./code-area-map";
import { KNOWN_SCHEMA_VIOLATIONS } from "./known-violations";
import { kernelDynamicDelegateFailures } from "./kernel-dynamic-delegate";
import { readSchema, readSourceFiles } from "./load-repo";
import mirrorSnapshot from "./mirror-snapshot.json";
import { OPAQUE_REFERENCE_FIELDS } from "./opaque-references";
import { checkSchema } from "./schema-check";

const REAL_SCHEMA = readSchema();
const files = readSourceFiles();
const resolve = makeAreaResolver(CODE_AREA_MAP);
const real = (p: string) => files.find((f) => f.path === p)!;

function addToModel(schema: string, model: string, ...lines: string[]): string {
  const start = schema.search(new RegExp(`^model ${model} \\{`, "m"));
  const end = schema.indexOf("\n}", start);
  return `${schema.slice(0, end)}\n  ${lines.join("\n  ")}${schema.slice(end)}`;
}
const run = (schemaText: string, overrides: Partial<Parameters<typeof checkSchema>[0]> = {}) =>
  checkSchema({ schemaText, register: AREA_REGISTER, allowlist: KNOWN_SCHEMA_VIOLATIONS, mirrorSnapshot, opaqueReferenceModels: OPAQUE_REFERENCE_MODELS, reservedPlacements: RESERVED_PLACEMENTS, opaqueReferenceFields: OPAQUE_REFERENCE_FIELDS, ...overrides });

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
    expect(kernelDynamicDelegateFailures([{ path: "src/business/sales/x.ts", text: "export const f = (db: any, m: string) => db[m].count({});" }], resolve)).toEqual([]);
  });
});
// ----- end brief 9 GU -----
