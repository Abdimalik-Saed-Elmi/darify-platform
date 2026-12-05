/*
 * TICKET 85, STEP 3: NARROW THE BY-NAME BAND'S ROUTE ATTRIBUTION TO THE GET ROUTES THAT ACTUALLY
 * READ EACH COLUMN.
 *
 * measure-by-name-band-routes.ts (ticket 64) attributed handler NAME -> exporting FILE -> routes, so
 * it over-attributes: every POST/PUT/DELETE whose handler shares a file with an ordering site is
 * listed. It has a second property this script measures rather than assumes: a site inside a
 * SERVICE file exports no route handler, so name -> file matching attributes NO route to it at all.
 * "An upper bound cannot hide an affected route" holds only if every site reaches a handler by that
 * matching; a service-file site does not.
 *
 * THE NARROWING, from the code and the application's own route table:
 *   1. the sites are the committed measurement's own (by-name-band-routes.json), each re-checked to
 *      still be an `orderBy` on `name` at the recorded line, so a drifted line is a refusal;
 *   2. each site's ENCLOSING top-level function is found; then its callers, transitively, by name,
 *      counting a reference only in its own file or in a file that imports that name (a static call
 *      graph: an over-approximation within the import graph, never a guess from a file name);
 *   3. a route reads the column iff a function in that closure IS (by object identity, not by name:
 *      `handle(...)`-wrapped exports are anonymous) a function in the route's handler chain;
 *   4. only GET routes are kept. A write route that runs the ordering read would still be listed by
 *      step 3 and is reported separately, so narrowing to GETs is visible, not silent;
 *   5. route files that reference a closure name INLINE (an anonymous handler calling it) would be
 *      invisible to step 3, so they are searched for and any hit is a refusal.
 *
 * Exit: 0 = narrowed, and no column gained a route the upper bound did not list; 1 = narrowed, and
 * at least one route was ADDED (a finding: the "upper bound" was not one); 2 = could not answer.
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/narrow-by-name-band-routes.ts \
 *     --upper=<by-name-band-routes.json> --covered=<covered-route-set.json> [--out=<file>]
 */
import fs from "fs";
import path from "path";
import { listRoutes } from "@/test-support/express-routes";

const API = path.resolve(__dirname, "..", "..");
const SRC = path.join(API, "src");
const arg = (n: string): string | null => {
  const a = process.argv.find((x) => x.startsWith(`--${n}=`));
  return a ? a.slice(n.length + 3) : null;
};
const OUT = arg("out");
const UPPER = arg("upper");
const COVERED = arg("covered");
const cannot = (why: string): never => {
  const r = { verdict: "CANNOT ANSWER", reason: why };
  console.log(JSON.stringify(r, null, 2));
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(r, null, 2) + "\n");
  process.exit(2);
};
if (!UPPER || !fs.existsSync(UPPER)) cannot("--upper=<by-name-band-routes.json> is required and must exist");
if (!COVERED || !fs.existsSync(COVERED)) cannot("--covered=<covered-route-set.json> is required and must exist");
const upper = JSON.parse(fs.readFileSync(UPPER!, "utf8")) as {
  perColumn: { column: string; sites: { site: string; paged: boolean | string }[]; routesServingThoseSites: string[]; coveredRoutesAmongThem: string[] }[];
};
const covered = JSON.parse(fs.readFileSync(COVERED!, "utf8")) as { takenAt?: string; counts?: unknown; coveredRoutes: string[] };
const coveredSet = new Set(covered.coveredRoutes);

/* ---- the source files ---------------------------------------------------------------------- */
const files: string[] = [];
(function walk(d: string) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!["__tests__", "test-support"].includes(e.name)) walk(p); }
    else if (/\.ts$/.test(e.name) && !/\.(test|spec)\.ts$/.test(e.name) && !/\.d\.ts$/.test(e.name)) files.push(p);
  }
})(SRC);
const rel = (p: string) => path.relative(API, p).split(path.sep).join("/");
const text = new Map(files.map((f) => [rel(f), fs.readFileSync(f, "utf8").split(/\r?\n/)]));

