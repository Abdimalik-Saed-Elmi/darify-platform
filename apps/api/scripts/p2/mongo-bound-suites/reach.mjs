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
 *     fails the gate. Handler-private: computed to a fixed point - a file outside the areas' own folders (src/business/, src/platform/) whose
 *     every non-test importer is a module controller or already handler-private (validation, utils
 *     that only the handlers use) goes with the handlers. Files under src/business/ and src/platform/ are the areas' own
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
import { execFileSync } from "node:child_process";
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
  // #108: src/routes/admin/unit/UnitCompany.Routes.ts is deleted; the unit routes are NestJS's.
  "src/routes/admin/unit/OwnershipUnderUnit.Routes.ts",
  // #207: src/routes/admin/unit/OwnershipById.Routes.ts is deleted; PUT and DELETE /ownerships/:ownershipId are NestJS's.
  "src/routes/admin/unit/UnitHandover.Routes.ts",
  // #105: src/routes/admin/unit-type/UnitTypeCompany.Routes.ts is deleted; the unit-type routes are NestJS's.
  // #104: src/routes/admin/facility/FacilityCompany.Routes.ts is deleted; the facility routes are NestJS's.
  "src/routes/admin/person/Person.Routes.ts",
];

/** WHICH EXPORTS of the router files are the module's routers (core-writes/module.ts MODULE_ROUTERS). #121 moved pm's buildingMaintenanceRoutes out of Building.Routes.ts into BuildingMaintenance.Routes.ts; a lane is judged by the FILES it loads too (laneTable), so an export that is not the module's, taken from a module router file, still makes the lane load that file. */
export const MODULE_ROUTER_EXPORTS = {
  "src/routes/admin/building/Building.Routes.ts": ["buildingCoreRoutes", "managerBuildingCoreRoutes", "branchCoreRoutes"],
  "src/routes/admin/building/BuildingBusinesses.Routes.ts": ["default"],
  "src/routes/admin/unit/OwnershipUnderUnit.Routes.ts": ["default"],
  // #207: UnitHandover.Routes.ts#unitHandoverRoutes is deleted; POST /units/:unitId/handover is NestJS's.
  "src/routes/admin/unit/UnitHandover.Routes.ts": ["unitHistoryRoutes"],
  "src/routes/admin/person/Person.Routes.ts": ["default"],
};

/** Controllers imported by a module router file that belong to ANOTHER area (plan 1.1), with why. */
export const NOT_MODULE_CONTROLLERS = {
  // #121: pm's BuildingMaintenanceController is no longer here - its router moved out of Building.Routes.ts
  // into BuildingMaintenance.Routes.ts, so no module router file imports it.
  "src/platform/owner-login/owner-login.controller.ts":
    "platform's owner login, carved out of Person.Routes.ts (core-writes inventory carvedOut)",
};

/** A file is a controller when it lives under src/controller/ or is named *.controller.ts. */
const isController = (r) => r.startsWith("src/controller/") || /\.controller\.ts$/.test(r);

/** The module's 35 GET routes (plan section 2; each must be in m2/route-inventory.json). ONE list, in
 *  module-reads.json, because the comparator's split lanes (#121, ab-comparator/lane-split.ts) read it too. */
