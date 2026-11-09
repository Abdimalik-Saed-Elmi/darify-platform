/**
 * Brief 9 GU (ARCH-REVIEW-J-F J-3), widened by Brief 11 S5 (ARCH-REVIEW-S5 D2): no dynamic Prisma
 * delegate in a kernel file.
 *
 * Every area may read kernel, so a kernel helper like `(db, model) => db[model].count({})` is a
 * channel open to every area: a sales file calling `helper(prisma, "lease")` reads pm, and the code
 * check sees only a legal sales -> kernel import. In a kernel file this fails:
 * - `<expr>[<key>].<prismaMethod>(` (casts and parentheses unwrapped);
 * - `Reflect.get(<expr>, <key>).<prismaMethod>(`, the same reach spelled as a call (D2, E4);
 * - a Prisma method called on a variable that was bound from `<expr>[<key>]` or `Reflect.get(...)`
 *   anywhere in the file (`const del = p[m]; del.count({})`; D2, E3), including through further
 *   `const x = del` aliases;
 * - `<client>[<key>]` and `Reflect.get(<client>, <key>)` for the client names (prisma, tx, db,
 *   client, trx, prismaClient), call or no call.
 * A string-literal key (`db["lease"]`) is not dynamic: the code check resolves only property access,
 * so it fails here too, to keep the model visible. A plain `o[k] + 1` on a record is not a delegate
 * and passes. What this still cannot see: a delegate handed in from outside the file, or reached
 * through destructuring; the code check's model rule covers named delegates everywhere.
 *
 * Pure; the TypeScript parser as code-check.ts uses it.
 */
import * as ts from "typescript";
import type { Area } from "./areas";

const PRISMA_METHODS = new Set([
  "findMany", "findFirst", "findUnique", "findFirstOrThrow", "findUniqueOrThrow",
  "create", "createMany", "createManyAndReturn", "update", "updateMany", "upsert",
  "delete", "deleteMany", "count", "aggregate", "groupBy", "findRaw", "aggregateRaw",
]);
const CLIENT_NAMES = new Set(["prisma", "tx", "db", "client", "trx", "prismaClient"]);

const unwrap = (e: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e) || ts.isSatisfiesExpression(e)) e = e.expression;
  return e;
};

/** `Reflect.get(a, b)`: the same element access spelled as a call. */
const isReflectGet = (e: ts.Node): e is ts.CallExpression =>
  ts.isCallExpression(e) &&
  ts.isPropertyAccessExpression(e.expression) &&
  ts.isIdentifier(e.expression.expression) &&
  e.expression.expression.text === "Reflect" &&
  e.expression.name.text === "get" &&
  e.arguments.length >= 2;

/** An element access or Reflect.get: the two spellings of "reach a property by key". */
const isKeyedReach = (e: ts.Node): e is ts.ElementAccessExpression | ts.CallExpression => ts.isElementAccessExpression(e) || isReflectGet(e);

const reachBase = (e: ts.ElementAccessExpression | ts.CallExpression): ts.Expression => unwrap(ts.isElementAccessExpression(e) ? e.expression : e.arguments[0]);

export function kernelDynamicDelegateFailures(files: readonly { path: string; text: string }[], areaOfFile: (path: string) => Area | undefined): string[] {
  const out: string[] = [];
  for (const f of files) {
    if (areaOfFile(f.path) !== "kernel") continue;
    const sf = ts.createSourceFile(f.path, f.text, ts.ScriptTarget.Latest, true);
    const line = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
    const flagged = new Set<ts.Node>();
    const flag = (n: ts.Node) => {
      if (flagged.has(n)) return;
      flagged.add(n);
      out.push(`${f.path}:${line(n)} (kernel) reaches a Prisma delegate by key. Every area may read kernel, so a dynamic delegate in a kernel helper lets any area read any model unseen (ARCH-REVIEW-J-F J-3). Name the delegate (db.lease), in the area that owns the model.`);
    };

    // Pass 1: names bound from a keyed reach (`const del = p[m]`, `let d; d = Reflect.get(p, m)`), and
    // aliases of those names (`const again = d`), to a fixed point. Scoping is by name within the
    // file, which over-approximates: a false hit is a one-line rename, a miss is an open channel.
    const bindings: { name: string; init: ts.Expression; at: ts.Node }[] = [];
    const collect = (n: ts.Node) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) bindings.push({ name: n.name.text, init: unwrap(n.initializer), at: n.initializer });
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left)) bindings.push({ name: n.left.text, init: unwrap(n.right), at: n.right });
      ts.forEachChild(n, collect);
    };
    collect(sf);
    const keyed = new Set<string>();
    const fromKeyed = (b: { init: ts.Expression }) => isKeyedReach(b.init) || (ts.isIdentifier(b.init) && keyed.has(b.init.text));
    for (let grew = true; grew; ) {
      grew = false;
      for (const b of bindings) {
        if (!keyed.has(b.name) && fromKeyed(b)) {
          keyed.add(b.name);
          grew = true;
        }
      }
    }

    // Pass 2: Prisma methods called on a keyed reach or a keyed name; client names reached by key.
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && PRISMA_METHODS.has(n.expression.name.text)) {
        const recv = unwrap(n.expression.expression);
        if (isKeyedReach(recv)) flag(recv);
        else if (ts.isIdentifier(recv) && keyed.has(recv.text)) flag(bindings.find((b) => b.name === recv.text && fromKeyed(b))?.at ?? recv);
      }
      if (isKeyedReach(n)) {
        const base = reachBase(n);
        if (ts.isIdentifier(base) && CLIENT_NAMES.has(base.text)) flag(n);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}
