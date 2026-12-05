/*
 * Ticket 64, option C: WHICH ROUTES READ THE NINE BY-NAME-ONLY COLUMNS, AND ARE ANY OF THEM COVERED?
 *
 * The split gives `COLLATE "C"` to the 48 compared-only columns and leaves two bands alone. One of
 * those bands is the nine BY-NAME-ONLY columns: compared (all nine are ORDERED), and bearing the
 * field NAME of an insensitive search whose model the resolver could not pin. Leaving them at the
 * database collation keeps their ORDER diverging from MongoDB — which is the very defect this
 * ticket exists to remove.
 *
 * So the residual has to be accounted for rather than assumed harmless. For each of the nine:
 *   - which `orderBy` sites sort on it (from sweep-text-orderby.mjs, so the two agree by
 *     construction rather than by a hand-copied list)
 *   - which ROUTES those sites serve, taken from the APPLICATION'S OWN ROUTE TABLE (the Express
 *     walker `src/test-support/express-routes`, the same one route-inventory.ts reads) by matching
 *     each route's handler chain against the handlers the site's file exports
 *   - whether any of those routes is COVERED, read from the coverage gate's own emitted set
 *     (`coverage-across-refs.mjs --covered-routes=<file>`), so the doctrine is not re-implemented
 *
 * THE VERDICT THAT MATTERS: a COVERED route whose order silently differs is exactly what this
 * ticket exists to prevent, and introducing one while fixing the class would be ironic rather than
 * acceptable. So:
 *   exit 0  no covered route reads any of the nine -> the band is a SAFE RESIDUAL, with the
 *           measurement to say so
 *   exit 1  at least one covered route does -> it needs a DECLARED difference or a HOLD, and the
 *           report names the route, the column and the site
 *   exit 2  could not answer (the covered set or the sweep was unavailable)
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/m2/measure-by-name-band-routes.ts --covered=<covered.json> [--out=<report.json>]
 */
import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { listRoutes } from "@/test-support/express-routes";

const API = path.resolve(__dirname, "..", "..");
const arg = (name: string): string | null => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : null;
};
const OUT = arg("out");
const COVERED = arg("covered");

const cannot = (why: string): never => {
  const r = { verdict: "CANNOT ANSWER", reason: why };
  console.log(JSON.stringify(r, null, 2));
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(r, null, 2) + "\n");
  console.error(`MEASURE-BY-NAME-BAND-CANNOT-ANSWER: ${why}`);
  process.exit(2);
};

if (!COVERED) cannot("--covered=<file> is required: it is the coverage gate's own emitted set, and this measurement must not re-derive the doctrine");
if (!fs.existsSync(COVERED)) cannot(`${COVERED} does not exist: run coverage-across-refs.mjs --covered-routes=<file> first`);
const coveredReport = JSON.parse(fs.readFileSync(COVERED, "utf8")) as { coveredRoutes?: string[]; heldOut?: string[] };
const coveredRoutes = new Set(coveredReport.coveredRoutes ?? []);
if (coveredRoutes.size === 0) cannot("the covered-route set is empty, which cannot be right");

/* ---- the nine columns and their sites, from the sweeps themselves -------------------------- */
function run(script: string, args: string[]): unknown {
  const res = spawnSync(process.execPath, [path.join(API, "scripts", "m2", script), ...args], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, T64_SWEEP_NO_BANDS: "1" },
  });
  if (!res.stdout) cannot(`${script} produced no output (exit ${res.status})`);
  try {
    return JSON.parse(res.stdout);
  } catch {
    return cannot(`${script} did not produce JSON (exit ${res.status})`);
  }
}

const roles = run("measure-text-column-roles.mjs", ["--json"]) as {
  intersection: { resolvedOnly: { column: string }[]; includingByNameOnly: string[] };
};
const resolved = new Set(roles.intersection.resolvedOnly.map((c) => c.column));
const band = roles.intersection.includingByNameOnly.filter((c) => !resolved.has(c));
if (band.length === 0) cannot("the by-name-only band is empty, so there is nothing to account for - which contradicts the split");

type SweepSite = {
  file: string; line: number; model: string | null; textKeys: string[]; test: boolean;
  paged: boolean | string; pendingResolutionColumns?: string[];
};
/*
 * The sweep is run WITHOUT its band verdict (T64_SWEEP_NO_BANDS=1 above, to break the cycle the
 * roles script and the sweep would otherwise make), so it reports columns as `uncoveredColumns`
 * rather than splitting them into bands. The band membership comes from the roles report instead,
 * which is the authority for it anyway.
 */
const sweep = run("sweep-text-orderby.mjs", ["--json"]) as { textSites: SweepSite[] };
const bandSet = new Set(band);

/** table.column -> the orderBy sites that sort on it. */
const sitesByColumn = new Map<string, { file: string; line: number; paged: boolean | string }[]>();
for (const col of band) sitesByColumn.set(col, []);
for (const s of sweep.textSites) {
  if (s.test) continue;
  for (const c of [...(s.pendingResolutionColumns ?? []), ...((s as { uncoveredColumns?: string[] }).uncoveredColumns ?? [])]) {
    if (bandSet.has(c)) sitesByColumn.get(c)!.push({ file: s.file, line: s.line, paged: s.paged });
  }
}

