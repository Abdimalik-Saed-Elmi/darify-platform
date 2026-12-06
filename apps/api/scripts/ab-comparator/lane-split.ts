/*
 * #121 - THE COMPARATOR'S HALF OF A SPLIT LANE.
 *
 * Four harness lanes mounted a buildings/core module router BESIDE other groups' routers
 * (m2-core-admin, m2-core-manager, m2-tenancy-people, m2-hrm-branches). Once the module's Express
 * routers are deleted such a lane can be served neither from main (its module half is gone) nor
 * from the pinned ref (its other half drifts from main). So the harness serves each as two lanes,
 * `<lane>-module` and `<lane>-rest` (scripts/postgres-boot/lanes/), and the comparator compares each
 * half on its own.
 *
 * A half is its old lane, RESTRICTED BY ROUTE and otherwise unchanged:
 *   - the plan:  the old lane's request plans, built exactly as before, keeping those whose route
 *                is this half's. Nothing is re-planned, so a request keeps its name and its key.
 *   - the rules: the old lane's normalisation rules whose route is this half's (a rule is keyed by
 *                route), so a rule that matches nothing is still a failure, per half.
 *   - the declarations: run.ts sets aside the declared differences and classes whose route is the
 *                OTHER half's (`owns` below), and judges the rest exactly as before. A declaration
 *                whose route it cannot read is kept, so it can only fail, never vanish.
 *   - the fixture, the money pointers, the id resolution: the old lane's, unchanged.
 *
 * WHICH ROUTES ARE THE MODULE'S is one list, scripts/p2/mongo-bound-suites/module-reads.json (the
 * module's 35 reads, which reach.mjs judges too). It is NOT read from the served route table: a half
 * whose harness stopped serving one of its routes must fail coverage ("a plan for a route not served")
 * rather than quietly plan less.
 */
import fs from "fs";
import path from "path";
import type { Lane } from "./lanes";

const MODULE_READS_FILE = path.resolve(__dirname, "..", "p2", "mongo-bound-suites", "module-reads.json");

/** The module's read routes, as paths (no method), from module-reads.json. */
export const MODULE_READ_PATHS: ReadonlySet<string> = new Set(
  (JSON.parse(fs.readFileSync(MODULE_READS_FILE, "utf8")) as { reads: string[] }).reads,
);

export type SplitHalf = "module" | "rest";

/** A half of a split lane: the base lane restricted to the routes `half` owns. */
export function splitHalf(base: Lane, half: SplitHalf): Lane {
  const owns = (route: string) => MODULE_READ_PATHS.has(route) === (half === "module");
  return {
    ...base,
    name: `${base.name}-${half}`,
    split: { from: base.name, half, owns },
    rules: base.rules.filter((r) => owns(r.route)),
    plan: async (ctx) => (await base.plan(ctx)).filter((r) => owns(r.route)),
  };
}

/**
 * The route a declared difference's KEY or a class's KEY PATTERN names (`GET <route> | <name> | <pointer>`),
 * or null when it names none that can be read literally (a fixture key, or a wildcard in the route).
 */
export function routeOfKey(key: string): string | null {
  const m = /^GET (\S+) \| /.exec(key);
  if (!m || /[*#]/.test(m[1])) return null;
  return m[1];
}
