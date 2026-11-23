/**
 * Brief 19 (ledger review M4): the guard behind "keep serving after an unhandled rejection".
 *
 * `src/lib/process-fault.ts` keeps the process serving after an unhandled rejection because no
 * detached promise in `src` writes money without its own catch. That was true on the day it was
 * read. This check keeps it from going stale silently: every place where a promise is detached on
 * purpose or by a visible slip is listed in `known-detached-promises.ts`, the list may only shrink,
 * and a new one fails the build until someone has read it against the policy.
 *
 * What it sees (syntax only, the same parser as code-check.ts; no type checker):
 *
 *  - VOID      `void f(...)`, `void (async () => { ... })()`: detached on purpose.
 *  - CHAIN     a statement that is a call ending in `.catch(...)`, `.then(...)` or `.finally(...)`:
 *              a promise nobody awaits, with its handler attached.
 *  - CALLBACK  an `async` function handed to an emitter or a timer, which drops its promise:
 *              `.on`, `.once`, `.schedule`, `.forEach`, `setTimeout`, `setInterval`, `setImmediate`,
 *              `nextTick`.
 *  - FLOATING  a statement that is a bare call `f(...)` of a function declared `async` (or typed
 *              `Promise<...>`) in the same file or imported by name from another `src` file; and a
 *              statement that is a Prisma call on `prisma.` / `tx.` / `db.` with no `await`.
 *
 * What it does NOT see, so nobody takes this for more than it is:
 *
 *  - a method call statement `object.method(...)` that is not awaited (other than the Prisma
 *    shape above): telling a promise from anything else there needs types;
 *  - a promise-returning function that is neither declared `async` nor typed `Promise<...>`;
 *  - Express handlers and middleware (Express 4 drops their promise): 685 of them, each a
 *    request flow with its own try/catch, enumerated once in docs/briefs/b17/catch-report.md;
 *  - an `await` after the response was sent.
 *
 * The complete guard is a type-aware lint gate (`no-floating-promises`, `no-misused-promises`),
 * which is its own task. Until then this pins the shapes a parser can prove.
 *
 * Pure: it is given the files.
 */
import * as ts from "typescript";
import { createHash } from "node:crypto";
import { resolveImport, type SourceFile } from "./code-check";

export type DetachedKind = "VOID" | "CHAIN" | "CALLBACK" | "FLOATING";

export interface DetachedSite {
  file: string;
  line: number;
  kind: DetachedKind;
  /** What is detached: the callee's text, without its arguments. */
  what: string;
}

export interface KnownDetachedPromise {
  file: string;
  kind: DetachedKind;
  what: string;
  /** How many such sites the file has. */
  count: number;
  /** MONEY: it writes money, and how it ends in a known state. Otherwise what it is. */
  basis: string;
}

const DROPPING_CALLEES = new Set(["on", "once", "schedule", "forEach", "setTimeout", "setInterval", "setImmediate", "nextTick"]);
const CHAIN_MEMBERS = new Set(["catch", "then", "finally"]);
const PRISMA_OPERATIONS = new Set(["create", "createMany", "update", "updateMany", "upsert", "delete", "deleteMany", "findMany", "findFirst", "findUnique", "findFirstOrThrow", "findUniqueOrThrow", "count", "aggregate", "groupBy", "$transaction", "$runCommandRaw"]);

type FunctionLike = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration;

const isFunctionLike = (n: ts.Node): n is FunctionLike => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);

const hasAsyncKeyword = (n: FunctionLike): boolean => !!n.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);

const returnsPromise = (n: FunctionLike, sf: ts.SourceFile): boolean => hasAsyncKeyword(n) || (!!n.type && n.type.getText(sf).startsWith("Promise<"));

/** A callee as one token: `prisma.user` + newline + `.update` and `prisma.user.update` are the same callee. */
const oneLine = (text: string): string => text.replace(/\s+/g, "").slice(0, 120);

/** `a.b.c(...)` -> `a.b.c`; an immediately invoked function -> `(async function)` / `(function)`. */
function calleeText(call: ts.CallExpression, sf: ts.SourceFile): string {
  let callee: ts.Expression = call.expression;
  while (ts.isParenthesizedExpression(callee)) callee = callee.expression;
  if (isFunctionLike(callee)) return hasAsyncKeyword(callee) ? "(async function)" : "(function)";
  return oneLine(callee.getText(sf));
}

