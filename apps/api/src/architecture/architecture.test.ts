/**
 * The Phase 0 architecture test (plan step 2; ADR-001, ADR-019, ADR-020,
 * ADR-021, ADR-033). On MongoDB this is the only enforcement of the area
 * boundaries there is. Run alone with: npx vitest run src/architecture
 */
import { describe, expect, it } from "vitest";
import { AREAS } from "./areas";
import { AREA_REGISTER, OPAQUE_REFERENCE_MODELS } from "./area-register";
import { checkCode } from "./code-check";
import { CODE_AREA_MAP, isCompositionRoot, makeAreaResolver } from "./code-area-map";
import mirrorSnapshot from "./core-mirror-snapshot.json";
import { KNOWN_CODE_VIOLATIONS } from "./known-code-violations";
import { KNOWN_SCHEMA_VIOLATIONS } from "./known-violations";
import { readSchema, readSourceFiles } from "./load-repo";
import { checkSchema } from "./schema-check";

const schemaResult = checkSchema({
  schemaText: readSchema(),
  register: AREA_REGISTER,
  allowlist: KNOWN_SCHEMA_VIOLATIONS,
  mirrorSnapshot,
  opaqueReferenceModels: OPAQUE_REFERENCE_MODELS,
});

const report = (failures: string[]) => (failures.length ? `\n  - ${failures.join("\n  - ")}\n` : "");

describe("area register", () => {
  it("lists every schema model exactly once, in one of the nine areas, with its collection name", () => {
    const registerFailures = schemaResult.failures.filter((f) => /^Register|^Model .* not in the area register/.test(f));
    expect(registerFailures, report(registerFailures)).toEqual([]);
    expect(AREA_REGISTER.length).toBe(schemaResult.schema.models.size);
  });

  it("keeps the ADR-019 placements: maintenance and expenses provisional in pm, unit types in core", () => {
    const byModel = new Map(AREA_REGISTER.map((e) => [e.model, e]));
    for (const m of ["MaintenanceRequest", "Expense", "ExpenseCategory"]) {
      expect(byModel.get(m)).toMatchObject({ area: "pm", provisional: true });
    }
    expect(byModel.get("UnitType")?.area).toBe("core");
    expect(byModel.get("AuditLog")?.area).toBe("platform");
    expect(AREAS).toHaveLength(9);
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
});

describe("core mirror lists (ADR-020)", () => {
  it("gives no core model a mirror list outside the snapshot, and the snapshot lists only mirrors that exist", () => {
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
  });

  it("adds no cross-area model access, import or core mirror use beyond the shrink-only allowlist", () => {
    expect(codeResult.failures, report(codeResult.failures)).toEqual([]);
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
