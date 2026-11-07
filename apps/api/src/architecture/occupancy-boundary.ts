/**
 * ADR-005's last rule, for the code the area check cannot see (brief 8 F): "No module other than pm
 * may ask core whether a Unit is occupied." Until step 9 moves them, the Occupancy caches still sit on
 * core models (Unit.status, Ownership.occupancyType), so a sales or assoc file could read occupancy
 * through a core delegate and the model-level check would pass it: reading Unit is allowed.
 *
 * Brief 9 GU closes the four bypasses of ARCH-REVIEW-J-F F-1. In a non-pm Module file:
 *
 * 1. Every call on the `unit` or `ownership` delegate takes arguments the guard can read: an inline
 *    object literal, or a same-file `const` holding one (resolved and checked as if inline). A
 *    parameter, an import, a spread of either, or a computed key that is not a string literal
 *    fails, because the guard cannot see what it names (F-1 g1, g2).
 * 2. Every row-returning call on those delegates carries an explicit `select` (contract A3), so the
 *    whole row, cache included, never comes back (F-1 g3).
 * 3. In any Prisma call, a relation to Unit or Ownership loaded in a projection (`select`/`include`)
 *    must itself carry an explicit `select`: `units: true`, a variable, or a nested object without
 *    `select` fails (F-1 g6). `_count` is a count, not a row, and is exempt from this (not from 4).
 * 4. Inside a unit/ownership context, a key named `status` or `occupancyType` (plain, quoted or a
 *    string-literal computed key), or the string itself as an array element (`by: ["status"]`),
 *    fails. So do the cache enums (`UnitStatus`, `OccupancyType`).
 * 5. The delegate may not be handed around (`const d = db.unit`, `const { unit } = db`, `db["unit"]`
 *    as a value), reached by a dynamic key (`db[model]`), or bypassed with a raw command.
 *
 * Known residual, pinned by a test: a filter fragment below the top level of `where` that is built
 * by a function or imported (`where: { OR: openOrAfter(...) }`) is not read. Filtering on occupancy
 * that way needs a helper written for the purpose; a projection cannot be smuggled that way, because
 * every projection must be readable (rules 1 to 3).
 *
 * Pure; the TypeScript parser as code-check.ts uses it.
 */
import * as ts from "typescript";
import type { Area } from "./areas";
import type { PrismaSchema } from "./prisma-schema";

export const OCCUPANCY_CACHE_FIELDS = ["status", "occupancyType"] as const;
const CACHE_FIELDS = new Set<string>(OCCUPANCY_CACHE_FIELDS);
const CACHE_ENUMS = new Set(["UnitStatus", "OccupancyType"]);
const CORE_DELEGATES = new Set(["unit", "ownership"]);
/** The models that carry an Occupancy cache. */
export const OCCUPANCY_CACHE_MODELS = ["Unit", "Ownership"] as const;
/** Relation names to Unit/Ownership used when no schema is given (the defaults of brief 8 F). */
export const DEFAULT_OCCUPANCY_RELATION_KEYS: readonly string[] = ["unit", "units", "ownership", "ownerships"];
/** Modules other than pm; pm owns occupancy (ADR-005). */
export const GUARDED_AREAS: readonly Area[] = ["sales", "assoc"];

const PRISMA_METHODS = new Set([
  "findMany", "findFirst", "findUnique", "findFirstOrThrow", "findUniqueOrThrow",
  "create", "createMany", "createManyAndReturn", "update", "updateMany", "upsert",
  "delete", "deleteMany", "count", "aggregate", "groupBy", "findRaw", "aggregateRaw",
]);
/** Methods that return whole rows unless `select` narrows them. */
const ROW_METHODS = new Set(["findMany", "findFirst", "findUnique", "findFirstOrThrow", "findUniqueOrThrow", "create", "createManyAndReturn", "update", "upsert", "delete"]);
const RAW_METHODS = new Set(["findRaw", "aggregateRaw"]);
const CLIENT_NAMES = new Set(["prisma", "tx", "db", "client", "trx", "prismaClient"]);
const PROJECTION_KEYS = new Set(["select", "include"]);
/** Top-level argument keys whose value must be readable on a unit/ownership call. */
const STRUCTURAL_KEYS = new Set(["select", "include", "omit", "where", "orderBy", "distinct", "by", "cursor", "having", "_count", "_min", "_max", "_sum", "_avg", "data", "create", "update"]);