/* ---- which handlers each site's file exports, and which routes use them -------------------- */
const exportsOf = new Map<string, Set<string>>();
const fileOfExport = new Map<string, string>();
for (const [, sites] of sitesByColumn) {
  for (const s of sites) {
    if (exportsOf.has(s.file)) continue;
    const abs = path.join(API, s.file);
    const names = new Set<string>();
    if (fs.existsSync(abs)) {
      const text = fs.readFileSync(abs, "utf8");
      for (const m of text.matchAll(/export\s+(?:async\s+)?(?:const|function)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
    }
    exportsOf.set(s.file, names);
    for (const n of names) if (!fileOfExport.has(n)) fileOfExport.set(n, s.file);
  }
}

/*
 * The walker takes a ROUTER, one per mount, and the mounts are route-inventory.ts's own list -
 * copied from there rather than from src/index.ts a second time, so there is one place that can be
 * wrong. The first version of this script called listRoutes() with no argument and got
 * "Cannot read properties of undefined (reading 'stack')", which is the walker saying exactly that.
 */
const firstLine = (e: unknown) => String((e as Error)?.message ?? e).split(String.fromCharCode(10))[0];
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
const routes: { method: string; path: string; chain: { name: string }[] }[] = [];
const mountFailures: { mount: string; module: string; why: string }[] = [];
for (const [mount, mod] of MOUNTS) {
  let router: unknown;
  try {
    // `require`, not `await import`: this script has no async wrapper and ts-node emits CommonJS,
    // where a top-level await is a SyntaxError. tsconfig-paths/register resolves the `@/` alias.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const imported = require(mod) as { default?: unknown };
    router = imported.default ?? imported;
  } catch (e) {
    mountFailures.push({ mount, module: mod, why: firstLine(e) });
    continue;
  }
  try {
    for (const r of listRoutes(router as never)) {
      routes.push({ method: r.method, path: `${mount}${r.path}`.replace(/\/$/, ""), chain: (r.chain ?? []) as { name: string }[] });
    }
  } catch (e) {
    mountFailures.push({ mount, module: mod, why: `listRoutes threw: ${firstLine(e)}` });
  }
}
if (!routes.length) cannot(`the route table is empty, which cannot be right: ${JSON.stringify(mountFailures)}`);
// A mount that would not load could HIDE a covered route that reads a band column, so it is a
// refusal rather than a footnote.
if (mountFailures.length) cannot(`${mountFailures.length} mount(s) would not load, so a covered route could be hidden from this answer: ${JSON.stringify(mountFailures)}`);

/** file -> the routes whose handler chain contains one of that file's exports. */
const routesByFile = new Map<string, string[]>();
for (const r of routes) {
  const key = `${r.method.toUpperCase()} ${r.path}`;
  for (const h of r.chain) {
    const f = h?.name ? fileOfExport.get(h.name) : undefined;
    if (!f) continue;
    if (!routesByFile.has(f)) routesByFile.set(f, []);
    if (!routesByFile.get(f)!.includes(key)) routesByFile.get(f)!.push(key);
  }
}

/* ---- the accounting ------------------------------------------------------------------------ */
const perColumn = band.map((col) => {
  const sites = sitesByColumn.get(col) ?? [];
  const routeKeys = [...new Set(sites.flatMap((s) => routesByFile.get(s.file) ?? []))].sort();
  const covered = routeKeys.filter((k) => coveredRoutes.has(k.replace(/^\w+ /, "")) || coveredRoutes.has(k));
  return {
    column: col,
    sites: sites.map((s) => ({ site: `${s.file}:${s.line}`, paged: s.paged })),
    routesServingThoseSites: routeKeys,
    coveredRoutesAmongThem: covered,
    anySiteOnAPagedRead: sites.some((s) => s.paged === true),
  };
});

const offenders = perColumn.filter((c) => c.coveredRoutesAmongThem.length > 0);
const noRoute = perColumn.filter((c) => c.routesServingThoseSites.length === 0);
const verdict = offenders.length === 0 ? "PASS" : "FAIL";

const report = {
  verdict,
  ticket: "64",
  question: "do any COVERED routes read the nine by-name-only columns, whose order this split leaves diverging?",
  measuredAt: new Date().toISOString(),
  coveredSet: { from: COVERED, coveredRoutes: coveredRoutes.size },
  routeTable: { routes: routes.length, mounts: MOUNTS.length, source: "the application's own routers, walked by src/test-support/express-routes, mounts copied from route-inventory.ts" },
  band: band.length,
  counts: {
    columns: band.length,
    columnsWithACoveredRoute: offenders.length,
    columnsWhoseSitesServeNoRouteAtAll: noRoute.length,
    columnsWithAPagedSite: perColumn.filter((c) => c.anySiteOnAPagedRead).length,
  },
  THE_ANSWER:
    offenders.length === 0
      ? "SAFE RESIDUAL: no covered route reads any of the nine, so leaving them at the database collation introduces no silent order difference on a covered route."
      : "NOT SAFE: covered routes read these columns, and each needs a declared difference or a hold before the three suppliers routes are released.",
  offenders,
  perColumn,
};
console.log(JSON.stringify(report, null, 2));
if (OUT) fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n");
console.error(
  verdict === "PASS"
    ? `MEASURE-BY-NAME-BAND-PASS: none of the ${band.length} by-name-only columns is read by a covered route`
    : `MEASURE-BY-NAME-BAND-FAIL: ${offenders.length} of ${band.length} by-name-only columns are read by a COVERED route: ${offenders.map((o) => `${o.column} (${o.coveredRoutesAmongThem.join(", ")})`).join("; ")}`,
);
process.exit(verdict === "PASS" ? 0 : 1);
