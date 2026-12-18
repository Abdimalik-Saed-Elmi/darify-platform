import * as ts from "typescript";
import type { SourceFile } from "./code-check";

/**
 * EVERY PLACE THE CODE COULD WRITE `User.email`, COUNTED BY A METHOD THAT CAN BE PLANTED AGAINST.
 *
 * The owner, 23 November 2026, 22:35, and this file exists because of two of my misses in one day:
 *
 *   "A completeness claim is a measurement, and a regex is not a measurement... So: to claim 'all N
 *    sites', plant an N+1th and prove the method finds it. A sweep that cannot find a site you
 *    planted has not counted anything - it is the plant discipline you already live by, applied to
 *    counting instead of to guarding."
 *
 * WHAT MY REGEX DID. I searched `user.update` data blocks for an `email` key anchored at the start of
 * a line, reported "exactly ONE route writes an address", and told him his own item did not exist. It
 * missed two: `...(email !== undefined && { email: ... })`, where `email:` sits mid-line after
 * `&& {`, and `data: updateData`, where no literal `email` appears at all. A login address was
 * administrator-writable for a day longer because a sample wore the face of a count.
 *
 * SO THIS IS CONSERVATIVE BY CONSTRUCTION, which is the only way a count of this kind can be trusted.
 * It finds every `.user.create/update/updateMany/upsert/createMany` call and reports a site unless it
 * can PROVE the write carries no address:
 *   - an object literal whose every property is a plain named key other than `email`  -> no site;
 *   - anything else - a spread, an identifier, a conditional, a call, a computed key  -> SITE,
 *     because the sweep cannot see inside it, and "I could not tell" must count as "yes".
 * A false positive costs a line on a list. A false negative cost what it cost today.
 */

/** A place the code may write `User.email`. `certain` is false when the sweep could not see inside. */
export interface EmailWriteSite {
  file: string;
  line: number;
  /** `update`, `updateMany`, `create`, `createMany`, `upsert`. */
  operation: string;
  /** Why it counts: the literal key, or the shape that could not be read. */
  reason: string;
  certain: boolean;
}

const OPS = new Set(["create", "createMany", "update", "updateMany", "upsert"]);

/** `prisma.user.update`, `tx.user.update`, `db.user.update`, `h.db.asGlobalClient.user.update`… */
function userModelCall(call: ts.CallExpression): string | undefined {
  const fn = call.expression;
  if (!ts.isPropertyAccessExpression(fn)) return undefined;
  const op = fn.name.text;
  if (!OPS.has(op)) return undefined;
  const target = fn.expression;
  if (!ts.isPropertyAccessExpression(target)) return undefined;
  if (target.name.text !== "user") return undefined;
  return op;
}

/**
 * The `data:` expression(s) of a Prisma argument. `upsert` has `create` and `update`; `createMany`
 * has `data` as an array. Anything whose argument is not an object literal is returned as the
 * argument itself, so the caller treats it as unreadable rather than as absent.
 *
 * #214 (P2-17, Fable's review): THIS FUNCTION USED TO SKIP EVERY PROPERTY THAT WAS NOT `key: value`, and
 * a real site hid behind it for as long as the sweep has existed - EmployeeController.ts's
 * `prisma.user.update({ where, data })` rewrote a staff login's address on every staff edit, and the
 * shorthand `data` was simply not looked at. Now anything that is not a plain `key: value` and could
 * be (or could carry) the data is handed back for the caller to read, which for an identifier, a
 * spread or a method means "cannot read" - a SITE:
 *   - shorthand `{ data }`, `{ create }`, `{ update }`  -> the identifier (unreadable);
 *   - a spread `{ ...args }`                            -> its object literal's own properties if it is
 *                                                          one, else the expression (unreadable);
 *   - a method or accessor, or a computed key            -> the whole argument (unreadable).
 * Shorthand `{ where }` and the like are still not data. Planted: PLANT 6 in the test.
 */
const DATA_KEYS = new Set(["data", "create", "update"]);

function dataExpressions(call: ts.CallExpression): ts.Expression[] {
  const arg = call.arguments[0];
  if (!arg) return [];
  if (!ts.isObjectLiteralExpression(arg)) return [arg];
  return dataOf(arg);
}

