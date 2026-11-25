#!/usr/bin/env node
// THE PROVER FOR scripts/check-psql-stops-on-error.mjs.
//
// THE CLAIM, in one sentence, because every plant has to be on the side of it:
//
//   "A psql call that can execute more than one statement stops on the first error."
//
// So each plant writes the thing the sentence says cannot stand - a workflow whose `run:` block
// holds a psql call that takes a file, a multi-statement -c, or SQL on stdin, WITHOUT
// ON_ERROR_STOP - and requires the check to redden on it, naming the workflow file and the line.
// A guard that never passes is not a guard either, so the same call carrying the flag in each
// accepted spelling must be green, and so must the stated exemption (one literal -c with no `;`).
// A gate that cannot look must say 2, not 0 and not 1.
//
// AND THE CHECK ITSELF IS MUTATION-TESTED, every run. A prover that passes against a broken check
// proves nothing, so this copies the check into the temporary directory, weakens it one way at a
// time (ignore -c; ignore -f; ignore a pipe; ignore a heredoc; take any ON_ERROR_STOP value; exit
// 0 when it cannot run; ...), runs the SAME case list against each mutant and requires at least
// one case to give the wrong verdict. The check runs are spawned a few at a time rather than one
// by one: measured on Windows a run costs about a quarter of a second and the matrix is some 300
// runs. An unmutated copy in the same place is run first as the
// control, so that "the copy reddens" can only be the mutation and not the location. Every
// mutation is asserted to have landed - its anchor must occur exactly once in the source.
//
// Fixtures are built in a temporary directory and handed to the check, spawned as a child
// process, through WORKFLOWS_DIR - the same runner the gate uses. Nothing is planted in the real
// .github/. That is asserted rather than assumed: every file under the real .github/workflows/
// and the check script itself are hashed before and after, and a byte that moved fails the
// prover.
//
// The verdict of every case is read from the check's exit code AND its JSON report, never from
// its prose, and the two are required to agree (report.exit_code === the process's status).
//
//   node scripts/prove-psql-stops-on-error.mjs
//
// Exit 0 = every case gave the verdict it was supposed to give, for the right reason; the control
//          copy agreed; every mutant was caught; and no byte of the real tree moved.
// Exit 1 = one of those did not hold.
// Exit 2 = the prover could not run.
// The JSON report goes to stdout, the human case list to stderr.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  existsSync,
  readdirSync,
  statSync,
} from "node:fs";
import { tmpdir, availableParallelism } from "node:os";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "prove-psql-stops-on-error";
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const CHECK = resolve(HERE, "check-psql-stops-on-error.mjs");
const REAL_WORKFLOWS = resolve(ROOT, ".github", "workflows");

function die(why) {
  process.stdout.write(
    JSON.stringify({ prover: "psql-stops-on-error", pass: false, ran: false, exit_code: 2, why }) +
      "\n",
  );
  process.stderr.write(`${NAME}: PROVER CANNOT RUN - ${why}\n`);
  process.exit(2);
}
for (const f of [CHECK, REAL_WORKFLOWS]) if (!existsSync(f)) die(`missing ${f}`);

// ---- the real tree, hashed, so "nothing was touched" is a measurement --------------------------
function realInputs() {
  const files = [CHECK];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) files.push(full);
    }
  };
  walk(REAL_WORKFLOWS);
  return files.sort();
}
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const snapshot = () => new Map(realInputs().map((f) => [f, sha(f)]));
let before;
try {
  before = snapshot();
} catch (e) {
  die(`cannot hash the real tree: ${e.message}`);
}

// ---- the runner --------------------------------------------------------------------------------
let spawns = 0;
/** Run a check script. The verdict is the exit code plus the JSON on stdout - never the prose. */
function runCheck(checkPath, workflowsDir) {
  spawns += 1;
  return new Promise((done) => {
    execFile(
      process.execPath,
      [checkPath, "--json"],
      {
        env: { ...process.env, WORKFLOWS_DIR: workflowsDir },
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
      },
      (err, stdout) => {
        // A non-zero exit arrives as err.code (a number); anything else is a failure to spawn.
        if (err && typeof err.code !== "number") die(`could not spawn the check: ${err.message}`);
        let report = null;
        try {
          report = JSON.parse(stdout);
        } catch {
          report = null; // a check that cannot emit JSON fails every case below
        }
        done({ status: err ? err.code : 0, report });
      },
    );
  });
}

