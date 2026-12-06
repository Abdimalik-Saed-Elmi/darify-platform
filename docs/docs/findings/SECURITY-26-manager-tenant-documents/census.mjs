// SECURITY #26 census: every route reachable under the manager mount (the only place
// req.managerScope is set: utils/manager-scope.ts requireManagerScope, mounted router-wide in
// routes/manager/Manager.Routes.ts). For each route: its handler(s), whether the handler body
// names a tenant (tenantId / tenant-owned record), and whether it applies any manager-scope check.
// Usage (from the repo root): node docs/docs/findings/SECURITY-26-manager-tenant-documents/census.mjs
import fs from "node:fs";
import path from "node:path";

const API = path.resolve("apps/api/src");
const read = (p) => fs.readFileSync(p, "utf8");
const resolveAlias = (spec) => {
  const base = path.join(API, spec.replace(/^@\//, ""));
  for (const c of [base + ".ts", path.join(base, "index.ts")]) if (fs.existsSync(c)) return c;
  throw new Error("cannot resolve " + spec);
};

function imports(src) {
  // name -> module spec (named + default imports)
  const map = {};
  for (const m of src.matchAll(/import\s+([^;]*?)\s+from\s+"([^"]+)"/g)) {
    if (!m[2].startsWith("@/")) continue;
    const clause = m[1];
    const spec = m[2];
    const def = clause.match(/^([A-Za-z_$][\w$]*)/);
    if (def && !clause.startsWith("{") && !clause.startsWith("type")) map[def[1]] = { spec, name: "default" };
    const named = clause.match(/\{([\s\S]*?)\}/);
    if (named) for (const part of named[1].split(",")) {
      const t = part.trim().replace(/^type\s+/, "");
      if (!t) continue;
      const [orig, alias] = t.split(/\s+as\s+/);
      map[(alias || orig).trim()] = { spec, name: orig.trim() };
    }
  }
  return map;
}

// Router variables in a routes file: default export, or named exports.
function routerRoutes(file, routerName) {
  const src = read(file);
  const imp = imports(src);
  let varName = routerName;
  if (routerName === "default") {
    const m = src.match(/export default\s+([A-Za-z_$][\w$]*)/);
    varName = m[1];
  } else {
    const alias = src.match(new RegExp(String.raw`export\s*\{[^}]*\b([\w$]+)\s+as\s+` + routerName + String.raw`\b`));
    if (alias) varName = alias[1];
  }
  const out = [];
  const re = new RegExp(String.raw`\b` + varName + String.raw`\.(get|post|put|patch|delete|use)\(\s*(["'][^"']*["'])?\s*,?([\s\S]*?)\);`, "g");
  for (const m of src.matchAll(re)) {
    const verb = m[1].toUpperCase();
    const p = m[2] ? m[2].slice(1, -1) : "";
    const names = [...m[3].matchAll(/[A-Za-z_$][\w$]*/g)].map((x) => x[0]);
    out.push({ verb, path: p, names, imp, file });
  }
  return out;
}

function handlerBody(spec, name) {
  const file = resolveAlias(spec);
  const src = read(file);
  const start = src.search(new RegExp(String.raw`export\s+(const|async function|function)\s+` + name + String.raw`\b`));
  if (start < 0) return { file, body: null };
  const rest = src.slice(start + 1);
  const next = rest.search(/\nexport\s/);
  return { file, body: src.slice(start, next < 0 ? undefined : start + 1 + next) };
}

const SCOPE = /denyIfManager\w*|managerScope|manager\w*(Where|Filter|Scope)\w*|managerUnitIdsOutsidePm|leaseUnitIdsOutsidePm|requireManager\w*|BUILDING_ACCESS_DENIED/;
const TENANT = /\btenantId\b|params\.tenantId|leaseTenant|\btenant\b/;

const managerFile = path.join(API, "routes/manager/Manager.Routes.ts");
const msrc = read(managerFile);
const mimp = imports(msrc);
const rows = [];
function walk(file, routerName, prefix) {
  for (const r of routerRoutes(file, routerName)) {
    const full = (prefix + (r.path === "/" ? "" : r.path)) || "/";
    if (r.verb === "USE") {
      for (const n of r.names) {
        const i = r.imp[n];
        if (i && /\/routes\//.test(i.spec)) walk(resolveAlias(i.spec), i.name, prefix + r.path);
      }
      continue;
    }
    const handlers = r.names.filter((n) => r.imp[n] && /\/controller\//.test(r.imp[n].spec));
    const last = handlers[handlers.length - 1];
    if (!last) { rows.push({ verb: r.verb, path: full, handler: "(inline)", tenant: "?", scope: "?" }); continue; }
    const { file: cf, body } = handlerBody(r.imp[last].spec, r.imp[last].name);
    const mw = r.names.filter((n) => r.imp[n] && /middlewares|utils/.test(r.imp[n].spec));
    rows.push({
      verb: r.verb,
      path: full,
      handler: r.imp[last].name + " (" + path.relative(API, cf).split(path.sep).join("/") + ")",
      tenant: body && TENANT.test(body) ? (body.match(/params\.tenantId|\{\s*[^}]*\btenantId\b[^}]*\}\s*=\s*req\.params/) ? "PARAM" : "yes") : "no",
      scope: body && SCOPE.test(body) ? body.match(SCOPE)[0] : mw.some((n) => /manager/i.test(n)) ? "route-mw" : "NONE",
    });
  }
}
// Walk Manager.Routes.ts itself (its router var is "router").
// A route registered on Manager.Routes.ts itself whose arguments name a manager-scope guard (an imported
// `requireManager*` call, or a local const built from one) is a GUARD in front of the mounted router's
// handler for the same verb and path: it counts as that route's scope check.
const guardVars = new Set([...msrc.matchAll(/const\s+([A-Za-z_$][\w$]*)\s*=\s*requireManager\w*\(/g)].map((m) => m[1]));
const guarded = new Map();
const routerVerbs = routerRoutes(managerFile, "default");
for (const r of routerVerbs) {
  if (r.verb === "USE") continue;
  const g = r.names.find((n) => guardVars.has(n) || (/^requireManager/.test(n) && mimp[n]));
  if (g) guarded.set(`${r.verb} ${r.path}`, g);
}
for (const r of routerVerbs) {
  if (r.verb !== "USE") {
    if (guarded.has(`${r.verb} ${r.path}`)) continue; // reported on the route it guards
    rows.push({ verb: r.verb, path: r.path, handler: r.names.filter((n) => mimp[n]).pop(), tenant: "-", scope: "own" });
    continue;
  }
  for (const n of r.names) {
    const i = mimp[n];
    if (i && /\/routes\//.test(i.spec)) walk(resolveAlias(i.spec), i.name, r.path);
  }
}
for (const x of rows) if (x.scope === "NONE" && guarded.has(`${x.verb} ${x.path}`)) x.scope = "route-guard " + guarded.get(`${x.verb} ${x.path}`);
const flag = (x) => (x.tenant !== "no" && x.tenant !== "-" && x.scope === "NONE" ? "FLAG" : "");
console.log("| flag | verb | /api/manager path | handler | names a tenant | scope check seen |");
console.log("|---|---|---|---|---|---|");
for (const x of rows) console.log(`| ${flag(x)} | ${x.verb} | ${x.path} | ${x.handler} | ${x.tenant} | ${x.scope} |`);
console.error(`routes=${rows.length} flagged=${rows.filter(flag).length}`);
