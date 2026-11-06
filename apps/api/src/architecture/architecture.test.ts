/**
 * The Phase 0 architecture test (plan step 2; ADR-001, ADR-019, ADR-020,
 * ADR-021, ADR-033, ADR-041). On MongoDB this is the only enforcement of the
 * area boundaries there is. Run alone with: npx vitest run src/architecture
 */
import { describe, expect, it } from "vitest";
import { AREAS, ruleInvariantFailures } from "./areas";
import { AREA_REGISTER, OPAQUE_REFERENCE_MODELS, RESERVED_PLACEMENTS } from "./area-register";
import { checkCode } from "./code-check";
import { CODE_AREA_MAP, isCompositionRoot, makeAreaResolver } from "./code-area-map";
import mirrorSnapshot from "./mirror-snapshot.json";
import { KNOWN_CODE_VIOLATIONS } from "./known-code-violations";
import { KNOWN_SCHEMA_VIOLATIONS } from "./known-violations";
import { readSchema, readSourceFiles } from "./load-repo";
import { OPAQUE_REFERENCE_FIELDS } from "./opaque-references";
import { PERSON_IDENTITY_PORT, RULED_EDGES, ruledEdgeFailures } from "./ruled-edges";
import { checkSchema } from "./schema-check";

const schemaResult = checkSchema({
  schemaText: readSchema(),
  register: AREA_REGISTER,
  allowlist: KNOWN_SCHEMA_VIOLATIONS,
  mirrorSnapshot,
  opaqueReferenceModels: OPAQUE_REFERENCE_MODELS,
  reservedPlacements: RESERVED_PLACEMENTS,
  opaqueReferenceFields: OPAQUE_REFERENCE_FIELDS,
});

const report = (failures: string[]) => (failures.length ? `\n  - ${failures.join("\n  - ")}\n` : "");

describe("area rules", () => {
  it("keep every approved and restrictive invariant (ADR-019, ADR-009, ADR-041(c), (d))", () => {
    const broken = ruleInvariantFailures();
    expect(broken, report(broken)).toEqual([]);
  });

  it("map the empty assoc and sales areas' future code folders (ADR-041(c))", () => {
    const resolve = makeAreaResolver(CODE_AREA_MAP);
    expect(resolve("src/areas/assoc/levy.service.ts")).toBe("assoc");
    expect(resolve("src/areas/sales/instalment/x.ts")).toBe("sales");
  });
});

describe("area register", () => {
  it("lists every schema model exactly once, in one of the eleven areas, with its collection name", () => {
    const registerFailures = schemaResult.failures.filter((f) => /^Register|^Model .* not in the area register/.test(f));
    expect(registerFailures, report(registerFailures)).toEqual([]);
    expect(AREA_REGISTER.length).toBe(schemaResult.schema.models.size);
  });

  it("keeps the ADR-019 and ADR-041 placements", () => {
    const byModel = new Map(AREA_REGISTER.map((e) => [e.model, e]));
    for (const m of ["MaintenanceRequest", "Expense", "ExpenseCategory"]) {
      expect(byModel.get(m)).toMatchObject({ area: "pm", provisional: true });
    }
    expect(byModel.get("UnitType")?.area).toBe("core");
    expect(byModel.get("AuditLog")?.area).toBe("platform");
    // ADR-041(a): StaffAssignment stays in pm until step 11.
    expect(byModel.get("StaffAssignment")?.area).toBe("pm");
    // ADR-041(b): the plan catalogue stays in billing.
    for (const m of ["SubscriptionPlan", "SubscriptionFeatureDefinition", "SubscriptionPlanFeature"]) expect(byModel.get(m)?.area).toBe("billing");
    expect(AREAS).toHaveLength(11);
  });

  it("places every reserved planned model in its reserved area (ADR-041(a), (b))", () => {
    const reserved = schemaResult.failures.filter((f) => /^Reserved/.test(f));
    expect(reserved, report(reserved)).toEqual([]);
    expect(new Map(RESERVED_PLACEMENTS.map((r) => [r.model, r.area]))).toEqual(
      new Map([
        ["RoleAssignment", "platform"],
        ["Entitlement", "platform"],
        ["EntitlementChange", "platform"],
      ]),
    );
  });
});

