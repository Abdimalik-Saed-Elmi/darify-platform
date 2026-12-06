#!/usr/bin/env node
/*
 * #121 - A RECORDING NAMES A PUSHED PIN TAG AND THE COMMIT ITS GENERATOR WAS MEASURED SERVING.
 *
 *   node prove-pin.mjs --tag p2-pin/<group>/<yyyy-mm-dd> --out <dir> [--pg <empty scratch db url>] [--port 47400]
 *
 * Run from a CLEAN tree whose HEAD the pushed tag names. Each arm starts its own processes and stops
 * them by THEIR OWN PIDs. The generator is this tree's harness (lane m1c, on an empty PostgreSQL
 * scratch database - the pin checks read no row); the recorder is record-replay.mjs record.
 *
 *   pushed      the pushed tag, clean generator: the recorder starts, records the identity it is asked
 *               for, and `record-replay.mjs check` on that recording exits 0.  Want: record starts, check 0.
 *   unpushed    a well-formed pin tag origin does not list.                 Want: record refuses, exit 2.
 *   bare-ref    the old `--ref <sha>`.                                        Want: record refuses, exit 2.
 *   moved       the pushed recording with its header's commit changed.       Want: check exit 1.
 *   dirty       the generator restarted with an untracked file in its apps/api (removed afterwards,
 *               asserted).                                                   Want: record refuses, exit 2.
 * The verdict is the exit code (0 = AS-STATED) and proof.json's `verdict`.
 */
import { spawn, spawnSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "../../..");
const RR = path.join(API, "scripts/p2/mongo-bound-suites/record-replay.mjs");
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const die = (m) => { console.error(`prove-pin: CANNOT ANSWER: ${m}`); process.exit(2); };
const TAG = arg("tag") || die("--tag is required");
const OUT = path.resolve(arg("out") || die("--out is required"));
const PG = arg("pg", "postgresql://sukaan:sukaan@localhost:5432/i121_boot");
let port = Number(arg("port", "47400"));
fs.mkdirSync(OUT, { recursive: true });
if (OUT.startsWith(path.resolve(API, "..", "..") + path.sep)) die("--out must be outside the repository: writing into it would make the generator's tree dirty");

const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: API, encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const started = [];

