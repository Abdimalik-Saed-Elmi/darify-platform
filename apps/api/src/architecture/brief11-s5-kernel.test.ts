// ----- brief 11 S5 -----
// Brief 11 section 5: the kernel split executed on the line (docs/plans/KERNEL-SPLIT-design.md;
// BRIEF-11-contracts.md amendment 1, "Section 5"). K-S2 and K-C6 are built, so their residue entries
// are gone from the shrink-only lists. These tests pin that the crossings those entries covered now
// fail, and that what the design leaves as residue (K-S1, K-S3, K-C1 to K-C4, K-C7) is still named.
//
// K-C5 IS ALSO CLOSED, as of 23 November 2026, and not by its scheduled step: the one-occupancy-path
// ruling removed ensureTenantProfileForOwner from ownership-creation.service.ts, which was the only
// thing there reading platform's User. Its entry went because that list may only shrink, and the
// expectation below shrank with it rather than being loosened. The work K-C5 named - read from
// Person, ADR-026 - is what the replacement does: src/services/owner-tenant-profile.service.ts
// matches the Owner's Tenant profile on personId, never on an email.
import { describe, expect, it } from "vitest";
import { AREA_REGISTER, OPAQUE_REFERENCE_MODELS, RESERVED_PLACEMENTS } from "./area-register";
import { checkCode } from "./code-check";
import { CODE_AREA_MAP, isCompositionRoot, makeAreaResolver } from "./code-area-map";
import { KNOWN_CODE_VIOLATIONS } from "./known-code-violations";
import { kernelDynamicDelegateFailures } from "./kernel-dynamic-delegate";
import { KNOWN_SCHEMA_VIOLATIONS } from "./known-violations";
import { readSchema, readSourceFiles } from "./load-repo";
import mirrorSnapshot from "./mirror-snapshot.json";
import { OPAQUE_REFERENCE_FIELDS } from "./opaque-references";
import { checkSchema, resolveIdFieldTarget } from "./schema-check";

const REAL_SCHEMA = readSchema();
const files = readSourceFiles();
const real = (p: string) => files.find((f) => f.path === p)!;
const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
const resolve = makeAreaResolver(CODE_AREA_MAP);

function addToModel(schema: string, model: string, ...lines: string[]): string {
  const start = schema.search(new RegExp(`^model ${model} \\{`, "m"));
  if (start < 0) throw new Error(`no model ${model}`);
  const end = schema.indexOf("\n}", start);
  return `${schema.slice(0, end)}\n  ${lines.join("\n  ")}${schema.slice(end)}`;
}
const run = (schemaText: string) =>
  checkSchema({ schemaText, register: AREA_REGISTER, allowlist: KNOWN_SCHEMA_VIOLATIONS, mirrorSnapshot, opaqueReferenceModels: OPAQUE_REFERENCE_MODELS, reservedPlacements: RESERVED_PLACEMENTS, opaqueReferenceFields: OPAQUE_REFERENCE_FIELDS });
const check = (files: { path: string; text: string }[]) => checkCode({ files, areaOfFile: resolve, areaOfModel, coreMirrors: run(REAL_SCHEMA).coreMirrors, allowlist: [] });

describe("K-S2: Document.uploadedBy is an opaque actor id (design §3.2)", () => {
  it("the schema has no Document.uploadedBy relation and User has no uploadedDocuments mirror; uploadedById stays", () => {
    expect(REAL_SCHEMA).not.toMatch(/^\s*uploadedBy\s+User\b/m);
    expect(REAL_SCHEMA).not.toMatch(/^\s*uploadedDocuments\s+Document\[\]/m);
    expect(REAL_SCHEMA).toMatch(/^\s*uploadedById\s+String\s+@db\.ObjectId/m);
  });

  it("the residue entry is gone from the schema allowlist, and the mirror from the snapshot", () => {
    expect(KNOWN_SCHEMA_VIOLATIONS.map((v) => v.key)).not.toContain("Document.uploadedBy -> User");
    expect(mirrorSnapshot).not.toHaveProperty("User.uploadedDocuments");
  });

  it("re-acquiring the relation fails on the link (core -> platform) and on the mirror", () => {
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "Document", 'uploadedBy User @relation("UserUploadedDocuments", fields: [uploadedById], references: [id])'),
      "User",
      'uploadedDocuments Document[] @relation("UserUploadedDocuments")',
    );
    const text = run(edited).failures.join("\n");
    expect(text).toMatch(/New cross-area stored link: Document\.uploadedBy -> User \(core -> platform\) at schema\.prisma:\d+\. core may not read platform/);
    expect(text).toMatch(/Platform model gained a mirror list not in the snapshot: User\.uploadedDocuments -> Document\./);
  });

  it("uploadedById resolves to no model, so it needs no opaque entry (like createdById); an id naming User would", () => {
    const models = new Set(areaOfModel.keys());
    expect(resolveIdFieldTarget("uploadedById", models)).toBeUndefined();
    expect(run(addToModel(REAL_SCHEMA, "Document", "uploaderUserId String? @db.ObjectId")).failures).toEqual([
      expect.stringMatching(/^New cross-area implied link: Document\.uploaderUserId -> User \(core -> platform\)/),
    ]);
  });
});

