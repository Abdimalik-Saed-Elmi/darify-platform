#!/usr/bin/env node
/*
 * P2-04 (issue #102), safeguard 1 of the plan (01-buildings-core.md section 3.2): WHERE THE READ
 * COMPARATOR'S REFERENCE ARM COMES FROM AFTER A MODULE'S EXPRESS ROUTES ARE DELETED FROM main.
 *
 *   node apps/api/scripts/p2/mongo-bound-suites/prove-read-reference.mjs <pinned-worktree> <out-dir>
 *
 * <pinned-worktree> is a SEPARATE checkout of the pinned ref (`git worktree add --detach <dir> <ref>`,
 * then `pnpm install --frozen-lockfile` and `npx prisma generate` for both schemas in it - its own
 * node_modules, never a junction). This script is run from main's tree (the one it lives in).
 *
 * It runs M1c's own lane (the comparator's default: six buildings/core GET routes, the m1c fixture
 * sukaan_ab_mongo / sukaan_pg_ab) three times, each through the UNCHANGED comparator (run.ts), changing
 * only which server answers each arm:
 *
 *   arm-pinned    A = the PINNED worktree's harness on MongoDB, B = main's harness on PostgreSQL.
 *                 Want exit 0, verdict PASS: the reference arm can be served from its own worktree at
 *                 a pinned ref, concurrently with main, and the comparator takes it as it is.
 *   deleted       main loses `GET /buildings/:buildingId/location` (a PLANT standing for a deletion
 *                 PR whose replacement does not answer). A = pinned, B = main.
 *                 Want exit != 0, and the report or log naming `/location`: the pinned arm still
 *                 serves the route, so the missing answer is SEEN.
 *   control-main  the same plant, but A = main's OWN harness on MongoDB (the reference taken from
 *                 main, as it would have to be without a pinned ref). Want exit 1, verdict FAIL, with
 *                 the report's coverage.foreign naming the location route: the lane's request plan
 *                 still holds the route and NEITHER arm serves it, so there is nothing to compare a
 *                 ported answer with. (First written expecting a silent PASS; the first run measured
 *                 this instead - the comparator's own "plan for a route not served" check - and the
 *                 arm states what was measured.) After a deletion, main cannot be the reference.
 *
 * Every plant is asserted to have LANDED (the harness's own route table loses the route) and is
 * reverted; Building.Routes.ts is checked back to its committed blob (git hash-object). MongoDB on
 * 27017 is READ ONLY here: `dbHash` of sukaan_ab_mongo before and after must be equal. Only the
 * processes this script starts are stopped, by their own PIDs (taskkill /T on that PID on Windows).
 * The verdict is this script's exit code and <out-dir>/proof.json; 0 = every arm as stated,
 * 1 = an arm was not, 2 = could not run.
 */
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "../../..");
const REPO = path.resolve(API, "../..");
const [pinArg, outArg] = process.argv.slice(2);
if (!pinArg || !outArg) {
  console.error("usage: prove-read-reference.mjs <pinned-worktree> <out-dir>");
  process.exit(2);
}
const PIN = path.resolve(pinArg);
const PIN_API = path.join(PIN, "apps/api");
const OUT = path.resolve(outArg);
fs.mkdirSync(OUT, { recursive: true });
const require = createRequire(path.join(API, "package.json"));
const { MongoClient } = require("mongodb");

const MONGO_URL = process.env.M1C_MONGO_URL || "mongodb://127.0.0.1:27017/sukaan_ab_mongo";
const PG_URL = process.env.M1C_POSTGRES_URL || "postgresql://sukaan:sukaan@localhost:5432/sukaan_pg_ab";
const SECRET = "harness-only-not-a-secret-at-least-32-characters-long";
const PORTS = { pinnedMongo: 4791, mainPostgres: 4792, mainMongo: 4793 };
const ROUTES_FILE = path.join(API, "src/routes/admin/building/Building.Routes.ts");
const PLANT_FROM = "  if (!useBranchId) router.get(`/${id}/location`, getBuildingLocation);";
const PLANT_TO = "  // P2-04 PLANT (prove-read-reference.mjs): the location read is deleted here";
const started = [];
const results = [];
const say = (m) => console.error(`[prove-read-reference] ${m}`);
const git = (...a) => execFileSync("git", a, { cwd: REPO, encoding: "utf8" }).trim();
const pinnedRef = execFileSync("git", ["rev-parse", "HEAD"], { cwd: PIN, encoding: "utf8" }).trim();
const mainRef = git("rev-parse", "HEAD");

