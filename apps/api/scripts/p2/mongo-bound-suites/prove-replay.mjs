#!/usr/bin/env node
/*
 * P2-04 (issue #102) - PROVE THAT A RECORDING OF ARM A, REPLAYED, IS A REFERENCE THE UNCHANGED
 * COMPARATOR CAN PASS AND FAIL AGAINST (the owner's ruling of 6 December: reads after deletion are
 * judged against recordings; the pinned legacy app is only the generator).
 *
 *   node apps/api/scripts/p2/mongo-bound-suites/prove-replay.mjs <out-dir> [<generator-api-dir>]
 *
 * <generator-api-dir> is the apps/api of the tree that GENERATES (in a deletion PR: the pinned
 * worktree; default: this tree). The m1c lane (six admin/buildings reads; sukaan_ab_mongo /
 * sukaan_pg_ab) is run through scripts/ab-comparator/run.ts, unmodified:
 *
 *   generate  A = record-replay.mjs record, in front of the generator's harness on MongoDB;
 *             B = this tree's harness on PostgreSQL. Want exit 0, PASS, and a recording whose
 *             header names the generator's git sha and the fixture's dbHash.
 *   replay    the generator's harness and the recorder are STOPPED; A = record-replay.mjs replay of
 *             that file. Want exit 0, PASS: the reference needs no legacy app.
 *   plant     one recorded body is changed (a Building name in the GET /buildings list), asserted
 *             landed in the file; A = its replay. Want exit 1, FAIL, an undeclared difference naming
 *             the planted value.
 *   fixture   replay with --fixture-mongo against a recording whose fingerprint is not the
 *             fixture's. Want: replay refuses to start (exit 2).
 *   mongo-read-only  sukaan_ab_mongo's dbHash unchanged.
 *
 * Only processes this script starts are stopped, by their own PIDs. Verdict: exit code and
 * <out-dir>/replay-proof.json; 0 = every arm as stated, 1 = not, 2 = could not run.
 */
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fixtureFingerprint } from "./record-replay.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "../../..");
const OUT = path.resolve(process.argv[2] || (console.error("usage: prove-replay.mjs <out-dir> [<generator-api-dir>] --tag p2-pin/<group>/<yyyy-mm-dd>"), process.exit(2)));
const GEN = path.resolve(process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3] : API);
// #121: the recorder takes a PUSHED pin tag naming the generator's commit, never a bare sha.
const TAG = process.argv.includes("--tag") ? process.argv[process.argv.indexOf("--tag") + 1] : (console.error("prove-replay.mjs: --tag p2-pin/<group>/<yyyy-mm-dd> is required (#121)"), process.exit(2));
fs.mkdirSync(OUT, { recursive: true });
const MONGO_URL = process.env.M1C_MONGO_URL || "mongodb://127.0.0.1:27017/sukaan_ab_mongo";
const PG_URL = process.env.M1C_POSTGRES_URL || "postgresql://sukaan:sukaan@localhost:5432/sukaan_pg_ab";
const SECRET = "harness-only-not-a-secret-at-least-32-characters-long";
const P = { genMongo: 4795, mainPg: 4796, armA: 4797 };
const REC = path.join(OUT, "m1c.ndjson");
const started = [];
const results = [];
const say = (m) => console.error(`[prove-replay] ${m}`);
const genRef = execFileSync("git", ["rev-parse", "HEAD"], { cwd: GEN, encoding: "utf8" }).trim();

