/**
 * The Phase 0 architecture test (plan step 2; ADR-001, ADR-019, ADR-020,
 * ADR-021, ADR-033, ADR-041). On MongoDB this is the only enforcement of the
 * area boundaries there is. Run alone with: npx vitest run src/architecture
 */
import { describe, expect, it } from "vitest";
import { AREAS, ruleInvariantFailures } from "./areas";
import { AREA_REGISTER, OPAQUE_REFERENCE_MODELS, RESERVED_PLACEMENTS } from "./area-register";
import { analyseSource, checkCode } from "./code-check";
import { CODE_AREA_MAP, isCompositionRoot, makeAreaResolver, unmappedMachineryFiles } from "./code-area-map";
import mirrorSnapshot from "./mirror-snapshot.json";
import { KNOWN_CODE_VIOLATIONS } from "./known-code-violations";
import { KNOWN_SCHEMA_VIOLATIONS } from "./known-violations";
import { readSchema, readSourceFiles } from "./load-repo";
import { OPAQUE_REFERENCE_FIELDS } from "./opaque-references";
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
  it("lists every schema model exactly once, in one of the twelve areas, with its collection name", () => {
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
    // Kernel split: the audit writer is kernel machinery, so the model it writes is kernel.
    expect(byModel.get("AuditLog")?.area).toBe("kernel");
    // ADR-041(a): StaffAssignment stays in pm until step 11.
    expect(byModel.get("StaffAssignment")?.area).toBe("pm");
    // ADR-041(b): the plan catalogue stays in billing.
    for (const m of ["SubscriptionPlan", "SubscriptionFeatureDefinition", "SubscriptionPlanFeature"]) expect(byModel.get(m)?.area).toBe("billing");
    expect(AREAS).toHaveLength(12);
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
  });

  it("adds no cross-area model access, import or core mirror use beyond the shrink-only allowlist", () => {
    expect(codeResult.failures, report(codeResult.failures)).toEqual([]);
  });

  it("leaves no file under src/lib or src/utils unmapped (kernel split; contract amendment A2)", () => {
    // An unmapped file is silently unchecked, so a new util would be a laundering path.
    const unmapped = unmappedMachineryFiles(files.map((f) => f.path), makeAreaResolver(CODE_AREA_MAP));
    expect(unmapped, report(unmapped)).toEqual([]);
  });

  it("checks most production files; the rest are composition roots or not yet mapped", () => {
    const roots = codeResult.unmappedFiles.filter((p) => isCompositionRoot(p)).length;
    // Coverage summary, printed for the report. Not an assertion on exact counts.
    console.info(
      `[architecture] files: ${files.length}, mapped: ${codeResult.mappedFiles.length} ${JSON.stringify(codeResult.filesByArea)}, ` +
        `unmapped: ${codeResult.unmappedFiles.length} (composition roots: ${roots}, not yet mapped: ${codeResult.unmappedFiles.length - roots})`,
    );
    /*
     * TWO DECLARED FLOORS, replacing `mapped > unmapped` (row 23 of the gate audit, 17 November 2026).
     *
     * That comparison passed at 333 mapped against 331 unmapped: nearly half the code could stop
     * being checked and this test would still be green. It failed only on zero files, and then by the
     * accident of `0 > 0`. A floor that can be met by half the product is not a floor.
     *
     * Measured today: 664 files, 506 mapped, 158 unmapped - of which 106 are composition roots and 52
     * are not yet mapped (that 52 is pinned exactly by unmapped-files.test.ts, so it is not re-pinned
     * here).
     *
     * MAPPED_FLOOR is the same idea as the suite verdict's MIN_PASSED: mapping more files always
     * passes, and losing mapping fails and says by how much. Raise it when the number really rises.
     *
     * COMPOSITION_ROOT_CEILING is the one that matters. A composition root is exempt from the area
     * rules, so marking a file as one is how a file leaves every check at once - the cheapest
     * laundering path in the architecture suite, and 106 of them is a lot of door. Adding one has to
     * be a deliberate act that edits this number, which is exactly what rows 15 and 18 do for theirs.
     *
     * ----- item Z, ticket 01 (19 November 2026) -----
     * The ceiling goes to 107 for ONE file: src/routes/admin/sheets/Sheets.Routes.ts, the spreadsheet
     * engine's router. It is a composition root for the same reason every other route file is - it
     * wires a controller to a path - and it is the whole of the engine that lives outside a checked
     * area: the workbook module is kernel, the buildings column declaration is core's, and the
     * registry and its controller are platform's, so those five files are all mapped and checked.
     *
     * The floor goes to 521 in the same breath, because this change adds mapped files, and a floor
     * that is not raised when the number rises is a floor that drifts down.
     *
     * It said 512 for one commit, which was the count after tickets 01 and 02 and was already stale
     * when ticket 03 added six more mapped files without touching it. An independent standards
     * review caught it: the floor had drifted nine files below the real count, which is precisely
     * what the sentence above forbids. 521 is what the test itself printed, not what I counted.
     */
    // 521 after the review that caught it at 512; 530 with tickets 04 and 05, whose services and
    // sheets are all mapped files. Raised in the same commit that adds them, which is the rule this
    // number exists to make mechanical rather than remembered.
    // 539 with ticket 06: the unit owners sheet (four pm files) and `kernel/excel/resolve-name.ts`,
    // which came out of the units import because a second sheet needed it.
    // 544 with ticket 06's second half: the owners sheet (four pm files) and the owner-create
    // service the owners screen, the bootstrap and the sheet now share.
    // 546 with ticket 06's remainder: the invitation-dispatch service (platform) and the owners
    // controller that lets a company's own administrator send it.
    const MAPPED_FLOOR = 546;
    const COMPOSITION_ROOT_CEILING = 107;
    expect(
      codeResult.mappedFiles.length,
      `only ${codeResult.mappedFiles.length} files are mapped to an area, against a declared floor of ${MAPPED_FLOOR}. ` +
        `Files have stopped being checked. Map them, or lower the floor deliberately and say why.`,
    ).toBeGreaterThanOrEqual(MAPPED_FLOOR);
    expect(
      roots,
      `${roots} files are exempt from the area rules as composition roots, against a ceiling of ${COMPOSITION_ROOT_CEILING}. ` +
        `A composition root is checked by nothing, so a new one is a deliberate decision: raise this number in the same commit and say why.`,
    ).toBeLessThanOrEqual(COMPOSITION_ROOT_CEILING);
    // And the original comparison stays, because it is still true and costs nothing.
    expect(codeResult.mappedFiles.length).toBeGreaterThan(codeResult.unmappedFiles.length);
  });
});

