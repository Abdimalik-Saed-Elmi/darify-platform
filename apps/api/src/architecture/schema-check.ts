/**
 * Schema half of the architecture test (ADR-001, ADR-020).
 *
 * Pure: takes schema text and the register/rules/fixtures as arguments, so the
 * negative tests can run it over modified in-memory copies of the schema.
 */
import { type Area, isArea, mayRead } from "./areas";
import type { AreaRegisterEntry } from "./area-register";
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
}

/** `Model.field` -> target model, for every mirror field on a core model. */
export type MirrorSnapshot = Readonly<Record<string, string>>;

export interface SchemaCheckInput {
  schemaText: string;
  register: readonly AreaRegisterEntry[];
  allowlist: readonly AllowlistEntry[];
  mirrorSnapshot: MirrorSnapshot;
  opaqueReferenceModels?: readonly string[];
}

export interface SchemaCheckResult {
  schema: PrismaSchema;
  /** Problems that fail the build, as human-readable lines. */
  failures: string[];
  /** Every direction violation found (allowlisted or not). */
  violations: LinkViolation[];
  newViolations: LinkViolation[];
  staleAllowlist: AllowlistEntry[];
  coreMirrors: Record<string, string>;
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

export function collectCoreMirrors(schema: PrismaSchema, areaOf: ReadonlyMap<string, Area>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const model of schema.models.values()) {
    if (areaOf.get(model.name) !== "core") continue;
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

  // ---- 2. Direction of stored and implied links.
  const modelNames = new Set(schema.models.keys());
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
      } else if (!isRelationField(schema, f) && f.name !== "id" && !linkScalars.has(f.name) && /@db\.ObjectId\b/.test(f.attributes) && /Ids?$/.test(f.name)) {
        const target = resolveIdFieldTarget(f.name, modelNames);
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

  // ---- 5. Core mirror snapshot (ADR-020).
  const coreMirrors = collectCoreMirrors(schema, areaOf);
  const newMirrors = Object.keys(coreMirrors).filter((k) => input.mirrorSnapshot[k] !== coreMirrors[k]);
  const staleMirrors = Object.keys(input.mirrorSnapshot).filter((k) => coreMirrors[k] !== input.mirrorSnapshot[k]);
  for (const k of newMirrors) {
    failures.push(
      `Core model gained a mirror list not in the snapshot: ${k} -> ${coreMirrors[k]}. ` +
        `ADR-020: a new core mirror is a decision someone has to argue for. If it is agreed, add it to core-mirror-snapshot.json.`,
    );
  }
  for (const k of staleMirrors) {
    failures.push(`Snapshot lists core mirror ${k} -> ${input.mirrorSnapshot[k]}, which no longer exists. Delete that line from core-mirror-snapshot.json (removing mirrors is always allowed).`);
  }

  return { schema, failures, violations, newViolations, staleAllowlist, coreMirrors, newMirrors, staleMirrors, unresolvedIdFields };
}