/** Every relation field, on any model, whose type is Unit or Ownership (plus the defaults). */
export function occupancyRelationKeys(schema: PrismaSchema): Set<string> {
  const keys = new Set(DEFAULT_OCCUPANCY_RELATION_KEYS);
  for (const model of schema.models.values()) {
    for (const f of model.fields) if ((OCCUPANCY_CACHE_MODELS as readonly string[]).includes(f.type)) keys.add(f.name);
  }
  return keys;
}

function unwrap(e: ts.Expression): ts.Expression {
  for (;;) {
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e)) e = e.expression;
    else return e;
  }
}

const isStringish = (e: ts.Node): e is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral => ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e);

/** A property's name when it is knowable: identifier, string or numeric literal, or a literal computed key. */
function propName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) return name.text;
  if (ts.isComputedPropertyName(name)) {
    const e = unwrap(name.expression);
    if (isStringish(e) || ts.isNumericLiteral(e)) return e.text;
  }
  return undefined;
}

export interface OccupancyBoundaryOptions {
  /** Relation field names that load Unit or Ownership rows (from occupancyRelationKeys). */
  relationKeys?: ReadonlySet<string>;
}

interface WalkContext {
  /** Inside a unit/ownership context: the cache field names fail. */
  cache: boolean;
  /** Directly inside a select/include object: a relation to Unit/Ownership needs its own select. */
  projection: boolean;
  /** Under `_count`: relations are counted, not loaded. */
  inCount: boolean;
  /** A `by`/`distinct` field list, whose elements are field names. */
  fieldList?: boolean;
  /** The core call's own argument object: checkCall reports its unreadable values. */
  top?: boolean;
}

