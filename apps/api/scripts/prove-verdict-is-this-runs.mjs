#!/usr/bin/env node
/**
 * THE OWNER'S FINDING OF 25 NOVEMBER 2026, 05:10, AND ITS PROOF.
 *
 *   "`verdict.json` is deleted at the start of every run. A crash leaving the previous run's
 *    verdict standing means the gate can answer `pass: true` about a run that never happened - and
 *    Lane 1's whole claim is *every gate gives the same verdict*."
 *
 * THE CLAIM THIS PROVES, in one sentence, because the plant has to be on the side of it:
 *
 *   "After a death that bypasses `fail()`, no verdict survives in OUT - so the PREVIOUS run's
 *    `pass: true` can never be read as THIS run's answer."
 *
 * So the plant is a death that bypasses `fail()`. `fail()` is not the gap: it writes
 * `pass: false` on every controlled refusal, and it did so before this fix too. The gap is the
 * UNCONTROLLED death - a crash, a kill, a machine that slept - and the only honest plant for that
 * sentence is an uncontrolled death.
 *
 * AND IT IS KILLED ON A CONDITION, NOT ON A TIMER. The child is killed the moment it prints
 * `Reports in <OUT>`, which `suite-shards.js` emits AFTER the removal and BEFORE any verdict is
 * written. A timer would sometimes land before the removal and sometimes after the verdict, and a
 * proof that is sometimes about something else is not a proof.
 *
 * CASE 2 IS WHAT MAKES CASE 1 MEAN ANYTHING. The same scenario is run against the script as it
 * stood BEFORE the fix, read out of git rather than retyped, and it must leave the stale
 * `pass: true` standing. A guard that passes where the bug is absent has measured nothing.
 *
 *   node scripts/prove-verdict-is-this-runs.mjs
 *
 * Exit 0 = both cases behaved. 1 = one did not. 2 = the prover could not run.
 */
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(
  path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1"),
  "..",
);
const LIVE = path.join(ROOT, "scripts", "suite-shards.js");
const die = (why) => {
  console.error(`PROVER CANNOT RUN: ${why}`);
  process.exit(2);
};
if (!fs.existsSync(LIVE)) die(`no suite-shards.js at ${LIVE}`);

/* The pre-fix script is read out of git, never retyped: a hand-copy of the old version would be a
 * claim about what it used to do rather than a measurement of it.
 *
 * AND THE PATH IS `HEAD:./scripts/...`, NOT `HEAD:scripts/...`. In `git show`, a bare path resolves
 * from the REPOSITORY ROOT, which since the merge is the monorepo root - and that root has its own
 * `scripts/` directory. Measured here: the bare form fails with "path 'apps/api/scripts/
 * suite-shards.js' exists, but not 'scripts/suite-shards.js'", and it fails only because no file of
 * that name happens to sit at the root. Where one did, it would be read silently instead. The `./`
 * prefix resolves from the cwd, which is what was meant, and it is correct in a single-repository
 * checkout too. */
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "prove-verdict-"));
/*
 * THE 'BEFORE' COPY HAS TO LIVE IN `scripts/`, and the first run of this prover is why. It was
 * written into the temp scratch, and case 2 died with exit 1 before it ever reached the kill point,
 * so the case proved nothing - correctly reported as "the run ended on its own before the kill
 * point" rather than mistaken for a pass. The cause, measured: `suite-shards.js` line 69 is
 * `const ROOT = path.join(__dirname, "..")` and line 70 derives VITEST from it, so a copy run from
 * anywhere else looks for vitest in the wrong tree and refuses. The script's location IS part of
 * its input. So the copy goes beside the original, under a name nothing else collects, and is
 * removed in a `finally` whether the prover passes, fails or throws.
 */
const BEFORE = path.join(ROOT, "scripts", "__verdict-prover-before__.js");
try {
  const was = execFileSync("git", ["show", "HEAD:./scripts/suite-shards.js"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (/VERDICT_AT/.test(was))
    die("HEAD's scripts/suite-shards.js ALREADY carries the fix, so there is no 'before' to compare against and case 2 would be vacuous");
  fs.writeFileSync(BEFORE, was, "utf8");
} catch (e) {
  if (e?.status === 2) throw e;
  die(`could not read HEAD:./scripts/suite-shards.js (${e.message})`);
}

const cleanup = () => {
  try { fs.rmSync(BEFORE, { force: true }); } catch { /* reported by the check at the end */ }
  try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* scratch */ }
};
process.on("exit", cleanup);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { cleanup(); process.exit(2); });

