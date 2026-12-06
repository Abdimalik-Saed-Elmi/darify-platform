/*
 * TICKET 55 - THE SHIM'S REACH, MEASURED: every route whose handler returns rows without a `select`.
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/sweep-whole-row-routes.ts \
 *     [--out <report.json>] [--plant]
 *
 * Every existing route is frozen (ADR-018). A translation-added column (legacyId, ADR-054's
 * companyId) can only reach a body through a Prisma call that returns whole rows: a read or a write
 * with no top-level `select`. This names those routes, from two sources neither of which is a
 * hand-kept list:
 *
 *   1. THE ROUTES come from Express itself: the application's own routers, mounted at the prefixes
 *      src/index.ts mounts them at (the same mount table and index.ts cross-check as
 *      route-inventory.ts), walked by test-support/express-routes. A route's handler is the last
 *      function on its chain, and its NAME is what Express holds.
 *   2. THE CALL SITES come from three NAMED SEARCHES over src/**\/*.ts (tests excluded), with comments
 *      and string contents masked out first, each reported with per-file counts:
 *        S1 read-no-select       <x>.<model>.find{Many,First,Unique}[OrThrow]( {literal without top-level select} )
 *        S2 write-row-no-select  <x>.<model>.{create,update,upsert,delete}( {literal without top-level select} )
 *        S3 args-not-literal     either of the above called with a non-literal argument (counted as
 *                                whole-row: a `select` the sweep cannot see is not a select it can credit)
 *      `<model>` is a delegate name of the generated MongoDB client, so a non-Prisma `.find(` is never counted.
 *
 * A route is WHOLE-ROW when its handler, or any function it calls BY NAME (transitively), holds a
 * site. Name-based calls over-approximate (two functions of one name are both followed) - for a
 * reach claim that is the safe direction. A handler whose name resolves to no function in src is
 * listed as UNRESOLVED, never silently dropped.
 *
 * --plant: proves the sweep finds an N+1th. It picks a route the sweep says is NOT whole-row, writes
 * one whole-row call into its handler's body, asserts the plant landed (bytes changed, marker
 * present), re-runs the sweep IN A NEW PROCESS, requires that route listed and the count N+1,
 * restores the original bytes, asserts they are restored, and re-runs once more requiring N.
 *
 * Exit 0 = measured (and, with --plant, the plant was found and reverted). 1 = the plant arm failed.
 * 2 = could not measure.
 */
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { spawnSync } from "child_process";
import { Prisma } from "@prisma/client";
import { listRoutes, type ListedRoute } from "@/test-support/express-routes";

const API = path.resolve(__dirname, "..", "..");
const SRC = path.join(API, "src");
// The routers refuse to load without it; the sweep never signs or verifies anything (retake-associations.sh's placeholder shape).
process.env.JWT_SECRET_KEY ||= "sweep-only-not-a-secret-at-least-32-characters-long";
const arg = (name: string): string | null => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] ?? null : null;
};
const OUT = arg("--out");
const PLANT = process.argv.includes("--plant");
const MARKER = "SHIM-SWEEP-PLANT-55";

function die(why: string, detail: unknown = null): never {
  process.stdout.write(JSON.stringify({ gate: "m2-sweep-whole-row-routes", ran: false, why, detail }, null, 2) + "\n");
  process.stderr.write(`sweep-whole-row-routes: CANNOT RUN - ${why}\n`);
  process.exit(2);
}

// The mount table: route-inventory.ts's, checked against src/index.ts below exactly as it is there.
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

// ---------------------------------------------------------------- source scanning

/** Comments and string/template contents replaced by spaces, same length, so offsets line up. */
function mask(src: string): string {
  const out = src.split("");
  let i = 0;
  const blank = (a: number, b: number) => {
    for (let k = a; k < b; k++) if (out[k] !== "\n") out[k] = " ";
  };
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === "/" && n === "/") {
      const e = src.indexOf("\n", i);
      const end = e < 0 ? src.length : e;
      blank(i, end);
      i = end;
    } else if (c === "/" && n === "*") {
      const e = src.indexOf("*/", i + 2);
      const end = e < 0 ? src.length : e + 2;
      blank(i, end);
      i = end;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) {
        if (src[j] === "\\") j++;
        else if (c !== "`" && src[j] === "\n") break;
        j++;
      }
      blank(i + 1, j);
      i = j + 1;
    } else i++;
  }
  return out.join("");
}

const OPEN: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
/** Index of the bracket closing the one at `at`, on masked text. */
function closeOf(m: string, at: number): number {
  const stack: string[] = [];
  for (let i = at; i < m.length; i++) {
    const c = m[i];
    if (OPEN[c]) stack.push(OPEN[c]);
    else if (c === ")" || c === "}" || c === "]") {
      stack.pop();
      if (!stack.length) return i;
    }
  }
  return m.length;
}

