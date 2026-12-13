/*
 * P3-2 (issue #146; plans/phase-3/01-first-money-write.md section 3) - THE RUNNER OF THE OWNER-RULED WRITE DIFFERENCES.
 * The filesystem half of ruled-writes-judge.ts (which is pure and decides everything): it reads the reports one
 * as-run of the write comparator wrote, and the `writes` list of scripts/owner-ruled-differences.json, and asks the
 * judge - once for run 1 and once for run 2, each on its own fresh load. Both must PASS.
 *
 *   ts-node scripts/p2/write-comparator/ruled-writes.ts --runs=<as-run outdir> --report=<file.json>
 *     [--differences=<file>]   default: the repository's scripts/owner-ruled-differences.json
 *     [--write]                fill the MEASURED fields (pin/head statuses, headSha, pinChecksum, headChecksum) of
 *                              the entries that already exist, from run 1. It never adds, removes or renames an entry
 *                              and never writes a ruling: an entry is written by hand, ruling first.
 *
 * The layout it reads (as-run.sh writes it), per route directory under <outdir>:
 *   <slug>/preserved/run{1,2}/report-run{1,2}.json     the route's preserved file (must be identical, arm against arm)
 *   <slug>/ruled/run{1,2}/report-run{1,2}.json         the route's -ruled.json
 *   <slug>/ruled/run{1,2}/money-checksum.json          each arm's UnitType checksum after the ruled file
 * Every report is attributed by its OWN `route` and `scenariosFile` fields, never by the directory's name.
 *
 * THE VERDICT IS THE EXIT CODE AND THE REPORT'S `verdict`, written together: 0 PASS (both runs), 1 FAIL (a refusal,
 * named), 2 CANNOT ANSWER (a report or checksum is missing, or is not what this needs), 3 MEASURED (--write ran:
 * the entries were refilled from run 1, so nothing was judged; re-run without --write for a verdict).
 */
import fs from "fs";
import path from "path";
import { judgeRuledWrites, scenarioContentSha, type PreservedRun, type ReportedScenario, type RuledRun, type RuledWrite } from "./ruled-writes-judge";

const REPO = path.resolve(__dirname, "..", "..", "..", "..", "..");
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const RUNS = arg("runs");
const REPORT = arg("report");
const DIFFERENCES = path.resolve(arg("differences") ?? path.join(REPO, "scripts", "owner-ruled-differences.json"));
const WRITE = process.argv.includes("--write");

function cannot(why: string): never {
  if (REPORT) fs.writeFileSync(REPORT, JSON.stringify({ tool: "p3-ruled-writes", verdict: "CANNOT ANSWER", exitCode: 2, why }, null, 2) + "\n");
  process.stderr.write(`p3-ruled-writes: CANNOT ANSWER - ${why}\n`);
  process.exit(2);
}
if (!RUNS || !REPORT) cannot("usage: ruled-writes.ts --runs=<as-run outdir> --report=<file> [--differences=<file>] [--write]");

type Report = { verdict: string; exitCode: number; route: string; scenariosFile: string; scenarios: ReportedScenario[] };
const readJson = <T>(f: string): T => {
  if (!fs.existsSync(f)) cannot(`${f} does not exist`);
  try {
    return JSON.parse(fs.readFileSync(f, "utf8")) as T;
  } catch {
    return cannot(`${f} is not JSON`);
  }
};

const slugs = fs.readdirSync(RUNS!, { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(RUNS!, d.name, "ruled"))).map((d) => d.name).sort();
if (!slugs.length) cannot(`${RUNS} holds no route directory with a ruled/ run`);

