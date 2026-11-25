#!/usr/bin/env node
/*
 * Q1b's GATE: the per-attempt cost of a losing money attempt, idle and under the load the OWNER
 * NAMED - "the gate's own five-shard whole-suite run" (18:15, 25 November 2026).
 *
 * WHY A SANDWICH AND NOT TWO NUMBERS. The owner's own third explanation for Q1's 2-of-20 versus
 * 20-of-20 was the machine: two numbers taken at two times are a comparison between two boxes
 * unless something holds the box still. So the arms are IDLE - LOADED - IDLE, the same sampler
 * file in all three, and the second idle arm is the control that says whether the box drifted
 * while we measured. Without it, "the load tripled the attempt cost" is exactly the claim the
 * owner refused to accept about the budget.
 *
 * WHY THE LOAD IS A COMMAND AND NOT A CONDITION. A number taken beside "a busy machine" cannot be
 * checked by anybody else. This one is taken beside `node scripts/suite-shards.js --shards=4`,
 * which is the gate's own run: four cost-balanced buckets plus the one file that gets a shard to
 * itself - five shards. Anyone can recreate it on any machine.
 *
 * WHAT IS PROVED, NOT ARGUED:
 *   1. THE LOAD WAS REALLY THERE. The loaded arm is polled every two seconds: the load process
 *      alive, and the machine's node process count above the idle baseline measured in arm 1. A
 *      poll that finds the load gone VOIDS the arm. A worker told one word looks exactly like a
 *      worker told everything - so the channel is measured, not assumed.
 *   2. THE WINDOW MEASURES THE ATTEMPT. The plant arm inserts a known sleep INSIDE the attempt
 *      body - a patch to the sampler, hashed before and restored in a `finally` - and the measured
 *      p50 must move by about that much. A window that does not move when the attempt gets slower
 *      is not measuring the attempt, whatever numbers it prints.
 *   3. EVERY SAMPLE OBSERVED SOMETHING. An arm where a sample produced no write conflict is VOID,
 *      not slower. Q1's standing rule: a failure that skips its own observation is no observation.
 *
 * THE VERDICT IS AVAILABLE BOTH WAYS and is proved both ways: `--prove` feeds synthetic arms
 * through the same `judge()` this run uses and requires it to say PASS on a clean report and FAIL
 * on each defect in turn. The exit code and Q1B-ATTEMPT-COST.json always agree.
 *
 * It decides NOTHING about Q1's open budget number. `maxAttempts: 1` means no retry and no backoff
 * is inside the measured window, so this figure is a property of the system and is an INPUT to
 * that decision, which is the owner's.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const API = path.resolve(import.meta.dirname, "..", "..");
const TS_NODE = path.join(API, "node_modules", "ts-node", "dist", "bin.js");
const OUT_DIR = process.env.Q1B_OUT_DIR || path.join(os.tmpdir(), "q1b-attempt-cost");
const VERDICT_AT = path.join(OUT_DIR, "Q1B-ATTEMPT-COST.json");
const SAMPLER = path.join(API, "scripts", "q1b", "measure-attempt-cost.ts");

const PROBE_PORT = Number(process.env.Q1B_PROBE_PORT || 27233);
const LOAD_PORT = Number(process.env.Q1B_LOAD_PORT || 27235);
const SAMPLES = Number(process.env.Q1B_SAMPLES || 20);
const PLANT_SAMPLES = Number(process.env.Q1B_PLANT_SAMPLES || 5);
const PLANT_MS = 500;
const PLANT_MIN_DELTA_MS = 400; /* the sleep is 500; 400 leaves room for nothing but noise */
const LOAD_START_TIMEOUT_MS = 180_000;

const url = (port) => `mongodb://127.0.0.1:${port}/?replicaSet=rs0&directConnection=true`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.log(`[q1b] ${new Date().toISOString().slice(11, 19)} ${m}`);

/* ---------------------------------------------------------------- the verdict, in one function */

