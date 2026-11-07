/**
 * ADR-005's last rule, for the code the area check cannot see (brief 8 F): "No module other than pm
 * may ask core whether a Unit is occupied." Until step 9 moves them, the Occupancy caches still sit on
 * core models (Unit.status, Ownership.occupancyType), so a sales or assoc file could read occupancy
 * through a core delegate and the model-level check would pass it: reading Unit is allowed.
 *
 * This check fails a file in a non-pm Module when a Prisma call on the `unit` or `ownership`
 * delegate, or a nested `unit`/`units`/`ownership`/`ownerships` object in any call, names `status`
 * or `occupancyType`, or when the file names the cache enums (`UnitStatus`, `OccupancyType`).
 * Pure; the TypeScript parser as code-check.ts uses it.
 */
import * as ts from "typescript";
import type { Area } from "./areas";

export const OCCUPANCY_CACHE_FIELDS = ["status", "occupancyType"] as const;
const CACHE_ENUMS = new Set(["UnitStatus", "OccupancyType"]);
const CORE_DELEGATES = new Set(["unit", "ownership"]);
const NESTED_KEYS = new Set(["unit", "units", "ownership", "ownerships"]);
/** Modules other than pm; pm owns occupancy (ADR-005). */
export const GUARDED_AREAS: readonly Area[] = ["sales", "assoc"];

const keyName = (p: ts.ObjectLiteralElementLike): string | undefined =>
  (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : undefined;

function namesCacheField(node: ts.Node): boolean {
  let hit = false;
  const walk = (n: ts.Node) => {
    if (hit) return;
    if (ts.isObjectLiteralExpression(n)) for (const p of n.properties) if ((OCCUPANCY_CACHE_FIELDS as readonly string[]).includes(keyName(p) ?? "")) hit = true;
    ts.forEachChild(n, walk);
  };
  walk(node);
  return hit;
}

export function occupancyBoundaryFailures(files: readonly { path: string; text: string }[], areaOfFile: (path: string) => Area | undefined): string[] {
  const out: string[] = [];
  for (const f of files) {
    const area = areaOfFile(f.path);
    if (!area || !GUARDED_AREAS.includes(area)) continue;
    const sf = ts.createSourceFile(f.path, f.text, ts.ScriptTarget.Latest, true);
    const line = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
    const flag = (n: ts.Node, what: string) => out.push(`${f.path}:${line(n)} (${area}) ${what}. Occupancy is a pm-only fact (ADR-005); take it from pm through the composition root, as the sales listing does.`);
    const visit = (n: ts.Node) => {
      if (ts.isIdentifier(n) && CACHE_ENUMS.has(n.text)) flag(n, `names the Occupancy cache enum ${n.text}`);
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
        const recv = n.expression.expression;
        if (ts.isPropertyAccessExpression(recv) && CORE_DELEGATES.has(recv.name.text) && n.arguments.some(namesCacheField)) {
          flag(n, `reads the Occupancy cache through the ${recv.name.text} delegate`);
        }
      }
      if (ts.isPropertyAssignment(n) && NESTED_KEYS.has(keyName(n) ?? "") && ts.isObjectLiteralExpression(n.initializer) && namesCacheField(n.initializer)) {
        flag(n, `reads the Occupancy cache through a nested ${keyName(n)}`);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}