describe("K-C6: the Unit page's currency is composed at the route (design §3.4)", () => {
  it("the residue entry is gone from the code allowlist", () => {
    expect(KNOWN_CODE_VIOLATIONS.map((v) => v.key)).not.toContain("src/controller/admin/unit/UnitCompanyController.ts -> model:Company");
  });

  it("a core controller reading the Company model fails (core may not read platform)", () => {
    const result = check([
      { path: "src/controller/admin/unit/probe.ts", text: 'import prisma from "@/lib/prisma";\nexport const f = (id: string) => prisma.company.findFirst({ where: { id }, select: { currency: true } });\n' },
      { path: "src/lib/prisma.ts", text: "export default {} as any;\n" },
    ]);
    expect(result.failures).toEqual([expect.stringMatching(/probe\.ts:2 \(core\) uses the Company model \(platform\)\. core may not read platform\./)]);
  });

  it("a core controller importing the platform currency helper fails", () => {
    const result = check([
      { path: "src/controller/admin/unit/probe.ts", text: 'import { activeCompanyCurrency } from "@/services/company-currency";\nexport const f = activeCompanyCurrency;\n' },
      { path: "src/services/company-currency.ts", text: "export const activeCompanyCurrency = 1;\n" },
    ]);
    expect(result.failures).toEqual([expect.stringMatching(/probe\.ts:1 \(core\) imports src\/services\/company-currency\.ts \(platform\)\. core may not read platform\./)]);
  });

  it("the route that wires the lookup is a composition root; the lookup is platform and the handler is core", () => {
    expect(isCompositionRoot("src/routes/admin/unit/UnitCompany.Routes.ts")).toBe(true);
    expect(resolve("src/services/company-currency.ts")).toBe("platform");
    expect(resolve("src/controller/admin/unit/UnitCompanyController.ts")).toBe("core");
  });
});

describe("what the split leaves as named residue this run", () => {
  // Brief 12 integration: the Brief 8/9 modules were written while core read platform (ADR-019, pre-kernel).
  // Under the kernel rules one more core -> platform model read surfaced (the handover's owner-login check,
  // src/areas/core/ownership.service.ts -> model:User). Threshold written before counting: exactly one. It is
  // named K-C7 (K-C6 is closed) and goes with K-S1, so the pin names it here instead of being loosened.
  it("names exactly K-S1 and K-S3 on the schema allowlist, and K-C1 to K-C4 plus the integration's K-C7 on the code allowlist (K-C5 closed 23 Nov 2026)", () => {
    expect(KNOWN_SCHEMA_VIOLATIONS.filter((v) => v.basis.includes("Kernel split residue")).map((v) => v.key).sort()).toEqual(["Ownership.owner -> User", "Person.userId -> User"]);
    expect(KNOWN_CODE_VIOLATIONS.filter((v) => v.basis.includes("Kernel split residue")).map((v) => /K-C\d/.exec(v.basis)![0]).sort()).toEqual(["K-C1", "K-C2", "K-C3", "K-C4", "K-C7"]);
  });
});
describe("D2 (ARCH-REVIEW-S5): J-3 widened to the reviewer's rewrites of d3b", () => {
  const validators = () => real("src/utils/validators.ts");
  const appended = (code: string) => ({ ...validators(), text: `${validators().text}\n${code}\n` });
  const byKey = expect.stringMatching(/^src\/utils\/validators\.ts:\d+ \(kernel\) reaches a Prisma delegate by key/);

  it("E3: a delegate bound to a variable first (const del = p[m]; del.count({})) fails", () => {
    expect(kernelDynamicDelegateFailures([appended("export const archRevA = (p: any, m: string) => { const del = p[m]; return del.count({}); };")], resolve)).toEqual([byKey]);
  });

  it("E4: Reflect.get(p, m).findMany({}) fails, cast or not", () => {
    expect(kernelDynamicDelegateFailures([appended("export const archRevB = (p: any, m: string) => (Reflect.get(p, m) as any).findMany({});")], resolve)).toEqual([byKey]);
    expect(kernelDynamicDelegateFailures([appended("export const archRevB2 = (p: any, m: string) => Reflect.get(p, m).findMany({});")], resolve)).toEqual([byKey]);
  });

  it("the two combined: Reflect.get bound to a name, then aliased, then called; and a client reached through Reflect.get", () => {
    expect(kernelDynamicDelegateFailures([appended("export const archRevC = (p: any, m: string) => { let d: any; d = Reflect.get(p, m); const again = d; return again.findFirst({}); };")], resolve)).toEqual([byKey]);
    expect(kernelDynamicDelegateFailures([{ path: "src/utils/money.ts", text: "export const f = (prisma: any, m: string) => Reflect.get(prisma, m);" }], resolve)).toHaveLength(1);
  });

  it("still passes: a record read by key, a bound record, Reflect.get on a non-Prisma use, and the same code in a pm file", () => {
    expect(kernelDynamicDelegateFailures([{ path: "src/utils/money.ts", text: "export const f = (o: Record<string, number>, k: string) => { const v = o[k]; return v + 1; };" }], resolve)).toEqual([]);
    expect(kernelDynamicDelegateFailures([{ path: "src/utils/money.ts", text: "export const g = (o: object, k: string) => String(Reflect.get(o, k));" }], resolve)).toEqual([]);
    expect(kernelDynamicDelegateFailures([{ path: "src/areas/pm/x.ts", text: "export const h = (p: any, m: string) => { const del = p[m]; return del.count({}); };" }], resolve)).toEqual([]);
    expect(kernelDynamicDelegateFailures(files, resolve)).toEqual([]); // today's repository
  });
});
// ----- end brief 11 S5 -----