/** The first call of a `.catch/.then/.finally` chain: `f(x).then(a).catch(b)` -> the call `f(x)`. */
function chainRoot(call: ts.CallExpression): ts.CallExpression | undefined {
  let current: ts.CallExpression = call;
  let chained = false;
  for (;;) {
    const callee = current.expression;
    if (ts.isPropertyAccessExpression(callee) && CHAIN_MEMBERS.has(callee.name.text) && ts.isCallExpression(callee.expression)) {
      current = callee.expression;
      chained = true;
    } else break;
  }
  return chained ? current : undefined;
}

interface FileFacts {
  sf: ts.SourceFile;
  /** Names declared in the file as functions: true when any declaration of the name returns a promise. */
  declared: Map<string, boolean>;
  /** Local name -> { the file it is imported from, the name there }. */
  imported: Map<string, { target: string; name: string }>;
}

function factsOf(file: SourceFile, known: ReadonlySet<string>): FileFacts {
  const sf = ts.createSourceFile(file.path, file.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const declared = new Map<string, boolean>();
  const imported = new Map<string, { target: string; name: string }>();
  const declare = (name: string, promise: boolean) => declared.set(name, promise || declared.get(name) === true);
  const visit = (n: ts.Node): void => {
    if (ts.isFunctionDeclaration(n) && n.name) declare(n.name.text, returnsPromise(n, sf));
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) declare(n.name.text, returnsPromise(n.initializer, sf));
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && n.importClause && !n.importClause.isTypeOnly) {
      const target = resolveImport(n.moduleSpecifier.text, file.path, known);
      if (target) {
        if (n.importClause.name) imported.set(n.importClause.name.text, { target, name: "default" });
        const bindings = n.importClause.namedBindings;
        if (bindings && ts.isNamedImports(bindings)) {
          for (const el of bindings.elements) if (!el.isTypeOnly) imported.set(el.name.text, { target, name: (el.propertyName ?? el.name).text });
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { sf, declared, imported };
}

/** Every detached promise the parser can prove, in file and line order. */
/**
 * ONE PARSE PER DISTINCT FILE CONTENT, not one per call.
 *
 * The owner, 23 November 2026: "`detached-promises.test.ts` re-scanning every file ten times, 44.7s
 * of 329 - one shared scan in `beforeAll`, exactly as the earlier flake was fixed."
 *
 * One shared scan is not available, and that is worth saying rather than quietly doing something
 * else: `readSourceFiles()` ALREADY runs once at module level, and the ten probes do not scan the
 * same corpus. Each appends a planted line to ONE file and scans the result, so there are ten
 * different corpora and no single answer to share. The cost is `factsOf`, which runs
 * `ts.createSourceFile` for every file on every call - about a thousand parses, ten times over, of
 * which all but ten are byte-identical repeats.
 *
 * So the sharing happens a level down, where it is sound: facts are cached on the EXACT inputs
 * `factsOf` reads - the path, a hash of the text, and the set of paths that exist (which
 * `resolveImport` consults, so facts computed against a different file list must not be reused).
 * Identical inputs, identical output. The probes' edited file has different text, so it gets a fresh
 * parse every time, which is the only thing that must stay fresh.
 *
 * THE EXISTING SUITE IS THE PROOF, and no new test is needed for it: a cache keyed too loosely - on
 * the path alone - would hand each probe the UNEDITED facts, and every one of the seven probes that
 * expects a failure would go green on stale data and fail. They pass, so the key is tight enough.
 *
 * The cache lives as long as the process. It holds a `ts.SourceFile` per entry and nothing here
 * mutates one, so entries are shared read-only between calls.
 */
const factsCache = new Map<string, FileFacts>();

export function detachedPromiseSites(files: readonly SourceFile[]): DetachedSite[] {
  const known = new Set(files.map((f) => f.path));
  const knownKey = createHash("sha1").update([...known].sort().join("\n")).digest("hex");
  const facts = new Map<string, FileFacts>();
  for (const file of files) {
    const key = `${knownKey}\u0000${file.path}\u0000${createHash("sha1").update(file.text).digest("hex")}`;
    let hit = factsCache.get(key);
    if (!hit) {
      hit = factsOf(file, known);
      factsCache.set(key, hit);
    }
    facts.set(file.path, hit);
  }

  const sites: DetachedSite[] = [];
  for (const file of files) {
    const own = facts.get(file.path)!;
    const sf = own.sf;
    const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
    const add = (n: ts.Node, kind: DetachedKind, what: string) => sites.push({ file: file.path, line: lineOf(n), kind, what });

    const promiseByName = (name: string): boolean => {
      if (own.declared.has(name)) return own.declared.get(name) === true;
      const from = own.imported.get(name);
      return !!from && facts.get(from.target)?.declared.get(from.name) === true;
    };

    const visit = (n: ts.Node): void => {
      // VOID: `void <call>` (with or without a chain on it).
      if (ts.isVoidExpression(n)) {
        let operand: ts.Expression = n.expression;
        while (ts.isParenthesizedExpression(operand)) operand = operand.expression;
        if (ts.isCallExpression(operand)) add(n, "VOID", calleeText(chainRoot(operand) ?? operand, sf));
      } else if (ts.isExpressionStatement(n) && ts.isCallExpression(n.expression)) {
        const call = n.expression;
        const root = chainRoot(call);
        if (root) add(n, "CHAIN", calleeText(root, sf));
        else if (ts.isIdentifier(call.expression) && promiseByName(call.expression.text)) add(n, "FLOATING", call.expression.text);
        else if (ts.isPropertyAccessExpression(call.expression) && PRISMA_OPERATIONS.has(call.expression.name.text) && /^(prisma|tx|db)\./.test(call.expression.getText(sf))) add(n, "FLOATING", oneLine(call.expression.getText(sf)));
      }
      // CALLBACK: an async function handed to something that drops its promise.
      if (ts.isCallExpression(n)) {
        const callee = n.expression;
        const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
        if (name && DROPPING_CALLEES.has(name)) {
          for (const arg of n.arguments) {
            if ((ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) && hasAsyncKeyword(arg)) {
              const first = n.arguments[0];
              const label = first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) ? ` ${first.text}` : "";
              add(arg, "CALLBACK", `${oneLine(callee.getText(sf))}${label}`);
            }
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return sites.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

const keyOf = (s: { file: string; kind: DetachedKind; what: string }) => `${s.file} | ${s.kind} | ${s.what}`;

/**
 * New sites fail; so do stale entries (the list may only shrink, ADR-041(l)). An entry is matched
 * by file, kind and callee, with a count, not by line, so moving code inside a file changes nothing.
 */
export function detachedPromiseFailures(sites: readonly DetachedSite[], known: readonly KnownDetachedPromise[]): string[] {
  const out: string[] = [];
  const found = new Map<string, DetachedSite[]>();
  for (const site of sites) found.set(keyOf(site), [...(found.get(keyOf(site)) ?? []), site]);
  const allowed = new Map<string, KnownDetachedPromise>();
  for (const entry of known) {
    if (allowed.has(keyOf(entry))) out.push(`Listed twice: ${keyOf(entry)}. One entry per file, kind and callee, with a count.`);
    allowed.set(keyOf(entry), entry);
    if (!entry.basis.trim()) out.push(`No basis: ${keyOf(entry)}. Say whether it writes money and what brings it to a known state.`);
  }
  for (const [key, list] of found) {
    const entry = allowed.get(key);
    const extra = list.length - (entry?.count ?? 0);
    if (extra > 0) {
      const lines = list.map((s) => s.line).join(", ");
      out.push(
        `New detached promise: ${key} (${entry ? `${list.length} now, ${entry.count} listed` : "not listed"}; line ${lines}). ` +
          `The process keeps serving after an unhandled rejection only because no detached promise writes money without its own catch (src/lib/process-fault.ts). ` +
          `Await it. If it must be detached, it needs its own try/catch that ends in a known state (rollback, alarm row, retry), and an entry in known-detached-promises.ts that says so.`,
      );
    }
  }
  for (const [key, entry] of allowed) {
    const now = found.get(key)?.length ?? 0;
    if (now < entry.count) out.push(`Stale entry: ${key} is listed ${entry.count} time(s) and found ${now}. The list may only shrink: ${now ? `lower its count to ${now}` : "remove it"}.`);
  }
  return out;
}