export const MODULE_READS = JSON.parse(fs.readFileSync(path.join(HERE, "module-reads.json"), "utf8")).reads.map((p) => `GET ${p}`);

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
  backfills: ["src/business/core/property/property-backfill.ts", "src/business/core/address/address-backfill.ts"],
  tests: ["src/business/core/property/property-backfill.test.ts", "src/business/core/address/address-backfill.test.ts"],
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
  if (abs.endsWith(".sh")) return { strings: text.split(/\r?\n/).filter((l) => !/^\s*#/.test(l)), joins: [], mocks: [], shell: true };
  const kind = abs.endsWith(".tsx") ? ts.ScriptKind.TSX : abs.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, kind);
  const strings = [];
  const mocks = [];
  const joins = [];
  const lit = (n) => (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) ? n.text
    : ts.isTemplateExpression(n) ? n.head.text + n.templateSpans.map((sp) => "${X}" + sp.literal.text).join("") : null);
  const isPlus = (n) => ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken;
  const fold = (n) => { // "a" + x + "/b" -> "a${X}/b"; a non-string operand stands for a substitution
    if (isPlus(n)) return fold(n.left) + fold(n.right);
    if (ts.isParenthesizedExpression(n)) return fold(n.expression);
    const s = lit(n);
    return s ?? "${X}";
  };
  const visit = (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) strings.push(lit(n));
    // a string built by concatenation is ALSO a string (only the top of a + chain, and only if it holds a literal)
    if (isPlus(n) && !(n.parent && isPlus(n.parent))) {
      const f = fold(n);
      if (f.replace(/\$\{X\}/g, "").length) strings.push(f);
    }
    // path.join / path.resolve / join / resolve (...literals) and [...literals].join("/"): a path built from fragments
    if (ts.isCallExpression(n)) {
      const callee = n.expression.getText(sf);
      if (/(^|\.)(join|resolve)$/.test(callee) && !/\]\s*\.join$/.test(callee) && n.arguments.length > 1)
        joins.push(n.arguments.map((a) => lit(a) ?? "${X}").join("/"));
      if (/\.join$/.test(callee) && ts.isPropertyAccessExpression(n.expression) && ts.isArrayLiteralExpression(n.expression.expression) &&
          n.arguments[0] && lit(n.arguments[0]) === "/")
        joins.push(n.expression.expression.elements.map((a) => lit(a) ?? "${X}").join("/"));
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ts.isIdentifier(n.expression.expression) &&
        n.expression.expression.text === "vi" && ["mock", "doMock"].includes(n.expression.name.text) &&
        n.arguments[0] && ts.isStringLiteralLike(n.arguments[0]))
      mocks.push(n.arguments[0].text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { strings: [...strings, ...joins], joins, mocks, shell: false };
}

