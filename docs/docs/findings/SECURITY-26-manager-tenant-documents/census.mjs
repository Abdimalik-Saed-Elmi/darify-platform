// SECURITY #26 census: every route reachable under the manager mount (the only place
// req.managerScope is set: utils/manager-scope.ts requireManagerScope, mounted router-wide in
// routes/manager/Manager.Routes.ts). For each route: its handler, the keys that name one record
// (tenant, lease, payment, sale), and the manager-scope check BOUND to each key (see THE KEYS below).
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
const SCOPE_G = new RegExp(SCOPE.source, "g");

/*
 * THE KEYS (review round, 6 Dec 2026). A route is keyed by what names one record: a path parameter of a
 * tenant, lease, payment or sale class, or a tenantId read out of the body or the query. The first census
 * flagged only on a body regex and cleared a route if a scope helper was MENTIONED anywhere in the
 * handler - which cleared addLeaseTenant-style handlers whose check guards something else. Now each key
 * must be BOUND to a check:
 *   - a denyIfManager*(req, res, <expr>) call whose <expr> names the key, or a variable loaded from a
 *     statement that names the key (one hop: `const lease = await assertLeaseInCompany(leaseId, ..)`), or
 *   - one statement that names the key (or such a variable) AND a manager where/scope helper (a query
 *     filtered by the manager's buildings), or
 *   - a route guard on Manager.Routes.ts for the same verb and path.
 * A helper mentioned but bound to no key is reported as "unbound", and still FLAGs.
 */
const KEY_CLASS = [
  ["tenant", /^(tenantId|tenants)$/],
  ["lease", /^(leaseId|leaseTenantId)$/],
  ["payment", /^(paymentId|invoiceId|billId|receiptId|chargeId)$/],
  ["sale", /^saleId$/],
];
const classOf = (k) => (KEY_CLASS.find(([, re]) => re.test(k)) || ["other"])[0];
const BODY_TENANT = /\b(?:body|data|query)\??\.tenantId\b|\btenantId\b[^;=]*\}\s*=\s*(?:req\.(?:body|query)|parsed\.data|body|data)\b/;

function statements(body) {
  return body.split(/;\s*\n|\n\s*\n/);
}
/*
 * BODY KEYS FROM THE SCHEMA (second review round, 6 Dec 2026). A handler that hands `parsed.data` whole to a
 * service never names `tenants` itself - PUT /leases/:leaseId took `tenants: [{ tenantId }]` that way and
 * nothing in the handler said so. So every schema the handler parses (`X.safeParse(` / `X.parse(`) is read
 * from its own file, and the record keys it accepts become keys of the route: a scalar `tenantId:` /
 * `leaseId:` / `paymentId:` ... and the body ARRAY `tenants: z.array(..)` (key `tenants`, class tenant).
 */