function collect(n: 1 | 2): { preserved: PreservedRun[]; ruled: RuledRun[]; files: Array<Record<string, string>> } {
  const preserved: PreservedRun[] = [];
  const ruled: RuledRun[] = [];
  const files: Array<Record<string, string>> = [];
  for (const slug of slugs) {
    const p = readJson<Report>(path.join(RUNS!, slug, "preserved", `run${n}`, `report-run${n}.json`));
    const r = readJson<Report>(path.join(RUNS!, slug, "ruled", `run${n}`, `report-run${n}.json`));
    const c = readJson<{ postgres: string; mongo: string }>(path.join(RUNS!, slug, "ruled", `run${n}`, "money-checksum.json"));
    if (p.route !== r.route) cannot(`${slug} run ${n}: the preserved report is for ${p.route}, the ruled one for ${r.route}`);
    if (!/-ruled\.json$/.test(r.scenariosFile)) cannot(`${slug} run ${n}: the ruled report ran ${r.scenariosFile}, not a -ruled.json`);
    if (/-ruled\.json$/.test(p.scenariosFile)) cannot(`${slug} run ${n}: the preserved report ran a ruled file (${p.scenariosFile})`);
    if (!c.postgres || !c.mongo) cannot(`${slug} run ${n}: money-checksum.json has no checksum for an arm`);
    // A preserved file is proven by its run, not only by its scenarios: coverage, R8 and the rest must PASS too.
    if (p.verdict !== "PASS" || p.exitCode !== 0) {
      preserved.push({ route: p.route, scenarios: [...p.scenarios, { name: `(the preserved run itself: ${p.verdict} exit ${p.exitCode})`, verdict: "FAIL", requests: [], differences: [], delta: null }] });
    } else preserved.push({ route: p.route, scenarios: p.scenarios });
    ruled.push({ route: r.route, scenarios: r.scenarios, checksum: { mongo: c.mongo, postgres: c.postgres } });
    files.push({ route: p.route, preserved: p.scenariosFile, ruled: r.scenariosFile });
  }
  return { preserved, ruled, files };
}

type DifferencesFile = { writes?: RuledWrite[] } & Record<string, unknown>;
const differences = readJson<DifferencesFile>(DIFFERENCES);
if (!Array.isArray(differences.writes)) cannot(`${DIFFERENCES} has no writes list`);

if (WRITE) {
  const { ruled } = collect(1);
  const byKey = new Map(ruled.flatMap((run) => run.scenarios.map((s) => [`${run.route}\u0000${s.name}`, { run, s }] as const)));
  const writes = differences.writes!.map((w) => {
    const hit = byKey.get(`${w.route}\u0000${w.scenario}`);
    if (!hit) cannot(`--write: the entry ${w.route} / ${w.scenario} names no scenario of a ruled run`);
    const { run, s } = hit;
    return {
      ruling: w.ruling,
      route: w.route,
      scenario: w.scenario,
      pin: { statuses: s.requests.map((q) => q.status.mongo) },
      head: { statuses: s.requests.map((q) => q.status.postgres) },
      headSha: scenarioContentSha(s),
      pinChecksum: run.checksum.mongo,
      headChecksum: run.checksum.postgres,
    };
  });
  fs.writeFileSync(DIFFERENCES, JSON.stringify({ ...differences, writes }, null, 2) + "\n");
  process.stderr.write(`p3-ruled-writes: --write filled ${writes.length} entr(y/ies) from run 1 into ${DIFFERENCES}\n`);
}

const writes = (WRITE ? readJson<DifferencesFile>(DIFFERENCES) : differences).writes!;
const runs = ([1, 2] as const).map((n) => {
  const { preserved, ruled, files } = collect(n);
  return { run: n, files, judgement: judgeRuledWrites(writes, ruled, preserved) };
});
const pass = runs.every((r) => r.judgement.verdict === "PASS");
// --write judges against what it has just written, so its PASS would certify itself (#167 Fable review, fix 2).
// It records a measurement and exits 3; only a run WITHOUT --write over the committed file is a verdict.
const report = {
  tool: "p3-ruled-writes (scripts/p2/write-comparator/ruled-writes.ts over ruled-writes-judge.ts)",
  verdict: WRITE ? "MEASURED - not a verdict (--write judged the entries it just wrote)" : pass ? "PASS" : "FAIL",
  exitCode: WRITE ? 3 : pass ? 0 : 1,
  differences: path.relative(REPO, DIFFERENCES).split(path.sep).join("/") || DIFFERENCES,
  entries: writes.length,
  runs,
};
fs.writeFileSync(REPORT!, JSON.stringify(report, null, 2) + "\n");
for (const r of runs) {
  const j = r.judgement;
  process.stderr.write(
    `p3-ruled-writes run ${r.run}: ${j.verdict} - identical ${j.identical}, owner-ruled ${j.ownerRuled}, unexplained ${j.unexplained.length}` +
      ` (stale ${j.stale.length}, changed ${j.changed.length}, no ruling ${j.noRuling.length}, identical in a ruled file ${j.identicalInRuledFile.length}, duplicate ${j.duplicateEntries.length})\n`,
  );
}
process.exit(WRITE ? 3 : pass ? 0 : 1);