function stopAll() {
  for (const p of started.splice(0)) {
    try {
      if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore" });
      else process.kill(p.pid, "SIGTERM");
      say(`stopped PID ${p.pid} (${p.label})`);
    } catch {
      say(`PID ${p.pid} (${p.label}) had already exited`);
    }
  }
}
function revertPlant() {
  const t = fs.readFileSync(ROUTES_FILE, "utf8");
  if (t.includes(PLANT_TO)) fs.writeFileSync(ROUTES_FILE, t.replace(PLANT_TO, PLANT_FROM));
}
function cannot(why) {
  stopAll();
  revertPlant();
  fs.writeFileSync(path.join(OUT, "proof.json"), JSON.stringify({ verdict: "CANNOT-ANSWER", why, results }, null, 2) + "\n");
  say(`CANNOT ANSWER: ${why}`);
  process.exit(2);
}
process.on("SIGINT", () => cannot("interrupted"));

async function dbHash() {
  const c = await MongoClient.connect(MONGO_URL.includes("?") ? MONGO_URL : `${MONGO_URL}?directConnection=true`);
  try {
    const r = await c.db().command({ dbHash: 1 });
    return { md5: r.md5, collections: Object.keys(r.collections).length };
  } finally {
    await c.close();
  }
}

function serve(label, apiDir, port, provider) {
  const env = { ...process.env, SUKAAN_DB: provider, HARNESS_PORT: String(port), JWT_SECRET_KEY: SECRET, TS_NODE_TRANSPILE_ONLY: "true" };
  delete env.HARNESS_LANE;
  delete env.HARNESS_MOUNTS;
  delete env.HARNESS_PLANT_ROUTE;
  if (provider === "mongo") env.DATABASE_URL = MONGO_URL;
  else Object.assign(env, { DATABASE_URL: PG_URL, DATABASE_URL_POSTGRES: PG_URL });
  const log = fs.openSync(path.join(OUT, `${label}.log`), "w");
  const child = spawn(process.execPath, ["-r", "ts-node/register/transpile-only", "-r", "tsconfig-paths/register", "scripts/postgres-boot/serve-aggregate.ts"], {
    cwd: apiDir, env, stdio: ["ignore", log, log], windowsHide: true,
  });
  started.push({ pid: child.pid, label });
  say(`started ${label} from ${apiDir} on ${port}: PID ${child.pid}`);
  return child;
}
async function waitUp(port, label) {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/__harness/identity`);
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  cannot(`${label} on ${port} never stated its identity; see ${OUT}/${label}.log`);
}
async function routeTable(port) {
  const r = await fetch(`http://127.0.0.1:${port}/__harness/route-table`);
  return JSON.stringify(await r.json());
}
function compare(name, mongoPort) {
  const report = path.join(OUT, `${name}-report.json`);
  return new Promise((resolve) => {
    const env = {
      ...process.env, AB_MONGO_BASE: `http://127.0.0.1:${mongoPort}`, AB_POSTGRES_BASE: `http://127.0.0.1:${PORTS.mainPostgres}`,
      AB_MONGO_URL: MONGO_URL, AB_POSTGRES_URL: PG_URL, DATABASE_URL: MONGO_URL, JWT_SECRET_KEY: SECRET, TS_NODE_TRANSPILE_ONLY: "true",
    };
    delete env.AB_LANE;
    const log = fs.openSync(path.join(OUT, `${name}-comparator.log`), "w");
    const c = spawn(process.execPath, ["-r", "ts-node/register/transpile-only", "-r", "tsconfig-paths/register", "scripts/ab-comparator/run.ts", `--report=${report}`], {
      cwd: API, env, stdio: ["ignore", log, log], windowsHide: true,
    });
    c.on("exit", (code) => {
      const j = fs.existsSync(report) ? JSON.parse(fs.readFileSync(report, "utf8")) : null;
      resolve({ code, report: j, log: fs.readFileSync(path.join(OUT, `${name}-comparator.log`), "utf8") });
    });
  });
}
const summary = (j) => j && {
  verdict: j.verdict, lane: j.lane, readRoutes: j.routeTable?.readRoutes?.length ?? null, comparisons: j.coverage?.comparisons ?? null,
  undeclared: j.judgement?.unexpected?.length ?? null, reason: j.reason ?? null,
};