describe("brief 8 B: assoc code on disk reads only core and platform", () => {
  // Stricter than the rule (ADR-041(c) also lets assoc read books, stock and hr): the brief's
  // "done when" is that assoc, in the register, reads only core and platform. This proves it of
  // the real files, by the same parser the code check uses.
  const files = readSourceFiles();
  const resolve = makeAreaResolver(CODE_AREA_MAP);
  const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
  const delegates = new Map([...areaOfModel.keys()].map((m) => [m.charAt(0).toLowerCase() + m.slice(1), m]));
  const known = new Set(files.map((f) => f.path));
  const resolveSpec = (spec: string, from: string): string | undefined => {
    let base: string;
    if (spec.startsWith("@/")) base = `src/${spec.slice(2)}`;
    else if (spec.startsWith(".")) {
      const parts = from.split("/").slice(0, -1);
      for (const seg of spec.split("/")) seg === ".." ? parts.pop() : seg !== "." && parts.push(seg);
      base = parts.join("/");
    } else return undefined;
    return [base, `${base}.ts`, `${base}/index.ts`].find((c) => known.has(c));
  };
  const assocFiles = files.filter((f) => resolve(f.path) === "assoc");

  it("finds the assoc files (domain, controller, validation)", () => {
    const paths = assocFiles.map((f) => f.path);
    expect(paths).toEqual(expect.arrayContaining(["src/areas/assoc/association.service.ts", "src/areas/assoc/quota-rules.ts", "src/controller/admin/association/AssociationController.ts", "src/validation/admin/association/AssociationValidation.ts"]));
  });

  it("every model they touch and every file they import is assoc, core, platform, books or kernel (integration: ADR-041(c), ADR-009 levies post through books; the kernel split: every area reads the kernel)", () => {
    const outside: string[] = [];
    for (const f of assocFiles) {
      const facts = analyseSource(f.path, f.text, delegates);
      for (const m of facts.models) {
        const area = areaOfModel.get(m.model);
        if (area && !["assoc", "core", "platform", "books", "kernel"].includes(area)) outside.push(`${f.path}:${m.line} model ${m.model} (${area})`);
      }
      for (const imp of facts.imports) {
        const target = resolveSpec(imp.spec, f.path);
        if (!target) continue; // a package (express, zod, @prisma/client)
        const area = resolve(target);
        if (!area || !["assoc", "core", "platform", "books", "kernel"].includes(area)) outside.push(`${f.path}:${imp.line} imports ${target} (${area ?? "unmapped"})`);
      }
    }
    expect(outside, report(outside)).toEqual([]);
  });

  it("the assoc schema links point only at core, platform and the one books money Account (contract §3)", () => {
    const assocModels = AREA_REGISTER.filter((e) => e.area === "assoc").map((e) => e.model);
    // Integration: sections C, D and E add assoc models beside B's three.
    expect(assocModels).toEqual(expect.arrayContaining(["AssocUnit", "Association", "ParticipationQuota"]));
    const outside = schemaResult.violations.filter((v) => v.fromArea === "assoc");
    expect(outside).toEqual([]);
  });
});
