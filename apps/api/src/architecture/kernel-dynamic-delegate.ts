/**
 * Brief 9 GU (ARCH-REVIEW-J-F J-3): no dynamic Prisma delegate in a kernel file.
 *
 * Every area may read kernel, so a kernel helper like `(db, model) => db[model].count({})` is a
 * channel open to every area: a sales file calling `helper(prisma, "lease")` reads pm, and the code
 * check sees only a legal sales -> kernel import. In a kernel file this fails:
 * - `<expr>[<non-literal>].<prismaMethod>(` (casts and parentheses unwrapped), and
 * - `<client>[<non-literal>]` for the client names (prisma, tx, db, client, trx, prismaClient).
 * A string-literal key (`db["lease"]`) is not dynamic: the code check resolves it like `db.lease`
 * only if it is written as a property access, so it fails here too, to keep the model visible.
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

export function kernelDynamicDelegateFailures(files: readonly { path: string; text: string }[], areaOfFile: (path: string) => Area | undefined): string[] {
  const out: string[] = [];
  for (const f of files) {
    if (areaOfFile(f.path) !== "kernel") continue;
    const sf = ts.createSourceFile(f.path, f.text, ts.ScriptTarget.Latest, true);
    const line = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
    const flagged = new Set<ts.Node>();
    const flag = (n: ts.ElementAccessExpression) => {
      if (flagged.has(n)) return;
      flagged.add(n);
      out.push(`${f.path}:${line(n)} (kernel) reaches a Prisma delegate by key. Every area may read kernel, so a dynamic delegate in a kernel helper lets any area read any model unseen (ARCH-REVIEW-J-F J-3). Name the delegate (db.lease), in the area that owns the model.`);
    };
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && PRISMA_METHODS.has(n.expression.name.text)) {
        const recv = unwrap(n.expression.expression);
        if (ts.isElementAccessExpression(recv)) flag(recv);
      }
      if (ts.isElementAccessExpression(n) && ts.isIdentifier(unwrap(n.expression)) && CLIENT_NAMES.has((unwrap(n.expression) as ts.Identifier).text)) flag(n);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}