function schemaKeys(controllerFile, body) {
  if (!body) return [];
  const imp = imports(read(controllerFile));
  const found = new Set();
  for (const m of body.matchAll(/\b([A-Za-z_$][\w$]*Schema)\.(?:safeParse|parse)\(/g)) {
    const i = imp[m[1]];
    let src;
    try { src = i ? read(resolveAlias(i.spec)) : read(controllerFile); } catch { continue; }
    const start = src.search(new RegExp(String.raw`(?:export\s+)?const\s+` + (i ? i.name : m[1]) + String.raw`\s*=`));
    if (start < 0) continue;
    const rest = src.slice(start + 1);
    const next = rest.search(/\n(?:export\s+)?const\s/);
    const text = src.slice(start, next < 0 ? undefined : start + 1 + next);
    if (/\btenants\s*:\s*z\.array\(/.test(text)) found.add("tenants");
    for (const k of text.matchAll(/\b([A-Za-z_]\w*Id)\s*:/g)) if (classOf(k[1]) !== "other") found.add(k[1]);
  }
  return [...found];
}
function keysOf(path, body, controllerFile) {
  const keys = [...path.matchAll(/:([A-Za-z_]\w*)/g)].map((m) => m[1]).filter((k) => classOf(k) !== "other");
  if (body && BODY_TENANT.test(body) && !keys.includes("tenantId")) keys.push("tenantId");
  for (const k of schemaKeys(controllerFile, body)) if (!keys.includes(k)) keys.push(k);
  return keys;
}
function bound(body, key) {
  if (!body) return null;
  const names = new Set([key]);
  const stmts = statements(body);
  const mentions = (txt) => [...names].some((n) => new RegExp("\\b" + n + "\\b").test(txt));
  for (const st of stmts) {
    const m = st.match(/(?:const|let)\s+(?:\{([^}]*)\}|([A-Za-z_$][\w$]*))\s*=/);
    if (m && mentions(st.slice(st.indexOf("=")))) {
      if (m[2]) names.add(m[2]);
      else for (const p of m[1].split(",")) { const n = p.split(":").pop().trim(); if (n) names.add(n); }
    }
  }
  for (const m of body.matchAll(/denyIfManager\w*\(\s*req\s*,\s*res\s*,([^;]*?)\)\s*\)?\s*(?:return|;|\))/g)) {
    if (mentions(m[1])) return m[0].match(/denyIfManager\w*/)[0];
  }
  for (const st of stmts) if (/manager\w*(Where|Filter)\w*|managerScope/.test(st) && mentions(st)) return (st.match(/manager\w*(Where|Filter)\w*|managerScope/) || [""])[0];
  return null;
}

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
    if (!last) { rows.push({ verb: r.verb, path: full, handler: "(inline)", keys: "?", unbound: ["?"], scope: "?" }); continue; }
    const { file: cf, body } = handlerBody(r.imp[last].spec, r.imp[last].name);
    const mw = r.names.filter((n) => r.imp[n] && /middlewares|utils/.test(r.imp[n].spec));
    const keys = keysOf(full, body, cf);
    const checks = keys.map((k) => [k, bound(body, k)]);
    const seen = body ? [...new Set(body.match(SCOPE_G) || [])] : [];
    rows.push({
      verb: r.verb,
      path: full,
      handler: r.imp[last].name + " (" + path.relative(API, cf).split(path.sep).join("/") + ")",
      keys: keys.map((k) => `${k} (${classOf(k)})`).join(", ") || "-",
      unbound: keys.filter((k, i) => !checks[i][1]),
      scope: checks.length ? checks.map(([k, c]) => `${k}: ${c || (seen.length ? "unbound (" + seen.join(" ") + ")" : "NONE")}`).join("; ") : seen.join(" ") || (mw.some((n) => /manager/i.test(n)) ? "route-mw" : "-"),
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
    rows.push({ verb: r.verb, path: r.path, handler: r.names.filter((n) => mimp[n]).pop(), keys: "-", unbound: [], scope: "own" });
    continue;
  }
  for (const n of r.names) {
    const i = mimp[n];
    if (i && /\/routes\//.test(i.spec)) walk(resolveAlias(i.spec), i.name, r.path);
  }
}
for (const x of rows) {
  const g = guarded.get(`${x.verb} ${x.path}`);
  if (g && x.unbound.length) { x.scope = `route-guard ${g}` + (x.scope ? ` (handler: ${x.scope})` : ""); x.unbound = []; }
}
const flag = (x) => (x.unbound.length ? "FLAG" : "");
console.log("| flag | verb | /api/manager path | handler | keys (class) | scope check bound to each key |");
console.log("|---|---|---|---|---|---|");
for (const x of rows) console.log(`| ${flag(x)} | ${x.verb} | ${x.path} | ${x.handler} | ${x.keys} | ${x.scope} |`);
const byClass = {};
for (const x of rows.filter(flag)) for (const k of x.unbound) byClass[classOf(k)] = (byClass[classOf(k)] || 0) + 1;
console.error(`routes=${rows.length} flagged=${rows.filter(flag).length} unbound-keys-by-class=${JSON.stringify(byClass)}`);
