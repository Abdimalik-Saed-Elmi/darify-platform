/*
 * TICKET 54 — THE PLANT: the sweep must find an N+1th validator it has never seen (ticket 43's lesson).
 *
 * Two plants, each a NEW file in src/ that no search, pin or verdict has ever named:
 *   A  z.string().regex(new RegExp("^[\\dA-F]{24}$", "i"))  - an unseen spelling, through the RegExp
 *      constructor. S1 (the four known spellings) cannot see it BY DEFINITION; S2, S3, S4 and S5 must.
 *   B  /^(?:[\da-f]{12}){2}$/i  - an ObjectId regex with no {24} anywhere. S3 cannot see it; S4 and S5
 *      must. It is why S3 alone is not a sweep.
 * Each plant: the real sweep CLI is run as a child process, from the repo root AND from apps/api (a
 * judge that is pure only from one cwd proves nothing), and its JSON is read - never its prose. The
 * plant must be UNCLASSIFIED, the verdict FAIL, exit code 1. Then the plant is removed and the sweep
 * must PASS with exit 0 again.
 *
 * The verdict is this script's exit code (0 proved, 1 not proved, 2 cannot answer) and its JSON.
 *   node scripts/objectid-sweep/prove-plant.js [--out <file>]
 */
const fs = require("fs");
const path = require("path");
const { spawnSync, execFileSync } = require("child_process");

const ROOT = execFileSync("git", ["-C", __dirname, "rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const SWEEP = path.join(__dirname, "sweep.js");
const CWDS = [ROOT, path.join(ROOT, "apps", "api")];

const PLANTS = [
  {
    name: "A-regexp-ctor-unseen-spelling",
    file: "apps/api/src/business/core/t54-plant-a-unseen.ts",
    body: 'import { z } from "zod";\nexport const plantedPersonId = z.string().regex(new RegExp("^[\\\\dA-F]{24}$", "i"), "must be an id");\n',
    mustFind: ["S2", "S3", "S4", "S5"],
    cannotFind: ["S1"],
  },
  {
    name: "B-no-quantifier-24",
    file: "apps/api/src/controller/t54-plant-b-split.ts",
    body: "export const plantedUnitId = /^(?:[\\da-f]{12}){2}$/i;\nexport const isUnitId = (s: string) => plantedUnitId.test(s);\n",
    mustFind: ["S4", "S5"],
    cannotFind: ["S1", "S3"],
  },
];

function runSweep(cwd) {
  const r = spawnSync(process.execPath, [SWEEP], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  let report = null;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    /* judged below: no JSON is a failure */
  }
  return { exit: r.status, report };
}

const results = [];
let proved = true;
const fail = (msg) => {
  proved = false;
  return msg;
};

try {
  for (const cwd of CWDS) {
    const clean = runSweep(cwd);
    results.push({ step: "baseline", cwd, exit: clean.exit, verdict: clean.report && clean.report.verdict, problems: clean.exit === 0 && clean.report && clean.report.verdict === "PASS" ? [] : [fail("baseline is not PASS/0")] });
  }
  for (const plant of PLANTS) {
    const abs = path.join(ROOT, plant.file);
    if (fs.existsSync(abs)) {
      console.log(JSON.stringify({ verdict: "CANNOT_ANSWER", reason: `${plant.file} already exists` }));
      process.exit(2);
    }
    fs.writeFileSync(abs, plant.body);
    try {
      for (const cwd of CWDS) {
        const { exit, report } = runSweep(cwd);
        const problems = [];
        if (!report) problems.push(fail("no JSON from the sweep"));
        else {
          if (exit !== 1) problems.push(fail(`exit ${exit}, expected 1`));
          if (report.verdict !== "FAIL") problems.push(fail(`verdict ${report.verdict}, expected FAIL`));
          if (!report.unclassified.some((s) => s.file === plant.file)) problems.push(fail("plant not in unclassified"));
          for (const s of plant.mustFind) if (!report.searches[s].perFile[plant.file]) problems.push(fail(`${s} did not name the plant`));
          for (const s of plant.cannotFind) if (report.searches[s].perFile[plant.file]) problems.push(`note: ${s} named it too`);
        }
        const perSearch = report ? Object.fromEntries(Object.entries(report.searches).map(([k, v]) => [k, v.perFile[plant.file] || 0])) : null;
        results.push({ step: `planted ${plant.name}`, file: plant.file, cwd, exit, verdict: report && report.verdict, perSearch, problems });
      }
    } finally {
      fs.unlinkSync(abs); // the plant is this script's own new file; reverting it is removing it
    }
    for (const cwd of CWDS) {
      const after = runSweep(cwd);
      const ok = after.exit === 0 && after.report && after.report.verdict === "PASS" && !fs.existsSync(abs);
      results.push({ step: `reverted ${plant.name}`, cwd, exit: after.exit, verdict: after.report && after.report.verdict, problems: ok ? [] : [fail("not PASS/0 after revert")] });
    }
  }
} catch (err) {
  console.log(JSON.stringify({ verdict: "CANNOT_ANSWER", reason: String(err && err.message), results }, null, 2));
  process.exit(2);
}

const head = execFileSync("git", ["-C", ROOT, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const out = { ticket: 54, ref: head, verdict: proved ? "PROVED" : "NOT_PROVED", results };
const json = JSON.stringify(out, null, 2);
const at = process.argv.indexOf("--out");
if (at >= 0) fs.writeFileSync(process.argv[at + 1], `${json}\n`);
else console.log(json);
console.error(`prove-plant: ${out.verdict}`);
process.exit(proved ? 0 : 1);
