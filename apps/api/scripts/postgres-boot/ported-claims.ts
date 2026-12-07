/*
 * Issue #134 - THE READ HARNESS'S ROUTE TABLE ONCE A READ HAS MOVED TO NESTJS. PURE.
 *
 * serve-aggregate.ts serves the routes NestJS took over through the production composition root
 * (src/routes/nest/ported-routes.ts), in every lane, exactly as production does. Its route table - what
 * the comparator must reach with a request plan - was the lane's Express registrations only, so a read
 * that moved would silently leave the table and the coverage. A lane therefore CLAIMS, by name
 * ("GET /api/v1/admin/facilities" in its lanes/<lane>.ts `ported` export), each moved route it still
 * compares, and the table is the Express walk plus those claims. Both halves are read from the live
 * server's own registrations, never from a list: a claim NestJS does not serve, or one the lane's
 * Express routers still register, refuses the harness by name.
 */
import type { RouteRegistration } from "../ab-comparator/route-table";

const key = (r: RouteRegistration) => `${r.method} ${r.path}`;

export function routeTableWithPorted(expressTable: RouteRegistration[], nestTable: RouteRegistration[], claims: readonly string[]): RouteRegistration[] {
  const nest = new Set(nestTable.map(key));
  const legacy = new Set(expressTable.map(key));
  const added: RouteRegistration[] = [];
  for (const claim of claims) {
    const m = claim.match(/^([A-Z]+) (\/\S*)$/);
    if (!m) throw new Error(`ported claim ${JSON.stringify(claim)} is not METHOD /path`);
    if (!nest.has(claim)) throw new Error(`the lane claims ${claim} and NestJS does not serve it (src/routes/nest/ported-routes.ts)`);
    if (legacy.has(claim)) throw new Error(`the lane claims ${claim} as ported and its Express routers still register it`);
    added.push({ method: m[1], path: m[2] });
  }
  if (!added.length) return expressTable;
  return [...expressTable, ...added].sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}
