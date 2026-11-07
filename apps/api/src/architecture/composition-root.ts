/**
 * The composition root's rules (brief 9 GU; ARCH-REVIEW-J-F F-2; contract A8).
 *
 * `src/routes/**` (and `src/index.ts`) are unchecked by the area check, because wiring every area
 * together is their job. That makes them the one place a Module-to-Module import can hide. So the
 * distinction is drawn here between what the root may WIRE and what it may not do:
 *
 * - **It may import** any area's exported entry points (routes, controllers, services, middleware,
 *   ports and readers) and wire them together. That is what it is for, and which symbols are
 *   "entry points" cannot be told apart mechanically, so it is not restricted here.
 * - **R1, not a hop.** No checked file outside the composition roots imports a file inside them
 *   (static, `export ... from`, `require`, or dynamic `import()`). So nothing a Module reaches can
 *   have come through the root. Tests are not checked files (load-repo.ts), so a test may import a
 *   route table to drive it.
 * - **R2, no re-export.** A routes file does not re-export another area's code: no
 *   `export ... from` / `export * from` a file outside `src/routes/**`, and no `export { x }`,
 *   `export default x` or `export const y = x` (or `x.member`) of a binding imported from one.
 *   Re-exporting another routes file is allowed (`Branch.Routes.ts` aliases `Building.Routes.ts`).
 * - **R3, no Prisma delegate (A8).** A routes file names no Prisma delegate, does not import the
 *   Prisma client (`src/lib/prisma.ts`) or `PrismaClient`, and calls no `$transaction` or raw
 *   command. Enum imports from `@prisma/client` (`UserRole`) are values, not data access, and pass.
 *
 * Pure; the TypeScript parser as code-check.ts uses it.
 */
import * as ts from "typescript";
import { analyseSource, resolveImport, type SourceFile } from "./code-check";
import { globToRegExp } from "./code-area-map";

/** The folder the re-export and delegate rules apply to. */
export const ROUTES_GLOB = "src/routes/**";
/** The Prisma client module. */
export const PRISMA_CLIENT_FILE = "src/lib/prisma.ts";
const CLIENT_NAMES = new Set(["prisma", "tx", "db", "client", "trx", "prismaClient"]);
const CLIENT_MEMBERS = new Set(["$transaction", "$runCommandRaw", "$queryRaw", "$queryRawUnsafe", "$executeRaw", "$executeRawUnsafe", "$extends", "$connect", "$disconnect"]);

export interface CompositionRootInput {
  files: readonly SourceFile[];
  /** Model name -> area, from the register (only the names are used, to know the delegates). */
  models: Iterable<string>;
  /** The composition-root globs (CODE_UNCHECKED_GLOBS). */
  rootGlobs: readonly string[];
}

