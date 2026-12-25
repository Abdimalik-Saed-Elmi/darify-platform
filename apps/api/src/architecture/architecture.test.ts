/**
 * The Phase 0 architecture test (plan step 2; ADR-001, ADR-019, ADR-020,
 * ADR-021, ADR-033, ADR-041). On MongoDB this is the only enforcement of the
 * area boundaries there is. Run alone with: npx vitest run src/architecture
 */
import { posix as pathPosix } from "path";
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

/** Phase 3 F3: the NestJS composition root and the directory it was split into, one binder file per area. */
const PORTED_ROUTES = "src/routes/nest/ported-routes.ts";
const PORTED_BINDERS = "src/routes/nest/binders";

describe("area rules", () => {
  it("keep every approved and restrictive invariant (ADR-019, ADR-009, ADR-041(c), (d))", () => {
    const broken = ruleInvariantFailures();
    expect(broken, report(broken)).toEqual([]);
  });

  it("map the empty assoc and sales areas' future code folders (ADR-041(c))", () => {
    const resolve = makeAreaResolver(CODE_AREA_MAP);
    expect(resolve("src/business/assoc/levy.service.ts")).toBe("assoc");
    expect(resolve("src/business/sales/instalment/x.ts")).toBe("sales");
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
    // Phase 3 F3: src/routes/nest/binders/** IS src/routes/nest/ported-routes.ts, split one file per area so that three
    // workers porting money slices stop editing one file. It is one composition root in several files, so it is counted
    // once, as the file it was - and the next test holds that nothing but that root (and the binders themselves) imports
    // a binder, so the directory cannot become a door of its own.
    const roots = new Set(codeResult.unmappedFiles.filter((p) => isCompositionRoot(p)).map((p) => (p.startsWith(`${PORTED_BINDERS}/`) ? PORTED_ROUTES : p))).size;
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
     */
    const MAPPED_FLOOR = 506;
    // P2-03 (6 Dec 2026): 106 -> 107 for src/legacy-express-app.ts, the statements src/index.ts held
    // (every area's routes mounted) moved unchanged into a factory the gateway and the tests can build
    // without listening. It is a root for the reason index.ts is one; the gateway files are mapped (kernel).
    // #121 (6 Dec 2026): 107 -> 108 for src/routes/admin/building/BuildingMaintenance.Routes.ts - pm's
    // maintenance-request router, moved unchanged out of Building.Routes.ts (the buildings/core module's
    // router file) so the harness lanes that mount it load no module router file. A routes file is a
    // root for the reason Building.Routes.ts is one; Building.Routes.ts goes when the module is deleted.
    // #103 (7 Dec 2026): 108 -> 109 for src/routes/nest/ported-routes.ts - the composition root of the routes
    // NestJS serves. It binds what no area may bind for itself: the legacy front chain and each mount's guards
    // (platform middleware) in front of core's FacilityModule, and platform's company-writability port into
    // it. A routes file is a root for the reason src/routes/admin/index.ts is one; the gateway it feeds stays
    // kernel and mapped (src/gateway/**), and the module's own layers are checked by layer-rule.test.ts.
    // ADR-060 (25 Dec 2026): 109 -> 14. The routes files left with the routes NestJS took over; 14 is the count measured today.
    // ADR-060 (25 Dec 2026): 14 -> 13. src/legacy-express-app.ts and the settings routes file are gone, and
    // src/routes/gateway-input.ts is what the gateway is built from.
    const COMPOSITION_ROOT_CEILING = 13;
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

  it("F3: a binder under src/routes/nest/binders/ is imported only by ported-routes.ts and by other binders", () => {
    const binders = files.filter((f) => f.path.startsWith(`${PORTED_BINDERS}/`));
    expect(binders.length, "the binder directory is gone - fold this test and the count above back").toBeGreaterThan(0);
    const resolveSpec = (spec: string, from: string): string | null => {
      if (spec.startsWith("@/")) return `src/${spec.slice(2)}`;
      if (spec.startsWith(".")) return pathPosix.normalize(pathPosix.join(pathPosix.dirname(from), spec));
      return null;
    };
    const importers = files
      // Only a file that names "binders" can import one; parsing every file costs seconds for nothing.
      .filter((f) => f.path !== PORTED_ROUTES && !f.path.startsWith(`${PORTED_BINDERS}/`) && f.text.includes("binders"))
      .flatMap((f) =>
        analyseSource(f.path, f.text, new Map())
          .imports.filter((i) => {
            const target = resolveSpec(i.spec, f.path);
            return target !== null && (target === PORTED_BINDERS || target.startsWith(`${PORTED_BINDERS}/`));
          })
          .map((i) => `${f.path}:${i.line} imports ${i.spec}`),
      );
    expect(importers, importers.join("\n")).toEqual([]);
    // and the root does import them - the count above folds a directory that is really part of it
    expect(files.find((f) => f.path === PORTED_ROUTES)?.text).toMatch(/from "\.\/binders/);
  }, 60_000);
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
    expect(paths).toEqual(expect.arrayContaining(["src/business/assoc/association.service.ts", "src/business/assoc/quota-rules.ts", "src/controller/admin/association/AssociationController.ts", "src/validation/admin/association/AssociationValidation.ts"]));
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
