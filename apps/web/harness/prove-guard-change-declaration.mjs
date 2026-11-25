#!/usr/bin/env node
/**
 * THE PROOF THAT THE GUARD-CHANGE DECLARATION CAN FAIL - AND THAT IT REFUSES WHERE IT USED TO
 * ACCEPT. Run it after touching the `guardChange` handling in diff-guard.mjs.
 *
 * The owner, 25 November 2026, 12:15 item 5: *"a wrong path accepting every guard-protected file
 * WHILE THE EXIT CODE DOES NOT MOVE is the worst shape a guard has: it fails open and silently.
 * This is exactly what the declared-`deleted` machinery was built for - use it."*
 *
 * THE CLAIM THIS GUARD MAKES, in one sentence, because the plant goes on the side of the claim:
 *
 *     A guard-protected file is accepted ONLY on a guardChange declaration that THIS BRANCH made.
 *
 * The old code read the base block as
 *     try { baseBlock = JSON.parse(git(["show", `${mergeBase}:${fromTop(...)}`])).guardChange }
 *     catch { baseBlock = null }
 * and `null` is the one value that makes "it changed" true for every branch that has a guardChange
 * block at all. So any failure of that read - a wrong prefix, a path absent at the base ref -
 * turned the claim above into "this branch has an allowlist", and the exit code did not move.
 *
 * SIX CASES. Five must produce a refusal, one must NOT:
 *
 *   1  BASELINE, nothing planted                                        -> exit 0
 *   2  A PROTECTED FILE MODIFIED, the block identical to the base's     -> REFUSED (1)
 *   3  A PROTECTED FILE MODIFIED, a real new declaration               -> ACCEPTED (0)
 *   4  A PROTECTED FILE MODIFIED, a one-word declaration               -> REFUSED (1)
 *   5  THE FAIL-OPEN: a base ref with NO allowlist at all              -> REFUSED, exit 2
 *   5b THE SAME PLANT against a MUTANT guard carrying the old bare
 *      `catch`                                                          -> ACCEPTS (the hole is real)
 *
 * Case 5's base ref is 534053cd - a real ancestor of HEAD, the commit before
 * apps/web/harness/allowlist.json was first added at 8c69ce46 - so nothing is fabricated and no
 * history is written. Case 5 and 5b temporarily add one path to `protected.paths` that EXISTS at
 * that base ref, because none of the standing protected paths does, and without one the diff
 * contains no protected modification for the declaration to be credited against.
 *
 * Every plant restores allowlist.json and the victim byte-identically, and the run fails if a byte
 * moved. The mutant is written beside the guard and deleted; it is never left in the tree.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..");
const GUARD = path.join(here, "diff-guard.mjs");
const MUTANT = path.join(here, ".mutant-diff-guard.mjs");
const ALLOWLIST = path.join(here, "allowlist.json");

/** The commit before harness/allowlist.json existed. Verified below, never assumed. */
const PRE_ALLOWLIST_BASE = "534053cd";
/** A file that EXISTS at that base ref and differs from the working tree. Verified below. */
const TEMP_PROTECTED = "app/api/auth/[...nextauth]/AuthOptions.ts";
/** A standing protected path that exists at the ordinary merge base. Verified below. */
const VICTIM_REL = "harness/baseline/admin/accounting.html";
const VICTIM = path.join(ROOT, VICTIM_REL);

const LONG =
  "A real sentence saying what was changed in the guard and why, long enough to clear the sixty " +
  "character bar the guardChange block uses, because a one-word reason is a rubber stamp.";