export function occupancyBoundaryFailures(
  files: readonly { path: string; text: string }[],
  areaOfFile: (path: string) => Area | undefined,
  options: OccupancyBoundaryOptions = {},
): string[] {
  const relationKeys = options.relationKeys ?? new Set(DEFAULT_OCCUPANCY_RELATION_KEYS);
  const out: string[] = [];
  for (const f of files) {
    const area = areaOfFile(f.path);
    if (!area || !GUARDED_AREAS.includes(area)) continue;
    const sf = ts.createSourceFile(f.path, f.text, ts.ScriptTarget.Latest, true);
    const line = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
    const seen = new Set<string>();
    const flag = (n: ts.Node, what: string) => {
      const msg = `${f.path}:${line(n)} (${area}) ${what}. Occupancy is a pm-only fact (ADR-005); take it from pm through the composition root, as the sales listing does.`;
      if (!seen.has(msg)) {
        seen.add(msg);
        out.push(msg);
      }
    };

    // Same-file `const` declarations, so a select held in a variable is read as if written inline.
    const consts = new Map<string, ts.Expression>();
    const collect = (n: ts.Node) => {
      if (ts.isVariableDeclarationList(n) && n.flags & ts.NodeFlags.Const) {
        for (const d of n.declarations) if (ts.isIdentifier(d.name) && d.initializer) consts.set(d.name.text, d.initializer);
      }
      ts.forEachChild(n, collect);
    };
    collect(sf);
    /** The object or array literal an expression stands for, or undefined when the guard cannot know. */
    const resolve = (e: ts.Expression, depth = 0): ts.ObjectLiteralExpression | ts.ArrayLiteralExpression | undefined => {
      const u = unwrap(e);
      if (ts.isObjectLiteralExpression(u) || ts.isArrayLiteralExpression(u)) return u;
      if (ts.isIdentifier(u) && depth < 8) {
        const init = consts.get(u.text);
        return init ? resolve(init, depth + 1) : undefined;
      }
      return undefined;
    };
    const valueOf = (p: ts.ObjectLiteralElementLike): ts.Expression | undefined =>
      ts.isPropertyAssignment(p) ? p.initializer : ts.isShorthandPropertyAssignment(p) ? p.name : undefined;
    const hasKey = (o: ts.ObjectLiteralExpression, key: string) => o.properties.some((q) => !ts.isSpreadAssignment(q) && q.name !== undefined && propName(q.name) === key);

    const walk = (node: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression, ctx: WalkContext) => {
      if (ts.isArrayLiteralExpression(node)) {
        for (const el of node.elements) {
          if (ts.isSpreadElement(el)) {
            if (ctx.cache && ctx.fieldList && !resolve(el.expression)) flag(el, "spreads a field list the guard cannot read into a unit/ownership read");
            const r = resolve(el.expression);
            if (r) walk(r, { ...ctx, projection: false, top: false });
            continue;
          }
          const u = unwrap(el);
          if (ctx.cache && isStringish(u) && CACHE_FIELDS.has(u.text) && !reported(el)) flag(el, `names the Occupancy cache field "${u.text}" in a unit/ownership read`);
          const r = ts.isIdentifier(u) || ts.isObjectLiteralExpression(u) || ts.isArrayLiteralExpression(u) ? resolve(u) : undefined;
          if (r) walk(r, { ...ctx, projection: false, top: false, fieldList: false });
        }
        return;
      }
      for (const p of node.properties) {
        if (ts.isSpreadAssignment(p)) {
          const r = resolve(p.expression);
          if (r && ts.isObjectLiteralExpression(r)) walk(r, ctx);
          else if (ctx.cache || ctx.projection) flag(p, "spreads an object the guard cannot read into a unit/ownership read");
          continue;
        }
        if (ts.isMethodDeclaration(p) || ts.isGetAccessorDeclaration(p) || ts.isSetAccessorDeclaration(p)) continue;
        const name = propName(p.name);
        if (name === undefined) {
          if (ctx.cache || ctx.projection) flag(p, "uses a computed key the guard cannot read in a unit/ownership read");
          continue;
        }
        if (ctx.cache && CACHE_FIELDS.has(name) && !reported(p)) flag(p, `names the Occupancy cache field ${name} in a unit/ownership read`);
        const value = valueOf(p);
        if (!value) continue;
        const v = unwrap(value);
        const isRelation = relationKeys.has(name);
        if (ctx.projection && isRelation && !ctx.inCount) {
          // A relation to Unit/Ownership loaded as rows: it needs its own explicit select.
          if (v.kind === ts.SyntaxKind.TrueKeyword) {
            flag(p, `loads whole ${name} rows (${name}: true), Occupancy cache included`);
            continue;
          }
          const r = resolve(v);
          if (!r || !ts.isObjectLiteralExpression(r)) {
            flag(p, `loads ${name} rows through a value the guard cannot read`);
            continue;
          }
          if (!hasKey(r, "select")) flag(p, `loads ${name} rows with no explicit select, Occupancy cache included`);
          walk(r, { cache: true, projection: false, inCount: false });
          continue;
        }
        const r = resolve(v);
        if (r) {
          walk(r, { cache: ctx.cache || isRelation, projection: PROJECTION_KEYS.has(name), inCount: ctx.inCount || name === "_count", fieldList: name === "by" || name === "distinct" });
        } else if (!ctx.top && (ctx.cache || ctx.projection) && PROJECTION_KEYS.has(name)) {
          flag(p, `passes a ${name} the guard cannot read into a unit/ownership read`);
        }
      }
    };

    const checkCall = (call: ts.CallExpression, delegate: string, method: string) => {
      const core = CORE_DELEGATES.has(delegate);
      if (core && RAW_METHODS.has(method)) {
        flag(call, `reads the ${delegate} collection raw (${method}), which the guard cannot read`);
        return;
      }
      const [arg] = call.arguments;
      if (!arg) {
        if (core && ROW_METHODS.has(method)) flag(call, `reads whole ${delegate} rows (no select) through the ${delegate} delegate, Occupancy cache included`);
        return;
      }
      const r = resolve(arg);
      if (!r || !ts.isObjectLiteralExpression(r)) {
        if (core) flag(call, `passes the ${delegate} delegate arguments the guard cannot read (a parameter, an import or a computed value)`);
        return;
      }
      if (core) {
        // The top-level structural values must be readable: a parameter `select` or `where` is not.
        for (const p of r.properties) {
          if (ts.isSpreadAssignment(p) || ts.isMethodDeclaration(p) || ts.isGetAccessorDeclaration(p) || ts.isSetAccessorDeclaration(p)) continue;
          const name = propName(p.name);
          const value = valueOf(p);
          if (!name || !value || !STRUCTURAL_KEYS.has(name)) continue;
          const u = unwrap(value);
          const literal = u.kind === ts.SyntaxKind.TrueKeyword || u.kind === ts.SyntaxKind.FalseKeyword || ts.isNumericLiteral(u) || isStringish(u);
          if (!literal && !resolve(u)) flag(p, `passes a ${name} the guard cannot read to the ${delegate} delegate`);
        }
        if (ROW_METHODS.has(method) && !hasKey(r, "select")) {
          flag(call, `reads whole ${delegate} rows (no select) through the ${delegate} delegate, Occupancy cache included`);
        }
      }
      walk(r, { cache: core, projection: false, inCount: false, top: core });
    };

    /** Brief 8 F's original scan, kept so the rule is no weaker: any object literal anywhere under the node naming a cache field. */
    const namesCacheFieldDeep = (node: ts.Node): ts.Node | undefined => {
      let hit: ts.Node | undefined;
      const scan = (m: ts.Node) => {
        if (hit) return;
        if (ts.isObjectLiteralExpression(m)) for (const p of m.properties) if (!ts.isSpreadAssignment(p) && p.name && CACHE_FIELDS.has(propName(p.name) ?? "")) hit = p;
        ts.forEachChild(m, scan);
      };
      scan(node);
      return hit;
    };

    const literalDelegate = (e: ts.Expression): string | undefined =>
      ts.isPropertyAccessExpression(e) ? e.name.text : ts.isElementAccessExpression(e) && isStringish(e.argumentExpression) ? e.argumentExpression.text : undefined;
    const isClient = (e: ts.Expression) => ts.isIdentifier(e) && CLIENT_NAMES.has(e.text);

    // Pass 1: brief 8 F's original rules, unchanged in effect (the enums, a cache key anywhere under a
    // unit/ownership call, a nested relation object anywhere naming one). Their ranges are remembered
    // so pass 2 does not report the same key twice.
    const reportedRanges: [number, number][] = [];
    const reported = (n: ts.Node) => reportedRanges.some(([a, b]) => n.getStart() >= a && n.getEnd() <= b);
    const visitOriginal = (n: ts.Node) => {
      if (ts.isIdentifier(n) && CACHE_ENUMS.has(n.text)) flag(n, `names the Occupancy cache enum ${n.text}`);
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && PRISMA_METHODS.has(n.expression.name.text)) {
        const delegate = literalDelegate(n.expression.expression);
        if (delegate && CORE_DELEGATES.has(delegate) && n.arguments.some((a) => namesCacheFieldDeep(a))) {
          flag(n, `reads the Occupancy cache through the ${delegate} delegate`);
          reportedRanges.push([n.getStart(), n.getEnd()]);
        }
      }
      if (ts.isPropertyAssignment(n) && relationKeys.has(propName(n.name) ?? "") && ts.isObjectLiteralExpression(unwrap(n.initializer)) && namesCacheFieldDeep(n.initializer) && !reported(n)) {
        flag(n, `reads the Occupancy cache through a nested ${propName(n.name)}`);
        reportedRanges.push([n.getStart(), n.getEnd()]);
      }
      ts.forEachChild(n, visitOriginal);
    };
    visitOriginal(sf);

    // Pass 2: the brief 9 rules.
    const visit = (n: ts.Node) => {
      // <recv>.<delegate>.<method>( and <recv>["<delegate>"].<method>(
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && PRISMA_METHODS.has(n.expression.name.text)) {
        const delegate = literalDelegate(n.expression.expression);
        if (delegate) checkCall(n, delegate, n.expression.name.text);
      }

      // The delegate handed around: db.unit or db["unit"] not called on the spot.
      if ((ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) && isClient(n.expression)) {
        const delegate = literalDelegate(n);
        if (delegate && CORE_DELEGATES.has(delegate)) {
          const parent = n.parent;
          const calledOnSpot = ts.isPropertyAccessExpression(parent) && parent.expression === n && PRISMA_METHODS.has(parent.name.text) && ts.isCallExpression(parent.parent) && parent.parent.expression === parent;
          if (!calledOnSpot) flag(n, "hands the core delegate around, so the guard cannot see its reads");
        }
        // A dynamic delegate: db[model].
        if (ts.isElementAccessExpression(n) && !isStringish(n.argumentExpression)) {
          flag(n, "reaches a Prisma delegate by a dynamic key, so the guard cannot see which model it reads");
        }
      }
      // const { unit } = db
      if (ts.isVariableDeclaration(n) && ts.isObjectBindingPattern(n.name) && n.initializer && isClient(unwrap(n.initializer))) {
        for (const el of n.name.elements) {
          const key = el.propertyName ? propName(el.propertyName) : ts.isIdentifier(el.name) ? el.name.text : undefined;
          if (key && CORE_DELEGATES.has(key)) flag(el, "hands the core delegate around, so the guard cannot see its reads");
        }
      }
      // Raw commands can read any collection.
      if (ts.isPropertyAccessExpression(n) && ["$runCommandRaw", "$queryRaw", "$queryRawUnsafe"].includes(n.name.text)) {
        flag(n, `runs a raw command (${n.name.text}), which the guard cannot read`);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}
