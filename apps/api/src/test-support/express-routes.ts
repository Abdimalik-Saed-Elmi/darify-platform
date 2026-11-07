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

export function listRoutes(router: Handle, prefix = "", inherited: Handle[] = [], routers: Handle[] = []): ListedRoute[] {
  const out: ListedRoute[] = [];
  const before: Handle[] = [...inherited];
  for (const layer of router.stack ?? []) {
    if (layer.route) {
      const path = `${prefix}${layer.route.path === "/" ? "" : layer.route.path}` || "/";
      for (const method of Object.keys(layer.route.methods).filter((m) => layer.route!.methods[m])) {
        out.push({ method: method.toUpperCase(), path, chain: [...before, ...layer.route.stack.map((l) => l.handle)], routers: [...routers, router] });
      }
    } else if (layer.handle.stack) {
      out.push(...listRoutes(layer.handle, `${prefix}${mountPath(layer)}`, before, [...routers, router]));
    } else {
      before.push(layer.handle);
    }
  }
  return out;
}

/** Fill `:params` with a value per name (or a fixed ObjectId-shaped default). */
export function fillPath(path: string, values: Record<string, string> = {}, fallback = "665f00000000000000000fff"): string {
  return path.replace(/:(\w+)/g, (_m, name: string) => values[name] ?? fallback);
}
