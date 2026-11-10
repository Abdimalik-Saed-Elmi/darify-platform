/**
 * Schema half of the architecture test (ADR-001, ADR-020).
 *
 * Pure: takes schema text and the register/rules/fixtures as arguments, so the
 * negative tests can run it over modified in-memory copies of the schema.
 */
import { type Area, TENANCY_KEY, isArea, mayRead } from "./areas";
import type { AreaRegisterEntry, ReservedPlacement } from "./area-register";
import type { OpaqueReferenceField } from "./opaque-references";
import { type PrismaSchema, isMirror, isRelationField, isStoredLink, parsePrismaSchema } from "./prisma-schema";

export type LinkKind = "stored" | "implied";

export interface LinkViolation {
  kind: LinkKind;
  model: string;
  field: string;
  target: string;
  fromArea: Area;
  toArea: Area;
  line: number;
  /** Stable allowlist key: `Model.field -> Target`. */
  key: string;
}

export interface AllowlistEntry {
  key: string;
  reason: string;
  /**
   * What the entry rests on and what removes it: the rule letter of ADR-041,
   * the ADR, and the plan step that deletes it (or "no step scheduled").
   */
  basis?: string;
}

/**
 * Areas whose models' mirror lists are snapshotted (ADR-020 for core;
 * ADR-041(i) adds platform and books). A mirror on one of these models that
 * is not in the snapshot fails the build.
 */
export const MIRROR_SNAPSHOT_AREAS: readonly Area[] = ["kernel", "core", "platform", "books"];

/** `Model.field` -> target model, for every mirror field on a snapshotted model. */
export type MirrorSnapshot = Readonly<Record<string, string>>;

export interface SchemaCheckInput {
  schemaText: string;
  register: readonly AreaRegisterEntry[];
  allowlist: readonly AllowlistEntry[];
  mirrorSnapshot: MirrorSnapshot;
  opaqueReferenceModels?: readonly string[];
  /** Planned models whose area is already decided (ADR-041(a), (b)). */
  reservedPlacements: readonly ReservedPlacement[];
  /** Id-named fields deliberately exempt from the implied-link rule (ADR-041(e), (g)). */
  opaqueReferenceFields: readonly OpaqueReferenceField[];
}

export interface SchemaCheckResult {
  schema: PrismaSchema;
  /** Problems that fail the build, as human-readable lines. */
  failures: string[];
  /** Every direction violation found (allowlisted or not). */
  violations: LinkViolation[];
  newViolations: LinkViolation[];
  staleAllowlist: AllowlistEntry[];
  /** Mirrors on core models only (the code check uses these, ADR-020). */
  coreMirrors: Record<string, string>;
  /** Mirrors on every snapshotted model (MIRROR_SNAPSHOT_AREAS). */
  snapshotMirrors: Record<string, string>;
  newMirrors: string[];
  staleMirrors: string[];
  /** `@db.ObjectId` scalars named like a reference that could not be resolved to a model. */
  unresolvedIdFields: string[];
}

/**
 * Resolve an id-like scalar name to a model by its trailing camel-case words:
 * `parentCompanyId` -> Company, `assignedBuildingIds` -> Building,
 * `defaultAccountId` -> Account. Returns undefined when no suffix names a
 * model (`createdById`, `sourceId`, `batchId`), which is how deliberately
 * opaque references (ADR-009, ADR-019) stay out of the check.
 */
export function resolveIdFieldTarget(fieldName: string, modelNames: ReadonlySet<string>): string | undefined {
  const m = /^(.+?)Ids?$/.exec(fieldName);
  if (!m) return undefined;
  const words = m[1].replace(/^[a-z]/, (c) => c.toUpperCase()).split(/(?=[A-Z])/);
  for (let start = 0; start < words.length; start++) {
    const candidate = words.slice(start).join("");
    if (modelNames.has(candidate)) return candidate;
  }
  return undefined;
}

export function collectMirrors(schema: PrismaSchema, areaOf: ReadonlyMap<string, Area>, areas: readonly Area[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const model of schema.models.values()) {
    const area = areaOf.get(model.name);
    if (!area || !areas.includes(area)) continue;
    for (const f of model.fields) if (isMirror(schema, f)) out[`${model.name}.${f.name}`] = f.type;
  }
  return out;
}