function stop(label) {
  for (let i = started.length - 1; i >= 0; i--) {
    if (label && started[i].label !== label) continue;
    const p = started.splice(i, 1)[0];
    try {
      if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore" });
      else process.kill(p.pid, "SIGTERM");
      say(`stopped PID ${p.pid} (${p.label})`);
    } catch { say(`PID ${p.pid} (${p.label}) had already exited`); }
  }
}
function cannot(why) {
  stop();
  fs.writeFileSync(path.join(OUT, "replay-proof.json"), JSON.stringify({ verdict: "CANNOT-ANSWER", why, results }, null, 2) + "\n");
  say(`CANNOT ANSWER: ${why}`);
  process.exit(2);
}
function launch(label, cwd, args, env) {
  const log = fs.openSync(path.join(OUT, `${label}.log`), "w");
  const c = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", log, log], windowsHide: true });
  started.push({ pid: c.pid, label, child: c });
  say(`started ${label}: PID ${c.pid}`);
  return c;
}
const TSN = ["-r", "ts-node/register/transpile-only", "-r", "tsconfig-paths/register"];
function harness(label, cwd, port, provider) {
  const env = { SUKAAN_DB: provider, HARNESS_PORT: String(port), JWT_SECRET_KEY: SECRET, TS_NODE_TRANSPILE_ONLY: "true", HARNESS_LANE: "", HARNESS_MOUNTS: "", HARNESS_PLANT_ROUTE: "" };
  if (provider === "mongo") env.DATABASE_URL = MONGO_URL; else Object.assign(env, { DATABASE_URL: PG_URL, DATABASE_URL_POSTGRES: PG_URL });
  return launch(label, cwd, [...TSN, "scripts/postgres-boot/serve-aggregate.ts"], env);
}
async function up(port, label) {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/__harness/identity`); if (r.status === 200) return; } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  cannot(`${label} on ${port} never answered; see ${OUT}/${label}.log`);
}
function compare(name) {
  const report = path.join(OUT, `${name}-report.json`);
  return new Promise((resolve) => {
    const c = launch(`${name}-comparator`, API, [...TSN, "scripts/ab-comparator/run.ts", `--report=${report}`], {
      AB_MONGO_BASE: `http://127.0.0.1:${P.armA}`, AB_POSTGRES_BASE: `http://127.0.0.1:${P.mainPg}`, AB_LANE: "",
      AB_MONGO_URL: MONGO_URL, AB_POSTGRES_URL: PG_URL, DATABASE_URL: MONGO_URL, JWT_SECRET_KEY: SECRET, TS_NODE_TRANSPILE_ONLY: "true",
    });
    c.on("exit", (code) => {
      started.splice(started.findIndex((s) => s.child === c), 1);
      resolve({ code, report: fs.existsSync(report) ? JSON.parse(fs.readFileSync(report, "utf8")) : null });
    });
  });
}
const sum = (j) => j && { verdict: j.verdict, readRoutes: j.routeTable?.readRoutes?.length ?? null, comparisons: j.coverage?.comparisons ?? null, undeclared: j.judgement?.unexpected ?? null };

const before = await fixtureFingerprint(MONGO_URL);
// ---- generate ----
harness("generator-mongo", GEN, P.genMongo, "mongo");
harness("main-postgres", API, P.mainPg, "postgres");
await up(P.genMongo, "generator-mongo");
await up(P.mainPg, "main-postgres");
launch("recorder", API, [path.join(HERE, "record-replay.mjs"), "record", "--upstream", `http://127.0.0.1:${P.genMongo}`, "--port", String(P.armA), "--out", REC, "--tag", TAG, "--fixture-mongo", MONGO_URL], {});
await up(P.armA, "recorder");
const g = await compare("generate");
const header = JSON.parse(fs.readFileSync(REC, "utf8").split(/\r?\n/)[0]);
const recorded = fs.readFileSync(REC, "utf8").split(/\r?\n/).filter(Boolean).length - 1;
results.push({ arm: "generate", want: "exit 0, PASS; header names the generator's sha and the fixture md5", gotExit: g.code, report: sum(g.report), header, recordedAnswers: recorded,
  asStated: g.code === 0 && g.report?.verdict === "PASS" && header.pinnedRef === TAG && header.pinnedSha === genRef && header.fixture?.md5 === before.md5 });
stop("recorder");
stop("generator-mongo");