/** Does this argument text (inside the call's parentheses) have a top-level `select:` key? */
function argClass(a: string): "select" | "no-select" | "not-literal" {
  const t = a.trim();
  if (!t) return "no-select"; // findMany() - every row, whole
  if (!t.startsWith("{")) return "not-literal";
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") depth--;
    else if (depth === 1 && /\bselect\s*:/.test(t.slice(i, i + 12)) && !/[\w$]/.test(t[i - 1] ?? "")) return "select";
  }
  // a spread at the top level (`{ ...args }`) can carry a select the sweep cannot see
  return /^\{\s*\.\.\./.test(t) ? "not-literal" : "no-select";
}

type Site = { file: string; line: number; model: string; op: string; search: "S1" | "S2" | "S3"; at: number };
type Def = { name: string; file: string; start: number; end: number; calls: Set<string> };

const READS = new Set(["findMany", "findFirst", "findUnique", "findFirstOrThrow", "findUniqueOrThrow"]);
const WRITES = new Set(["create", "update", "upsert", "delete"]);

function walk(dir: string, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === "test-support") continue;
      walk(p, acc);
    } else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") && !e.name.endsWith(".d.ts")) acc.push(p);
  }
  return acc;
}

function scan(delegates: Set<string>) {
  const sites: Site[] = [];
  const defs: Def[] = [];
  const files = walk(SRC);
  const callRe = /\b([A-Za-z_$][\w$]*)\s*\.\s*([a-z]\w*)\s*\.\s*(\w+)\s*\(/g;
  const defRes = [
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*(?:async\s+)?(?:function\b[^(]*\([^)]*\)|\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=;{]+)?=>/g,
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*(?:async\s+)?function\b/g,
    /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(/g,
    /^\s*(?:(?:public|private|protected|static|async|override)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::[^{;]+)?\{/gm,
  ];
  const KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "function", "return", "constructor", "with"]);
  for (const file of files) {
    const src = fs.readFileSync(file, "utf8");
    const m = mask(src);
    const rel = path.relative(API, file).split(path.sep).join("/");
    const lineAt = (i: number) => src.slice(0, i).split("\n").length;
    for (const x of m.matchAll(callRe)) {
      const [, , model, op] = x;
      if (!delegates.has(model) || (!READS.has(op) && !WRITES.has(op))) continue;
      const open = (x.index ?? 0) + x[0].length - 1;
      const cls = argClass(m.slice(open + 1, closeOf(m, open)));
      if (cls === "select") continue;
      const search = cls === "not-literal" ? "S3" : READS.has(op) ? "S1" : "S2";
      sites.push({ file: rel, line: lineAt(x.index ?? 0), model, op, search, at: x.index ?? 0 });
    }
    for (const re of defRes) {
      for (const d of m.matchAll(re)) {
        const name = d[1];
        if (KEYWORDS.has(name)) continue;
        const after = (d.index ?? 0) + d[0].length;
        let bodyStart = -1;
        if (d[0].endsWith("{")) bodyStart = after - 1;
        else if (d[0].endsWith("(")) {
          const close = closeOf(m, after - 1);
          const brace = m.indexOf("{", close);
          if (brace >= 0 && /^\s*(?::[^{;]+)?$/.test(m.slice(close + 1, brace))) bodyStart = brace;
        } else {
          const rest = m.slice(after);
          const lead = rest.match(/^\s*/)?.[0].length ?? 0;
          if (rest[lead] === "{") bodyStart = after + lead;
          else {
            // an expression body: to the end of the statement
            let j = after;
            let depth = 0;
            for (; j < m.length; j++) {
              const c = m[j];
              if (OPEN[c]) depth++;
              else if (c === ")" || c === "}" || c === "]") {
                if (depth === 0) break;
                depth--;
              } else if ((c === ";" || c === ",") && depth === 0) break;
            }
            defs.push({ name, file: rel, start: after, end: j, calls: new Set() });
            continue;
          }
        }
        if (bodyStart < 0) continue;
        defs.push({ name, file: rel, start: bodyStart, end: closeOf(m, bodyStart), calls: new Set() });
      }
    }
    for (const def of defs.filter((d) => d.file === rel)) {
      for (const c of m.slice(def.start, def.end).matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) def.calls.add(c[1]);
    }
  }
  return { sites, defs, files: files.length };
}

// ---------------------------------------------------------------- the measurement

async function measure() {
  const delegates = new Set(Prisma.dmmf.datamodel.models.map((x) => x.name.charAt(0).toLowerCase() + x.name.slice(1)));
  const { sites, defs, files } = scan(delegates);

  // Each site belongs to the innermost function that contains it.
  const ownSites = new Map<Def, Site[]>();
  for (const s of sites) {
    const inner = defs
      .filter((d) => d.file === s.file && d.start <= s.at && s.at <= d.end)
      .sort((a, b) => a.end - a.start - (b.end - b.start))[0];
    if (inner) (ownSites.get(inner) ?? ownSites.set(inner, []).get(inner)!).push(s);
  }
  const byName = new Map<string, Def[]>();
  for (const d of defs) (byName.get(d.name) ?? byName.set(d.name, []).get(d.name)!).push(d);

  const memo = new Map<Def, Set<Site>>();
  const reach = (d: Def, seen = new Set<Def>()): Set<Site> => {
    if (memo.has(d)) return memo.get(d)!;
    if (seen.has(d)) return new Set();
    seen.add(d);
    const acc = new Set<Site>(ownSites.get(d) ?? []);
    for (const c of d.calls) for (const callee of byName.get(c) ?? []) if (callee !== d) for (const s of reach(callee, seen)) acc.add(s);
    if (seen.size === 1) memo.set(d, acc);
    return acc;
  };

  // The routes, from Express.
  const routes: Array<{ route: string; handler: string; group: "read" | "write" }> = [];
  const failures: Array<{ mount: string; module: string; why: string }> = [];
  for (const [mount, mod] of MOUNTS) {
    let router: unknown;
    try {
      const imported = (await import(mod)) as { default?: unknown };
      router = imported.default ?? imported;
    } catch (e) {
      failures.push({ mount, module: mod, why: (e as Error).message.split("\n")[0] });
      continue;
    }
    for (const r of listRoutes(router as never) as ListedRoute[]) {
      const full = `${mount}${r.path === "/" ? "" : r.path}` || "/";
      const handler = (r.chain[r.chain.length - 1] as { name?: string } | undefined)?.name ?? "";
      routes.push({ route: `${r.method.toUpperCase()} ${full}`, handler, group: r.method.toUpperCase() === "GET" ? "read" : "write" });
    }
  }
  if (!routes.length) die("no routes enumerated", failures);
  if (failures.length) die("a mount failed to load, so the sweep would under-report", failures);
  // P2-03: the mounts moved, unchanged, from src/index.ts into src/legacy-express-app.ts; none found dies.
  const indexSrc = fs.readFileSync(path.join(SRC, "legacy-express-app.ts"), "utf8");
  const mounted = [...indexSrc.matchAll(/app\.use\(\s*"(\/api\/v1\/[^"]+)"/g)].map((x) => x[1]);
  if (!mounted.length) die("src/legacy-express-app.ts mounts nothing under /api/v1, so the mount cross-check would check nothing");
  const missing = mounted.filter((p) => !MOUNTS.some(([mm]) => mm === p));
  if (missing.length) die(`src/index.ts mounts ${missing.join(", ")} and this sweep does not`);

  const wholeRow: Array<{ route: string; handler: string; sites: number; models: string[] }> = [];
  const notWholeRow: Array<{ route: string; handler: string; defs: Array<{ file: string; start: number }> }> = [];
  const unresolved: Array<{ route: string; handler: string }> = [];
  for (const r of routes) {
    const ds = byName.get(r.handler.replace(/^bound /, "")) ?? [];
    if (!r.handler || !ds.length) {
      unresolved.push({ route: r.route, handler: r.handler });
      continue;
    }
    const all = new Set<Site>();
    for (const d of ds) for (const s of reach(d)) all.add(s);
    if (all.size) wholeRow.push({ route: r.route, handler: r.handler, sites: all.size, models: [...new Set([...all].map((s) => s.model))].sort() });
    else notWholeRow.push({ route: r.route, handler: r.handler, defs: ds.map((d) => ({ file: d.file, start: d.start })) });
  }

  const perFile = (search: string) => {
    const c = new Map<string, number>();
    for (const s of sites.filter((x) => x.search === search)) c.set(s.file, (c.get(s.file) ?? 0) + 1);
    return Object.fromEntries([...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  };
  const searches = {
    S1: { name: "read-no-select", pattern: "<x>.<model>.find{Many,First,Unique}[OrThrow]({ no top-level select })", total: sites.filter((s) => s.search === "S1").length, perFile: perFile("S1") },
    S2: { name: "write-row-no-select", pattern: "<x>.<model>.{create,update,upsert,delete}({ no top-level select })", total: sites.filter((s) => s.search === "S2").length, perFile: perFile("S2") },
    S3: { name: "args-not-literal", pattern: "either, called with a non-literal or spread argument", total: sites.filter((s) => s.search === "S3").length, perFile: perFile("S3") },
  };
  return {
    gate: "m2-sweep-whole-row-routes",
    ran: true,
    filesScanned: files,
    functionsIndexed: defs.length,
    searches,
    sitesTotal: sites.length,
    routes: {
      total: routes.length,
      wholeRow: wholeRow.length,
      wholeRowReads: wholeRow.filter((w) => w.route.startsWith("GET ")).length,
      notWholeRow: notWholeRow.length,
      unresolved: unresolved.length,
    },
    wholeRowRoutes: wholeRow.sort((a, b) => a.route.localeCompare(b.route)),
    unresolvedRoutes: unresolved.sort((a, b) => a.route.localeCompare(b.route)),
    notWholeRowRoutes: notWholeRow.map((n) => n.route).sort(),
    _notWholeRowDetail: notWholeRow,
  };
}

// ---------------------------------------------------------------- the plant arm

let reruns = 0;
function rerun(): { wholeRow: number; routes: string[] } {
  // The child's REPORT FILE is read, never its stdout: the app's logger writes to stdout on import.
  const out = path.join(os.tmpdir(), `sweep-55-rerun-${process.pid}-${++reruns}.json`);
  if (fs.existsSync(out)) fs.unlinkSync(out);
  const r = spawnSync(process.execPath, [require.resolve("ts-node/dist/bin"), "-r", "tsconfig-paths/register", "--transpile-only", __filename, "--out", out], {
    cwd: API,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0 || !fs.existsSync(out)) die(`the re-run exited ${r.status} with${fs.existsSync(out) ? "" : "out"} a report`, r.stderr.slice(-2000));
  const j = JSON.parse(fs.readFileSync(out, "utf8"));
  fs.unlinkSync(out);
  return { wholeRow: j.routes.wholeRow, routes: j.wholeRowRoutes.map((w: { route: string }) => w.route) };
}

async function plant(report: Awaited<ReturnType<typeof measure>>) {
  // A target whose handler has a block body, in a file under src/controller, with one definition.
  // ...and whose handler serves ONE route, so the plant adds exactly one (the first run of this arm
  // picked getCompanyTimeZoneOptions, mounted twice, and the count went N+2 - the check held, the
  // target was wrong).
  const servesOne = (h: string) => report._notWholeRowDetail.filter((x) => x.handler === h).length === 1;
  const target = report._notWholeRowDetail.find((n) => n.defs.length === 1 && n.defs[0].file.startsWith("src/controller/") && servesOne(n.handler));
  if (!target) die("no not-whole-row route with a single controller definition to plant into");
  const file = path.join(API, target.defs[0].file);
  const original = fs.readFileSync(file);
  const sha = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");
  const text = original.toString("utf8");
  const at = target.defs[0].start; // the body's opening brace
  if (text[at] !== "{") die(`the plant target's body does not open at ${at}`, target);
  const planted = `${text.slice(0, at + 1)}\n  void shimSweepPlant.lease.findMany({ where: {} }); // ${MARKER}\n${text.slice(at + 1)}`;
  const result: Record<string, unknown> = { target: target.route, handler: target.handler, file: target.defs[0].file, before: report.routes.wholeRow };
  try {
    fs.writeFileSync(file, planted);
    const now = fs.readFileSync(file);
    result.landed = sha(now) !== sha(original) && now.toString("utf8").includes(MARKER);
    result.shaOriginal = sha(original);
    result.shaPlanted = sha(now);
    if (!result.landed) throw new Error("the plant did not land");
    const withPlant = rerun();
    result.withPlant = withPlant.wholeRow;
    result.targetListedWithPlant = withPlant.routes.includes(target.route);
  } finally {
    fs.writeFileSync(file, original);
  }
  const restored = fs.readFileSync(file);
  result.restored = sha(restored) === sha(original);
  const after = rerun();
  result.afterRevert = after.wholeRow;
  result.targetListedAfterRevert = after.routes.includes(target.route);
  const pass =
    result.landed === true &&
    result.targetListedWithPlant === true &&
    result.withPlant === report.routes.wholeRow + 1 &&
    result.restored === true &&
    result.afterRevert === report.routes.wholeRow &&
    result.targetListedAfterRevert === false;
  return { pass, ...result };
}

async function main() {
  const report = await measure();
  const plantResult = PLANT ? await plant(report) : null;
  const { _notWholeRowDetail, ...printable } = report;
  void _notWholeRowDetail;
  const full = { ...printable, ...(plantResult ? { plant: plantResult } : {}) };
  const json = JSON.stringify(full, null, 2) + "\n";
  if (OUT) fs.writeFileSync(OUT, json);
  process.stdout.write(json);
  process.exit(plantResult && !plantResult.pass ? 1 : 0);
}

main().catch((e) => die((e as Error).message, (e as Error).stack));
