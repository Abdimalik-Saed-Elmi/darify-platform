// ----- brief 11 S5 -----
// Brief 11 section 5: the kernel split executed on the line (docs/plans/KERNEL-SPLIT-design.md;
// BRIEF-11-contracts.md amendment 1, "Section 5"). K-S2 and K-C6 are built, so their residue entries
// are gone from the shrink-only lists. These tests pin that the crossings those entries covered now
// fail, and that what the design leaves as residue this run (K-S1, K-S3, K-C1 to K-C5) is still named.
import { describe, expect, it } from "vitest";
import { AREA_REGISTER, OPAQUE_REFERENCE_MODELS, RESERVED_PLACEMENTS } from "./area-register";
import { checkCode } from "./code-check";
import { CODE_AREA_MAP, isCompositionRoot, makeAreaResolver } from "./code-area-map";
import { KNOWN_CODE_VIOLATIONS } from "./known-code-violations";
import { KNOWN_SCHEMA_VIOLATIONS } from "./known-violations";
import { readSchema } from "./load-repo";
import mirrorSnapshot from "./mirror-snapshot.json";
import { OPAQUE_REFERENCE_FIELDS } from "./opaque-references";
import { checkSchema, resolveIdFieldTarget } from "./schema-check";

const REAL_SCHEMA = readSchema();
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
  it("names exactly K-S1 and K-S3 on the schema allowlist, and K-C1 to K-C5 on the code allowlist", () => {
    expect(KNOWN_SCHEMA_VIOLATIONS.filter((v) => v.basis.includes("Kernel split residue")).map((v) => v.key).sort()).toEqual(["Ownership.owner -> User", "Person.userId -> User"]);
    expect(KNOWN_CODE_VIOLATIONS.filter((v) => v.basis.includes("Kernel split residue")).map((v) => /K-C\d/.exec(v.basis)![0]).sort()).toEqual(["K-C1", "K-C2", "K-C3", "K-C4", "K-C5"]);
  });
});
// ----- end brief 11 S5 -----
