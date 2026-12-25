/**
 * Test-only: list every route an Express 4 router answers, with its full path and the middleware on
 * the way to it (brief 9 SW). Used to enumerate the admin API for the module-switch proof and the PM
 * characterisation, so neither depends on a hand-kept list of routes.
 *
 * Express 4 keeps no mount path string, only the compiled regexp (path-to-regexp 0.1.x), so the path
 * is rebuilt from it: `^\/units\/(?:([^\/]+?))\/leases\/?(?=\/|$)` with key `unitId` -> `/units/:unitId/leases`.
 */
type Handle = ((...args: unknown[]) => unknown) & { stack?: Layer[]; moduleGate?: unknown };
interface Layer {
  name: string;
  handle: Handle;
  regexp: RegExp & { fast_slash?: boolean };
  keys: { name: string }[];
  route?: { path: string; methods: Record<string, boolean>; stack: Layer[] };
}

export interface ListedRoute {
  method: string;
  path: string;
  /** Every middleware and handler on the way, in order (router-level `use` ones included). */
  chain: Handle[];
  /** The routers it passes through, outermost first (to identify which route file owns it). */
  routers: Handle[];
}

function mountPath(layer: Layer): string {
  if (layer.regexp.fast_slash) return "";
  let src = layer.regexp.source;
  src = src.replace(/^\^/, "").replace(/\\\/\?\(\?=\\\/\|\$\)$/, "").replace(/\\\/\?\$$/, "");
  let i = 0;
  // A param compiles to `(?:\/([^\/]+?))`, or `(?:([^\/]+?))` after a literal slash.
  src = src.replace(/\(\?:(\\\/)?\(\[\^\\?\/\]\+\?\)\)/g, (_m, slash: string | undefined) => `${slash ? "/" : ""}:${layer.keys[i++]?.name ?? "param"}`);
  return src.replace(/\\\//g, "/").replace(/\\\./g, ".").replace(/\\-/g, "-");
}

/**
 * A `use`-mounted middleware, with the path it is mounted AT.
 *
 * THIS PAIR IS THE FIX FOR A BLIND SPOT THAT MADE THE WALKER LIE (16 November 2026, 20:30). Until
 * tonight every non-router layer was pushed onto one flat `before` list and inherited by EVERY later
 * route, whatever path it was mounted at. That was invisible while the only such layers were
 * `use(authenticate)` and `use(authorize(...))`, which are mounted at the router root and do apply to
 * everything. The moment a middleware was mounted at a PATH -
 * `adminRoutes.use("/leases", requirePmForWrites("/leases"), leaseRoutes)` - the walker reported it
 * on 446 routes, including every association and sales route, when express applies it to 78.
 *
 * Express was never confused: it matches each layer's regexp against the request path. The WALKER
 * was, and a walker that over-reports a gate is worse than none, because it would have shown fourteen
 * phantom violations tonight and could hide a real one in that noise on another night.
 */
interface Mounted {
  handle: Handle;
  /** The full path prefix this middleware is mounted at; "" for a router-root `use`. */
  mount: string;
}

const appliesTo = (path: string, mount: string): boolean => mount === "" || path === mount || path.startsWith(`${mount}/`);

export function listRoutes(router: Handle, prefix = "", inherited: Mounted[] = [], routers: Handle[] = []): ListedRoute[] {
  const out: ListedRoute[] = [];
  const before: Mounted[] = [...inherited];
  for (const layer of router.stack ?? []) {
    if (layer.route) {
      const path = `${prefix}${layer.route.path === "/" ? "" : layer.route.path}` || "/";
      const applied = before.filter((b) => appliesTo(path, b.mount)).map((b) => b.handle);
      for (const method of Object.keys(layer.route.methods).filter((m) => layer.route!.methods[m])) {
        out.push({ method: method.toUpperCase(), path, chain: [...applied, ...layer.route.stack.map((l) => l.handle)], routers: [...routers, router] });
      }
    } else if (layer.handle.stack) {
      out.push(...listRoutes(layer.handle, `${prefix}${mountPath(layer)}`, before, [...routers, router]));
    } else {
      before.push({ handle: layer.handle, mount: `${prefix}${mountPath(layer)}` });
    }
  }
  return out;
}

/** What an Express app still answers under `mount` ("/api/v1/admin"), each path as that mount's own router would list it. */
export function listRoutesUnder(app: unknown, mount: string): ListedRoute[] {
  return listRoutes((app as { _router: Handle })._router)
    .filter((r) => appliesTo(r.path, mount))
    .map((r) => ({ ...r, path: r.path.slice(mount.length) || "/" }));
}

/** Fill `:params` with a value per name (or a fixed ObjectId-shaped default). */
export function fillPath(path: string, values: Record<string, string> = {}, fallback = "665f00000000000000000fff"): string {
  return path.replace(/:(\w+)/g, (_m, name: string) => values[name] ?? fallback);
}