export function compositionRootFailures(input: CompositionRootInput): string[] {
  const out: string[] = [];
  const isRoot = (p: string) => input.rootGlobs.some((g) => globToRegExp(g).test(p));
  const routesRe = globToRegExp(ROUTES_GLOB);
  const isRoutes = (p: string) => routesRe.test(p);
  const known = new Set(input.files.map((f) => f.path));
  const delegates = new Map<string, string>();
  for (const m of input.models) delegates.set(m.charAt(0).toLowerCase() + m.slice(1), m);

  for (const file of input.files) {
    const facts = analyseSource(file.path, file.text, delegates);

    // R1: a checked file outside the roots importing into one.
    if (!isRoot(file.path)) {
      for (const imp of facts.imports) {
        const target = resolveImport(imp.spec, file.path, known);
        if (target && isRoot(target)) {
          out.push(`${file.path}:${imp.line} imports ${target}, a composition root. Nothing outside the composition roots may import them: the root wires Modules together and is never a hop between them (ARCH-REVIEW-J-F F-2). Import the area's own file instead.`);
        }
      }
      continue;
    }
    if (!isRoutes(file.path)) continue;

    const sf = ts.createSourceFile(file.path, file.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
    const outside = (spec: string) => {
      const target = resolveImport(spec, file.path, known);
      return target && !isRoutes(target) ? target : undefined;
    };

    // Bindings imported from files outside src/routes/**.
    const imported = new Map<string, string>();
    for (const st of sf.statements) {
      if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !st.importClause) continue;
      const target = outside(st.moduleSpecifier.text);
      if (!target) continue;
      const c = st.importClause;
      if (c.name) imported.set(c.name.text, target);
      if (c.namedBindings) {
        if (ts.isNamespaceImport(c.namedBindings)) imported.set(c.namedBindings.name.text, target);
        else for (const el of c.namedBindings.elements) imported.set(el.name.text, target);
      }
    }
    const importedRoot = (e: ts.Expression): string | undefined => {
      let x = e;
      while (ts.isPropertyAccessExpression(x) || ts.isParenthesizedExpression(x) || ts.isAsExpression(x) || ts.isNonNullExpression(x)) x = x.expression;
      return ts.isIdentifier(x) ? imported.get(x.text) && x.text : undefined;
    };
    const reExport = (n: ts.Node, what: string, target: string) =>
      out.push(`${file.path}:${lineOf(n)} re-exports ${what} from ${target}. The composition root wires Modules' entry points together; it does not re-export another area's code, which would make it a hop (ARCH-REVIEW-J-F F-2).`);

    for (const st of sf.statements) {
      // R2: export ... from / export * from a non-routes file.
      if (ts.isExportDeclaration(st) && st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier)) {
        const target = outside(st.moduleSpecifier.text);
        if (target) reExport(st, st.exportClause ? "names" : "everything", target);
        continue;
      }
      // R2: export { x } of an imported binding.
      if (ts.isExportDeclaration(st) && !st.moduleSpecifier && st.exportClause && ts.isNamedExports(st.exportClause)) {
        for (const el of st.exportClause.elements) {
          const local = (el.propertyName ?? el.name).text;
          const target = imported.get(local);
          if (target) reExport(el, local, target);
        }
        continue;
      }
      // R2: export default x / export = x.
      if (ts.isExportAssignment(st)) {
        const name = importedRoot(st.expression);
        if (name) reExport(st, name, imported.get(name)!);
        continue;
      }
      // R2: export const y = x (or x.member).
      if (ts.isVariableStatement(st) && st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
        for (const d of st.declarationList.declarations) {
          const name = d.initializer ? importedRoot(d.initializer) : undefined;
          if (name) reExport(d, name, imported.get(name)!);
        }
      }
    }

    // R3: no Prisma delegate, client, PrismaClient or client member.
    for (const m of facts.models.filter((x, i, all) => all.findIndex((y) => y.model === x.model && y.line === x.line) === i)) out.push(`${file.path}:${m.line} uses the ${m.model} model's Prisma delegate. The composition root contains no Prisma delegate (contract A8): it wires services that do the reads.`);
    for (const imp of facts.imports) {
      if (resolveImport(imp.spec, file.path, known) === PRISMA_CLIENT_FILE) out.push(`${file.path}:${imp.line} imports the Prisma client. The composition root contains no Prisma delegate (contract A8).`);
    }
    const visit = (n: ts.Node) => {
      if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && n.moduleSpecifier.text === "@prisma/client" && n.importClause?.namedBindings && ts.isNamedImports(n.importClause.namedBindings)) {
        for (const el of n.importClause.namedBindings.elements) {
          if ((el.propertyName ?? el.name).text === "PrismaClient" && !el.isTypeOnly && !n.importClause.isTypeOnly) out.push(`${file.path}:${lineOf(el)} imports PrismaClient. The composition root contains no Prisma delegate (contract A8).`);
        }
      }
      if (ts.isPropertyAccessExpression(n) && CLIENT_MEMBERS.has(n.name.text)) out.push(`${file.path}:${lineOf(n)} calls ${n.name.text} on a Prisma client. The composition root contains no Prisma delegate (contract A8).`);
      if (ts.isElementAccessExpression(n) && ts.isIdentifier(n.expression) && CLIENT_NAMES.has(n.expression.text)) out.push(`${file.path}:${lineOf(n)} reaches a Prisma delegate by key. The composition root contains no Prisma delegate (contract A8).`);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}