const PATHLIKE = /^(?:\.{0,2}\/)?[\w./-]*?(?:src|scripts)\/[\w./-]+\.(?:ts|mjs|js|cjs|sh)$/;
const SH_TOKEN = /[^\s"'=;|&()<>]+/g;

const SH_VAR_PATH = /^\$\{?\w+\}?\/([\w./-]+\.(?:ts|mjs|js|cjs|sh))$/;
const CODE_TAIL = /\.(?:ts|mjs|js|cjs|sh)$/;

/** All files under apps/api/src and apps/api/scripts, by forward-slash path, for suffix matching. */
let FILE_INDEX = null;

/**
 * Path edges: a literal (or a shell token) that is exactly a path to an existing file; a shell token
 * `$HERE/x.sh` / `${API}/scripts/x.ts` (the repo's sibling idiom: the variable is the script's own
 * directory or a root, so the rest is tried against the file's directory and the roots); and a
 * path BUILT from fragments - path.join("..", "controller", "admin", "building", "BuildingController.ts")
 * or ["src", ..., "x.ts"].join("/") - matched by suffix against the files that exist.
 */
function spawnTargets(fromAbs, lits, roots) {
  const cands = [];
  const suffixes = [];
  if (lits.shell) {
    for (const l of lits.strings) for (const m of l.matchAll(SH_TOKEN)) {
      if (PATHLIKE.test(m[0])) cands.push(m[0]);
      const v = SH_VAR_PATH.exec(m[0]);
      if (v) { cands.push(v[1]); cands.push("scripts/" + v[1]); }
    }
  } else {
    for (const s of lits.strings) if (PATHLIKE.test(s.trim())) cands.push(s.trim());
    for (const j of lits.joins) {
      const parts = j.split("/").filter((p) => p && p !== "." && p !== ".." && p !== "${X}");
      if (parts.length >= 2 && CODE_TAIL.test(parts[parts.length - 1]) && !parts.some((p) => p.includes("${X}"))) suffixes.push(parts.join("/"));
    }
  }
  const out = new Set();
  for (const s of cands) {
    for (const r of [path.dirname(fromAbs), ...roots]) {
      const t = path.resolve(r, s);
      if (t !== fromAbs && isFile(t)) { out.add(t); break; }
    }
  }
  for (const s of suffixes) for (const f of FILE_INDEX ?? []) if (f.rel === s || f.rel.endsWith("/" + s)) if (f.abs !== fromAbs) out.add(f.abs);
  return [...out];
}

/**
 * A specifier with a substitution - `import(\`@/controller/admin/building/${ctl}\`)` - loads one of
 * the files its fixed part names: every code file in that directory whose name fits the pattern.
 */
function templateTargets(fromAbs, lits) {
  const out = new Set();
  for (const s of lits.strings) {
    if (!s.includes("${X}") || !/^(@\/|\.\.?\/)/.test(s)) continue;
    const head = s.slice(0, s.indexOf("${X}"));
    const dirSpec = head.slice(0, head.lastIndexOf("/") + 1);
    if (!dirSpec) continue;
    const dir = dirSpec.startsWith("@/") ? path.join(API, "src", dirSpec.slice(2)) : path.resolve(path.dirname(fromAbs), dirSpec);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue;
    const nameRe = new RegExp("^" + s.slice(dirSpec.length).split("${X}").map((x) => x.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&")).join(".*") + "(\\.(ts|js|mjs|cjs))?$");
    for (const e of fs.readdirSync(dir)) if (nameRe.test(e) && CODE_EXT.some((x) => e.endsWith(x)) && !/\.test\.ts$/.test(e)) out.add(path.join(dir, e));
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

const SEGMENT_SET = new Set(SEGMENTS.split("|"));
const TS_HTTP = /\bfetch\s*\(|supertest|\brequest\s*\(|\baxios\b|http\.request|\.get\s*\(\s*`|createServer/;
const SH_HTTP = /\bcurl\b|\bwget\b/;

/**
 * A module route segment named as a FRAGMENT in a file that makes HTTP calls: "facilities" or
 * "/unit-types" joined onto a base at run time (`[base, "admin", "facilities"].join("/")`,
 * `curl "$BASE/admin/$SEG"` with SEG=facilities). Static literals cannot rebuild the URL, so the file
 * is listed with the segments it names and must be decided like a file that names a route.
 */
function segmentsOf(lits, text) {
  const http = lits.shell ? SH_HTTP.test(lits.strings.join("\n")) : TS_HTTP.test(text) || lits.strings.some((s) => /^https?:\/\/|127\.0\.0\.1|localhost/.test(s));
  if (!http) return [];
  const out = new Set();
  if (lits.shell) {
    for (const l of lits.strings) for (const m of l.matchAll(/[^\s"'=;|&()<>/$]+/g)) if (SEGMENT_SET.has(m[0])) out.add(m[0]);
  } else {
    for (const s of lits.strings) {
      const m = /^\/?([\w-]+)\/?$/.exec(s.trim());
      if (m && SEGMENT_SET.has(m[1])) out.add(m[1]);
      for (const part of s.split("/")) if (s.includes("${X}") && SEGMENT_SET.has(part)) out.add(part);
    }
  }
  return [...out].sort();
}

/**
 * The harness lanes (scripts/postgres-boot/lane-mounts.ts): which lanes mount a module router, and
 * which of those ALSO mount other groups' routers (a MIXED lane cannot be served from main once the
 * module's routers are deleted, nor from the pinned ref for the other groups' sake).
 *
 * #121: a lane is its own file, scripts/postgres-boot/lanes/<lane>.ts, named by lane-mounts.ts's
 * LANE_FILES map (`"<lane>": () => require("./lanes/<file>")`). A lane's file is read on its own:
 *   - MODULE: an import that IS one of the module's router exports (MODULE_ROUTER_EXPORTS), directly or
 *     through ONE re-export (Branch.Routes.ts is `export { branchCoreRoutes as default } from
 *     "../building/Building.Routes"` - the module's legacy /branches routers; the first version of this
 *     table read it as another group's and called m2-hrm-branches' /branches mount "other");
 *   - OTHER: an import from @/routes/ or a controller (src/controller/, *.controller.ts) that is not;
 *   - and only what the file MOUNTS counts: an identifier inside the arguments of a `.use(` / `.get(`
 *     / ... call (registerBooksModulePorts() is a composition-root call, not a mount).
 *   - BY FILE TOO (#121 review): any import that resolves to a module router file - or to a file that
 *     re-exports from one - LOADS that file (and every module router and controller it builds), whatever
 *     export it names. Such a lane is a module lane (`loadsModuleRouterFiles`): if it also mounts anything
 *     else it is MIXED. The first version classed by export name only, so a -rest lane taking pm's
 *     buildingMaintenanceRoutes from Building.Routes.ts read as "none" while loading the module.
 * A MIXED lane is a gate failure (judge -> problems), and --write refuses to pin one.
 * A lane with no file, a file that does not exist, or a map that does not cover LANES is a problem.
 */
const MOUNT_CALLS = new Set(["use", "get", "post", "put", "patch", "delete", "all"]);
function laneTable(problems = []) {
  const f = path.join(API, "scripts/postgres-boot/lane-mounts.ts");
  const parse = (abs) => ts.createSourceFile(abs, fs.readFileSync(abs, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const sf = parse(f);
  const routerAbs = new Set(MODULE_ROUTER_FILES.map((r) => path.join(API, r)));
  let lanes = [];
  const laneFile = {};
  const visit = (n) => {
    if (ts.isVariableDeclaration(n) && n.name.getText(sf) === "LANES" && n.initializer) {
      lanes = [...n.initializer.getText(sf).matchAll(/"([\w-]+)"/g)].map((m) => m[1]);
    }
    if (ts.isVariableDeclaration(n) && n.name.getText(sf) === "LANE_FILES" && n.initializer && ts.isObjectLiteralExpression(n.initializer)) {
      for (const pr of n.initializer.properties) {
        if (!ts.isPropertyAssignment(pr)) continue;
        const name = ts.isIdentifier(pr.name) || ts.isStringLiteral(pr.name) ? pr.name.text : pr.name.getText(sf);
        const req = /require\(\s*"([^"]+)"\s*\)/.exec(pr.initializer.getText(sf));
        laneFile[name] = req ? resolveSpec(f, req[1]) : null;
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (!lanes.length) problems.push("lane-mounts.ts: no LANES");
  // The module export a file's export `name` IS, through at most one re-export; null when none.
  const moduleExportOf = (abs, name) => {
    if (!abs) return null;
    if (routerAbs.has(abs)) return (MODULE_ROUTER_EXPORTS[rel(abs)] ?? []).includes(name) ? `${rel(abs)}#${name}` : null;
    for (const st of parse(abs).statements) {
      if (!ts.isExportDeclaration(st) || !st.moduleSpecifier || !st.exportClause || !ts.isNamedExports(st.exportClause)) continue;
      const target = resolveSpec(abs, st.moduleSpecifier.text);
      if (!target || !routerAbs.has(target)) continue;
      for (const el of st.exportClause.elements)
        if (el.name.text === name && (MODULE_ROUTER_EXPORTS[rel(target)] ?? []).includes((el.propertyName ?? el.name).text)) return `${rel(target)}#${(el.propertyName ?? el.name).text}`;
    }
    return null;
  };
  // The module router file `abs` IS or re-exports from (one hop); null when neither.
  const moduleFileOf = (abs) => {
    if (!abs) return null;
    if (routerAbs.has(abs)) return rel(abs);
    for (const st of parse(abs).statements) {
      if ((!ts.isExportDeclaration(st) && !ts.isImportDeclaration(st)) || !st.moduleSpecifier || !ts.isStringLiteral(st.moduleSpecifier)) continue;
      const target = resolveSpec(abs, st.moduleSpecifier.text);
      if (target && routerAbs.has(target)) return rel(target);
    }
    return null;
  };
  const out = {};
  for (const l of lanes) {
    const file = laneFile[l];
    if (!file) { problems.push(`lane-mounts.ts: lane ${l} has no file in LANE_FILES that exists`); out[l] = { mountsModule: false, moduleRouters: [], kind: "unread" }; continue; }
    const lsf = parse(file);
    const ids = new Map(); // local -> "module" | "other"
    const loads = new Set(); // module router files this lane's file loads, whatever it takes from them
    for (const st of lsf.statements) {
      if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !st.importClause || st.importClause.isTypeOnly) continue;
      const spec = st.moduleSpecifier.text;
      const r = resolveSpec(file, spec);
      const otherish = spec.startsWith("@/routes/") || (r && isController(rel(r)));
      const mf = moduleFileOf(r);
      if (mf) loads.add(mf);
      const ic = st.importClause;
      const add = (local, exported) => {
        if (moduleExportOf(r, exported)) ids.set(local, "module");
        else if (otherish) ids.set(local, "other");
      };
      if (ic.name) add(ic.name.text, "default");
      if (ic.namedBindings && ts.isNamedImports(ic.namedBindings)) for (const el of ic.namedBindings.elements) if (!el.isTypeOnly) add(el.name.text, (el.propertyName ?? el.name).text);
      if (ic.namedBindings && ts.isNamespaceImport(ic.namedBindings) && otherish) ids.set(ic.namedBindings.name.text, "other");
    }
    const mod = new Set();
    const other = new Set();
    const inArgs = (n) => { if (ts.isIdentifier(n) && ids.has(n.text)) (ids.get(n.text) === "module" ? mod : other).add(n.text); ts.forEachChild(n, inArgs); };
    const calls = (n) => {
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && MOUNT_CALLS.has(n.expression.name.text)) for (const a of n.arguments) inArgs(a);
      ts.forEachChild(n, calls);
    };
    calls(lsf);
    const isModule = mod.size > 0 || loads.size > 0;
    out[l] = {
      file: rel(file),
      mountsModule: mod.size > 0,
      moduleRouters: [...mod].sort(),
      loadsModuleRouterFiles: [...loads].sort(),
      otherMounts: other.size,
      otherRouters: [...other].sort(),
      kind: isModule ? (other.size ? "mixed" : "module-only") : "none",
    };
  }
  for (const k of Object.keys(laneFile)) if (!lanes.includes(k)) problems.push(`lane-mounts.ts: LANE_FILES names ${k}, which is not in LANES`);
  return out;
}

/** The lanes a harness file names as its own (AB_LANE=x, HARNESS_LANE=x, a lane name as a literal). */
function lanesOf(lits, laneNames) {
  const out = new Set();
  if (lits.shell) { for (const l of lits.strings) for (const m of l.matchAll(/[^\s"'=;|&()<>{}:$-][^\s"'=;|&()<>{}:$]*/g)) if (laneNames.has(m[0])) out.add(m[0]); }
  else for (const s of lits.strings) if (laneNames.has(s.trim())) out.add(s.trim());
  return [...out].sort();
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
  FILE_INDEX = files.map((abs) => ({ abs, rel: rel(abs) }));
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
      for (const r of templateTargets(f, lits.get(f))) if (!out.has(r)) out.set(r, "dyn");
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
        if (rel(t).startsWith("src/business/") || rel(t).startsWith("src/platform/")) { areaOnly.add(t); continue; }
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

  const lanes = laneTable(problems);
  const laneNames = new Set(Object.keys(lanes));
  const HARNESS_ENTRY = ["scripts/ab-comparator/run.ts", "scripts/postgres-boot/serve-aggregate.ts"].map((x) => path.join(API, x));

  const entries = [];
  const consider = (abs, kind) => {
    if (surface.has(abs)) return;
    const direct = chainTo(abs, true);
    const viaMount = direct ? null : chainTo(abs, false);
    const hitSet = new Set();
    const segSet = new Set();
    const closure = scriptsClosure(abs);
    for (const h of closure) {
      const l = lits.get(h) ?? literalsOf(h, fs.readFileSync(h, "utf8"));
      for (const p of hitPathsOf(l, routes)) hitSet.add(p);
      for (const g of segmentsOf(l, text.get(h) ?? fs.readFileSync(h, "utf8"))) segSet.add(g);
    }
    const hitPaths = [...hitSet].sort();
    const moduleSegments = [...segSet].sort();
    if (!direct && !viaMount && !hitPaths.length && !moduleSegments.length) return;
    // its OWN lanes: the lanes its own literals name; none named while it runs the comparator or the
    // harness means the default lane, m1c (run.ts / serve-aggregate.ts: `|| "m1c"`)
    let ownLanes = lanesOf(lits.get(abs), laneNames);
    let ownLanesFrom = ownLanes.length ? "named" : "none";
    if (!ownLanes.length && closure.some((c) => HARNESS_ENTRY.includes(c)) && !HARNESS_ENTRY.includes(abs) && kind === "harness") { ownLanes = ["m1c"]; ownLanesFrom = "default"; }
    entries.push({
      file: rel(abs), kind, reach: direct ? "direct" : viaMount ? "mount" : "http", chain: direct ?? viaMount ?? [], hitPaths, moduleSegments,
      walksRoutes: walksRoutes(abs), ownLanes, ownLanesFrom, ownModuleLanes: ownLanes.filter((l) => lanes[l]?.mountsModule),
    });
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
  // the web: every test file anywhere under apps/web (not only harness/) and every harness file
  const WEB_TEST = /\.(test|spec)\.[cm]?[jt]sx?$/;
  const outside = walk(path.join(REPO, "apps/web"), [], [...CODE_EXT, ".jsx"]).filter((f) => WEB_TEST.test(f) || relRepo(f).startsWith("apps/web/harness/"))
    .concat(walk(path.join(REPO, "scripts"), [], CODE_EXT));
  for (const f of outside) {
    const t = fs.readFileSync(f, "utf8");
    const l = literalsOf(f, t);
    const hitPaths = hitPathsOf(l, routes);
    const moduleSegments = segmentsOf(l, t);
    const spawns = spawnTargets(f, l, [REPO, API]).map(rel).filter((s) => reachingApi.has(s));
    if (!hitPaths.length && !spawns.length && !moduleSegments.length) continue;
    entries.push({ file: "../../" + relRepo(f), kind: "outside-api", reach: hitPaths.length || moduleSegments.length ? "http" : "path", chain: spawns.map((x) => `-path-> ${x}`), hitPaths, moduleSegments, walksRoutes: false, ownLanes: [], ownLanesFrom: "none", ownModuleLanes: [] });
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
        mountNamingNoneAndWalkingNone: count((e) => e.reach === "mount" && e.hitPaths.length === 0 && !e.walksRoutes && !e.moduleSegments.length),
        namingOnlySegments: count((e) => !e.hitPaths.length && e.moduleSegments.length > 0),
        ownModuleLane: count((e) => e.ownModuleLanes.length > 0),
        mixedModuleLanes: Object.values(lanes).filter((v) => v.kind === "mixed").length,
      },
      lanes,
      backfills: { closures: backfills, importers: backfillImporters },
      entries,
    },
  };
}

/**
 * The decisions as committed at the bases a change is judged against: origin/main (what the PR
 * would change) and HEAD (what this commit says). A decided file can only leave by keeping its
 * entry - with `movedTo` naming where its assertions went, or `noLongerReaches` - so deleting a test
 * AND its entry is caught against the base, not trusted from the working tree.
 */
function decisionsAtBases() {
  const relDec = path.relative(REPO, DECISIONS_JSON).split(path.sep).join("/");
  const out = {};
  for (const base of ["origin/main", "HEAD"]) {
    try {
      const t = execFileSync("git", ["show", `${base}:${relDec}`], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      out[base] = JSON.parse(t).files ?? {};
    } catch { /* the base does not hold the file (yet): nothing was decided there */ }
  }
  return out;
}

const longText = (x, n = 20) => typeof x === "string" && x.trim().length >= n;
const existsRel = (p) => isFile(path.resolve(API, p));
const RECORDINGS_DIR = "scripts/p2/recordings/";

function judgeOne(f, d, e, lanes, routeClass, bad) {
  const where = d.part ? `${f} [${d.part}]` : f;
  if (!DECISION_VALUES.includes(d.decision) && !(d.part && d.decision === "deferred")) bad.push(`${where}: decision "${d.decision}" is not one of ${DECISION_VALUES.join(", ")}`);
  if (!longText(d.reason)) bad.push(`${where}: no written reason`);
  if (d.decision === "retire" && !longText(d.coveredBy, 10)) bad.push(`${where}: retire without coveredBy (the comparator scenario that expresses it)`);
  if (d.decision === "keep-pinned") {
    const p = d.pinned;
    if (!p || typeof p !== "object") bad.push(`${where}: keep-pinned without a structured "pinned" {lane, recording, generator}`);
    else {
      if (p.lane !== null && !(typeof p.lane === "string" && lanes[p.lane])) bad.push(`${where}: pinned.lane "${p.lane}" is not a harness lane (lane-mounts.ts LANES) and not null`);
      else if (p.lane && !lanes[p.lane].mountsModule) bad.push(`${where}: pinned.lane "${p.lane}" mounts no module router - there is nothing of the module to pin`);
      if (e && p.lane && e.ownLanesFrom === "named" && e.ownModuleLanes.length && !e.ownModuleLanes.includes(p.lane)) bad.push(`${where}: pinned.lane "${p.lane}" is not one of its own module lanes (${e.ownModuleLanes.join(", ")})`);
      if (e && !p.lane && e.ownModuleLanes.length) bad.push(`${where}: pinned.lane is null, but its own lanes ${e.ownModuleLanes.join(", ")} mount the module`);
      if (!(typeof p.recording === "string" && p.recording.startsWith(RECORDINGS_DIR) && p.recording.length > RECORDINGS_DIR.length)) bad.push(`${where}: pinned.recording must name a path under ${RECORDINGS_DIR}`);
      const gen = typeof p.generator === "string" ? [...p.generator.matchAll(/(?:^|\s)((?:scripts|src)\/[\w./-]+)/g)].map((m) => m[1]) : [];
      if (!gen.length || !gen.every(existsRel)) bad.push(`${where}: pinned.generator must name the existing script that generates the recording (got ${JSON.stringify(p.generator)})`);
    }
  }
  if (d.decision === "deferred") {
    if (!/^Phase [3-5]$/.test(d.untilPhase ?? "")) bad.push(`${where}: deferred without untilPhase "Phase 3".."Phase 5"`);
    const rs = d.routes ?? [];
    if (!rs.length) bad.push(`${where}: deferred names no routes`);
    for (const r of rs) if (routeClass[r] !== "MONEY") bad.push(`${where}: deferred route ${r} is ${routeClass[r] ?? "not a module write"}, not MONEY - only a money write waits past Phase 2`);
  }
  if (!e) return;
  if (d.decision === "retire" && (e.reach === "direct" || (!e.hitPaths.length && !e.walksRoutes)))
    bad.push(`${where}: retired, but it imports the surface directly or names no module route - the comparator cannot express its assertions; it moves`);
  if (d.decision === "stays") {
    if (e.reach === "direct") bad.push(`${where}: "stays", but it imports the surface directly - deleting the handler breaks it`);
    if (e.ownModuleLanes.length) bad.push(`${where}: "stays", but its own lane(s) ${e.ownModuleLanes.join(", ")} mount module routers`);
    if ((e.hitPaths.length || e.walksRoutes || e.moduleSegments.length) && !longText(d.whyNotACall))
      bad.push(`${where}: "stays", but it names module routes (${e.hitPaths.length}) or segments (${e.moduleSegments.length}) or walks a router (${e.walksRoutes}) and gives no whyNotACall`);
  }
}

export function judge(computed) {
  const problems = [...computed.problems];
  // #121: a lane that loads the module AND mounts anything else cannot be served once the module's routers
  // are deleted. totals.mixedModuleLanes must be 0; each mixed lane is named with what it mixes.
  for (const [lane, v] of Object.entries(computed.reach.lanes ?? {}))
    if (v.kind === "mixed")
      problems.push(`mixed lane ${lane} (${v.file}): module ${[...v.moduleRouters, ...v.loadsModuleRouterFiles].join(", ")} beside other routers ${v.otherRouters.join(", ")} - split it (#121)`);
  const decisions = isFile(DECISIONS_JSON) ? JSON.parse(fs.readFileSync(DECISIONS_JSON, "utf8")).files ?? {} : {};
  const lanes = computed.reach.lanes;
  const inv = JSON.parse(fs.readFileSync(INVENTORY_JSON, "utf8"));
  const routeClass = Object.fromEntries(inv.routes.map((r) => [r.key, r.class]));
  const byFile = new Map(computed.reach.entries.map((e) => [e.file, e]));
  const undecided = [...byFile.keys()].filter((f) => !decisions[f]);
  const staleDecisions = [];
  const vanished = [];
  const dropped = [];
  const badDecisions = [];
  for (const [f, d] of Object.entries(decisions)) {
    const e = byFile.get(f);
    if (!e) {
      if (!existsRel(f)) { // the file is gone: its entry must say where its assertions went
        const to = Array.isArray(d.movedTo) ? d.movedTo : [];
        if (!to.length || !to.every(existsRel)) vanished.push(`${f}: deleted, and its entry names no existing movedTo (${JSON.stringify(d.movedTo ?? null)}) - a decided test never just disappears`);
        continue;
      }
      if (!longText(d.noLongerReaches)) staleDecisions.push(f);
      continue;
    }
    if (d.decision === "split") {
      if (!Array.isArray(d.parts) || d.parts.length < 2) badDecisions.push(`${f}: split with fewer than two parts`);
      for (const p of d.parts ?? []) judgeOne(f, p, e, lanes, routeClass, badDecisions);
      if (!longText(d.reason)) badDecisions.push(`${f}: no written reason`);
    } else judgeOne(f, d, e, lanes, routeClass, badDecisions);
  }
  for (const [base, files] of Object.entries(decisionsAtBases()))
    for (const f of Object.keys(files)) if (!decisions[f]) dropped.push(`${f}: decided at ${base}, and its entry is gone - keep it with movedTo or noLongerReaches`);
  return { problems, undecided, staleDecisions, vanished, dropped: [...new Set(dropped)], badDecisions };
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
  if (write && (j.undecided.length || j.problems.length || j.vanished.length || j.dropped.length || j.badDecisions.length)) {
    process.stdout.write(JSON.stringify({ gate: "p2-04-mongo-bound-suites", verdict: "REFUSED", reason: "decide every reaching file before pinning", ...j }, null, 2) + "\n");
    process.exit(1);
  }
  if (write && have !== want) fs.writeFileSync(REACH_JSON, want);
  const stale = !write && have !== want;
  const now = computed.reach.entries.map((e) => e.file);
  const pinned = have ? JSON.parse(have).entries.map((e) => e.file) : [];
  const ok = !stale && !j.undecided.length && !j.staleDecisions.length && !j.vanished.length && !j.dropped.length && !j.badDecisions.length && !j.problems.length;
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