// ---- replay ----
launch("replay", API, [path.join(HERE, "record-replay.mjs"), "replay", "--file", REC, "--port", String(P.armA), "--fixture-mongo", MONGO_URL], {});
await up(P.armA, "replay");
const r = await compare("replay");
results.push({ arm: "replay", want: "exit 0, PASS with no legacy app behind arm A", gotExit: r.code, report: sum(r.report), legacyAppRunning: started.some((s) => s.label === "generator-mongo"),
  asStated: r.code === 0 && r.report?.verdict === "PASS" && !started.some((s) => s.label === "generator-mongo") });
stop("replay");

// ---- plant: change a Building name in the recorded GET /buildings list ----
const PLANTED = path.join(OUT, "m1c-planted.ndjson");
const lines = fs.readFileSync(REC, "utf8").split(/\r?\n/).filter(Boolean);
let plantedFrom = null;
const out = lines.map((l, i) => {
  if (i === 0 || plantedFrom) return l;
  const row = JSON.parse(l);
  if (!/^GET \/api\/v1\/admin\/buildings(\?| )/.test(row.key)) return l;
  const body = Buffer.from(row.body, "base64").toString("utf8");
  const m = /"name":"([^"]+)"/.exec(body);
  if (!m) return l;
  plantedFrom = m[1];
  row.body = Buffer.from(body.replace(`"name":"${m[1]}"`, `"name":"${m[1]} PLANTED"`), "utf8").toString("base64");
  return JSON.stringify(row);
});
fs.writeFileSync(PLANTED, out.join("\n") + "\n");
const landed = plantedFrom && fs.readFileSync(PLANTED, "utf8").length !== fs.readFileSync(REC, "utf8").length;
if (!landed) cannot("the plant did not land in the recording");
launch("replay-planted", API, [path.join(HERE, "record-replay.mjs"), "replay", "--file", PLANTED, "--port", String(P.armA)], {});
await up(P.armA, "replay-planted");
const pl = await compare("plant");
const named = (pl.report?.judgement?.unexpected ?? []).some((u) => u.includes(plantedFrom)) || JSON.stringify(pl.report?.differences ?? "").includes("PLANTED");
results.push({ arm: "plant", want: "exit 1, FAIL, an undeclared difference on the planted Building", plantedFrom, gotExit: pl.code, report: sum(pl.report), named,
  asStated: pl.code === 1 && pl.report?.verdict === "FAIL" && named });
stop("replay-planted");

// ---- fixture: a recording over another fixture refuses to replay ----
const WRONG = path.join(OUT, "m1c-wrong-fixture.ndjson");
const h2 = { ...header, fixture: { ...header.fixture, md5: "0".repeat(32) } };
fs.writeFileSync(WRONG, [JSON.stringify(h2), ...lines.slice(1)].join("\n") + "\n");
const wf = await new Promise((resolve) => {
  const c = launch("replay-wrong-fixture", API, [path.join(HERE, "record-replay.mjs"), "replay", "--file", WRONG, "--port", String(P.armA), "--fixture-mongo", MONGO_URL], {});
  const t = setTimeout(() => resolve(null), 30000);
  c.on("exit", (code) => { clearTimeout(t); started.splice(started.findIndex((s) => s.child === c), 1); resolve(code); });
});
results.push({ arm: "fixture", want: "replay refuses to start, exit 2", gotExit: wf, asStated: wf === 2 });
stop();

const after = await fixtureFingerprint(MONGO_URL);
results.push({ arm: "mongo-read-only", before: before.md5, after: after.md5, asStated: before.md5 === after.md5 });
const ok = results.every((x) => x.asStated);
const proof = { proof: "p2-04-replay", verdict: ok ? "AS-STATED" : "NOT-AS-STATED", generatorRef: genRef, recording: path.basename(REC), results };
fs.writeFileSync(path.join(OUT, "replay-proof.json"), JSON.stringify(proof, null, 2) + "\n");
console.log(JSON.stringify(proof, null, 2));
process.exit(ok ? 0 : 1);