const DECL = /^(export\s+)?(default\s+)?(async\s+)?(function\*?\s+([A-Za-z_$][\w$]*)|(const|let|var)\s+([A-Za-z_$][\w$]*))/;
/** the top-level declaration enclosing a 1-based line */
function enclosing(file: string, line: number): { name: string; line: number; exported: boolean } | null {
  const lines = text.get(file)!;
  for (let i = line - 1; i >= 0; i--) {
    const m = DECL.exec(lines[i]);
    if (m) return { name: m[5] ?? m[7], line: i + 1, exported: !!m[1] };
  }
  return null;
}
const escape = (s: string) => s.replace(/[$]/g, "\\$");
/** does `file` import `name` from `fromFile`? */
function imports(file: string, name: string, fromFile: string): boolean {
  const src = text.get(file)!.join("\n");
  const base = fromFile.replace(/^src\//, "").replace(/\.ts$/, "").replace(/\/index$/, "");
  const re = new RegExp(`import\\s*(?:type\\s*)?\\{[^}]*\\b${escape(name)}\\b[^}]*\\}\\s*from\\s*["'](?:@/|[./]+)([^"']+)["']`, "g");
  for (const m of src.matchAll(re)) {
    const spec = m[1].replace(/\.ts$/, "").replace(/\/index$/, "");
    if (base.endsWith(spec) || spec.endsWith(path.posix.basename(base))) return true;
  }
  return false;
}

/* ---- the sites, re-checked ----------------------------------------------------------------- */
const drift: string[] = [];
type Node = { file: string; name: string };
const key = (n: Node) => `${n.file}#${n.name}`;
const perColumnClosure = upper.perColumn.map((c) => {
  const seeds: (Node & { site: string; limitedRead: boolean; sweepSaidPaged: boolean | string })[] = [];
  for (const s of c.sites) {
    const [file, ln] = [s.site.replace(/:\d+$/, ""), Number(s.site.replace(/^.*:/, ""))];
    const lines = text.get(file);
    if (!lines) { drift.push(`${s.site}: file not found`); continue; }
    const window = lines.slice(Math.max(0, ln - 3), ln + 2).join("\n");
    if (!/orderBy[\s\S]*\bname:\s*"asc"/.test(window)) drift.push(`${s.site}: no orderBy on name at that line any more`);
    const enc = enclosing(file, ln);
    if (!enc) { drift.push(`${s.site}: no enclosing declaration`); continue; }
    // a `take`/`skip` on the same read makes collation decide WHICH rows return, not only their order
    const call = lines.slice(Math.max(0, ln - 4), ln + 4).join(String.fromCharCode(10));
    seeds.push({ file, name: enc.name, site: s.site, limitedRead: /\b(take|skip)\b/.test(call), sweepSaidPaged: s.paged });
  }
  // transitive callers
  const seen = new Map<string, Node>();
  const queue: Node[] = seeds.map(({ file, name }) => ({ file, name }));
  for (const n of queue) seen.set(key(n), n);
  while (queue.length) {
    const n = queue.shift()!;
    const ref = new RegExp(`\\b${escape(n.name)}\\b`);
    for (const [f, lines] of text) {
      if (f !== n.file && !imports(f, n.name, n.file)) continue;
      lines.forEach((l, i) => {
        if (!ref.test(l) || /^\s*(import|export\s*\{|\*|\/\/)/.test(l)) return;
        const enc = enclosing(f, i + 1);
        if (!enc || (f === n.file && enc.name === n.name)) return;
        const m: Node = { file: f, name: enc.name };
        if (!seen.has(key(m))) { seen.set(key(m), m); queue.push(m); }
      });
    }
  }
  return { column: c.column, seeds, closure: [...seen.values()] };
});
if (drift.length) cannot(`the committed sites drifted, so the narrowing would measure the wrong code: ${JSON.stringify(drift)}`);

/* ---- the route table, and identity matching ------------------------------------------------ */
const MOUNTS: Array<[string, string]> = [
  ["/api/v1/auth", "@/routes/authRoutes"],
  ["/api/v1/settings", "@/routes/settings/settings.Routes"],
  ["/api/v1/global", "@/routes/global"],
  ["/api/v1/admin", "@/routes/admin"],
  ["/api/v1/manager", "@/routes/manager/Manager.Routes"],
  ["/api/v1/tenant", "@/routes/tenant/TenantPortal.Routes"],
  ["/api/v1/property-owner", "@/routes/property-owner/PropertyOwner.Routes"],
  ["/api/v1/utility", "@/routes/utility/index"],
  ["/api/v1/webhooks/hormuud", "@/routes/public/hormuudWebhook.routes"],
  ["/api/v1/webhooks/waafipay", "@/routes/public/waafipayWebhook.routes"],
  ["/api/v1/webhooks/waafipay/platform", "@/routes/public/waafipayPlatformWebhook.routes"],
];
const routes: { method: string; path: string; chain: unknown[] }[] = [];
for (const [mount, mod] of MOUNTS) {
  let router: unknown;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const imported = require(mod) as { default?: unknown };
    router = imported.default ?? imported;
  } catch (e) {
    cannot(`mount ${mount} (${mod}) would not load, so a route could be hidden: ${String((e as Error)?.message ?? e).split("\n")[0]}`);
  }
  for (const r of listRoutes(router as never)) routes.push({ method: r.method.toUpperCase(), path: `${mount}${r.path}`.replace(/\/$/, ""), chain: r.chain ?? [] });
}
if (!routes.length) cannot("the route table is empty");

/** the function objects of every exported closure member, by identity */
function objectsOf(closure: Node[]): Map<unknown, Node> {
  const m = new Map<unknown, Node>();
  for (const n of closure) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require(path.join(API, n.file)) as Record<string, unknown>;
      const f = mod[n.name] ?? (mod.default as Record<string, unknown> | undefined)?.[n.name];
      if (typeof f === "function") m.set(f, n);
    } catch { /* an unloadable module cannot be on the route table either */ }
  }
  return m;
}

