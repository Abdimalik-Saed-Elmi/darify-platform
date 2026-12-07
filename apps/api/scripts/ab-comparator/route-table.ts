/*
 * THE ROUTE TABLE, ENUMERATED FROM THE REGISTRATIONS THEMSELVES — never from a chosen sample.
 *
 * Ticket 21's first criterion: "The comparator enumerates the route table itself, from the same
 * `router.<verb>` registrations the application registers, and never a chosen sample." So this
 * walks the Express router stack of the running harness server, which mounts the application's own
 * `buildingCoreRoutes` and (until #108 moved them to NestJS) `buildingUnitsRoutes` at the paths src/routes/admin/index.ts mounts
 * them. Add a route to the application and this enumeration grows by itself; that is what the
 * coverage plant (HARNESS_PLANT_ROUTE=1) exists to prove.
 *
 * Express 4 keeps mounted routers as layers whose `regexp` is the mount path with the parameter
 * names in `layer.keys`, so the full path is rebuilt by walking down and substituting the keys
 * back in. Rebuilding from the regexp alone would print `/(?:([^\/]+?))/` for every parameter.
 */

export type RouteRegistration = {
  method: string;
  /** The full path as the application registers it, e.g. /api/v1/admin/buildings/:buildingId */
  path: string;
};

/**
 * Harness-only mounts, excluded by EXACT PREFIX and named here rather than filtered silently
 * somewhere in the sweep. Anything served under this prefix is this harness talking about itself.
 */
export const HARNESS_ONLY_PREFIX = "/__harness";

type Layer = {
  name?: string;
  route?: { path: string; methods: Record<string, boolean>; stack: unknown[] };
  handle?: { stack?: Layer[] };
  regexp?: RegExp;
  keys?: Array<{ name: string | number }>;
};

/** Turn one mounted layer's regexp back into the path fragment it was registered with. */
function mountFragment(layer: Layer): string {
  const source = layer.regexp ? layer.regexp.source : "";
  if (source === "^\\/?(?=\\/|$)") return ""; // app.use(fn) — no path
  let fragment = source
    .replace(/^\^/, "")
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, "")
    .replace(/\$$/, "")
    .replace(/\\\//g, "/");
  /*
   * Parameters come back as capture groups, in the order of layer.keys. The substitution runs on
   * the ALREADY-UNESCAPED text, because unescaping turns `[^\/]` into `[^/]` — matching the escaped
   * form here is the bug that printed
   *   GET /api/v1/admin/buildings(?:/([^/]+?))/units
   * instead of
   *   GET /api/v1/admin/buildings/:buildingId/units
   * on the harness's first run, which would have made the route table unreadable and the request
   * plans unmatchable.
   */
  for (const key of layer.keys ?? []) {
    // path-to-regexp emits the SEPARATOR INSIDE the group - `(?:/([^/]+?))`, not `/(?:([^/]+?))` -
    // which is why the first fix here still printed `buildings(?:/([^/]+?))/units`. Both forms are
    // handled, longest first.
    if (fragment.includes("(?:/([^/]+?))")) fragment = fragment.replace("(?:/([^/]+?))", `/:${key.name}`);
    else fragment = fragment.replace("(?:([^/]+?))", `:${key.name}`);
  }
  return fragment.replace(/\/$/, "");
}

/**
 * One registration as the walk meets it, with the two things a caller other than the comparator
 * needs and the comparator does not: the route layer itself (its middleware stack, so the handler's
 * name can be read) and the chain of Router objects it sits in, outermost first (so a caller can
 * select a module BY THE ROUTER OBJECT a route was registered on rather than by a path guess).
 * P2-01 (the buildings/core write inventory) is that caller. enumerateRouteTable is this walk with
 * those two fields dropped, so its output is unchanged.
 */
export type WalkedRegistration = RouteRegistration & {
  route: NonNullable<Layer["route"]>;
  routers: unknown[];
};

export function walkRouteLayers(app: { _router?: { stack?: Layer[] }; router?: { stack?: Layer[] } }): WalkedRegistration[] {
  const out: WalkedRegistration[] = [];
  const root = app._router?.stack ?? app.router?.stack ?? [];

  const walk = (stack: Layer[], prefix: string, routers: unknown[]) => {
    for (const layer of stack) {
      if (layer.route) {
        const path = `${prefix}${layer.route.path === "/" ? "" : layer.route.path}` || "/";
        for (const [method, on] of Object.entries(layer.route.methods)) {
          if (on && method !== "_all") out.push({ method: method.toUpperCase(), path, route: layer.route, routers });
        }
        continue;
      }
      if (layer.handle?.stack) walk(layer.handle.stack, `${prefix}${mountFragment(layer)}`, [...routers, layer.handle]);
    }
  };
  walk(root, "", []);

  // Sorted so two enumerations of the same server are comparable as data.
  return out.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

export function enumerateRouteTable(app: { _router?: { stack?: Layer[] }; router?: { stack?: Layer[] } }): RouteRegistration[] {
  return walkRouteLayers(app).map(({ method, path }) => ({ method, path }));
}

/** The read routes of the aggregate: GET, and not one of the harness's own. */
export function readRoutesOfAggregate(all: RouteRegistration[]): RouteRegistration[] {
  return all.filter((r) => r.method === "GET" && !r.path.startsWith(HARNESS_ONLY_PREFIX));
}