const committedBlob = () => git("hash-object", ROUTES_FILE) === git("rev-parse", `HEAD:${path.relative(REPO, ROUTES_FILE).split(path.sep).join("/")}`);
if (!committedBlob()) cannot("Building.Routes.ts differs from HEAD; prove on a committed tree");
if (!fs.existsSync(path.join(PIN_API, "node_modules/.prisma/client-postgres"))) cannot(`${PIN_API} has no generated PostgreSQL client; install and generate in the pinned worktree first`);

const hashBefore = await dbHash();
say(`sukaan_ab_mongo dbHash before: ${hashBefore.md5} (${hashBefore.collections} collections)`);

// ---- arm-pinned: A = pinned worktree on MongoDB, B = main on PostgreSQL ----------------------------
serve("pinned-mongo", PIN_API, PORTS.pinnedMongo, "mongo");
let mainPg = serve("main-postgres", API, PORTS.mainPostgres, "postgres");
const idPinned = await waitUp(PORTS.pinnedMongo, "pinned-mongo");
await waitUp(PORTS.mainPostgres, "main-postgres");
const r1 = await compare("arm-pinned", PORTS.pinnedMongo);
results.push({ arm: "arm-pinned", A: `pinned ${pinnedRef} on mongo`, B: `main ${mainRef} on postgres`, want: "exit 0, PASS", gotExit: r1.code, report: summary(r1.report),
  asStated: r1.code === 0 && r1.report?.verdict === "PASS" });

// ---- deleted: main loses the location read; A = pinned ----------------------------------------------
const t = fs.readFileSync(ROUTES_FILE, "utf8");
if (!t.includes(PLANT_FROM)) cannot("the plant's anchor line is not in Building.Routes.ts");
fs.writeFileSync(ROUTES_FILE, t.replace(PLANT_FROM, PLANT_TO));
{
  const i = started.findIndex((p) => p.label === "main-postgres");
  const p = started.splice(i, 1)[0];
  if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore" });
  else process.kill(p.pid, "SIGTERM");
  say(`stopped PID ${p.pid} (main-postgres, to restart it planted)`);
  await new Promise((r) => setTimeout(r, 2000));
}
mainPg = serve("main-postgres-planted", API, PORTS.mainPostgres, "postgres");
await waitUp(PORTS.mainPostgres, "main-postgres-planted");
const tableMain = await routeTable(PORTS.mainPostgres);
const tablePinned = await routeTable(PORTS.pinnedMongo);
const landed = !tableMain.includes("/location") && tablePinned.includes("/location");
results.push({ arm: "plant-landed", want: "main's route table lacks /location, the pinned one has it", asStated: landed });
if (!landed) cannot("the plant did not land in main's harness route table");
const r2 = await compare("deleted", PORTS.pinnedMongo);
const named = /\/location/.test(JSON.stringify(r2.report ?? {}) + r2.log); // run.ts writes no report when it cannot answer: its log line names the route
results.push({ arm: "deleted", A: `pinned ${pinnedRef} on mongo`, B: "main, location deleted, on postgres", want: "exit != 0, /location named", gotExit: r2.code,
  report: summary(r2.report), namesLocation: named, asStated: r2.code !== 0 && named });

// ---- control-main: the reference taken from main (planted) ------------------------------------------
serve("main-mongo-planted", API, PORTS.mainMongo, "mongo");
await waitUp(PORTS.mainMongo, "main-mongo-planted");
const r3 = await compare("control-main", PORTS.mainMongo);
const foreign = r3.report?.coverage?.foreign ?? [];
results.push({ arm: "control-main", A: "main, location deleted, on mongo", B: "main, location deleted, on postgres",
  want: "exit 1, FAIL, coverage.foreign names the location route (main has no answer to be the reference)",
  gotExit: r3.code, report: summary(r3.report), coverageForeign: foreign,
  asStated: r3.code === 1 && r3.report?.verdict === "FAIL" && foreign.includes("/api/v1/admin/buildings/:buildingId/location") });

stopAll();
revertPlant();
const back = committedBlob();
results.push({ arm: "reverted", want: "Building.Routes.ts back to its committed blob", asStated: back });
const hashAfter = await dbHash();
results.push({ arm: "mongo-read-only", want: "sukaan_ab_mongo dbHash unchanged", before: hashBefore, after: hashAfter, asStated: hashBefore.md5 === hashAfter.md5 });

const ok = results.every((r) => r.asStated);
const proof = { proof: "p2-04-read-reference", verdict: ok ? "AS-STATED" : "NOT-AS-STATED", pinnedRef, mainRef, pinnedIdentity: idPinned, results };
fs.writeFileSync(path.join(OUT, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
console.log(JSON.stringify(proof, null, 2));
process.exit(ok ? 0 : 1);