/* route files that reference a closure name inline are invisible to identity matching */
const routeFiles = [...text.keys()].filter((f) => f.startsWith("src/routes/"));

const perColumn = perColumnClosure.map((c) => {
  const objs = objectsOf(c.closure);
  const reached = new Map<string, Node[]>();
  for (const r of routes) {
    const hits = r.chain.map((h) => objs.get(h)).filter(Boolean) as Node[];
    if (hits.length) reached.set(`${r.method} ${r.path}`, hits);
  }
  const all = [...reached.keys()].sort();
  const gets = all.filter((k) => k.startsWith("GET "));
  const inlineInRouteFiles = routeFiles.flatMap((f) =>
    c.closure.filter((n) => n.file !== f && new RegExp(`\\b${escape(n.name)}\\s*\\(`).test(text.get(f)!.join("\n"))).map((n) => `${f} calls ${n.name}`),
  );
  const upperCol = upper.perColumn.find((u) => u.column === c.column)!;
  const upperSet = new Set(upperCol.routesServingThoseSites);
  return {
    column: c.column,
    sites: c.seeds.map((s) => ({ site: s.site, enclosingFunction: `${s.file}#${s.name}`, takeOrSkipNearTheSite: s.limitedRead, sweepSaidPaged: s.sweepSaidPaged })),
    callerClosure: c.closure.map(key).sort(),
    narrowedGetRoutes: gets.map((k) => ({ route: k, covered: coveredSet.has(k.replace(/^GET /, "")), via: reached.get(k)!.map(key) })),
    writeRoutesThatAlsoRunTheRead: all.filter((k) => !k.startsWith("GET ")),
    upperBoundRoutes: upperCol.routesServingThoseSites.length,
    upperBoundGetRoutes: upperCol.routesServingThoseSites.filter((k) => k.startsWith("GET ")).length,
    removedFromUpperBound: upperCol.routesServingThoseSites.filter((k) => !gets.includes(k)),
    ADDED_not_in_upper_bound: gets.filter((k) => !upperSet.has(k)),
    inlineReferencesInRouteFiles: inlineInRouteFiles,
  };
});

const inline = perColumn.flatMap((c) => c.inlineReferencesInRouteFiles);
if (inline.length) cannot(`route files call closure members inline, which identity matching cannot see: ${JSON.stringify(inline)}`);
const added = perColumn.filter((c) => c.ADDED_not_in_upper_bound.length);
const report = {
  ticket: 85,
  step: 3,
  question: "which GET routes actually read each by-name-band column, and did narrowing ever ADD a route?",
  upperBound: path.relative(path.resolve(API, "..", ".."), path.resolve(UPPER!)).split(path.sep).join("/"),
  coveredSet: { takenAt: covered.takenAt ?? null, counts: covered.counts ?? null, coveredRoutes: covered.coveredRoutes.length },
  routeTable: { routes: routes.length, mounts: MOUNTS.length },
  perColumn,
  columnsWithAnAddedRoute: added.map((c) => c.column),
  columnsTheUpperBoundSaidServeNoRoute: upper.perColumn.filter((u) => u.routesServingThoseSites.length === 0).map((u) => u.column),
  columnsWithACoveredGet: perColumn.filter((c) => c.narrowedGetRoutes.some((r) => r.covered)).map((c) => c.column),
  sitesWithTakeOrSkipTheSweepCalledUnpaged: perColumn.flatMap((c) => c.sites.filter((s) => s.takeOrSkipNearTheSite && s.sweepSaidPaged !== true).map((s) => `${c.column} @ ${s.site}`)),
  CAVEAT: "the caller closure is static and name-based within the import graph, so it can still over-attribute WITHIN the GETs (a GET that calls the enclosing function but does not return the ordered rows, e.g. listFeatureDefinitions uses only featureDefs from listPlansWithMatrix). It cannot under-attribute a GET whose chain holds a closure function by identity; inline calls from route files are searched for and are a refusal.",
  verdict: added.length ? "ROUTES ADDED" : "NARROWED",
};
const out = JSON.stringify(report, null, 2) + "\n";
process.stdout.write(out);
if (OUT) fs.writeFileSync(OUT, out);
process.exit(added.length ? 1 : 0);