/** Run `job` over `items`, a few at a time, keeping the order of the results. */
async function inParallel(items, job) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const n = next++;
      out[n] = await job(items[n]);
    }
  };
  const width = Math.max(2, Math.min(8, availableParallelism()));
  await Promise.all(Array.from({ length: width }, worker));
  return out;
}

// ---- the fixtures ------------------------------------------------------------------------------
let tmp;
try {
  tmp = mkdtempSync(join(tmpdir(), "prove-psql-stops-on-error-"));
} catch (e) {
  die(`cannot create a temporary directory: ${e.message}`);
}
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));

/** A workflow whose one step runs `body` (an array of shell lines) as a `run: |` block. */
const workflow = (body, eol = "\n") =>
  [
    "name: fixture",
    "on: push",
    "jobs:",
    "  plant:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - name: the plant",
    "        env:",
    "          DATABASE_URL: postgresql://fx:fx@localhost:5432/fx",
    "        run: |",
    "          set -euo pipefail",
    ...body.map((l) => (l === "" ? "" : "          " + l)),
    "",
    "      - name: a step that applies no SQL",
    "        run: echo done",
    "",
  ].join(eol);

/** A workflow whose `run:` is an inline value, not a block. */
const inlineWorkflow = (command) =>
  [
    "name: fixture",
    "on: push",
    "jobs:",
    "  plant:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    `      - run: ${command}`,
    "",
  ].join("\n");

let treeNo = 0;
/** Build a workflows directory holding `files` ({ name: text }); null leaves the directory absent. */
function buildTree(files) {
  treeNo += 1;
  const root = join(tmp, `case-${String(treeNo).padStart(2, "0")}`);
  const dir = join(root, ".github", "workflows");
  mkdirSync(root, { recursive: true });
  if (files !== null) {
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      if (text === DIRECTORY) mkdirSync(join(dir, name), { recursive: true });
      else writeFileSync(join(dir, name), text, "utf8");
    }
  }
  return dir;
}
const DIRECTORY = Symbol("a directory where a workflow file should be");

/** Read-back helpers: a plant that did not land is indistinguishable from a guard that held. */
const read = (dir, name) => readFileSync(join(dir, name), "utf8");
/** The 1-based line of the only line holding `needle`; a string saying why not otherwise. */
function lineOf(dir, name, needle) {
  const hits = [];
  read(dir, name)
    .split("\n")
    .forEach((l, i) => {
      if (l.includes(needle)) hits.push(i + 1);
    });
  return hits.length === 1 ? hits[0] : `${name} holds "${needle}" on ${hits.length} line(s)`;
}
const lacks = (dir, name, needle) =>
  read(dir, name).includes(needle) ? `${name} contains ${needle}` : true;
const has = (dir, name, needle) =>
  read(dir, name).includes(needle) ? true : `${name} lacks ${needle}`;
const all = (...checks) => checks.find((c) => c !== true) ?? true;

// ---- the cases, built once and run against the check, its control copy and every mutant --------
const cases = [];
/**
 * `dir` is the WORKFLOWS_DIR to hand the check. `landed()` reads the fixture back and returns
 * true or a string. `want` is { status, failure?: { file, needle }, verdicts?, invocations? }:
 * `failure.needle` names the planted line, whose number is read back from disk, not assumed.
 */
const add = (label, dir, landed, want) => cases.push({ label, dir, landed, want });

/**
 * The independent count for the real tree, taken with no lexer and no notion of a run block:
 * non-comment lines where the word psql is followed by an argument (an option, a quoted word or
 * a variable). The check's own count must equal it, so a lexer that silently stops finding the
 * real calls cannot pass as "0 invocations, nothing to judge". A step's `name:` that merely says
 * psql has no argument after the word and is not counted.
 */