function dataOf(arg: ts.ObjectLiteralExpression): ts.Expression[] {
  const out: ts.Expression[] = [];
  for (const prop of arg.properties) {
    if (ts.isPropertyAssignment(prop) && !ts.isComputedPropertyName(prop.name)) {
      const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : undefined;
      if (key !== undefined && DATA_KEYS.has(key)) out.push(prop.initializer);
      continue;
    }
    if (ts.isShorthandPropertyAssignment(prop)) {
      if (DATA_KEYS.has(prop.name.text)) out.push(prop.name);
      continue;
    }
    if (ts.isSpreadAssignment(prop)) {
      const inner = peel(prop.expression);
      out.push(...(ts.isObjectLiteralExpression(inner) ? dataOf(inner) : [prop.expression]));
      continue;
    }
    // A method, an accessor or a computed key: the sweep cannot name it, so the argument is unreadable.
    out.push(arg);
  }
  return out;
}

/** Unwrap `as`, parentheses and `!` so a cast does not hide an object literal. */
function peel(e: ts.Expression): ts.Expression {
  let x = e;
  for (;;) {
    if (ts.isAsExpression(x) || ts.isSatisfiesExpression(x)) x = x.expression;
    else if (ts.isParenthesizedExpression(x)) x = x.expression;
    else if (ts.isNonNullExpression(x)) x = x.expression;
    else return x;
  }
}

/**
 * Does this data expression carry an address? Returns a reason when it does or when the sweep cannot
 * tell, and `undefined` when it can prove it does not.
 */
function addressReason(expr: ts.Expression, sf: ts.SourceFile): { reason: string; certain: boolean } | undefined {
  const e = peel(expr);

  if (ts.isArrayLiteralExpression(e)) {
    for (const el of e.elements) {
      const r = addressReason(el as ts.Expression, sf);
      if (r) return r;
    }
    return undefined;
  }

  if (!ts.isObjectLiteralExpression(e)) {
    // `data: updateData`, `data: { ...body }` handed through a variable, a function call, a ternary.
    // THIS IS THE BRANCH MY REGEX HAD NO CONCEPT OF, and one of the two sites it missed lives here.
    return { reason: `the data is \`${e.getText(sf).replace(/\s+/g, " ").slice(0, 60)}\`, which this sweep cannot read`, certain: false };
  }

  for (const prop of e.properties) {
    if (ts.isSpreadAssignment(prop)) {
      const inner = peel(prop.expression);
      // A spread of an object literal is readable; a spread of anything else is not.
      if (ts.isObjectLiteralExpression(inner) || ts.isBinaryExpression(inner) || ts.isConditionalExpression(inner)) {
        const r = spreadReason(inner, sf);
        if (r) return r;
        continue;
      }
      return { reason: `spreads \`${inner.getText(sf).replace(/\s+/g, " ").slice(0, 40)}\``, certain: false };
    }
    if (ts.isShorthandPropertyAssignment(prop)) {
      if (prop.name.text === "email") return { reason: "shorthand `email`", certain: true };
      continue;
    }
    if (!ts.isPropertyAssignment(prop) || !prop.name) {
      return { reason: "a property this sweep cannot name", certain: false };
    }
    if (ts.isComputedPropertyName(prop.name)) {
      return { reason: `a computed key \`${prop.name.getText(sf).slice(0, 40)}\``, certain: false };
    }
    const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : undefined;
    if (key === "email") return { reason: "an `email` key", certain: true };
  }
  return undefined;
}

/** Inside `...(cond && { email: x })` and `...(cond ? a : b)`, look at the object literals. */
function spreadReason(e: ts.Expression, sf: ts.SourceFile): { reason: string; certain: boolean } | undefined {
  const x = peel(e);
  if (ts.isObjectLiteralExpression(x)) return addressReason(x, sf);
  if (ts.isBinaryExpression(x)) {
    // `email !== undefined && { email: ... }` - THE EXACT SHAPE THE ANCHORED REGEX SKIPPED.
    return spreadReason(x.right, sf) ?? spreadReason(x.left, sf);
  }
  if (ts.isConditionalExpression(x)) {
    return spreadReason(x.whenTrue, sf) ?? spreadReason(x.whenFalse, sf);
  }
  return undefined;
}

/** Every site, across the given files, that could write `User.email`. */
export function userEmailWriteSites(files: readonly SourceFile[]): EmailWriteSite[] {
  const out: EmailWriteSite[] = [];
  for (const file of files) {
    const sf = ts.createSourceFile(file.path, file.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n)) {
        const op = userModelCall(n);
        if (op) {
          for (const data of dataExpressions(n)) {
            const hit = addressReason(data, sf);
            if (hit) {
              out.push({
                file: file.path,
                line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1,
                operation: op,
                reason: hit.reason,
                certain: hit.certain,
              });
              break;
            }
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    ts.forEachChild(sf, visit);
  }
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

/** `file:operation` - stable across edits that move a line, which a line number is not. */
export const siteKey = (s: EmailWriteSite) => `${s.file} | ${s.operation}`;
