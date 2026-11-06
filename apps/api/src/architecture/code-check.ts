/**
 * Code half of the architecture test (ADR-001, ADR-020).
 *
 * For every source file mapped to an area it finds:
 * - Prisma model access: `<x>.<delegate>.<method>(` for any receiver, plus a
 *   bare `prisma|tx|db|client|trx.<delegate>` (a delegate handed around);
 * - imports of other source files (`import`, `export ... from`, `require`,
 *   dynamic `import()`), resolved through the `@/` alias and relative paths;
 * - in core files only, `include`/`select`/`_count` style keys that name a
 *   core mirror list pointing at an area core may not read (ADR-020: core code
 *   may not use a mirror list to load module records).
 *
 * Pure: takes file contents as arguments; the test supplies them from disk or
 * in memory. Uses the TypeScript parser already in the project's toolchain.
 */
import * as ts from "typescript";
import { type Area, mayRead } from "./areas";
import type { AllowlistEntry } from "./schema-check";
import { isDecidedEdgeImport } from "./ruled-edge-decision";

export type CodeViolationKind = "model" | "import" | "mirror";

export interface CodeViolation {
  kind: CodeViolationKind;
  file: string;
  fromArea: Area;
  toArea: Area;
  /** Model name, imported file path, or mirror field (`Unit.leases`). */
  target: string;
  line: number;
  /** Stable allowlist key: `file -> kind:target`. */
  key: string;
}

export interface SourceFile {
  /** Repo-relative path with forward slashes, e.g. `src/services/lease.service.ts`. */
  path: string;
  text: string;
}

export interface CodeCheckInput {
  files: readonly SourceFile[];
  areaOfFile: (path: string) => Area | undefined;
  /** Model name -> area, from the register. */
  areaOfModel: ReadonlyMap<string, Area>;
  /** `Model.field` -> target model for mirrors on core models. */
  coreMirrors: Readonly<Record<string, string>>;
  allowlist: readonly AllowlistEntry[];
  /**
   * Ruled edges (ruled-edges.ts): an import of the edge's port from one of its named callers is not
   * a violation, but only for the single decided edge and its decided callers (ruled-edge-decision.ts).
   * Nothing else is exempted: a non-caller importing the port, or a caller importing
   * any other file of the port's area, is an ordinary new crossing. Omitted means none.
   */
  ruledEdges?: readonly { from: Area; to: Area; port: string; callers: readonly string[] }[];
}

export interface CodeCheckResult {
  failures: string[];
  violations: CodeViolation[];
  newViolations: CodeViolation[];
  staleAllowlist: AllowlistEntry[];
  mappedFiles: string[];
  unmappedFiles: string[];
  filesByArea: Record<string, number>;
  /** Imports permitted by a ruled edge (`file -> port`), reported so the test can pin them. */
  ruledEdgeUses: string[];
}

const PRISMA_METHODS = new Set([
  "findMany", "findFirst", "findUnique", "findFirstOrThrow", "findUniqueOrThrow",
  "create", "createMany", "createManyAndReturn", "update", "updateMany", "upsert",
  "delete", "deleteMany", "count", "aggregate", "groupBy", "findRaw", "aggregateRaw",
]);
const CLIENT_NAMES = new Set(["prisma", "tx", "db", "client", "trx", "prismaClient"]);

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function resolveImport(spec: string, fromPath: string, known: ReadonlySet<string>): string | undefined {
  let base: string;
  if (spec.startsWith("@/")) base = `src/${spec.slice(2)}`;
  else if (spec.startsWith("./") || spec.startsWith("../")) {
    const parts = fromPath.split("/").slice(0, -1);
    for (const seg of spec.split("/")) {
      if (seg === "..") parts.pop();
      else if (seg !== ".") parts.push(seg);
    }
    base = parts.join("/");
  } else return undefined;
  for (const candidate of [base, `${base}.ts`, `${base}/index.ts`, base.replace(/\.js$/, ".ts")]) {
    if (known.has(candidate)) return candidate;
  }
  return undefined;
}

interface FileFacts {
  models: { model: string; line: number }[];
  imports: { spec: string; line: number }[];
  objectKeys: { key: string; line: number }[];
}

