#!/usr/bin/env node
/*
 * P2-04 (issue #102) - WHICH TESTS AND HARNESSES REACH THE buildings/core EXPRESS HANDLERS, MEASURED.
 *
 * Before any buildings/core Express handler is deleted (plan 01-buildings-core.md section 3.2,
 * safeguard 2), every test file and harness that reaches the module's routers, controllers or
 * handler-private logic must carry a written decision in decisions.json. The plan quoted "13" (a
 * reviewer's figure) and a regex for direct imports found 8; neither is a measurement. This is.
 *
 *   node apps/api/scripts/p2/mongo-bound-suites/reach.mjs           gate: JSON verdict on stdout, exit 0/1 (2 = could not run)
 *   node apps/api/scripts/p2/mongo-bound-suites/reach.mjs --write   regenerate reach.json (refuses while
 *                                                                   any reaching file is undecided)
 *
 * THE METHOD - static, from the files on disk, cwd-independent (every path is anchored on this
 * file's own location):
 *
 *  1. THE SURFACE a port deletes. Routers: the module's router files (MODULE_ROUTER_FILES, the
 *     routers scripts/p2/core-writes/module.ts walks). Controllers: every controller a module router
 *     file imports, except those NAMED as another area's (NOT_MODULE_CONTROLLERS); a stale name
 *     fails the gate. Handler-private: computed to a fixed point - a file outside src/areas/ whose
 *     every non-test importer is a module controller or already handler-private (validation, utils
 *     that only the handlers use) goes with the handlers. Files under src/areas/ are the areas' own
 *     services and ports: the NestJS module reuses them, so they are not surface (listed as
 *     `areaFilesOnlyTheSurfaceImports` for the record).
 *  2. THE GRAPH of apps/api (src + scripts): static imports, re-exports, dynamic import(),
 *     require() - the TypeScript compiler's own pre-processor (ts.preProcessFile) - resolved through
 *     the "@/" alias and relative paths (edge "import"); a string literal that IS a resolvable
 *     specifier, loaded later by `await import(mod)` / `require(mod)` (edge "dyn" - the M2 route
 *     walkers' MOUNTS tables); vi.mock()/vi.doMock() targets (edge "mock" - a mocked path breaks
 *     when its file is deleted); and, from tests and scripts only, a string literal (parsed, so a
 *     path in a comment is not one) that is exactly a path to an existing file under src/ or
 *     scripts/ (edge "path" - a test that runs `node scripts/x.ts`, or reads a file's source to judge
 *     it, breaks when that file goes).
 *  3. MOUNTS: a non-test, non-surface file that imports a module router (routes/admin/index.ts,
 *     Manager.Routes.ts, Branch.Routes.ts, the harness's lane-mounts.ts ...). Reach is classed:
 *        direct  a chain to the surface through no mount (it imports a controller/router itself);
 *        mount   only through a mount (it loads the module and may or may not call it);
 *        http    no import at all, but it names a module route path (a process-level harness);
 *     and every entry carries `hitPaths`: the module routes (60 writes + 35 reads) that its own
 *     string literals, or those of a scripts/ helper it imports, name as a request path.
 *  4. ENTRIES: every vitest file (vitest.config.ts's include: src/** and scripts/** *.test.ts) that
 *     reaches by any class; every apps/api/scripts file that reaches and that no non-test file
 *     imports (a harness root); every apps/web/harness and repository scripts/ file that names a
 *     module route path or spawns a reaching apps/api file.
 *
 * THE GATE fails when: reach.json is not what the method computes now (stale); a reaching entry has
 * no decision (`undecided` - a planted new test lands here, by name); a decision names a file that
 * no longer reaches (`staleDecisions`); a decision is not one of DECISION_VALUES or has no reason; a
 * "retire" names a file whose assertions the comparator cannot express (it must name module routes
 * and must not import the surface directly - a unit-level test is never retired, it moves); a
 * "stays" names a file that imports the surface directly or calls a module route; the 35 reads are
 * not all in m2/route-inventory.json. The verdict is this process's exit code and its JSON.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "../../..");
const REPO = path.resolve(API, "../..");
const require = createRequire(path.join(API, "package.json"));
const ts = require("typescript");

const REACH_JSON = path.join(HERE, "reach.json");
const DECISIONS_JSON = path.join(HERE, "decisions.json");
const INVENTORY_JSON = path.join(API, "scripts/p2/core-writes/inventory.json");
const ROUTE_INVENTORY_JSON = path.join(API, "scripts/m2/route-inventory.json");

/** The module's router files (plan 1.1; the routers scripts/p2/core-writes/module.ts selects by object). */
export const MODULE_ROUTER_FILES = [
  "src/routes/admin/building/Building.Routes.ts",
  "src/routes/admin/building/BuildingBusinesses.Routes.ts",
  "src/routes/admin/unit/UnitCompany.Routes.ts",
  "src/routes/admin/unit/OwnershipUnderUnit.Routes.ts",
  "src/routes/admin/unit/OwnershipById.Routes.ts",
  "src/routes/admin/unit/UnitHandover.Routes.ts",
  "src/routes/admin/unit-type/UnitTypeCompany.Routes.ts",
  "src/routes/admin/facility/FacilityCompany.Routes.ts",
  "src/routes/admin/person/Person.Routes.ts",
];