const STALE = {
  pass: true,
  wholeSuiteTested: true,
  totalTests: 999999,
  reason: "STALE-PLANT: this verdict belongs to a run that is not the one being measured",
};

/** Plant a stale `pass: true` verdict, start the script, kill it the moment it is past the removal. */
function killAfterRemoval(script, label) {
  const out = path.join(scratch, label);
  fs.mkdirSync(out, { recursive: true });
  const at = path.join(out, "verdict.json");
  fs.writeFileSync(at, JSON.stringify(STALE, null, 2), "utf8");

  /* ASSERT THE PLANT LANDED, in the file the script will read, before believing any result:
   * a plant that failed to apply is indistinguishable from a guard that holds. */
  const planted = JSON.parse(fs.readFileSync(at, "utf8"));
  if (planted.pass !== true || !/STALE-PLANT/.test(planted.reason || ""))
    return { ok: false, why: "the stale verdict did not land, so the case proves nothing" };

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, `--out=${out}`, "--shards=4"], {
      cwd: ROOT,
      env: { ...process.env, CI: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let seen = "";
    let killed = false;
    let settled = false;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      resolve(r);
    };
    const guard = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
      finish({ ok: false, why: "the child never printed `Reports in`, so the kill point was never reached" });
    }, 240_000);

    const onText = (b) => {
      seen += String(b);
      /* The condition: this line is printed after the removal and before any verdict write. */
      if (!killed && seen.includes("Reports in ")) {
        killed = true;
        /* SIGKILL, so no handler, no flush, no `fail()` - which is the whole point of the case. */
        try { child.kill("SIGKILL"); } catch {}
      }
    };
    child.stdout.on("data", onText);
    child.stderr.on("data", onText);

    child.on("close", (code, signal) => {
      clearTimeout(guard);
      if (!killed)
        return finish({ ok: false, why: `the run ended on its own (code ${code}) before the kill point` });
      const exists = fs.existsSync(at);
      let verdict = null;
      if (exists) { try { verdict = JSON.parse(fs.readFileSync(at, "utf8")); } catch { verdict = "unparseable"; } }
      finish({ ok: true, killed: true, code, signal, exists, verdict, out });
    });
  });
}

const failures = [];

console.log("case 1: the fix - a SIGKILL past the removal must leave NO verdict behind");
const after = await killAfterRemoval(LIVE, "after");
if (!after.ok) failures.push(`case 1: ${after.why}`);
else if (after.exists)
  failures.push(
    `case 1: a verdict SURVIVED the kill - ${JSON.stringify(after.verdict)}. ` +
      "The previous run's answer is still readable as this run's.",
  );
else console.log(`  ok   killed by ${after.signal}; no verdict.json in ${after.out}`);

console.log("case 2: WITHOUT the fix, the same kill must leave the stale `pass: true` standing");
const before = await killAfterRemoval(BEFORE, "before");
if (!before.ok) failures.push(`case 2: ${before.why}`);
else if (!before.exists)
  failures.push(
    "case 2: the pre-fix script ALSO left no verdict, so case 1 measured nothing - the bug this " +
      "proves is not reproducible by this plant and the proof is vacuous",
  );
else if (before.verdict?.pass !== true || !/STALE-PLANT/.test(before.verdict?.reason || ""))
  failures.push(
    `case 2: a verdict survived but it is not the planted one (${JSON.stringify(before.verdict)}), ` +
      "so the case is not about the stale-verdict bug",
  );
else
  console.log(
    `  ok   killed by ${before.signal}; the stale verdict SURVIVED and still reads pass: true ` +
      "- which is the bug, reproduced",
  );

cleanup();
if (fs.existsSync(BEFORE)) {
  console.error(`PROVER CANNOT CONCLUDE: the 'before' copy is still on disk at ${BEFORE}`);
  process.exit(2);
}

console.log("");
if (failures.length) {
  for (const f of failures) console.log(`FAIL  ${f}`);
  console.log(`\n${failures.length} of 2 case(s) failed`);
  process.exit(1);
}
console.log("both cases behaved: a verdict in OUT is this run's, and without the fix it was not");
process.exit(0);