function crudeRealCount() {
  let n = 0;
  for (const f of realInputs()) {
    if (f === CHECK || !/\.ya?ml$/i.test(f)) continue;
    for (const l of readFileSync(f, "utf8").split("\n"))
      if (!l.trim().startsWith("#") && /(^|[\s"'(`/])psql\s+[-"'$]/.test(l)) n += 1;
  }
  return n;
}
const realCount = crudeRealCount();

add("the real .github/workflows/ as it stands", REAL_WORKFLOWS, null, {
  status: 0,
  invocations: realCount,
});

const F = "plant.yml";
const single = (body, eol) => buildTree({ [F]: workflow(body, eol) });
const plant = (label, body, needle, want, extraLanded = () => true, eol = "\n") => {
  const dir = single(body, eol);
  add(
    label,
    dir,
    () => {
      const at = lineOf(dir, F, needle);
      return all(typeof at === "number" ? true : at, extraLanded(dir));
    },
    want.status === 1 ? { ...want, failure: { file: F, needle } } : want,
  );
};
const NO_STOP = (dir) => lacks(dir, F, "ON_ERROR_STOP");

plant(
  "`psql ... -f file.sql` with NO ON_ERROR_STOP",
  ['psql "$DATABASE_URL" -f file.sql'],
  "-f file.sql",
  { status: 1 },
  NO_STOP,
);
plant(
  "the same with `-v ON_ERROR_STOP=1`",
  ['psql -v ON_ERROR_STOP=1 "$DATABASE_URL" -f file.sql'],
  "-f file.sql",
  { status: 0, verdicts: ["stops"] },
  (d) => has(d, F, "-v ON_ERROR_STOP=1"),
);
plant(
  "the same with `--set=ON_ERROR_STOP=1`",
  ['psql --set=ON_ERROR_STOP=1 "$DATABASE_URL" -f file.sql'],
  "-f file.sql",
  { status: 0, verdicts: ["stops"] },
  (d) => all(has(d, F, "--set=ON_ERROR_STOP=1"), lacks(d, F, "-v ON_ERROR_STOP")),
);
plant(
  "the same with `--variable=ON_ERROR_STOP=1`",
  ['psql --variable=ON_ERROR_STOP=1 "$DATABASE_URL" -f file.sql'],
  "-f file.sql",
  { status: 0, verdicts: ["stops"] },
  (d) => has(d, F, "--variable=ON_ERROR_STOP=1"),
);
plant(
  'a multi-statement `-c "a; b"` with NO ON_ERROR_STOP',
  ['psql "$DATABASE_URL" -c "CREATE TABLE a (i int); INSERT INTO a VALUES (1)"'],
  "CREATE TABLE a",
  { status: 1 },
  (d) => all(NO_STOP(d), lacks(d, F, " -f "), lacks(d, F, "<<"), lacks(d, F, " | ")),
);
plant(
  "THE STATED EXEMPTION: a single `-tAc 'SHOW server_version'` with NO ON_ERROR_STOP",
  [`version="$(psql "$DATABASE_URL" -tAc 'SHOW server_version')"`, 'echo "$version"'],
  "SHOW server_version",
  { status: 0, verdicts: ["exempt-single-statement"] },
  NO_STOP,
);
plant(
  "a HEREDOC into psql with NO ON_ERROR_STOP",
  [
    "psql \"$DATABASE_URL\" <<'SQL'",
    "BEGIN;",
    "CREATE TABLE a (i int);",
    "COMMIT;",
    "SQL",
    "echo applied",
  ],
  "<<'SQL'",
  { status: 1 },
  (d) => all(NO_STOP(d), lacks(d, F, " -f "), lacks(d, F, " -c ")),
);
plant(
  "a PIPE into psql with NO ON_ERROR_STOP",
  ['cat file.sql | psql "$DATABASE_URL"'],
  "| psql",
  { status: 1 },
  (d) => all(NO_STOP(d), lacks(d, F, " -f "), lacks(d, F, " -c "), lacks(d, F, "<<")),
);
plant(
  "the same heredoc WITH `-v ON_ERROR_STOP=1`",
  ["psql -v ON_ERROR_STOP=1 \"$DATABASE_URL\" <<'SQL'", "BEGIN;", "COMMIT;", "SQL"],
  "<<'SQL'",
  { status: 0, verdicts: ["stops"] },
);
plant(
  "`-v ON_ERROR_STOP=0 -f file.sql`: the flag is there and it is off",
  ['psql -v ON_ERROR_STOP=0 "$DATABASE_URL" -f file.sql'],
  "-f file.sql",
  { status: 1 },
  (d) => has(d, F, "ON_ERROR_STOP=0"),
);
plant(
  "`-v on_error_stop=1 -f file.sql`: psql variable names are case-sensitive",
  ['psql -v on_error_stop=1 "$DATABASE_URL" -f file.sql'],
  "-f file.sql",
  { status: 1 },
  NO_STOP,
);
plant(
  "the flag is on a NEIGHBOURING psql call, not on this one",
  ['psql -v ON_ERROR_STOP=1 "$DATABASE_URL" -f first.sql', 'psql "$DATABASE_URL" -f second.sql'],
  "-f second.sql",
  { status: 1, verdicts: ["stops", "FINDING"] },
  (d) =>
    typeof lineOf(d, F, "ON_ERROR_STOP=1") === "number" ? true : "the flag is not on one line",
);
plant(
  "the flag sits on a `\\` continuation line of the same call",
  ['psql "$DATABASE_URL" \\', "  -v ON_ERROR_STOP=1 \\", "  -f file.sql"],
  "-f file.sql",
  { status: 0, verdicts: ["stops"] },
  (d) => lacks(d, F, "psql -v"),
);
plant(
  '`bash -c "psql ... -f file.sql"`: the call is inside a quoted string',
  ['bash -c "psql $DATABASE_URL -f file.sql"'],
  "-f file.sql",
  { status: 1 },
  NO_STOP,
);
plant(
  "`-tAc 'SELECT 1; SELECT 2'`: the -c is inside a short-option cluster",
  [`psql "$DATABASE_URL" -tAc 'SELECT 1; SELECT 2'`],
  "SELECT 1; SELECT 2",
  { status: 1 },
  (d) => all(NO_STOP(d), lacks(d, F, " -c ")),
);
plant(
  "a CRLF workflow, `-f file.sql` with NO ON_ERROR_STOP",
  ['psql "$DATABASE_URL" -f file.sql'],
  "-f file.sql",
  { status: 1 },
  (d) => all(NO_STOP(d), has(d, F, "-f file.sql\r\n")),
  "\r\n",
);
plant(
  "a CRLF workflow, the flag LAST on the line (`... -f file.sql -v ON_ERROR_STOP=1<CR>`)",
  ['psql "$DATABASE_URL" -f file.sql -v ON_ERROR_STOP=1'],
  "-f file.sql",
  { status: 0, verdicts: ["stops"] },
  (d) => has(d, F, "ON_ERROR_STOP=1\r\n"),
  "\r\n",
);
plant(
  "psql is named only in a shell comment: nothing to judge",
  ["# psql -f file.sql was removed from this step", "echo nothing"],
  "# psql -f file.sql",
  { status: 0, invocations: 0 },
);
{
  const dir = buildTree({
    "clean.yml": workflow(["echo nothing"]),
    "second.yaml": workflow(['psql "$DATABASE_URL" --file=file.sql']),
  });
  add(
    "the call is in a second workflow, a *.yaml one, written `--file=file.sql`",
    dir,
    () =>
      all(
        lacks(dir, "clean.yml", "psql"),
        lacks(dir, "second.yaml", "ON_ERROR_STOP"),
        has(dir, "second.yaml", "--file=file.sql"),
      ),
    { status: 1, failure: { file: "second.yaml", needle: "--file=file.sql" } },
  );
}
{
  const dir = buildTree({ [F]: inlineWorkflow('psql "$DATABASE_URL" -f file.sql') });
  add(
    "an INLINE `run: psql ... -f file.sql` (no block scalar)",
    dir,
    () => all(has(dir, F, '- run: psql "$DATABASE_URL" -f file.sql'), lacks(dir, F, "run: |")),
    { status: 1, failure: { file: F, needle: "-f file.sql" } },
  );
}
{
  const dir = buildTree(null);
  add(
    "the guard cannot run: .github/workflows/ is missing",
    dir,
    () => (existsSync(dir) ? "the directory exists" : true),
    { status: 2 },
  );
}
{
  const dir = buildTree({
    "good.yml": workflow(['psql -v ON_ERROR_STOP=1 "$DATABASE_URL" -f file.sql']),
    "broken.yml": DIRECTORY,
  });
  add(
    "the guard cannot run: a workflow file is unreadable (broken.yml cannot be read as a file)",
    dir,
    () => {
      try {
        readFileSync(join(dir, "broken.yml"), "utf8");
        return "broken.yml was readable";
      } catch {
        return statSync(join(dir, "good.yml")).isFile() ? true : "good.yml is not a file";
      }
    },
    { status: 2 },
  );
}
{
  const dir = buildTree({ "README.txt": "no workflow here\n" });
  add(
    "the guard cannot run: no workflow file at all under .github/workflows/",
    dir,
    () => (readdirSync(dir).some((n) => /\.ya?ml$/i.test(n)) ? "a workflow file exists" : true),
    { status: 2 },
  );
}

// ---- judging one case --------------------------------------------------------------------------
// Whether each plant landed is read back from disk ONCE, before anything is run against it.
for (const c of cases) c.didLand = c.landed ? c.landed() : true;

async function judgeCase(checkPath, c) {
  const reasons = [];
  const didLand = c.didLand;
  if (didLand !== true)
    reasons.push(`THE PLANT DID NOT LAND (${didLand}) - the result proves nothing`);
  const { status, report } = await runCheck(checkPath, c.dir);
  const want = c.want;
  if (status !== want.status) reasons.push(`expected exit ${want.status}, got ${status}`);
  if (report === null) reasons.push("the check wrote no parseable JSON report");
  else {
    if (report.exit_code !== status)
      reasons.push(`the JSON says exit_code ${report.exit_code} and the process exited ${status}`);
    if (report.pass !== (want.status === 0))
      reasons.push(`expected pass=${want.status === 0}, got ${report.pass}`);
    if (report.ran !== (want.status !== 2))
      reasons.push(`expected ran=${want.status !== 2}, got ${report.ran}`);
    if (want.status === 2 && (typeof report.why !== "string" || report.why === ""))
      reasons.push("a gate that cannot run must say why");
    const fs = report.failures ?? [];
    if (want.status === 0 && fs.length !== 0) reasons.push(`green with ${fs.length} failure(s)`);
    if (want.invocations !== undefined && report.invocations_found !== want.invocations)
      reasons.push(
        `expected ${want.invocations} invocation(s), the check found ${report.invocations_found}`,
      );
    if (want.verdicts) {
      const got = (report.invocations ?? []).map((v) => v.verdict);
      if (JSON.stringify(got) !== JSON.stringify(want.verdicts))
        reasons.push(
          `expected verdicts ${JSON.stringify(want.verdicts)}, got ${JSON.stringify(got)}`,
        );
    }
    if (want.failure) {
      const line = lineOf(c.dir, want.failure.file, want.failure.needle);
      const hit = fs.find((f) => f.file === want.failure.file && f.line === line);
      if (!hit)
        reasons.push(
          `reddened for the wrong reason: wanted ${want.failure.file}:${line}, saw ` +
            JSON.stringify(fs.map((f) => `${f.file}:${f.line}`)),
        );
      else if (typeof hit.invocation !== "string" || !hit.invocation.includes("psql"))
        reasons.push(`the failure does not name the invocation: ${JSON.stringify(hit.invocation)}`);
      if (fs.length !== 1) reasons.push(`expected exactly one failure, saw ${fs.length}`);
    }
  }
  return {
    case: c.label,
    expected_exit: want.status,
    exit: status,
    json_exit_code: report?.exit_code ?? null,
    json_pass: report?.pass ?? null,
    invocations_found: report?.invocations_found ?? null,
    failures: (report?.failures ?? []).map((f) => `${f.file}:${f.line}`),
    plant_landed: didLand === true,
    ok: reasons.length === 0,
    reasons,
  };
}
const verdictWord = (status) => (status === 0 ? "passed" : status === 1 ? "reddened" : "refused");

// ---- 1. the real check, every case -------------------------------------------------------------
process.stderr.write(`${NAME}: the cases, against the real check\n`);
const results = await inParallel(cases, (c) => judgeCase(CHECK, c));
const wrong = [];
for (const [n, c] of cases.entries()) {
  const r = results[n];
  if (!r.ok) wrong.push(c.label);
  process.stderr.write(
    `  ${r.ok ? "ok  " : "FAIL"} ${r.ok ? verdictWord(r.exit) : "WRONG VERDICT"} (exit ${r.exit}) - ${c.label}` +
      `${r.ok ? "" : "\n         " + r.reasons.join("\n         ")}\n`,
  );
}

// ---- 2. the mutants ----------------------------------------------------------------------------
// Each anchor is ONE line of the check, so it matches whether the file is LF or CRLF on disk.
const MUTATIONS = [
  {
    name: "detection ignores -c (looks only for -f and stdin)",
    find: 'const SHORT_COMMAND = "c";',
    replace: 'const SHORT_COMMAND = "\\u0000";',
  },
  {
    name: "detection ignores -f",
    find: 'const SHORT_FILE = "f";',
    replace: 'const SHORT_FILE = "\\u0000";',
  },
  {
    name: "detection ignores --file",
    find: 'const LONG_FILE = new Set(["file"]);',
    replace: "const LONG_FILE = new Set([]);",
  },
  {
    name: "detection ignores a pipe into psql",
    find: 'if (command.pipedIn) inputs.push("stdin from a pipe");',
    replace: "",
  },
  {
    name: "detection ignores a heredoc into psql",
    find: 'if (command.heredocs.length > 0) inputs.push("stdin from a heredoc");',
    replace: "",
  },
  {
    name: "any ON_ERROR_STOP value counts as on (=0 included)",
    find: "const on = value !== null && !dynamic && STOP_TRUE.has(value.toLowerCase());",
    replace: "const on = true;",
  },
  {
    name: "the variable name is matched case-insensitively",
    find: "if (name !== STOP_NAME) return;",
    replace: "if (name.toUpperCase() !== STOP_NAME) return;",
  },
  {
    name: "the exemption is gone: every -c demands the flag",
    find: "const multi = inputs.length > 0;",
    replace: "const multi = inputs.length > 0 || commands.length > 0;",
  },
  {
    name: "*.yaml workflows are not scanned",
    find: "const WORKFLOW_FILE = /\\.ya?ml$/i;",
    replace: "const WORKFLOW_FILE = /\\.yml$/i;",
  },
  {
    name: "a gate that cannot run exits 0",
    find: "const CANNOT_RUN_EXIT = 2;",
    replace: "const CANNOT_RUN_EXIT = 0;",
  },
  {
    name: 'a quoted string of another command is not lexed (bash -c "psql ..." is missed)',
    find: "lexQuoted(command.tokens.length);",
    replace: "",
  },
];

const checkSource = readFileSync(CHECK, "utf8");
const mutantDir = join(tmp, "mutants");
mkdirSync(mutantDir, { recursive: true });

// The control: the unmutated source, in the mutants' directory, must agree with the real check on
// every case. Otherwise a mutant "reddening" could be the copy's location and not its mutation.
const controlPath = join(mutantDir, "control.mjs");
writeFileSync(controlPath, checkSource, "utf8");
const controlResults = await inParallel(cases, (c) => judgeCase(controlPath, c));
const controlWrong = cases.filter((c, n) => !controlResults[n].ok).map((c) => c.label);
// A mutant is caught only by a case the REAL check and the control both got right: a case that
// is wrong anyway (a plant that did not land, say) catches nothing.
const sound = cases.filter((c, n) => results[n].ok && controlResults[n].ok);
const controlOk = controlWrong.length === 0;
process.stderr.write(
  `${NAME}: the mutation test\n` +
    `  ${controlOk ? "ok  " : "FAIL"} control: the UNMUTATED copy gives the right verdict on ` +
    `${cases.length - controlWrong.length}/${cases.length} cases` +
    `${controlOk ? "" : " - WRONG ON: " + controlWrong.join(" | ")}\n`,
);

const mutants = [];
for (const [n, m] of MUTATIONS.entries()) {
  const occurrences = checkSource.split(m.find).length - 1;
  const record = { mutation: m.name, landed: occurrences === 1, caught: false, caught_by: [] };
  if (occurrences === 1) {
    const mutated = checkSource.replace(m.find, () => m.replace);
    const path = join(mutantDir, `mutant-${String(n + 1).padStart(2, "0")}.mjs`);
    writeFileSync(path, mutated, "utf8");
    const written = readFileSync(path, "utf8");
    record.landed = written !== checkSource && !written.includes(m.find);
    if (record.landed) {
      // The WHOLE case list runs against the mutant: one wrong verdict and the prover is red.
      const rs = await inParallel(sound, (c) => judgeCase(path, c));
      record.caught_by = sound
        .map((c, k) => ({ case: c.label, how: rs[k].reasons[0] ?? null, ok: rs[k].ok }))
        .filter((r) => !r.ok)
        .map((r) => ({ case: r.case, how: r.how }));
      record.caught = record.caught_by.length > 0;
    }
  }
  mutants.push(record);
  const ok = record.landed && record.caught;
  process.stderr.write(
    `  ${ok ? "ok  " : "FAIL"} mutant: ${m.name}\n` +
      (ok
        ? `         the prover REDDENS - ${record.caught_by.length} case(s) give the wrong verdict; first: ` +
          `${record.caught_by[0].case} (${record.caught_by[0].how})\n`
        : record.landed
          ? `         THE PROVER PASSES AGAINST THIS BROKEN CHECK - no case noticed\n`
          : `         THE MUTATION DID NOT LAND (anchor found ${occurrences} time(s), wanted 1)\n`),
  );
}
const mutantsMissed = mutants.filter((m) => !(m.landed && m.caught)).map((m) => m.mutation);

// ---- nothing in the real tree moved ------------------------------------------------------------
const after = snapshot();
const moved = [];
for (const [f, h] of before) if (after.get(f) !== h) moved.push(f);
for (const f of after.keys()) if (!before.has(f)) moved.push(f);
const untouched = moved.length === 0;
process.stderr.write(`${NAME}: the real files, sha256 before and after\n`);
for (const [f, h] of before)
  process.stderr.write(
    `  ${after.get(f) === h ? "ok  " : "FAIL"} ${h.slice(0, 16)} -> ${(after.get(f) ?? "MISSING").slice(0, 16)}  ${f}\n`,
  );
process.stderr.write(
  `  ${untouched ? "ok  " : "FAIL"} ${before.size} real file(s) byte-identical before and after` +
    `${untouched ? "" : ": MOVED " + moved.join(", ")}\n`,
);

const pass = wrong.length === 0 && controlOk && mutantsMissed.length === 0 && untouched;
process.stdout.write(
  JSON.stringify(
    {
      prover: "psql-stops-on-error",
      pass,
      ran: true,
      exit_code: pass ? 0 : 1,
      cases: results.length,
      cases_wrong: wrong,
      real_tree: {
        invocations_found: results[0]?.invocations_found ?? null,
        independent_word_count: realCount,
      },
      control_copy_agrees: controlOk,
      mutants: mutants.length,
      mutants_caught: mutants.length - mutantsMissed.length,
      mutants_missed: mutantsMissed,
      check_runs_spawned: spawns,
      real_files_hashed: before.size,
      real_files_moved: moved,
      real_file_hashes: [...before].map(([file, sha256]) => ({
        file,
        before: sha256,
        after: after.get(file) ?? null,
      })),
      results,
      mutant_results: mutants,
    },
    null,
    2,
  ) + "\n",
);
process.stderr.write(
  `${NAME}: ${pass ? "PASS" : "FAIL"} - ${results.length - wrong.length}/${results.length} cases gave the verdict they were supposed to, ` +
    `control copy ${controlOk ? "agrees" : "DISAGREES"}, ` +
    `${mutants.length - mutantsMissed.length}/${mutants.length} mutants caught, ` +
    `${untouched ? "no byte of the real tree moved" : moved.length + " real file(s) MOVED"} ` +
    `(${spawns} check runs)\n`,
);
process.exit(pass ? 0 : 1);