/** Controllers imported by a module router file that belong to ANOTHER area (plan 1.1), with why. */
export const NOT_MODULE_CONTROLLERS = {
  "src/controller/admin/building/BuildingMaintenanceController.ts":
    "pm's maintenance requests, mounted on Building.Routes.ts beside the module (core-writes inventory neighboursOutsideModule)",
  "src/areas/platform/owner-login/owner-login.controller.ts":
    "platform's owner login, carved out of Person.Routes.ts (core-writes inventory carvedOut)",
};

/** A file is a controller when it lives under src/controller/ or is named *.controller.ts. */
const isController = (r) => r.startsWith("src/controller/") || /\.controller\.ts$/.test(r);

/** The module's 35 GET routes (plan section 2; each must be in m2/route-inventory.json). */
export const MODULE_READS = [
  "/api/v1/admin/buildings", "/api/v1/admin/buildings/:buildingId", "/api/v1/admin/buildings/:buildingId/report",
  "/api/v1/admin/buildings/:buildingId/location", "/api/v1/admin/buildings/:buildingId/businesses",
  "/api/v1/admin/buildings/:buildingId/units", "/api/v1/admin/buildings/:buildingId/units/:unitId",
  "/api/v1/admin/branches/:branchId/units", "/api/v1/admin/branches/:branchId/units/:unitId",
  "/api/v1/admin/units", "/api/v1/admin/units/:unitId", "/api/v1/admin/units/:unitId/ownerships",
  "/api/v1/admin/units/:unitId/history", "/api/v1/admin/unit-types", "/api/v1/admin/unit-types/:unitTypeId",
  "/api/v1/admin/facilities", "/api/v1/admin/facilities/:facilityId", "/api/v1/admin/persons",
  "/api/v1/admin/persons/:personId", "/api/v1/admin/branches", "/api/v1/admin/branches/:branchId",
  "/api/v1/admin/branches/:branchId/report",
  "/api/v1/manager/buildings", "/api/v1/manager/buildings/:buildingId", "/api/v1/manager/buildings/:buildingId/report",
  "/api/v1/manager/buildings/:buildingId/location", "/api/v1/manager/buildings/:buildingId/units",
  "/api/v1/manager/buildings/:buildingId/units/:unitId", "/api/v1/manager/units", "/api/v1/manager/units/:unitId",
  "/api/v1/manager/units/:unitId/ownerships", "/api/v1/manager/unit-types", "/api/v1/manager/unit-types/:unitTypeId",
  "/api/v1/manager/facilities", "/api/v1/manager/facilities/:facilityId",
].map((p) => `GET ${p}`);

/**
 * move         re-pointed at the NestJS handler / service alongside the port (same PR as the deletion)
 * keep-pinned  keeps running against the pinned ref's legacy app (or its recording), named in the decision
 * retire       its assertions are expressed by the write/read comparator scenario named in the decision
 * stays        unaffected: it loads the module only through a mount and calls no module route
 */
/**
 * Safeguard 3 (plan 3.2): the Phase 0 backfills stay runnable and tested for the cutover copy. The
 * backfills, their tests and the scripts that run them must reach NONE of the surface - so deleting a
 * handler can never break them. Measured, not asserted: each file's whole import closure is walked.
 */