const git = (args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const sha = (p) => (fs.existsSync(p) ? crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex").slice(0, 16) : "(absent)");

function run(script, extraArgs = []) {
  try {
    const out = execFileSync(process.execPath, [script, ...extraArgs], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 512 * 1024 * 1024,
    });
    return { status: 0, out };
  } catch (e) {
    return { status: e.status ?? 1, out: `${e.stdout || ""}${e.stderr || ""}` };
  }
}

const readAllow = () => JSON.parse(fs.readFileSync(ALLOWLIST, "utf8"));
const allowRaw = fs.readFileSync(ALLOWLIST, "utf8");
const crlf = allowRaw.includes("\r\n");
function writeAllow(obj) {
  let out = `${JSON.stringify(obj, null, 2)}\n`;
  if (crlf) out = out.split("\n").join("\r\n");
  fs.writeFileSync(ALLOWLIST, out);
}
const restoreAllow = () => fs.writeFileSync(ALLOWLIST, allowRaw);

const victimBody = fs.existsSync(VICTIM) ? fs.readFileSync(VICTIM) : null;
const restoreVictim = () => victimBody && fs.writeFileSync(VICTIM, victimBody);
const touchVictim = () => fs.appendFileSync(VICTIM, "\n<!-- planted by prove-guard-change-declaration.mjs -->\n");

/** The base `guardChange` block, read the way the guard reads it. */
function baseGuardChange() {
  const mergeBase = git(["merge-base", readAllow().baseRef, "HEAD"]).trim();
  const p = git(["ls-files", "--full-name", "-z", "--", ALLOWLIST]).split("\0").filter(Boolean)[0];
  return JSON.parse(git(["show", `${mergeBase}:${p}`])).guardChange ?? null;
}

// ------------------------------------------------------------------- the preconditions, measured
console.log(`PROVING the guardChange declaration in ${path.relative(ROOT, GUARD)}\n`);
let fatal = 0;
const pre = [];
{
  const topAllow = git(["ls-files", "--full-name", "-z", "--", ALLOWLIST]).split("\0").filter(Boolean);
  pre.push([`allowlist tracked at exactly one path (${topAllow[0]})`, topAllow.length === 1]);
  const atBase = git(["ls-tree", "--full-tree", "--name-only", "-z", PRE_ALLOWLIST_BASE, "--", topAllow[0]]).split("\0").filter(Boolean);
  pre.push([`${PRE_ALLOWLIST_BASE} has NO allowlist (the whole point of case 5)`, atBase.length === 0]);
  let anc = true;
  try { git(["merge-base", "--is-ancestor", PRE_ALLOWLIST_BASE, "HEAD"]); } catch { anc = false; }
  pre.push([`${PRE_ALLOWLIST_BASE} is a real ancestor of HEAD`, anc]);
  const mb = git(["merge-base", PRE_ALLOWLIST_BASE, "HEAD"]).trim();
  pre.push([`merge-base(${PRE_ALLOWLIST_BASE}, HEAD) IS that commit`, mb.startsWith(PRE_ALLOWLIST_BASE)]);
  const prefix = git(["rev-parse", "--show-prefix"]).trim();
  const tempAtBase = git(["ls-tree", "--full-tree", "--name-only", "-z", PRE_ALLOWLIST_BASE, "--", `${prefix}${TEMP_PROTECTED}`]).split("\0").filter(Boolean);
  pre.push([`${TEMP_PROTECTED} exists at ${PRE_ALLOWLIST_BASE}`, tempAtBase.length === 1]);
  const mbOrdinary = git(["merge-base", readAllow().baseRef, "HEAD"]).trim();
  const victimAtBase = git(["ls-tree", "--full-tree", "--name-only", "-z", mbOrdinary, "--", `${prefix}${VICTIM_REL}`]).split("\0").filter(Boolean);
  pre.push([`${VICTIM_REL} exists at the ordinary merge base`, victimAtBase.length === 1]);
  pre.push(["the victim is readable in the working tree", victimBody !== null]);
}
for (const [name, ok] of pre) {
  console.log(`  ${ok ? "ok  " : "FAIL"}  ${name}`);
  if (!ok) fatal++;
}
if (fatal) {
  console.error("\nPRECONDITIONS NOT MET: no plant below would prove anything. Exit 2.");
  process.exit(2);
}

const allowSha = sha(ALLOWLIST);
const victimSha = sha(VICTIM);

console.log("\nBASELINE (nothing planted)");
const base = run(GUARD);
console.log(`  guard exit     : ${base.status}`);
if (base.status !== 0) {
  console.error("\nBASELINE NOT CLEAN: the guard already refuses, so no plant below would prove anything. Exit 2.");
  console.error(base.out.split(/\r?\n/).filter((l) => /VIOLATION|diff-guard:/.test(l)).slice(0, 8).join("\n"));
  process.exit(2);
}

// ------------------------------------------------------------------------------------ the mutant
/**
 * The old form, restored in a copy so the hole can be shown to be real. The region replaced runs
 * from the derived base path to the line that reads the reason; the markers are asserted, so a
 * later edit to the guard makes this fail loudly rather than silently mutate nothing.
 */
function writeMutant() {
  const src = fs.readFileSync(GUARD, "utf8");
  const START = "    const basePathFromPrefix = fromTop(\"harness/allowlist.json\");";
  const END = "    const reason = typeof nowBlock?.reason === \"string\" ? nowBlock.reason.trim() : \"\";";
  const i = src.indexOf(START);
  const j = src.indexOf(END);
  if (i < 0 || j < 0 || j < i) return false;
  const OLD = [
    "    let baseBlock = null;",
    "    try {",
    "      baseBlock = JSON.parse(git([\"show\", `${mergeBase}:${fromTop(\"harness/allowlist.json\")}`])).guardChange ?? null;",
    "    } catch {",
    "      baseBlock = null;",
    "    }",
    "",
  ].join(crlf ? "\r\n" : "\n");
  fs.writeFileSync(MUTANT, src.slice(0, i) + OLD + src.slice(j));
  return fs.readFileSync(MUTANT, "utf8").includes("} catch {");
}

const cases = [];

// ------------------------------------------------------------------------------------- the plants
function plant(name, { wantRefusal, wantStatus, needle, forbid, allowMutate, args = [], script = GUARD, extraProtected = null }) {
  restoreAllow();
  restoreVictim();
  const a = readAllow();
  if (extraProtected) a.protected.paths = [...a.protected.paths, extraProtected];
  if (allowMutate) allowMutate(a);
  writeAllow(a);
  // Assert the plant landed, from the file on disk.
  const onDisk = readAllow();
  const planted =
    (!extraProtected || onDisk.protected.paths.includes(extraProtected)) &&
    JSON.stringify(onDisk.guardChange ?? null) === JSON.stringify(a.guardChange ?? null);
  touchVictim();
  const r = run(script, args);
  restoreAllow();
  restoreVictim();

  const statusOk = wantStatus === undefined ? (wantRefusal ? r.status !== 0 : r.status === 0) : r.status === wantStatus;
  const needleOk = needle ? r.out.includes(needle) : true;
  const forbidOk = forbid ? !r.out.includes(forbid) : true;
  const ok = planted && statusOk && needleOk && forbidOk;
  cases.push({ name, ok, status: r.status, planted, needleOk, forbidOk });
  console.log(`\n${name}`);
  console.log(`  plant landed   : ${planted}`);
  console.log(`  guard exit     : ${r.status}${wantStatus !== undefined ? ` (wanted ${wantStatus})` : wantRefusal ? " (wanted non-zero)" : " (wanted 0)"}`);
  if (needle) console.log(`  says           : ${needleOk ? "yes" : "NO"}  "${needle}"`);
  if (forbid) console.log(`  does NOT say   : ${forbidOk ? "correct" : "IT DOES"}  "${forbid}"`);
  console.log(`  -> ${ok ? "ok" : "FAIL"}`);
  return ok;
}

plant("2  A PROTECTED FILE MODIFIED, the block identical to the base's", {
  wantRefusal: true,
  wantStatus: 1,
  needle: "identical to the one on the base ref",
  forbid: "declared guard change:",
  allowMutate: (a) => { a.guardChange = baseGuardChange(); },
});

plant("3  A PROTECTED FILE MODIFIED, a real new declaration (must NOT fail)", {
  wantRefusal: false,
  wantStatus: 0,
  needle: "declared guard change:",
  allowMutate: (a) => { a.guardChange = { ...a.guardChange, reason: LONG }; },
});

plant("4  A PROTECTED FILE MODIFIED, a one-word declaration", {
  wantRefusal: true,
  wantStatus: 1,
  needle: "at least 60 are needed",
  forbid: "declared guard change:",
  allowMutate: (a) => { a.guardChange = { ...a.guardChange, reason: "done" }; },
});

plant(`5  THE FAIL-OPEN: base ${PRE_ALLOWLIST_BASE} has no allowlist at all`, {
  wantRefusal: true,
  wantStatus: 2,
  needle: "does not exist at the merge base",
  forbid: "declared guard change:",
  args: ["--base", PRE_ALLOWLIST_BASE],
  extraProtected: TEMP_PROTECTED,
});

if (!writeMutant()) {
  cases.push({ name: "5b THE MUTANT (old bare catch) - could not be built", ok: false, status: -1 });
  console.log("\n5b THE MUTANT (old bare catch)\n  -> FAIL: the markers this prover replaces are no longer in diff-guard.mjs.");
} else {
  plant(`5b THE SAME PLANT against the MUTANT: it ACCEPTS, so the hole is real`, {
    wantRefusal: false,
    wantStatus: 0,
    needle: "declared guard change:",
    args: ["--base", PRE_ALLOWLIST_BASE],
    extraProtected: TEMP_PROTECTED,
    script: MUTANT,
  });
  fs.rmSync(MUTANT, { force: true });
}

// --------------------------------------------------------------------------------- the restoration
console.log("\nRESTORED");
const allowBack = sha(ALLOWLIST) === allowSha;
const victimBack = sha(VICTIM) === victimSha;
const mutantGone = !fs.existsSync(MUTANT);
for (const [name, ok] of [
  ["harness/allowlist.json byte-identical", allowBack],
  [`${VICTIM_REL} byte-identical`, victimBack],
  ["the mutant is deleted", mutantGone],
]) {
  console.log(`  ${ok ? "ok  " : "FAIL"}  ${name}`);
}

const failed = cases.filter((c) => !c.ok);
console.log(
  `\n${cases.length + 1} case(s): baseline + ${cases.length} plant(s). ` +
    `${failed.length === 0 ? "ALL GAVE THE VERDICT THEY MUST" : `${failed.length} DID NOT`}`,
);
for (const c of failed) console.log(`  FAILED: ${c.name} (exit ${c.status})`);
const clean = allowBack && victimBack && mutantGone;
if (!clean) console.log("  FAILED: the tree was not restored byte-identically");
process.exit(failed.length === 0 && clean ? 0 : 1);