export function checkSchema(input: SchemaCheckInput): SchemaCheckResult {
  const schema = parsePrismaSchema(input.schemaText);
  const failures: string[] = [];

  // ---- 1. Register <-> schema, both directions, one entry per model.
  const areaOf = new Map<string, Area>();
  const seen = new Set<string>();
  for (const entry of input.register) {
    if (seen.has(entry.model)) failures.push(`Register lists ${entry.model} more than once.`);
    seen.add(entry.model);
    if (!isArea(entry.area)) failures.push(`Register puts ${entry.model} in unknown area "${entry.area}".`);
    const model = schema.models.get(entry.model);
    if (!model) {
      failures.push(`Register lists ${entry.model}, but schema.prisma has no such model. Remove it from area-register.ts.`);
      continue;
    }
    if (model.collection !== entry.collection) {
      failures.push(`Register says ${entry.model} is stored in "${entry.collection}", but the schema maps it to "${model.collection}" (ADR-021: collections are not renamed in Phase 0).`);
    }
    areaOf.set(entry.model, entry.area);
  }
  for (const name of schema.models.keys()) {
    if (!seen.has(name)) failures.push(`Model ${name} is in schema.prisma but not in the area register. Add it to area-register.ts with exactly one area.`);
  }

  // ---- 1b. Reserved placements of planned models (ADR-041(a), (b)).
  const reservedSeen = new Set<string>();
  for (const r of input.reservedPlacements) {
    if (reservedSeen.has(r.model)) failures.push(`Reserved placement for ${r.model} is listed more than once.`);
    reservedSeen.add(r.model);
    if (!isArea(r.area)) failures.push(`Reserved placement puts ${r.model} in unknown area "${r.area}".`);
    if (!r.basis.trim()) failures.push(`Reserved placement for ${r.model} has no basis.`);
    const placed = input.register.find((e) => e.model === r.model);
    if (placed && placed.area !== r.area) {
      failures.push(`Reserved model ${r.model} is registered in ${placed.area}, but it is reserved for ${r.area} (${r.basis}). Register it in ${r.area}.`);
    }
    if (!placed && schema.models.has(r.model)) {
      failures.push(`Reserved model ${r.model} is in schema.prisma; register it in ${r.area} (${r.basis}).`);
    }
  }

  // ---- 2. Direction of stored and implied links.
  const modelNames = new Set(schema.models.keys());

  // ---- 2a. Declared opaque references (ADR-041(e), (g)): each must exist and be needed.
  const opaqueFields = new Set<string>();
  for (const o of input.opaqueReferenceFields) {
    if (opaqueFields.has(o.field)) failures.push(`Opaque reference ${o.field} is listed more than once.`);
    opaqueFields.add(o.field);
    if (!o.rationale.trim()) failures.push(`Opaque reference ${o.field} has no rationale.`);
    const [modelName, fieldName] = o.field.split(".");
    const model = schema.models.get(modelName);
    const f = model?.fields.find((x) => x.name === fieldName);
    if (!model || !f) {
      failures.push(`Opaque reference ${o.field} no longer exists in schema.prisma. Delete it from opaque-references.ts.`);
      continue;
    }
    const backsRelation = model.fields.some((x) => (x.relationFields ?? []).includes(f.name));
    if (isRelationField(schema, f) || backsRelation) {
      failures.push(`Opaque reference ${o.field} declares or backs a relation, so it is not opaque. Remove the relation, or delete the line from opaque-references.ts.`);
      continue;
    }
    if (!/@db\.ObjectId\b/.test(f.attributes) || !/Ids?$/.test(f.name)) {
      failures.push(`Opaque reference ${o.field} is not an id-named @db.ObjectId scalar, so the exemption is not needed. Delete it from opaque-references.ts.`);
      continue;
    }
    const target = resolveIdFieldTarget(f.name, modelNames);
    const fromArea = areaOf.get(modelName);
    const toArea = target ? areaOf.get(target) : undefined;
    if (!target || !fromArea || !toArea || mayRead(fromArea, toArea)) {
      failures.push(`Opaque reference ${o.field} would not be flagged as a cross-area link, so the exemption is not needed. Delete it from opaque-references.ts.`);
    }
  }

  const violations: LinkViolation[] = [];
  const unresolvedIdFields: string[] = [];
  const push = (kind: LinkKind, model: string, field: string, target: string, line: number) => {
    const fromArea = areaOf.get(model);
    const toArea = areaOf.get(target);
    if (!fromArea || !toArea || mayRead(fromArea, toArea)) return;
    violations.push({ kind, model, field, target, fromArea, toArea, line, key: `${model}.${field} -> ${target}` });
  };

  for (const model of schema.models.values()) {
    const linkScalars = new Set(model.fields.flatMap((f) => f.relationFields ?? []));
    for (const f of model.fields) {
      if (isStoredLink(schema, f)) {
        push("stored", model.name, f.name, f.type, f.line);
      } else if (!isRelationField(schema, f) && f.name !== "id" && !linkScalars.has(f.name) && !opaqueFields.has(`${model.name}.${f.name}`) && /@db\.ObjectId\b/.test(f.attributes) && /Ids?$/.test(f.name)) {
        const target = resolveIdFieldTarget(f.name, modelNames);
        // The tenancy key is kernel data, not a link to platform's Company (areas.ts TENANCY_KEY).
        if (f.name === TENANCY_KEY.field && target === TENANCY_KEY.model) continue;
        // Brief 9 GU (J-1): the blanket opaque-model skip that stood here is removed. It exempted every
        // id-named field on AuditLog, present and future; the one field that needs it, AuditLog.userId,
        // is now a declared opaque reference (opaque-references.ts).
        if (target) push("implied", model.name, f.name, target, f.line);
        else unresolvedIdFields.push(`${model.name}.${f.name}`);
      }
    }
  }

  // ---- 3. Opaque-reference models hold no declared relation (ADR-019).
  for (const name of input.opaqueReferenceModels ?? []) {
    const model = schema.models.get(name);
    if (!model) continue;
    for (const f of model.fields) {
      if (isRelationField(schema, f)) failures.push(`${name}.${f.name} declares a relation to ${f.type}. ${name} must store record references as opaque type/id values (ADR-019).`);
    }
  }

  // ---- 4. Shrink-only allowlist.
  const allowed = new Map(input.allowlist.map((a) => [a.key, a]));
  const found = new Set(violations.map((v) => v.key));
  const newViolations = violations.filter((v) => !allowed.has(v.key));
  const staleAllowlist = input.allowlist.filter((a) => !found.has(a.key));
  for (const v of newViolations) {
    failures.push(
      `New cross-area ${v.kind} link: ${v.key} (${v.fromArea} -> ${v.toArea}) at schema.prisma:${v.line}. ` +
        `${v.fromArea} may not read ${v.toArea} (src/architecture/areas.ts). Remove the link, or record a decision and allowlist it.`,
    );
  }
  for (const a of staleAllowlist) {
    failures.push(`Allowlisted schema violation no longer exists: ${a.key}. Delete it from known-violations.ts (the list may only shrink).`);
  }
  if (new Set(input.allowlist.map((a) => a.key)).size !== input.allowlist.length) failures.push("Schema allowlist has duplicate keys.");

  // ---- 5. Mirror snapshot: core (ADR-020), platform and books (ADR-041(i)).
  const snapshotMirrors = collectMirrors(schema, areaOf, MIRROR_SNAPSHOT_AREAS);
  const coreMirrors = collectMirrors(schema, areaOf, ["core"]);
  const label = (key: string) => {
    const area = areaOf.get(key.split(".")[0]);
    return area ? area.charAt(0).toUpperCase() + area.slice(1) : "Unknown";
  };
  const newMirrors = Object.keys(snapshotMirrors).filter((k) => input.mirrorSnapshot[k] !== snapshotMirrors[k]);
  const staleMirrors = Object.keys(input.mirrorSnapshot).filter((k) => snapshotMirrors[k] !== input.mirrorSnapshot[k]);
  for (const k of newMirrors) {
    const area = label(k);
    failures.push(
      `${area} model gained a mirror list not in the snapshot: ${k} -> ${snapshotMirrors[k]}. ` +
        `${area === "Core" ? "ADR-020" : "ADR-020, ADR-041(i)"}: a new ${area.toLowerCase()} mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.`,
    );
  }
  for (const k of staleMirrors) {
    failures.push(`Snapshot lists ${label(k).toLowerCase()} mirror ${k} -> ${input.mirrorSnapshot[k]}, which no longer exists. Delete that line from mirror-snapshot.json (removing mirrors is always allowed).`);
  }

  return { schema, failures, violations, newViolations, staleAllowlist, coreMirrors, snapshotMirrors, newMirrors, staleMirrors, unresolvedIdFields };
}
