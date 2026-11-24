/**
 * A small, dependency-free reader for `prisma/schema.prisma`.
 *
 * It understands only what the architecture test needs: models, their
 * collection names (`@@map`), and each field's type, list/optional markers and
 * `@relation(...)` arguments. Enums and composite `type` blocks are recorded by
 * name so a field's type can be told apart from a model reference.
 *
 * Pure: no file system access here, so it runs over in-memory copies of the
 * schema in the negative tests.
 */

export interface PrismaField {
  name: string;
  /** Base type name without `[]` or `?`. */
  type: string;
  isList: boolean;
  isOptional: boolean;
  /** The raw attribute text after the type, e.g. `@db.ObjectId @default(...)`. */
  attributes: string;
  /** `@relation("Name", ...)` or `@relation(name: "Name", ...)`, if any. */
  relationName?: string;
  /** `fields: [...]` of `@relation`. Present only on the side storing the link. */
  relationFields?: string[];
  /** `references: [...]` of `@relation`. */
  relationReferences?: string[];
  /** 1-based line in the schema text. */
  line: number;
}

export interface PrismaModel {
  name: string;
  /** `@@map("...")` value, or the model name when there is none. */
  collection: string;
  fields: PrismaField[];
  line: number;
}

export interface PrismaSchema {
  models: Map<string, PrismaModel>;
  enums: Set<string>;
  compositeTypes: Set<string>;
}

/** Remove `//` line comments (incl. `///`) and `/* *\/` blocks, keeping line numbers. */
function stripComments(text: string): string {
  let out = "";
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (inString) {
      out += c;
      if (c === "\\" && next !== undefined) {
        out += next;
        i += 2;
        continue;
      }
      if (c === '"') inString = false;
      i++;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
      i++;
      continue;
    }
    if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        if (text[i] === "\n") out += "\n";
        i++;
      }
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** Return the text inside the parentheses that open at `open` (index of "("). */
function balancedArgs(s: string, open: number): string {
  let depth = 0;
  let inString = false;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) return s.slice(open + 1, i);
    }
  }
  return s.slice(open + 1);
}

function listArg(args: string, key: string): string[] | undefined {
  const m = new RegExp(`\\b${key}\\s*:\\s*\\[([^\\]]*)\\]`).exec(args);
  if (!m) return undefined;
  return m[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseRelation(attributes: string): Pick<PrismaField, "relationName" | "relationFields" | "relationReferences"> | undefined {
  const idx = attributes.indexOf("@relation");
  if (idx < 0) return undefined;
  const open = attributes.indexOf("(", idx);
  // `@relation` with no parentheses is not valid Prisma, but tolerate it.
  if (open < 0 || attributes.slice(idx + "@relation".length, open).trim() !== "") return {};
  const args = balancedArgs(attributes, open);
  const named = /^\s*"([^"]*)"/.exec(args) ?? /\bname\s*:\s*"([^"]*)"/.exec(args);
  return {
    relationName: named?.[1],
    relationFields: listArg(args, "fields"),
    relationReferences: listArg(args, "references"),
  };
}

export function parsePrismaSchema(text: string): PrismaSchema {
  const lines = stripComments(text).split(/\r?\n/);
  const models = new Map<string, PrismaModel>();
  const enums = new Set<string>();
  const compositeTypes = new Set<string>();

  let block: { kind: string; name: string; line: number; fields: PrismaField[]; map?: string } | null = null;

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n].trim();
    if (!line) continue;

    if (!block) {
      const open = /^(model|enum|type|view)\s+(\w+)\s*\{/.exec(line);
      if (open) block = { kind: open[1], name: open[2], line: n + 1, fields: [] };
      continue;
    }

    if (line.startsWith("}")) {
      if (block.kind === "model" || block.kind === "view") {
        if (models.has(block.name)) throw new Error(`Duplicate model ${block.name} in schema`);
        models.set(block.name, { name: block.name, collection: block.map ?? block.name, fields: block.fields, line: block.line });
      } else if (block.kind === "enum") enums.add(block.name);
      else if (block.kind === "type") compositeTypes.add(block.name);
      block = null;
      continue;
    }

    if (block.kind === "enum") continue;

    if (line.startsWith("@@")) {
      const map = /^@@map\(\s*(?:name\s*:\s*)?"([^"]+)"/.exec(line);
      if (map) block.map = map[1];
      continue;
    }

    const field = /^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/.exec(line);
    if (!field) continue;
    const [, name, type, list, optional, attributes] = field;
    block.fields.push({
      name,
      type,
      isList: Boolean(list),
      isOptional: Boolean(optional),
      attributes: attributes.trim(),
      line: n + 1,
      ...(parseRelation(attributes) ?? {}),
    });
  }
  if (block) throw new Error(`Unterminated ${block.kind} ${block.name} in schema`);
  return { models, enums, compositeTypes };
}

/** True when the field's type is another model (i.e. it is a relation field). */
export function isRelationField(schema: PrismaSchema, field: PrismaField): boolean {
  return schema.models.has(field.type);
}

/** A relation field that holds the link (`fields:` present). */
export function isStoredLink(schema: PrismaSchema, field: PrismaField): boolean {
  return isRelationField(schema, field) && (field.relationFields?.length ?? 0) > 0;
}

/** A relation field that stores nothing: Prisma's required back-relation (ADR-020 "mirror"). */
export function isMirror(schema: PrismaSchema, field: PrismaField): boolean {
  return isRelationField(schema, field) && !(field.relationFields?.length ?? 0);
}
