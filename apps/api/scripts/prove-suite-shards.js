#!/usr/bin/env node
/*
 * THE PROOF THAT `scripts/suite-shards.js` CAN FAIL. Run it after touching that gate.
 *
 * The house rule is that a new gate is proved BOTH WAYS - green on clean code, red on a planted
 * fault - and that the proof is itself executable in place. A proof kept in a scratchpad is the same
 * bug as the golden-master test that lived under `scripts/`, matched no glob, ran nowhere and
 * reported nothing (see vitest.config.ts). So it lives here, beside the gate it proves.
 *
 * It plants one single string substitution at a time, runs the real gate, then restores the file it
 * touched and CHECKS THE RESTORE BY HASH. Nothing is left behind. The gate is run with its
 * `--only=src/lib` hatch - eight test files instead of 314 - so the whole proof costs under a minute
 * instead of twenty-five. That hatch can never yield a pass (the gate forces `pass: false` whenever
 * it is used), so what each plant reads is the per-shard verdict in the `broken` field and the
 * coverage lists, which stay truthful.
 *
 * THE BASELINE COMES FIRST. Before any plant the gate is run unplanted, and no shard may be faulty
 * and no file may be missing or duplicated. A plant that reddens an already-red run proves nothing.
 *
 * WHAT EACH PLANT IS FOR:
 *
 *   B  an ordinary failing test. Caught by either channel; the easy half.
 *   C  THE WHOLE REASON THIS GATE EXISTS - an unhandled rejection. The shard JSON says
 *      `success: true` with zero failed tests, and the only thing that knows is the exit code. This
 *      is item U's exact signature, and a gate reading the JSON alone calls it a pass.
 *   D  A HOLE IN THE GATE'S OWN PARTITION. Since the gate now partitions the suite itself rather
 *      than using vitest's `--shard`, the coverage check is what proves the partition. This plant
 *      drops one file from the deal and requires the gate to notice that it ran nowhere - the defence
 *      against a sharded gate going green by running less. Its victim is the gate itself.
 */
const { spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const GATE = path.join(__dirname, "suite-shards.js");
const TEST_VICTIM = path.join(ROOT, "src", "lib", "money-minor.test.ts");
const ONLY = "src/lib";
const OUT = path.join(os.tmpdir(), "prove-suite-shards");

const hash = (b) =>
  crypto.createHash("sha256").update(b).digest("hex").slice(0, 16);

const PLANTS = [
  {
    id: "B",
    what: "an ordinary failing test inside one shard",
    victim: TEST_VICTIM,
    find: "describe(",
    put: 'it("PLANTED failure", () => { expect(1).toBe(2); });\ndescribe(',
    wants: "a shard with failed tests, success false, and exit 1",
    ok: (v) =>
      v.broken.length > 0 &&
      v.shardResults.some((s) => s.failedTests > 0 && s.exit !== 0),
  },
  {
    id: "C",
    what: "ITEM U's SIGNATURE - an unhandled rejection: JSON green, exit 1",
    victim: TEST_VICTIM,
    find: "describe(",
    put:
      'it("PLANTED unhandled rejection", () => { void Promise.reject(new Error("PLANTED: nobody handles this")); expect(1).toBe(1); });\n' +
      "describe(",
    wants:
      "a shard whose JSON says success true and 0 failed, caught by its exit code ALONE",
    ok: (v) =>
      v.broken.length > 0 &&
      v.shardResults.some(
        (s) => s.exit !== 0 && s.success === true && s.failedTests === 0,
      ),
  },
  {
    id: "D",
    what: "A HOLE IN THE GATE'S OWN PARTITION - one file quietly dealt to no shard",
    victim: GATE,
    find: "rest.forEach((f, i) => buckets[i % SHARDS].push(f));",
    put: "rest.forEach((f, i) => { if (i > 0) buckets[i % SHARDS].push(f); });",
    wants:
      "the coverage check reporting a file that ran nowhere, with every shard itself still green",
    ok: (v) => v.missing.length === 1 && v.broken.length === 0,
  },
  /*
   * E AND F EXIST BECAUSE THE COMMIT MESSAGE CLAIMED THEM AND THE FILE DID NOT CONTAIN THEM.
   *
   * `6e1e18c` said of the skip rule: "The declaration is not a hatch - it cannot excuse a NON-mongo
   * file that skips, AND A PLANT PROVES THAT", and "Proved four ways". The committed PLANTS array
   * held B, C and D. Three of those four ways were established by hand and never again - which is the
   * fault this very file opens by naming: a proof kept in a scratchpad is the same bug as a test that
   * never runs. The gate's newest guard had no executable plant, and the message said it had one. An
   * independent review of the gate found it.
   *
   * Both plants run under `--only=src/lib --no-mongo`, so they also prove the declaration cannot
   * excuse them: the escape is ON and they are refused anyway.
   */
  {
    id: "E",
    what: "A PARTLY-SKIPPED NON-MONGO FILE - the hole the gate's own review found",
    victim: TEST_VICTIM,
    find: "describe(",
    put: 'it.skip("PLANTED skip", () => { expect(1).toBe(1); });\ndescribe(',
    wants:
      "the file reported as partly skipped AND refused, with --no-mongo set: a non-mongo file that " +
      "skips part of itself is a fault no declaration can excuse",
    ok: (v) =>
      v.broken.length > 0 &&
      (v.partlySkipped || []).some((q) => q.file === "src/lib/money-minor.test.ts" && q.skipped >= 1) &&
      v.broken.some((b) => b.includes("src/lib/money-minor.test.ts") && b.includes("SKIPPED")),
  },
  {
    id: "F",
    what: "A HOLLOW NON-MONGO FILE - claimed proved on 23 November, never planted",
    victim: TEST_VICTIM,
    find: "describe(",
    put: "describe.skip(",
    wants:
      "the file reported as hollow AND refused with --no-mongo set, naming it as not a mongo suite",
    ok: (v) =>
      v.broken.length > 0 &&
      (v.hollowFiles || []).some((h) => h.file === "src/lib/money-minor.test.ts" && h.mongo === false) &&
      v.broken.some((b) => b.includes("src/lib/money-minor.test.ts") && b.includes("RAN NOTHING")),
  },
];

/*
 * WHY THIS PROOF DECLARES `--no-mongo` (23 November 2026). The gate now refuses a test file that ran
 * nothing, and `--only=src/lib` happens to include `src/lib/counter-floor-survey.mongo.test.ts`,
 * which skips without a mongod. That made this proof's BASELINE unclean - correctly, and it stopped
 * the proof rather than letting four plants be judged against a baseline that already had a fault in
 * it. The declaration is the honest fix: this is a sixty-second plant-catching run over eight files,
 * not a coverage run, and it has never claimed to prove what the mongo suites prove. Setting
 * TIER2_INDEX_TEST_URL here instead would make the gate's own proof need a database to answer, which
 * is the opposite of what a proof should need.
 */
function runGate() {
  const r = spawnSync(
    process.execPath,
    [GATE, "--shards=4", `--out=${OUT}`, `--only=${ONLY}`, "--no-mongo"],
    {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  let verdict = null;
  try {
    verdict = JSON.parse(
      fs.readFileSync(path.join(OUT, "verdict.json"), "utf8"),
    );
  } catch {
    /* reported by the caller as a missing verdict */
  }
  return { exit: r.status, verdict };
}

console.log(
  `PROVING ${path.relative(ROOT, GATE)}  (gate run with --only=${ONLY})\n`,
);

/* ---- the baseline, before any plant ---- */
const base = runGate();
if (!base.verdict) {
  console.error(
    "BASELINE: the gate wrote no verdict.json. The proof cannot proceed.",
  );
  process.exit(2);
}
console.log("BASELINE (nothing planted)");
console.log(
  `  shards run     : ${base.verdict.shardResults.map((s) => `${s.label}=${s.exit}`).join("  ")}`,
);
console.log(`  shard faults   : ${JSON.stringify(base.verdict.broken)}`);
console.log(
  `  coverage       : ${base.verdict.ranFiles}/${base.verdict.expectedFiles} files, missing ${base.verdict.missing.length}, duplicated ${base.verdict.duplicated.length}`,
);
console.log(
  `  gate exit      : ${base.exit}   (1 by design: --only can never be a pass)`,
);
if (base.verdict.broken.length !== 0) {
  console.error(
    "BASELINE NOT CLEAN: a shard was already faulty, so no plant below would prove anything.",
  );
  process.exit(2);
}
if (base.verdict.missing.length !== 0 || base.verdict.duplicated.length !== 0) {
  console.error(
    "BASELINE NOT CLEAN: the unplanted partition already has a hole or a duplicate.",
  );
  process.exit(2);
}
if (base.verdict.pass !== false) {
  console.error(
    "BASELINE WRONG: a run using --only reported a pass. That hatch must never be green.",
  );
  process.exit(2);
}
console.log(
  "  BASELINE CLEAN: every shard green in both channels, and the partition exactly covers the filtered suite.\n",
);

/* ---- the plants ---- */
let caught = 0;
for (const p of PLANTS) {
  const original = fs.readFileSync(p.victim);
  const originalHash = hash(original);
  const text = original.toString("utf8");
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const hits = text.split(p.find).length - 1;
  if (hits !== 1) {
    console.error(
      `COULD NOT PLANT ${p.id}: the anchor ${JSON.stringify(p.find)} occurs ${hits} times in ${path.relative(ROOT, p.victim)}, not once.`,
    );
    continue;
  }

  fs.writeFileSync(p.victim, text.replace(p.find, p.put.split("\n").join(nl)));
  const r = runGate();
  fs.writeFileSync(p.victim, original);
  const restored = hash(fs.readFileSync(p.victim));

  const v = r.verdict;
  console.log(`PLANT ${p.id}  ${p.what}`);
  console.log(
    `  victim         : ${path.relative(ROOT, p.victim)}  sha256-16 ${originalHash}`,
  );
  console.log(`  wanted         : ${p.wants}`);
  console.log(`  gate exit      : ${r.exit}`);
  console.log(
    `  shard faults   : ${v ? JSON.stringify(v.broken) : "(no verdict written)"}`,
  );
  if (v) {
    for (const s of v.shardResults.filter(
      (x) => x.exit !== 0 || x.success === false || x.failedTests > 0,
    )) {
      console.log(
        `  the shard said : ${s.label}  exit=${s.exit} JSON success=${s.success} ` +
          `failedTests=${s.failedTests} failedSuites=${s.failedSuites}`,
      );
    }
    console.log(
      `  coverage       : ${v.ranFiles}/${v.expectedFiles} files run, missing ${JSON.stringify(v.missing)}`,
    );
    console.log(
      `  detail kept    : ${v.shardResults ? "yes, verdict.json still has every shard row" : "NO"}`,
    );
  }
  console.log(
    `  restored       : ${restored === originalHash ? `yes, byte-identical  sha256-16 ${restored}` : `NO  ${restored}`}`,
  );

  /*
   * THE REFUSAL MUST BE ATTRIBUTABLE TO THE PLANT, and until 24 November it was not. A peer session
   * found the hole and its demonstration is the whole argument: delete the gate's refusal-on-fault
   * branch entirely and this prover still reported "PLANTS CAUGHT: 5 of 5", while a real un-narrowed
   * run would have passed a suite with failing shards. Every prover run passes `--only`, the gate
   * checked that hatch FIRST, and so `r.exit === 1` was satisfied by the narrowing alone - a
   * tautology. The plants proved the gate DETECTS a fault and never that it REFUSES one.
   *
   * `gate-verdict.js` now checks a real fault BEFORE the hatch, so a refusal caused by the plant
   * carries the plant's own text and a refusal caused by the narrowing says so. This asserts which:
   * if the reason is the narrowing message, the gate did not refuse for our fault and the plant has
   * proved nothing.
   */
  const narrowed =
    typeof v?.reason === "string" && v.reason.includes("narrowed suite is never a pass");
  const attributed = Boolean(v) && !narrowed;
  const ok =
    Boolean(v) && r.exit === 1 && attributed && restored === originalHash && p.ok(v);
  console.log(
    `  refusal is for   : ${narrowed ? "*** THE --only HATCH, NOT THE PLANT ***" : "the planted fault"}`,
  );
  console.log(
    `  ${ok ? "CAUGHT" : "*** HOLE: THE GATE DID NOT CATCH THIS ***"}\n`,
  );
  if (ok) caught += 1;
}

console.log(`PLANTS CAUGHT: ${caught} of ${PLANTS.length}`);
if (caught !== PLANTS.length) {
  console.error(
    "THE GATE HAS A HOLE. Do not trust a green suite-shards run until this passes.",
  );
  process.exit(1);
}
console.log(
  "The gate fails when it should, and every file it touched is back exactly as it was.",
);