export function analyseSource(path: string, text: string, delegates: ReadonlyMap<string, string>): FileFacts {
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const facts: FileFacts = { models: [], imports: [], objectKeys: [] };
  const lineOf = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

  const visit = (node: ts.Node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      facts.imports.push({ spec: node.moduleSpecifier.text, line: lineOf(node) });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
      facts.imports.push({ spec: node.moduleReference.expression.text, line: lineOf(node) });
    } else if (ts.isCallExpression(node)) {
      const [arg] = node.arguments;
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if ((isRequire || isDynamicImport) && arg && ts.isStringLiteral(arg)) facts.imports.push({ spec: arg.text, line: lineOf(node) });
      // <x>.<delegate>.<method>(
      const callee = node.expression;
      if (ts.isPropertyAccessExpression(callee) && PRISMA_METHODS.has(callee.name.text) && ts.isPropertyAccessExpression(callee.expression)) {
        const model = delegates.get(callee.expression.name.text);
        if (model) facts.models.push({ model, line: lineOf(node) });
      }
    } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && CLIENT_NAMES.has(node.expression.text)) {
      const model = delegates.get(node.name.text);
      if (model) facts.models.push({ model, line: lineOf(node) });
    } else if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))) {
      const init = ts.isPropertyAssignment(node) ? node.initializer : undefined;
      if (init && (init.kind === ts.SyntaxKind.TrueKeyword || ts.isObjectLiteralExpression(init))) {
        facts.objectKeys.push({ key: node.name.text, line: lineOf(node) });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return facts;
}

export function checkCode(input: CodeCheckInput): CodeCheckResult {
  const delegates = new Map<string, string>();
  for (const model of input.areaOfModel.keys()) delegates.set(lowerFirst(model), model);

  // Mirror field name -> the core mirrors with that name that reach a forbidden area.
  const forbiddenMirrors = new Map<string, string[]>();
  for (const [key, target] of Object.entries(input.coreMirrors)) {
    const toArea = input.areaOfModel.get(target);
    if (!toArea || mayRead("core", toArea)) continue;
    const field = key.split(".")[1];
    forbiddenMirrors.set(field, [...(forbiddenMirrors.get(field) ?? []), key]);
  }

  const known = new Set(input.files.map((f) => f.path));
  const violations: CodeViolation[] = [];
  const mappedFiles: string[] = [];
  const unmappedFiles: string[] = [];
  const filesByArea: Record<string, number> = {};
  const ruledEdgeUses: string[] = [];

  for (const file of input.files) {
    const fromArea = input.areaOfFile(file.path);
    if (!fromArea) {
      unmappedFiles.push(file.path);
      continue;
    }
    mappedFiles.push(file.path);
    filesByArea[fromArea] = (filesByArea[fromArea] ?? 0) + 1;

    const facts = analyseSource(file.path, file.text, delegates);
    const seen = new Set<string>();
    const add = (kind: CodeViolationKind, target: string, toArea: Area, line: number) => {
      if (mayRead(fromArea, toArea)) return;
      // Only the single decided edge exempts (ruled-edge-decision.ts): the import must match an entry
      // in ruledEdges AND the decision. A second ruled edge, or a caller added only to ruledEdges,
      // exempts nothing and is reported here as an ordinary new crossing.
      const ruled =
        kind === "import" &&
        isDecidedEdgeImport(fromArea, toArea, target, file.path) &&
        (input.ruledEdges ?? []).some((e) => e.from === fromArea && e.to === toArea && e.port === target && e.callers.includes(file.path));
      if (ruled) {
        ruledEdgeUses.push(`${file.path} -> ${target}`);
        return;
      }
      const key = `${file.path} -> ${kind}:${target}`;
      if (seen.has(key)) return; // one entry per file and target; first line reported
      seen.add(key);
      violations.push({ kind, file: file.path, fromArea, toArea, target, line, key });
    };

    for (const m of facts.models) {
      const toArea = input.areaOfModel.get(m.model);
      if (toArea) add("model", m.model, toArea, m.line);
    }
    for (const imp of facts.imports) {
      const resolved = resolveImport(imp.spec, file.path, known);
      const toArea = resolved ? input.areaOfFile(resolved) : undefined;
      if (resolved && toArea) add("import", resolved, toArea, imp.line);
    }
    if (fromArea === "core") {
      for (const k of facts.objectKeys) {
        for (const mirrorKey of forbiddenMirrors.get(k.key) ?? []) {
          const toArea = input.areaOfModel.get(input.coreMirrors[mirrorKey]);
          if (toArea) add("mirror", mirrorKey, toArea, k.line);
        }
      }
    }
  }

  const failures: string[] = [];
  const allowed = new Set(input.allowlist.map((a) => a.key));
  const found = new Set(violations.map((v) => v.key));
  const newViolations = violations.filter((v) => !allowed.has(v.key));
  const staleAllowlist = input.allowlist.filter((a) => !found.has(a.key));
  for (const v of newViolations) {
    const what = v.kind === "model" ? `uses the ${v.target} model` : v.kind === "import" ? `imports ${v.target}` : `may load records through the core mirror ${v.target}`;
    failures.push(`New cross-area code dependency: ${v.file}:${v.line} (${v.fromArea}) ${what} (${v.toArea}). ${v.fromArea} may not read ${v.toArea}. [${v.key}]`);
  }
  for (const a of staleAllowlist) {
    failures.push(`Allowlisted code violation no longer exists: ${a.key}. Delete it from known-code-violations.ts (the list may only shrink).`);
  }
  if (allowed.size !== input.allowlist.length) failures.push("Code allowlist has duplicate keys.");

  return { failures, violations, newViolations, staleAllowlist, mappedFiles, unmappedFiles, filesByArea, ruledEdgeUses };
}
