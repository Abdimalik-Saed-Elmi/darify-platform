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
 *
 * THE REAL-POSTGRES DECLARATION (issue #111). `--no-postgres` excuses a wholly skipped
 * `*.postgres.test.ts` only if it is registered with its URL variable AND that variable is unset. Each
 * arm below is one half of that sentence, proved on the real gate:
 *
 *   E  a PLAIN test file that skips everything, with BOTH declarations made. Still a fault: neither
 *      declaration may excuse a file outside its own kind ("RAN NOTHING" is not weakened).
 *   F  a `*.postgres.test.ts` that skips but is NOT registered, declared. Still a fault.
 *   G  the registered ledger-totals suite, URL unset, NOT declared. A fault (this was main's red).
 *   H  CONTROL - the same, declared. Excused, and listed by name in declaredPostgresSkips. Without
 *      this arm the three above could all be red for some other reason.
 *   I  the registered suite made to skip while its URL IS SET (CI's case), declared. A fault: a
 *      declaration excuses a missing database, never a suite that was given one and tested nothing.
 *      The URL points at port 1 and is never dialled - the planted suite skips before any connection.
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
const PG_SUITE = path.join(ROOT, "src", "services", "books", "ledger-totals.postgres.test.ts");
const PG_ONLY = "ledger-totals.postgres";
const SKIPPING =
  'import { describe, it } from "vitest";\ndescribe.skip("PLANTED i111: skips everything", () => { it("never runs", () => {}); });\n';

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
  {
    id: "E",
    what: "a PLAIN test file that skips everything, with --no-mongo AND --no-postgres declared",
    create: path.join(ROOT, "src", "lib", "planted-i111-skip.test.ts"),
    content: SKIPPING,
    wants: "the file refused by name as RAN NOTHING that no declaration can excuse",
    ok: (v) =>
      v.broken.some(
        (b) => b.includes("planted-i111-skip.test.ts RAN NOTHING") && b.includes("no declaration"),
      ),
  },
  {
    id: "F",
    what: "an UNREGISTERED *.postgres.test.ts that skips, --no-postgres declared",
    create: path.join(ROOT, "src", "lib", "planted-i111.postgres.test.ts"),
    content: SKIPPING,
    wants: "the file refused as not registered in POSTGRES_SUITES",
    ok: (v) =>
      v.broken.some(
        (b) => b.includes("planted-i111.postgres.test.ts RAN NOTHING") && b.includes("not registered"),
      ),
  },
  {
    id: "G",
    what: "the registered ledger-totals suite, LEDGER_TOTALS_PG_URL unset, NOT declared",
    only: PG_ONLY,
    flags: ["--no-mongo"],
    wants: "the suite refused, naming the unset variable and the declaration",
    ok: (v) =>
      v.broken.some((b) => b.includes("LEDGER_TOTALS_PG_URL is unset")) &&
      v.declaredPostgresSkips.length === 0,
  },
  {
    id: "H",
    control: true,
    what: "CONTROL - the registered suite, LEDGER_TOTALS_PG_URL unset, --no-postgres declared",
    only: PG_ONLY,
    wants: "no shard fault, and the suite listed by name in declaredPostgresSkips",
    ok: (v) =>
      v.broken.length === 0 &&
      v.noPostgres === true &&
      v.declaredPostgresSkips.length === 1 &&
      v.declaredPostgresSkips[0] === "src/services/books/ledger-totals.postgres.test.ts",
  },
  {
    id: "I",
    what: "the registered suite made to skip while LEDGER_TOTALS_PG_URL IS SET, --no-postgres declared",
    only: PG_ONLY,
    victim: PG_SUITE,
    find: "describe.skipIf(!URL_)(",
    put: "describe.skipIf(true)(",
    env: { LEDGER_TOTALS_PG_URL: "postgresql://never:never@127.0.0.1:1/i111_never_dialled" },
    wants: "the suite refused because its URL IS SET, whatever is declared",
    ok: (v) =>
      v.broken.some((b) => b.includes("LEDGER_TOTALS_PG_URL IS SET")) &&
      v.declaredPostgresSkips.length === 0,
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
function runGate(p = {}) {
  /* The proof must not depend on the prover's own shell: the declarations and the URL are set per
   * arm, from a clean slate, never inherited. */
  const env = { ...process.env, ...(p.env || {}) };
  for (const k of ["SUITE_NO_MONGO", "SUITE_NO_POSTGRES"]) delete env[k];
  if (!(p.env && p.env.LEDGER_TOTALS_PG_URL)) delete env.LEDGER_TOTALS_PG_URL;
  const r = spawnSync(
    process.execPath,
    [
      GATE,
      "--shards=4",
      `--out=${OUT}`,
      `--only=${p.only || ONLY}`,
      ...(p.flags || ["--no-mongo", "--no-postgres"]),
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      env,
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
  let r;
  let originalHash;
  let restored;
  if (p.create) {
    /* A planted NEW file: written, the gate run, then removed. "Restored" means it no longer exists. */
    if (fs.existsSync(p.create)) {
      console.error(`COULD NOT PLANT ${p.id}: ${path.relative(ROOT, p.create)} already exists.`);
      continue;
    }
    fs.writeFileSync(p.create, p.content);
    try {
      r = runGate(p);
    } finally {
      fs.rmSync(p.create, { force: true });
    }
    originalHash = "(absent)";
    restored = fs.existsSync(p.create) ? "STILL PRESENT" : "(absent)";
  } else if (p.victim) {
    const original = fs.readFileSync(p.victim);
    originalHash = hash(original);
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
    try {
      r = runGate(p);
    } finally {
      fs.writeFileSync(p.victim, original);
    }
    restored = hash(fs.readFileSync(p.victim));
  } else {
    /* A control: nothing planted. */
    r = runGate(p);
    originalHash = "(nothing planted)";
    restored = originalHash;
  }

  const v = r.verdict;
  console.log(`PLANT ${p.id}  ${p.what}`);
  console.log(
    `  victim         : ${p.create || p.victim ? path.relative(ROOT, p.create || p.victim) : "(none)"}  sha256-16 ${originalHash}`,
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

  const ok = Boolean(v) && r.exit === 1 && restored === originalHash && p.ok(v);
  if (v && v.declaredPostgresSkips)
    console.log(`  pg declared    : ${JSON.stringify(v.declaredPostgresSkips)}`);
  console.log(
    `  ${ok ? (p.control ? "HELD (control: excused exactly as declared)" : "CAUGHT") : "*** HOLE: THE GATE DID NOT DO THIS ***"}\n`,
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