function startGenerator(p) {
  const log = [];
  const child = spawn(process.execPath, ["-r", "ts-node/register/transpile-only", "-r", "tsconfig-paths/register", "scripts/postgres-boot/serve-aggregate.ts"], {
    cwd: API,
    env: { ...process.env, SUKAAN_DB: "postgres", DATABASE_URL_POSTGRES: PG, HARNESS_PORT: String(p), HARNESS_LANE: "m1c", JWT_SECRET_KEY: "harness-only-not-a-secret-at-least-32-characters-long", TS_NODE_PROJECT: path.join(API, "tsconfig.json") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  started.push(child.pid);
  child.stdout.on("data", (d) => log.push(String(d)));
  child.stderr.on("data", (d) => log.push(String(d)));
  return { child, log, base: `http://127.0.0.1:${p}` };
}
async function waitFor(log, text, child, ms = 180000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (log.join("").includes(text)) return true;
    if (child.exitCode !== null) return false;
    await sleep(200);
  }
  return false;
}
const stop = async (child) => { if (child.exitCode === null) { try { process.kill(child.pid); } catch {} } for (let i = 0; i < 50 && child.exitCode === null; i++) await sleep(100); };

async function record(upstream, args, outFile) {
  const p = port++;
  const log = [];
  const child = spawn(process.execPath, [RR, "record", "--upstream", upstream, "--port", String(p), "--out", outFile, ...args], { cwd: API, stdio: ["ignore", "pipe", "pipe"] });
  started.push(child.pid);
  child.stdout.on("data", (d) => log.push(String(d)));
  child.stderr.on("data", (d) => log.push(String(d)));
  const listening = await waitFor(log, "[record-replay] recording", child, 30000);
  let asked = null;
  if (listening) {
    asked = {};
    for (const q of ["/__harness/identity", "/__harness/route-table"]) asked[q] = (await fetch(`http://127.0.0.1:${p}${q}`)).status;
    await sleep(300);
  }
  const exitedBy = child.exitCode;
  await stop(child);
  return { pid: child.pid, listening, exitCode: exitedBy, asked, log: log.join("").trim().split(/\r?\n/).slice(-3) };
}
const check = (file) => {
  const r = spawnSync(process.execPath, [RR, "check", "--file", file], { cwd: API, encoding: "utf8" });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch {}
  return { exitCode: r.status, verdict: json?.verdict ?? null, problems: json?.problems ?? null, stderr: r.stderr.trim().split(/\r?\n/).slice(-2) };
};

const results = [];
// ---- the generator, clean, at HEAD ----
const gen = startGenerator(port++);
if (!(await waitFor(gen.log, "LISTENING on", gen.child))) die(`the generator did not start: ${gen.log.join("").slice(-500)}`);
const genId = await (await fetch(`${gen.base}/__harness/identity`)).json();
if (genId.servingTree?.sha !== head || genId.servingTree?.dirty !== false) die(`the generator does not serve a clean ${head}: ${JSON.stringify(genId.servingTree)}`);

const recPushed = path.join(OUT, "pushed.recording.ndjson");
const pushed = await record(gen.base, ["--tag", TAG], recPushed);
const pushedCheck = check(recPushed);
results.push({ arm: "pushed", want: "record starts and records; check exit 0", record: pushed, check: pushedCheck, asStated: pushed.listening && pushed.exitCode === null && pushedCheck.exitCode === 0 && pushedCheck.verdict === "PASS" });

const unpushedTag = TAG.replace(/\d{4}-\d{2}-\d{2}$/, "1999-01-01");
const unpushed = await record(gen.base, ["--tag", unpushedTag], path.join(OUT, "unpushed.recording.ndjson"));
results.push({ arm: "unpushed", tag: unpushedTag, want: "record refuses, exit 2, origin does not list it", record: unpushed, asStated: !unpushed.listening && unpushed.exitCode === 2 && unpushed.log.join(" ").includes("origin does not list") });

const bare = await record(gen.base, ["--ref", head], path.join(OUT, "bare-ref.recording.ndjson"));
results.push({ arm: "bare-ref", want: "record refuses --ref, exit 2", record: bare, asStated: !bare.listening && bare.exitCode === 2 && bare.log.join(" ").includes("--ref is gone") });

const moved = path.join(OUT, "moved.recording.ndjson");
const lines = fs.readFileSync(recPushed, "utf8").split(/\r?\n/).filter(Boolean);
const h = JSON.parse(lines[0]);
h.pinnedSha = "0".repeat(40);
fs.writeFileSync(moved, [JSON.stringify(h), ...lines.slice(1)].join("\n") + "\n");
const movedCheck = check(moved);
results.push({ arm: "moved", want: "check exit 1 (the header's commit is not the tag's)", check: movedCheck, asStated: movedCheck.exitCode === 1 && movedCheck.verdict === "FAIL" });
await stop(gen.child);

// ---- the generator, DIRTY ----
const plantFile = path.join(API, "scripts", "p2", "lane-split", "dirty-tree-plant-121.txt");
fs.writeFileSync(plantFile, "an untracked file in the generator's apps/api (#121 prove-pin.mjs); removed after the arm\n");
const dgen = startGenerator(port++);
let dirtyArm;
try {
  if (!(await waitFor(dgen.log, "LISTENING on", dgen.child))) die("the dirty generator did not start");
  const dId = await (await fetch(`${dgen.base}/__harness/identity`)).json();
  const dirtyRec = await record(dgen.base, ["--tag", TAG], path.join(OUT, "dirty.recording.ndjson"));
  dirtyArm = { arm: "dirty", want: "record refuses, exit 2, DIRTY", generatorStated: { sha: dId.servingTree?.sha, dirty: dId.servingTree?.dirty, dirtyPaths: dId.servingTree?.dirtyPaths }, record: dirtyRec, asStated: dId.servingTree?.dirty === true && !dirtyRec.listening && dirtyRec.exitCode === 2 && dirtyRec.log.join(" ").includes("DIRTY") };
} finally {
  await stop(dgen.child);
  fs.rmSync(plantFile, { force: true });
}
const cleanAgain = execFileSync("git", ["status", "--porcelain", "--untracked-files=all", "--", "."], { cwd: API, encoding: "utf8" }).trim();
dirtyArm.plantRemoved = !fs.existsSync(plantFile) && cleanAgain === "";
dirtyArm.asStated = dirtyArm.asStated && dirtyArm.plantRemoved;
results.push(dirtyArm);

const header = JSON.parse(fs.readFileSync(recPushed, "utf8").split(/\r?\n/)[0]);
const ok = results.every((r) => r.asStated);
const proof = { tool: "scripts/p2/lane-split/prove-pin.mjs (#121)", verdict: ok ? "AS-STATED" : "NOT AS STATED", tag: TAG, generatorHead: head, recordingHeader: header, processesStarted: started, results };
fs.writeFileSync(path.join(OUT, "pin-proof.json"), JSON.stringify(proof, null, 2) + "\n");
console.log(JSON.stringify({ verdict: proof.verdict, arms: results.map((r) => `${r.arm}: ${r.asStated ? "as stated" : "NOT as stated"}`) }, null, 2));
process.exit(ok ? 0 : 1);