export const judge = (r) => {
  const reasons = [];
  const arms = r.arms ?? {};
  for (const [name, arm] of Object.entries(arms)) {
    if (!arm) reasons.push(`arm ${name} produced no report at all`);
    else if (arm.void) reasons.push(`arm ${name} is VOID: ${arm.voidReason}`);
  }
  const ev = r.loadEvidence ?? {};
  if (!ev.polls || ev.polls < 3) reasons.push("the loaded arm was not polled enough times to prove the load was there");
  if (ev.pollsWithLoadGone > 0) reasons.push(`the load was gone on ${ev.pollsWithLoadGone} of ${ev.polls} polls: the loaded arm measured an unknown load`);
  if (!(ev.minNodeProcesses > (ev.idleBaselineNodeProcesses ?? Infinity)))
    reasons.push(`the machine never showed more node processes under load (min ${ev.minNodeProcesses}) than idle (${ev.idleBaselineNodeProcesses}): the load is not proved`);

  const p = r.plant ?? {};
  if (typeof p.deltaMs !== "number") reasons.push("the plant produced no delta: the window was never proved to measure the attempt");
  else if (p.deltaMs < PLANT_MIN_DELTA_MS)
    reasons.push(`the plant moved the measured p50 by only ${p.deltaMs} ms against an inserted ${PLANT_MS} ms: the window does not measure the attempt`);

  const d = r.drift ?? {};
  if (d.exceeded) reasons.push(`the two idle arms disagree (${d.beforeP50} ms then ${d.afterP50} ms, allowed ${d.allowed} ms): the box drifted, so the loaded number cannot be attributed to the load`);

  return { pass: reasons.length === 0, reasons };
};

/* ------------------------------------------------------------------------------ proving mode */

const clean = () => ({
  arms: {
    "idle-before": { void: false, perAttemptMs: { p50: 12.7 } },
    loaded: { void: false, perAttemptMs: { p50: 90.0 } },
    "idle-after": { void: false, perAttemptMs: { p50: 14.0 } },
    plant: { void: false, perAttemptMs: { p50: 520.0 } },
  },
  loadEvidence: { polls: 30, pollsWithLoadGone: 0, minNodeProcesses: 12, idleBaselineNodeProcesses: 4 },
  plant: { deltaMs: 507.3 },
  drift: { beforeP50: 12.7, afterP50: 14.0, allowed: 38.1, exceeded: false },
});

if (process.argv.includes("--prove")) {
  const cases = [
    ["a clean report", clean(), true],
    ["a VOID arm", (() => { const r = clean(); r.arms.loaded = { void: true, voidReason: "3 of 20 produced no conflict" }; return r; })(), false],
    ["a missing arm", (() => { const r = clean(); r.arms.loaded = null; return r; })(), false],
    ["the load gone on one poll", (() => { const r = clean(); r.loadEvidence.pollsWithLoadGone = 1; return r; })(), false],
    ["the load never visible", (() => { const r = clean(); r.loadEvidence.minNodeProcesses = 4; return r; })(), false],
    ["too few polls", (() => { const r = clean(); r.loadEvidence.polls = 2; return r; })(), false],
    ["a plant that did not move the window", (() => { const r = clean(); r.plant.deltaMs = 3.1; return r; })(), false],
    ["no plant at all", (() => { const r = clean(); r.plant = {}; return r; })(), false],
    ["the box drifting between the idle arms", (() => { const r = clean(); r.drift.exceeded = true; return r; })(), false],
  ];
  let bad = 0;
  for (const [name, report, wantPass] of cases) {
    const got = judge(report);
    const ok = got.pass === wantPass;
    if (!ok) bad += 1;
    console.log(`${ok ? "OK  " : "BAD "} ${name}: wanted ${wantPass ? "PASS" : "FAIL"}, got ${got.pass ? "PASS" : "FAIL"}${got.pass ? "" : ` - ${got.reasons[0]}`}`);
  }
  console.log(JSON.stringify({ prove: "judge()", cases: cases.length, wrong: bad, pass: bad === 0 }, null, 2));
  process.exit(bad === 0 ? 0 : 1);
}