describe("schema links between areas", () => {
  it("adds no cross-area stored or implied link beyond the shrink-only allowlist, and the allowlist has no fixed entries", () => {
    const linkFailures = schemaResult.failures.filter((f) => /cross-area|Allowlisted schema|Schema allowlist/.test(f));
    expect(linkFailures, report(linkFailures)).toEqual([]);
  });

  it("keeps the audit log's record references opaque (ADR-019)", () => {
    const opaque = schemaResult.failures.filter((f) => /opaque type\/id/.test(f));
    expect(opaque, report(opaque)).toEqual([]);
  });

  it("lists only declared opaque reference fields that exist, are opaque and are needed (ADR-041(e), (g))", () => {
    const opaque = schemaResult.failures.filter((f) => /^Opaque reference/.test(f));
    expect(opaque, report(opaque)).toEqual([]);
  });

  it("gives every allowlist entry a basis (ADR-041)", () => {
    const missing = [...KNOWN_SCHEMA_VIOLATIONS, ...KNOWN_CODE_VIOLATIONS].filter((a) => !a.basis?.trim()).map((a) => a.key);
    expect(missing, report(missing)).toEqual([]);
  });

  it("has no failure the tests above do not cover", () => {
    // Every failure the checker raises must be caught by one of the filtered
    // assertions; this catches a new failure kind that no test filters for.
    expect(schemaResult.failures, report(schemaResult.failures)).toEqual([]);
  });
});

describe("mirror lists on core, platform and books models (ADR-020, ADR-041(i))", () => {
  it("gives no snapshotted model a mirror list outside the snapshot, and the snapshot lists only mirrors that exist", () => {
    const mirrorFailures = schemaResult.failures.filter((f) => /mirror/.test(f));
    expect(mirrorFailures, report(mirrorFailures)).toEqual([]);
  });
});

describe("code dependencies between areas", () => {
  const files = readSourceFiles();
  const codeResult = checkCode({
    files,
    areaOfFile: makeAreaResolver(CODE_AREA_MAP),
    areaOfModel: new Map(AREA_REGISTER.map((e) => [e.model, e.area])),
    coreMirrors: schemaResult.coreMirrors,
    allowlist: KNOWN_CODE_VIOLATIONS,
    ruledEdges: RULED_EDGES,
  });

  it("adds no cross-area model access, import or core mirror use beyond the shrink-only allowlist", () => {
    expect(codeResult.failures, report(codeResult.failures)).toEqual([]);
  });

  describe("the one platform -> core edge: the Person identity port (Q4-14; ADR-019, ADR-041 amendments)", () => {
    const platformToCoreKeys = [
      ...codeResult.violations.filter((v) => v.fromArea === "platform" && v.toArea === "core").map((v) => v.key),
      ...schemaResult.violations.filter((v) => v.fromArea === "platform" && v.toArea === "core").map((v) => v.key),
    ];
    const failures = ruledEdgeFailures({ edges: RULED_EDGES, files, areaOfFile: makeAreaResolver(CODE_AREA_MAP), platformToCoreKeys });

    it("is the only ruled edge; only its named callers import the port; nothing else in platform reaches core or Person", () => {
      expect(failures, report(failures)).toEqual([]);
    });

    it("is used, by exactly its platform callers (the unmapped caller is held by ruledEdgeFailures)", () => {
      expect(RULED_EDGES.length, `There are ${RULED_EDGES.length} ruled edges; exactly one is allowed (ADR-019 and ADR-041 amendments, Q4-14).`).toBe(1);
      const expected = ["src/controller/admin/user/CompanyUsers.Controller.ts", "src/controller/global/user/UserController.ts"].map((f) => `${f} -> ${PERSON_IDENTITY_PORT}`);
      const actual = [...codeResult.ruledEdgeUses].sort();
      const added = actual.filter((u) => !expected.includes(u));
      const gone = expected.filter((u) => !actual.includes(u));
      const explain = [
        ...added.map((u) => `Port use added: ${u}. Only the decided platform callers may use the port; the caller list may only shrink (ADR-019 and ADR-041 amendments, Q4-14).`),
        ...gone.map((u) => `Port use gone: ${u}. Delete the caller from RULED_EDGES, DECIDED_CALLERS and this pin (the caller list may only shrink).`),
      ];
      expect(actual, report(explain)).toEqual(expected);
    });
  });

  it("checks most production files; the rest are composition roots or not yet mapped", () => {
    const roots = codeResult.unmappedFiles.filter((p) => isCompositionRoot(p)).length;
    // Coverage summary, printed for the report. Not an assertion on exact counts.
    console.info(
      `[architecture] files: ${files.length}, mapped: ${codeResult.mappedFiles.length} ${JSON.stringify(codeResult.filesByArea)}, ` +
        `unmapped: ${codeResult.unmappedFiles.length} (composition roots: ${roots}, not yet mapped: ${codeResult.unmappedFiles.length - roots})`,
    );
    expect(codeResult.mappedFiles.length).toBeGreaterThan(codeResult.unmappedFiles.length);
  });
});