export const BACKFILL_FILES = {
  backfills: ["src/areas/core/property/property-backfill.ts", "src/areas/core/address/address-backfill.ts"],
  tests: ["src/areas/core/property/property-backfill.test.ts", "src/areas/core/address/address-backfill.test.ts"],
  runners: [
    "scripts/p0-step3-property-up.ts", "scripts/p0-step3-property-down.ts", "scripts/p0-step3-property-roundtrip.ts",
    "scripts/p0-step4-address-up.ts", "scripts/p0-step4-address-down.ts", "scripts/p0-step4-address-check.ts", "scripts/p0-step4-address-hook.ts",
  ],
};

export const DECISION_VALUES = ["move", "keep-pinned", "retire", "stays"];

const CODE_EXT = [".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs"];
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", ".next", "coverage", ".turbo"]);
const rel = (abs) => path.relative(API, abs).split(path.sep).join("/");
const relRepo = (abs) => path.relative(REPO, abs).split(path.sep).join("/");
const isTest = (abs) => /\.test\.ts$/.test(abs);

function walk(dir, out, exts) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out, exts);
    else if (exts.some((x) => e.name.endsWith(x)) && !e.name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

const isFile = (p) => fs.existsSync(p) && fs.statSync(p).isFile();

function resolveSpec(fromAbs, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(API, "src", spec.slice(2));
  else if (spec.startsWith("./") || spec.startsWith("../")) base = path.resolve(path.dirname(fromAbs), spec);
  else return null;
  const stripped = base.replace(/\.(js|mjs|cjs)$/, "");
  const tries = [base];
  for (const x of CODE_EXT) tries.push(base + x, stripped + x);
  for (const x of CODE_EXT) tries.push(path.join(base, "index" + x));
  for (const t of tries) if (isFile(t)) return t;
  return null;
}

/**
 * The string literals of a file from the TypeScript parser (a path in a COMMENT is not a reference),
 * template literals rebuilt with each substitution as "${X}"; and its vi.mock/vi.doMock targets.
 * A shell script has no parser here: its non-comment lines stand for its strings.
 */
function literalsOf(abs, text) {
  if (abs.endsWith(".sh")) return { strings: text.split(/\r?\n/).filter((l) => !/^\s*#/.test(l)), mocks: [], shell: true };
  const kind = abs.endsWith(".tsx") ? ts.ScriptKind.TSX : abs.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, false, kind);
  const strings = [];
  const mocks = [];
  const visit = (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) strings.push(n.text);
    else if (ts.isTemplateExpression(n)) strings.push(n.head.text + n.templateSpans.map((sp) => "${X}" + sp.literal.text).join(""));
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ts.isIdentifier(n.expression.expression) &&
        n.expression.expression.text === "vi" && ["mock", "doMock"].includes(n.expression.name.text) &&
        n.arguments[0] && ts.isStringLiteralLike(n.arguments[0]))
      mocks.push(n.arguments[0].text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { strings, mocks, shell: false };
}

const PATHLIKE = /^(?:\.{0,2}\/)?[\w./-]*?(?:src|scripts)\/[\w./-]+\.(?:ts|mjs|js|cjs|sh)$/;
const SH_TOKEN = /[^\s"'=;|&()<>]+/g;

/** Spawn edges: a literal (or a shell token) that is exactly a path to an existing file. */
function spawnTargets(fromAbs, lits, roots) {
  const cands = [];
  if (lits.shell) for (const l of lits.strings) for (const m of l.matchAll(SH_TOKEN)) { if (PATHLIKE.test(m[0])) cands.push(m[0]); }
  else for (const s of lits.strings) if (PATHLIKE.test(s.trim())) cands.push(s.trim());
  const out = new Set();
  for (const s of cands) {
    for (const r of [path.dirname(fromAbs), ...roots]) {
      const t = path.resolve(r, s);
      if (t !== fromAbs && isFile(t)) { out.add(t); break; }
    }
  }
  return [...out];
}

/** Every module route (60 writes from the inventory + the 35 reads) as a path matcher. */
function moduleRoutes() {
  const inv = JSON.parse(fs.readFileSync(INVENTORY_JSON, "utf8"));
  const keys = [...inv.routes.map((r) => r.key), ...MODULE_READS];
  const byPath = new Map();
  for (const k of keys) {
    const p = k.slice(k.indexOf(" ") + 1);
    if (!byPath.has(p)) byPath.set(p, new RegExp("^" + p.replace(/:[A-Za-z]+/g, "[^/]+") + "$"));
  }
  return { writes: inv.routes.length, reads: MODULE_READS.length, byPath };
}

const SEGMENTS = "buildings|branches|units|ownerships|unit-types|facilities|persons";
const PATH_IN_LITERAL = new RegExp(`(/api/v1/(?:admin|manager))?(/(?:${SEGMENTS})(?:/[^\\s"'?#)\\],;]*)?)`, "g");

/**
 * The module routes a set of literals names as request paths. A match counts when it carries the
 * /api/v1/admin|manager prefix, starts the literal, or follows a substitution (`${base}/units`);
 * "/dashboard/admin/units" (a web page) and "/pm/units" do not count.
 */
function hitPathsOf(lits, routes) {
  const hits = new Set();
  for (const s of lits.strings) {
    for (const m of s.matchAll(PATH_IN_LITERAL)) {
      const before = s.slice(Math.max(0, m.index - 4), m.index);
      if (!m[1] && !(m.index === 0 || before.endsWith("${X}") || (lits.shell && /[\s"'=]$/.test(before)))) continue;
      const tail = m[2].replace(/\$\{X\}/g, "X").replace(/\$\{?\w+\}?/g, "X").replace(/\/+$/, "");
      const cands = m[1] ? [m[1] + tail] : ["/api/v1/admin" + tail, "/api/v1/manager" + tail];
      for (const c of cands) for (const [p, re] of routes.byPath) if (re.test(c)) hits.add(p);
    }
  }
  return [...hits].sort();
}

export function measure() {
  const routes = moduleRoutes();
  const problems = [];
  const routeInv = JSON.parse(fs.readFileSync(ROUTE_INVENTORY_JSON, "utf8"));
  const knownGets = new Set(routeInv.groups.flatMap((g) => g.paths));
  for (const r of MODULE_READS) if (!knownGets.has(r)) problems.push(`read ${r} is not in scripts/m2/route-inventory.json`);
  if (MODULE_READS.length !== 35) problems.push(`MODULE_READS holds ${MODULE_READS.length}; the plan's section 2 says 35`);

  const files = walk(path.join(API, "src"), [], CODE_EXT).concat(walk(path.join(API, "scripts"), [], [...CODE_EXT, ".sh"]));
  const text = new Map(files.map((f) => [f, fs.readFileSync(f, "utf8")]));
  const lits = new Map(files.map((f) => [f, literalsOf(f, text.get(f))]));
  const edges = new Map(); // abs -> Map(target abs -> "import" | "mock" | "path")
  const importers = new Map(); // abs -> Set(abs), import edges only
  for (const f of files) {
    const out = new Map();
    if (!f.endsWith(".sh")) {
      for (const im of ts.preProcessFile(text.get(f), true, true).importedFiles) {
        const r = resolveSpec(f, im.fileName);
        if (r) out.set(r, "import");
      }
      for (const m of lits.get(f).mocks) {
        const r = resolveSpec(f, m);
        if (r && !out.has(r)) out.set(r, "mock");
      }
      // a specifier held in a variable and loaded by `await import(mod)` / `require(mod)` (the M2
      // route walkers' MOUNTS tables): a literal that IS a resolvable specifier is a load
      for (const x of lits.get(f).strings) {
        if (!/^(@\/|\.\.?\/)[\w./-]+$/.test(x)) continue;
        const r = resolveSpec(f, x);
        if (r && !out.has(r)) out.set(r, "dyn");
      }
    }
    if (isTest(f) || rel(f).startsWith("scripts/"))
      for (const r of spawnTargets(f, lits.get(f), [API, REPO])) if (!out.has(r)) out.set(r, "path");
    edges.set(f, out);
    for (const [r, k] of out) {
      if (k !== "import" && k !== "dyn") continue;
      if (!importers.has(r)) importers.set(r, new Set());
      importers.get(r).add(f);
    }
  }

  // 1. the surface
  const routerAbs = MODULE_ROUTER_FILES.map((r) => path.join(API, r));
  for (const r of routerAbs) if (!isFile(r)) problems.push(`module router ${rel(r)} does not exist`);
  const controllers = new Set();
  for (const r of routerAbs)
    for (const [t, k] of edges.get(r) ?? []) if (k === "import" && isController(rel(t)) && !NOT_MODULE_CONTROLLERS[rel(t)]) controllers.add(t);
  for (const k of Object.keys(NOT_MODULE_CONTROLLERS))
    if (!routerAbs.some((r) => edges.get(r)?.get(path.join(API, k)) === "import")) problems.push(`stale NOT_MODULE_CONTROLLERS entry: ${k} is imported by no module router`);
  const surface = new Set([...routerAbs, ...controllers]);
  const handlerPrivate = new Set();
  const areaOnly = new Set();
  const onlySurfaceImports = (t) => {
    const imps = [...(importers.get(t) ?? [])].filter((i) => !isTest(i));
    return imps.length > 0 && imps.every((i) => surface.has(i) && !routerAbs.includes(i));
  };
  for (let grew = true; grew; ) {
    grew = false;
    for (const s of [...controllers, ...handlerPrivate]) {
      for (const [t, k] of edges.get(s) ?? []) {
        if (k !== "import" || surface.has(t) || !rel(t).startsWith("src/") || !onlySurfaceImports(t)) continue;
        if (rel(t).startsWith("src/areas/")) { areaOnly.add(t); continue; }
        surface.add(t); handlerPrivate.add(t); grew = true;
      }
    }
  }
  const mounts = new Set(files.filter((f) => !isTest(f) && !surface.has(f) && routerAbs.some((r) => edges.get(f)?.get(r) === "import")));

  // 2. reach per file
  const chainTo = (start, avoidMounts) => { // BFS; returns the first chain to a surface file
    const seen = new Map([[start, null]]);
    const q = [start];
    while (q.length) {
      const cur = q.shift();
      for (const [t] of edges.get(cur) ?? []) {
        if (seen.has(t) || (avoidMounts && mounts.has(t))) continue;
        seen.set(t, cur);
        if (surface.has(t)) {
          const chain = [];
          for (let p = t; seen.get(p); p = seen.get(p)) chain.unshift(`-${edges.get(seen.get(p)).get(p)}-> ${rel(p)}`);
          return chain;
        }
        q.push(t);
      }
    }
    return null;
  };
  const scriptsClosure = (abs) => { // the entry + the scripts/ files it imports or names by path (not src/)
    const seen = new Set([abs]);
    const q = [abs];
    while (q.length) {
      const c = q.shift();
      for (const [t, k] of edges.get(c) ?? []) {
        if (k === "mock" || seen.has(t) || !rel(t).startsWith("scripts/")) continue;
        seen.add(t);
        q.push(t);
      }
    }
    return [...seen];
  };

  /**
   * A file that ENUMERATES routes - loads a route walker (src/test-support/express-routes.ts,
   * scripts/ab-comparator/route-table.ts) or the m2 route inventory - and so may call every route of
   * what it walks, though it names none of them. Static literals cannot see those calls; this flag
   * says so, and the gate then treats the file as calling module routes.
   */
  const WALKERS = ["src/test-support/express-routes.ts", "scripts/ab-comparator/route-table.ts"].map((x) => path.join(API, x));
  const walksRoutes = (abs) => {
    const seen = new Set([abs]);
    const q = [abs];
    while (q.length) {
      const c = q.shift();
      if (WALKERS.includes(c)) return true;
      if ((lits.get(c)?.strings ?? []).some((x) => x.includes("route-inventory.json"))) return true;
      for (const [t, k] of edges.get(c) ?? []) {
        if (k === "mock" || seen.has(t) || surface.has(t) || mounts.has(t) || !(rel(t).startsWith("scripts/") || rel(t).startsWith("src/test-support/"))) continue;
        seen.add(t);
        q.push(t);
      }
    }
    return false;
  };

  // safeguard 3: the backfills' closures
  const backfills = {};
  for (const [group, list] of Object.entries(BACKFILL_FILES)) {
    for (const f of list) {
      const abs = path.join(API, f);
      if (!isFile(abs)) { problems.push(`backfill ${group} file ${f} does not exist`); continue; }
      const chain = chainTo(abs, false);
      backfills[f] = chain ? { reachesSurface: true, chain } : { reachesSurface: false };
      if (chain) problems.push(`backfill ${group} file ${f} reaches the handler surface: ${chain.join(" ")}`);
    }
  }
  // who imports a backfill (the handlers import its BackfillClient TYPE - the arrow points the safe way)
  const backfillImporters = {};
  for (const f of BACKFILL_FILES.backfills)
    backfillImporters[f] = [...(importers.get(path.join(API, f)) ?? [])].map(rel).sort();

  const entries = [];
  const consider = (abs, kind) => {
    if (surface.has(abs)) return;
    const direct = chainTo(abs, true);
    const viaMount = direct ? null : chainTo(abs, false);
    const hitSet = new Set();
    for (const h of scriptsClosure(abs)) for (const p of hitPathsOf(lits.get(h) ?? literalsOf(h, fs.readFileSync(h, "utf8")), routes)) hitSet.add(p);
    const hitPaths = [...hitSet].sort();
    if (!direct && !viaMount && !hitPaths.length) return;
    entries.push({ file: rel(abs), kind, reach: direct ? "direct" : viaMount ? "mount" : "http", chain: direct ?? viaMount ?? [], hitPaths, walksRoutes: walksRoutes(abs) });
  };
  const SELF_DIR = rel(HERE) + "/"; // this gate names the surface by path; it is the measurement, not a suite
  for (const f of files) if (isTest(f) && !rel(f).startsWith(SELF_DIR)) consider(f, "vitest");
  for (const f of files) {
    if (isTest(f) || !rel(f).startsWith("scripts/") || rel(f).startsWith(SELF_DIR)) continue;
    if ([...(importers.get(f) ?? [])].some((i) => !isTest(i))) continue; // imported by another file: not a root
    consider(f, "harness");
  }
  // outside apps/api: process-level harnesses that call the API over HTTP or spawn a reaching apps/api file
  const reachingApi = new Set(entries.map((e) => e.file));
  const outside = walk(path.join(REPO, "apps/web/harness"), [], CODE_EXT).concat(walk(path.join(REPO, "scripts"), [], CODE_EXT));
  for (const f of outside) {
    const l = literalsOf(f, fs.readFileSync(f, "utf8"));
    const hitPaths = hitPathsOf(l, routes);
    const spawns = spawnTargets(f, l, [REPO, API]).map(rel).filter((s) => reachingApi.has(s));
    if (!hitPaths.length && !spawns.length) continue;
    entries.push({ file: "../../" + relRepo(f), kind: "outside-api", reach: hitPaths.length ? "http" : "path", chain: spawns.map((x) => `-path-> ${x}`), hitPaths, walksRoutes: false });
  }
  entries.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const count = (pred) => entries.filter(pred).length;
  return {
    problems,
    reach: {
      $comment:
        "P2-04 (issue #102). GENERATED by scripts/p2/mongo-bound-suites/reach.mjs --write; do not edit by hand. Every test file and harness that reaches the buildings/core Express surface, and how. decisions.json holds a decision for each; the gate fails on a reaching file without one.",
      routes: { writes: routes.writes, reads: routes.reads, distinctPaths: routes.byPath.size },
      surface: {
        routers: MODULE_ROUTER_FILES,
        controllers: [...controllers].map(rel).sort(),
        handlerPrivate: [...handlerPrivate].map(rel).sort(),
        areaFilesOnlyTheSurfaceImports: [...areaOnly].map(rel).sort(),
        mounts: [...mounts].map(rel).sort(),
        notModuleControllers: NOT_MODULE_CONTROLLERS,
      },
      totals: {
        entries: entries.length,
        vitest: count((e) => e.kind === "vitest"),
        harness: count((e) => e.kind === "harness"),
        outsideApi: count((e) => e.kind === "outside-api"),
        direct: count((e) => e.reach === "direct"),
        mount: count((e) => e.reach === "mount"),
        http: count((e) => e.reach === "http"),
        path: count((e) => e.reach === "path"),
        mountNamingModuleRoutes: count((e) => e.reach === "mount" && e.hitPaths.length > 0),
        mountNamingNoModuleRoute: count((e) => e.reach === "mount" && e.hitPaths.length === 0),
        walksRoutes: count((e) => e.walksRoutes),
        mountNamingNoneAndWalkingNone: count((e) => e.reach === "mount" && e.hitPaths.length === 0 && !e.walksRoutes),
      },
      backfills: { closures: backfills, importers: backfillImporters },
      entries,
    },
  };
}

export function judge(computed) {
  const problems = [...computed.problems];
  const decisions = isFile(DECISIONS_JSON) ? JSON.parse(fs.readFileSync(DECISIONS_JSON, "utf8")).files ?? {} : {};
  const byFile = new Map(computed.reach.entries.map((e) => [e.file, e]));
  const undecided = [...byFile.keys()].filter((f) => !decisions[f]);
  const staleDecisions = Object.keys(decisions).filter((f) => !byFile.has(f));
  const badDecisions = [];
  for (const [f, d] of Object.entries(decisions)) {
    if (!DECISION_VALUES.includes(d.decision)) badDecisions.push(`${f}: decision "${d.decision}" is not one of ${DECISION_VALUES.join(", ")}`);
    if (!d.reason || String(d.reason).trim().length < 20) badDecisions.push(`${f}: no written reason`);
    const e = byFile.get(f);
    if (!e) continue;
    if (d.decision === "retire" && (e.reach === "direct" || !e.hitPaths.length))
      badDecisions.push(`${f}: retired, but it imports the surface directly or names no module route - the comparator cannot express its assertions; it moves`);
    if (d.decision === "stays" && e.reach === "direct")
      badDecisions.push(`${f}: "stays", but it imports the surface directly - deleting the handler breaks it`);
    if (d.decision === "stays" && (e.hitPaths.length || e.walksRoutes) && !(d.whyNotACall && String(d.whyNotACall).trim().length >= 20))
      badDecisions.push(`${f}: "stays", but it names module routes (${e.hitPaths.length}) or walks a router (${e.walksRoutes}) and gives no whyNotACall`);
    if (d.decision === "keep-pinned" && !d.pinnedHow) badDecisions.push(`${f}: keep-pinned without pinnedHow`);
    if (d.decision === "retire" && !d.coveredBy) badDecisions.push(`${f}: retire without coveredBy (the comparator scenario that expresses it)`);
  }
  return { problems, undecided, staleDecisions, badDecisions };
}

const stable = (o) => JSON.stringify(o, null, 2) + "\n";

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const write = process.argv.includes("--write");
  let computed;
  try {
    computed = measure();
  } catch (e) {
    process.stdout.write(JSON.stringify({ gate: "p2-04-mongo-bound-suites", verdict: "ERROR", error: String((e && e.stack) || e) }) + "\n");
    process.exit(2);
  }
  const j = judge(computed);
  const want = stable(computed.reach);
  const have = isFile(REACH_JSON) ? fs.readFileSync(REACH_JSON, "utf8").replace(/\r\n/g, "\n") : null;
  if (write && (j.undecided.length || j.problems.length)) {
    process.stdout.write(JSON.stringify({ gate: "p2-04-mongo-bound-suites", verdict: "REFUSED", reason: "decide every reaching file before pinning", ...j }, null, 2) + "\n");
    process.exit(1);
  }
  if (write && have !== want) fs.writeFileSync(REACH_JSON, want);
  const stale = !write && have !== want;
  const now = computed.reach.entries.map((e) => e.file);
  const pinned = have ? JSON.parse(have).entries.map((e) => e.file) : [];
  const ok = !stale && !j.undecided.length && !j.staleDecisions.length && !j.badDecisions.length && !j.problems.length;
  const out = {
    gate: "p2-04-mongo-bound-suites",
    verdict: ok ? "PASS" : "FAIL",
    totals: computed.reach.totals,
    stale,
    addedSincePinned: now.filter((f) => !pinned.includes(f)),
    removedSincePinned: pinned.filter((f) => !now.includes(f)),
    ...j,
  };
  process.stdout.write(JSON.stringify(out, null, 2) + "\n");
  process.exit(ok ? 0 : 1);
}