/* ------------------------------------------------------------------------------- the machinery */

const mongo = (action, port, dbpath) => {
  const res = spawnSync(process.execPath, [TS_NODE, "--transpile-only", path.join(API, "scripts", "golden-master", "local-mongo.ts"), action], {
    cwd: API,
    env: { ...process.env, GM_MONGO_PORT: String(port), GM_MONGO_DBPATH: dbpath },
    encoding: "utf8",
    timeout: 120_000,
  });
  return { status: res.status, out: `${res.stdout ?? ""}${res.stderr ?? ""}`.trim() };
};

const nodeProcessCount = () => {
  const res = spawnSync("tasklist", ["/FI", "IMAGENAME eq node.exe", "/FO", "CSV", "/NH"], { encoding: "utf8" });
  const lines = (res.stdout ?? "").split("\n").filter((l) => l.toLowerCase().includes("node.exe"));
  return lines.length;
};

const runArm = (arm, samples, extraEnv = {}) => {
  const out = path.join(OUT_DIR, `arm-${arm}.json`);
  const child = spawn(process.execPath, [TS_NODE, "-r", "tsconfig-paths/register", "--transpile-only", SAMPLER], {
    cwd: API,
    env: { ...process.env, ...extraEnv, Q1B_PROBE_URL: url(PROBE_PORT), Q1B_OUT: out, Q1B_ARM: arm, Q1B_SAMPLES: String(samples) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let text = "";
  child.stdout.on("data", (d) => (text += d));
  child.stderr.on("data", (d) => (text += d));
  return new Promise((resolve) => {
    child.on("exit", (code) => {
      let report = null;
      try { report = JSON.parse(fs.readFileSync(out, "utf8")); } catch { report = null; }
      resolve({ arm, exit: code, report, log: text.slice(-4000), reportAt: out });
    });
  });
};

const main = async () => {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const samplerHashBefore = spawnSync("git", ["hash-object", SAMPLER], { encoding: "utf8" }).stdout.trim();
  const started = new Date().toISOString();
  const arms = {};
  const notes = [];
  let loadEvidence = { polls: 0, pollsWithLoadGone: 0, minNodeProcesses: null, idleBaselineNodeProcesses: null, maxNodeProcesses: null };
  let loadRun = null;
  let plant = {};

  const probeDb = path.join(os.tmpdir(), "q1b-probe-mongo");
  const loadDb = path.join(os.tmpdir(), "q1b-load-mongo");

  try {
    log(`probe mongod up on ${PROBE_PORT}`);
    const upProbe = mongo("up", PROBE_PORT, probeDb);
    if (upProbe.status !== 0) throw new Error(`the probe mongod would not start: ${upProbe.out.slice(-500)}`);
    log(`load mongod up on ${LOAD_PORT}`);
    const upLoad = mongo("up", LOAD_PORT, loadDb);
    if (upLoad.status !== 0) throw new Error(`the load mongod would not start: ${upLoad.out.slice(-500)}`);

    /* ---- ARM 1: IDLE, and the baseline for what "no load" looks like on this box */
    const idleCounts = [];
    const sampleIdle = setInterval(() => idleCounts.push(nodeProcessCount()), 2000);
    log(`arm idle-before: ${SAMPLES} samples`);
    arms["idle-before"] = (await runArm("idle-before", SAMPLES)).report;
    clearInterval(sampleIdle);
    loadEvidence.idleBaselineNodeProcesses = idleCounts.length ? Math.max(...idleCounts) : nodeProcessCount();
    log(`idle-before p50 ${arms["idle-before"]?.perAttemptMs?.p50} ms; idle node processes at most ${loadEvidence.idleBaselineNodeProcesses}`);

    /* ---- ARM 2: UNDER THE GATE'S OWN FIVE-SHARD RUN */
    const shardOut = path.join(OUT_DIR, "suite-shards");
    const loadCmd = ["scripts/suite-shards.js", "--shards=4", `--out=${shardOut}`];
    log(`starting the load: node ${loadCmd.join(" ")}`);
    const loadStartedAt = new Date().toISOString();
    const load = spawn(process.execPath, loadCmd, {
      cwd: API,
      env: { ...process.env, TIER2_INDEX_TEST_URL: url(LOAD_PORT), ASSOC_MONGO_TEST_URL: url(LOAD_PORT) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let loadText = "";
    let loadExit = null;
    load.stdout.on("data", (d) => (loadText += d));
    load.stderr.on("data", (d) => (loadText += d));
    load.on("exit", (code) => (loadExit = code));

    const waitStart = Date.now();
    let seen = 0;
    while (Date.now() - waitStart < LOAD_START_TIMEOUT_MS) {
      await sleep(2000);
      if (loadExit !== null) break;
      if (nodeProcessCount() > loadEvidence.idleBaselineNodeProcesses) { seen += 1; if (seen >= 2) break; }
    }
    notes.push(`the load was observed above the idle process baseline after ${Math.round((Date.now() - waitStart) / 1000)}s`);
    log(`load observed; arm loaded: ${SAMPLES} samples`);

    const counts = [];
    let gone = 0;
    const poll = setInterval(() => {
      counts.push(nodeProcessCount());
      if (loadExit !== null) gone += 1;
    }, 2000);
    arms.loaded = (await runArm("loaded", SAMPLES)).report;
    clearInterval(poll);
    loadEvidence = {
      ...loadEvidence,
      polls: counts.length,
      pollsWithLoadGone: gone,
      minNodeProcesses: counts.length ? Math.min(...counts) : null,
      maxNodeProcesses: counts.length ? Math.max(...counts) : null,
    };
    log(`loaded p50 ${arms.loaded?.perAttemptMs?.p50} ms; node processes ${loadEvidence.minNodeProcesses}-${loadEvidence.maxNodeProcesses}, load gone on ${gone} of ${counts.length} polls`);

    /* The load has served its purpose. It is stopped, and that is said rather than left to look
     * like a completed gate run: its OWN verdict is not Q1b's verdict and is not taken here. */
    if (loadExit === null) {
      spawnSync("taskkill", ["/PID", String(load.pid), "/T", "/F"], { encoding: "utf8" });
      await sleep(3000);
    }
    let shardVerdict = null;
    try { shardVerdict = JSON.parse(fs.readFileSync(path.join(shardOut, "verdict.json"), "utf8")); } catch { shardVerdict = null; }
    loadRun = {
      command: `node ${loadCmd.join(" ")}`,
      startedAt: loadStartedAt,
      stoppedAfterTheArm: loadExit === null,
      exit: loadExit,
      ownVerdictTaken: !!shardVerdict,
      ownVerdict: shardVerdict ? { pass: shardVerdict.pass, files: shardVerdict.files ?? null } : "not taken: the load was stopped once the arm had its samples, so this run is a LOAD and not a gate verdict",
      tail: loadText.slice(-1500),
    };

    /* ---- ARM 3: IDLE AGAIN - the control on the box itself */
    await sleep(10_000);
    log(`arm idle-after: ${SAMPLES} samples`);
    arms["idle-after"] = (await runArm("idle-after", SAMPLES)).report;
    log(`idle-after p50 ${arms["idle-after"]?.perAttemptMs?.p50} ms`);

    /* ---- ARM 4: THE PLANT - a known sleep inside the attempt body, restored in finally */
    const original = fs.readFileSync(SAMPLER, "utf8");
    const ANCHOR = "async (tx) => claimBooksRepost(tx, A), { client: prisma, maxAttempts: 1 }); /* Q1B-PLANT-ANCHOR */";
    if (!original.includes(ANCHOR)) throw new Error("the plant anchor is not in the sampler: refusing to plant blind");
    try {
      const planted = original.replace(
        ANCHOR,
        `async (tx) => { await wait(${PLANT_MS}); return claimBooksRepost(tx, A); }, { client: prisma, maxAttempts: 1 }); /* Q1B-PLANT-ANCHOR */`,
      );
      fs.writeFileSync(SAMPLER, planted);
      const plantedHash = spawnSync("git", ["hash-object", SAMPLER], { encoding: "utf8" }).stdout.trim();
      log(`arm plant: ${PLANT_SAMPLES} samples with ${PLANT_MS} ms inserted inside the attempt (sampler now ${plantedHash.slice(0, 8)})`);
      arms.plant = (await runArm("plant", PLANT_SAMPLES)).report;
      const base = arms["idle-after"]?.perAttemptMs?.p50 ?? arms["idle-before"]?.perAttemptMs?.p50 ?? null;
      const got = arms.plant?.perAttemptMs?.p50 ?? null;
      plant = {
        insertedMs: PLANT_MS,
        requiredDeltaMs: PLANT_MIN_DELTA_MS,
        baselineP50: base,
        plantedP50: got,
        deltaMs: base !== null && got !== null ? Number((got - base).toFixed(1)) : null,
        samplerHashWhilePlanted: plantedHash,
      };
    } finally {
      fs.writeFileSync(SAMPLER, original);
      const after = spawnSync("git", ["hash-object", SAMPLER], { encoding: "utf8" }).stdout.trim();
      plant.samplerRestored = after === samplerHashBefore;
      plant.samplerHashBefore = samplerHashBefore;
      plant.samplerHashAfter = after;
      if (!plant.samplerRestored) notes.push("THE SAMPLER WAS NOT RESTORED - the working tree is dirty and that is said here first");
    }
  } catch (err) {
    notes.push(`the run threw: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    const d1 = mongo("down", PROBE_PORT, probeDb);
    const d2 = mongo("down", LOAD_PORT, loadDb);
    notes.push(`probe mongod down exit ${d1.status}; load mongod down exit ${d2.status}`);
  }

  const beforeP50 = arms["idle-before"]?.perAttemptMs?.p50 ?? null;
  const afterP50 = arms["idle-after"]?.perAttemptMs?.p50 ?? null;
  const allowed = beforeP50 === null ? null : Number(Math.max(beforeP50 * 3, beforeP50 + 25).toFixed(1));
  const drift = {
    beforeP50,
    afterP50,
    allowed,
    exceeded: beforeP50 === null || afterP50 === null ? true : afterP50 > allowed,
    why: "if the box is not the same box after the load as before it, the loaded number cannot be attributed to the load",
  };

  const report = {
    question: "what does ONE losing money attempt cost - idle, and under the load the owner named?",
    ticket: "Q1b",
    theLoad: "node scripts/suite-shards.js --shards=4 - the gate's own five-shard whole-suite run, named by the owner at 18:15 so the number is one somebody else can recreate",
    startedAt: started,
    endedAt: new Date().toISOString(),
    notes,
    arms,
    loadEvidence,
    loadRun,
    plant,
    drift,
    decidesNothingAbout: "Q1's budget number, which is open with the owner. maxAttempts is 1 here, so no retry and no backoff is inside the measured window",
  };
  const verdict = judge(report);
  report.pass = verdict.pass;
  report.reasons = verdict.reasons;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(VERDICT_AT, JSON.stringify(report, null, 2));
  console.log(`\n[q1b] verdict at ${VERDICT_AT}`);
  console.log(JSON.stringify({ pass: report.pass, reasons: report.reasons, idleBefore: beforeP50, loaded: arms.loaded?.perAttemptMs ?? null, idleAfter: afterP50, plantDelta: plant.deltaMs }, null, 2));
  process.exit(report.pass ? 0 : 1);
};

main().catch((e) => { console.error(e); process.exit(3); });
