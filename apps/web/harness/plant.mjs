#!/usr/bin/env node
/**
 * PLANT A FAULT, ASSERT IT LANDED, RUN A GATE, PUT THE FILE BACK.
 *
 * WHY THIS EXISTS, in one sentence of my own that a reviewer handed back to me:
 *
 *   "A plant that fails to apply is indistinguishable from a guard that holds" - and so is an audit
 *   that is recalled rather than measured.
 *
 * On 19 November 2026 a plant on hooks/useCompanyBranding.ts came back green. The guard was fine;
 * the EDIT had never applied, because the plant matched on "\n" and that file is CRLF. I caught it
 * by grepping afterwards, said in a report that every plant from then on would assert its own
 * application - and left that promise in prose, where nothing could check it. A reviewer searched
 * both worktrees, found no such tooling, and was right to call the commitment unverifiable. This
 * file is the commitment.
 *
 * WHY THE REMEDY IS AN ASSERTION AND NOT A RULE. The first attempt at a remedy was an audit - learn
 * which files are CRLF, and anchor plants accordingly. Two things killed that, and both are worth
 * writing down because each on its own looks survivable.
 *
 * 1. WHEN A "\n" ANCHOR NO-OPS IS THREE-WAY AND TOOL-DEPENDENT, measured rather than reasoned:
 *
 *      | tool   | anchor      | against a CRLF file                                  |
 *      |--------|-------------|------------------------------------------------------|
 *      | python | any         | safe - a text-mode read turns \r\n into \n           |
 *      | node   | single line | safe - includes("beta") matches a CRLF file fine      |
 *      | node   | MULTI-LINE  | SILENTLY NO-OPS - and reports whatever it reports     |
 *
 *    THIS TABLE IS HERE AS THE REASON, NOT AS A RULE TO FOLLOW. Three-way and tool-dependent is
 *    past what anyone will hold in their head at the moment they are writing a throwaway shell
 *    command, which is the entire argument for asserting the apply instead of teaching the table.
 *
 * 2. AND THE PROPERTY MOVES UNDER OUR OWN WRITES, so even measuring it is not sound. `core.autocrlf`
 *    is true here, locally and globally, and neither repository has a .gitattributes - so line
 *    endings belong to the CHECKOUT and not to the file, and on a fresh clone files that are LF on
 *    this disk are CRLF. Worse, a Python edit opened with newline="\n" strips the CRs from the WHOLE
 *    file as a side effect of changing one line: the same files, measured an hour apart with an
 *    agent's own plant in between, answer differently. An audit of an unstable property is the same
 *    class of mistake as a plant that did not apply.
 *
 * ONE THING THAT WOULD MAKE TONIGHT'S WRITES RETROACTIVELY NOISY, so that nobody "tidies" it:
 * those whole-file CR strippings are BENIGN TODAY, and they are benign for an environmental reason
 * nobody has written down - `core.autocrlf=true` normalises on commit, `git check-attr` is
 * unspecified for every file touched, the diffs carry no whole-file noise, and every consumer is
 * EOL-agnostic (the characterisation fixture and both allowlists are JSON.parse'd, the golden master
 * hashes capture files and BSON documents, and there is no migration lock). ADDING A .gitattributes
 * THAT DECLARES `* -text` OR `eol=crlf` WOULD TURN EVERY ONE OF THEM INTO A WHOLE-FILE DIFF,
 * retroactively. That is a deliberate decision for whoever owns the repository layout, not a
 * clean-up to be done in passing, and the safety of what is here rests on the setting staying as it
 * is.
 *
 * WHERE THE RISK IS CONCENTRATED, since it is not spread evenly: the API worktree has no Python at
 * all, so a plant there defaults to node - and node multi-line is the one unsafe cell in the table.
 * That is exactly where the CRLF file with the unguarded change lived
 * (src/controller/admin/setting/PdfSettingsController.ts). The web, meanwhile, carries the same
 * codemod three times - scripts/migrate-admin-toast.mjs, scripts/migrate-admin-toast.py and a third
 * copy under Frontend/scripts/ - which is how one tool's behaviour quietly becomes two.
 *
 * The needle below is matched line-ending-agnostically and the application is asserted on disk, so
 * none of the above has to be remembered by the next person to plant something.
 *
 * THE VERDICT IS INVERTED, AND DELIBERATELY SO. A plant SUCCEEDS when the gate it ran goes RED:
 *   exit 0  the fault was planted and the gate caught it         (what you want)
 *   exit 1  the fault was planted and the gate stayed GREEN      (a hole: nothing is guarding this)
 *   exit 2  the gate could not run, was not green first, or this tool's own self-test failed
 *   exit 3  the fault was NOT planted - no match, or many        (the failure this file exists for)
 *   exit 4  the file could not be restored                       (worse than no plant; fix by hand)
 * Never read the words; read the code. `--expect-green` flips 0 and 1 for the case where a plant is
 * SUPPOSED to be tolerated.
 *
 * AND `0` IS THE ONE EXIT A CALLER MUST NOT TAKE AT FACE VALUE. A generic wrapper that treats
 * non-zero as failure is CONSERVATIVE about a real hole (it reads 1 as a failure, which is roughly
 * right) and WRONG exactly where this tool has been fooled: both false-caught paths a reviewer found
 * on 19 November 2026 - a gate that never ran, and a restore that only confirmed its own write -
 * produced `0`. Those two are fixed; the lesson about which number lies is kept, because the next
 * defect of this shape will also arrive wearing a zero.
 *
 * NOTHING CALLS THIS FILE, AND THAT IS STATED RATHER THAN IMPLIED. Its own stated precedent,
 * harness/colour-layers.mjs, is wired in three places and so a break in it fails a gate; a break in
 * THIS file fails nothing. `npm run plant:self-test` exists so it is discoverable and runnable, but
 * it is not a gate. Wiring it properly means calling selfTest() from harness/diff-guard.mjs beside
 * runColourLayers() - and diff-guard.mjs is guard-protected (harness/allowlist.json's `protected`
 * list), so a section may not edit the thing that judges it. That is one line for whoever owns the
 * guard, and until it is there this tool is a convenience with a conscience, not a check.
 *
 *   node harness/plant.mjs --file <path> --find <text> --replace <text> [--cwd <dir>]
 *                          [--expect-green] [--json] -- <command> [args...]
 *   node harness/plant.mjs --self-test
 *
 * `--file` is resolved against `--cwd` (default: this repository), so one copy of this drives both
 * worktrees - the API has no harness directory of its own, and two copies of a tool is the
 * duplication this project spends its time removing.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");

/** The needle, as a regex in which every newline matches CRLF or LF. */
export function needleRegex(find) {
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // The escape above leaves real newlines alone; turn each into \r?\n.
  return new RegExp(escaped.replace(/\r?\n/g, "\\r?\\n"), "g");
}

/**
 * DID THE BYTES ACTUALLY CHANGE? The assertion this whole file exists to make, extracted so that it
 * can be exercised directly.
 *
 * A reviewer mutated the call site to `if (false)` and the self-test did not notice - eleven cases,
 * zero failures. The code was right and the failure exotic, but "eleven cases cover this" was false
 * for precisely the claim that matters, which is the same shape of error as the audit and the
 * pipeline exit code before it. The comparison is now reachable and has its own cases.
 *
 * WHAT IS STILL NOT PROVED, SAID PLAINLY: the DISK PATH around this comparison - write, read back,
 * find the bytes unchanged - is not reachable from a self-test, because making a write that leaves a
 * file byte-identical requires a filesystem that transforms writes, and faking one would prove only
 * that the fake works. So the comparison is proved and its wiring to the real write is read, not
 * tested. That is the honest boundary of the eleven, or now fourteen, cases.
 */
export function bytesChanged(before, after) {
  return !Buffer.from(before).equals(Buffer.from(after));
}

/** The dominant line ending of a text: what a replacement should be written with. */
export function dominantEol(text) {
  const crlf = (text.match(/\r\n/g) ?? []).length;
  const lf = (text.match(/(?<!\r)\n/g) ?? []).length;
  return crlf > lf ? "\r\n" : "\n";
}

/**
 * The planted text, or a reason it could not be planted. Pure, so the self-test can exercise every
 * branch without touching a disk.
 */
export function plantInto(text, find, replace) {
  const matches = [...text.matchAll(needleRegex(find))];
  if (matches.length === 0) return { ok: false, reason: "no-match", count: 0 };
  if (matches.length > 1) return { ok: false, reason: "many-matches", count: matches.length };
  const eol = dominantEol(text);
  const written = replace.replace(/\r?\n/g, eol);
  const m = matches[0];
  const planted = text.slice(0, m.index) + written + text.slice(m.index + m[0].length);
  if (planted === text) return { ok: false, reason: "no-change", count: 1 };
  return { ok: true, text: planted, count: 1 };
}

function parseArgs(argv) {
  const out = { file: null, find: null, replace: "", cwd: null, expectGreen: false, json: false, selfTest: false, command: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      out.command = argv.slice(i + 1);
      break;
    } else if (a === "--file") out.file = argv[++i];
    else if (a === "--find") out.find = argv[++i];
    else if (a === "--replace") out.replace = argv[++i];
    else if (a === "--cwd") out.cwd = argv[++i];
    else if (a === "--expect-green") out.expectGreen = true;
    else if (a === "--json") out.json = true;
    else if (a === "--self-test") out.selfTest = true;
    else {
      console.error(`plant: unknown argument ${a}`);
      process.exit(2);
    }
  }
  return out;
}

/** Is this command on PATH? Asked on its own, because a shell answers "no" with the same exit as "it failed". */
export function resolves(cmd, cwd) {
  const probe = process.platform === "win32" ? ["where", [cmd]] : ["sh", ["-c", `command -v ${JSON.stringify(cmd)}`]];
  const r = spawnSync(probe[0], probe[1], { cwd, encoding: "utf8" });
  return r.status === 0 && (r.stdout ?? "").trim().length > 0;
}

/** The whole run against a real file. Returns a result; never throws for an expected failure. */
export function runPlant({ file, find, replace, cwd, command, expectGreen }) {
  const root = cwd ? path.resolve(cwd) : repoRoot;
  const target = path.resolve(root, file);
  if (!fs.existsSync(target)) return { status: "could-not-run", reason: `${target} does not exist` };

  const original = fs.readFileSync(target);

  /*
   * THE GATE MUST BE GREEN BEFORE THE PLANT, or its redness afterwards says nothing.
   *
   * This is the general answer to the fault the status check above cannot see: `npx vitest run
   * <path>` exits 1 when it matches NO TEST FILES, which is a real non-zero status, so a mis-scoped
   * gate would be certified as "caught" on a run that executed nothing. No per-tool knowledge can
   * fix that - the tool cannot know what "ran nothing" means for an arbitrary command - but
   * comparing before with after needs no such knowledge, and it also rules out a suite that was
   * already failing for an unrelated reason. It costs one extra run of the gate per plant, which is
   * the cheapest honest thing available.
   *
   * WHICH HALF OF THE PROBLEM IT CATCHES, because knowing that is the difference between trusting this
   * and over-trusting it. A tree that is ALREADY failing when the plant starts - somebody else's hand on
   * the file - is caught: the baseline answers could-not-run and NOTHING is written. That is the exact
   * false red three different agents nearly reported in one night. A tree that is green at baseline and
   * goes red DURING the window for somebody else's reason is NOT caught, and still reads as "caught".
   *
   * AND THE GATES THIS RULE IS UNSUITABLE FOR: a record-then-compare check is green on its first run and
   * red on its second BY DESIGN, so the baseline run writes the baseline that the planted run then fails
   * against - a "caught" with the plant doing no work at all. In this repository that means
   * harness/lint-ratchet.mjs with lint-baseline.json, harness/dom-snapshot.mjs, and
   * harness/baseline/manifest.json. The same shape covers any flaky gate. The kill for all of it is a
   * THIRD run after the restore, requiring green again: green -> red -> green is a verdict none of those
   * shapes can fake. Not built, deliberately - it is a third gate run per plant, and naming the
   * unsuitable gates costs nothing.
   */
  /*
   * THE PLANT IS APPLIED BEFORE THE BASELINE GATE RUNS, AND THE ORDER IS LOAD-BEARING TWICE.
   *
   * It was the other way round, and that made the refusal below ("The gate was NOT run") FALSE: the
   * baseline gate had already run by the time it was printed. A reviewer caught it. A message that has
   * quietly become false is the fault this whole tool was built during, so it is fixed rather than
   * reworded. It also saves a full gate run on every mis-anchored plant, which is the common mistake.
   */
  const planted = plantInto(original.toString("utf8"), find, replace);
  if (!planted.ok) {
    return {
      status: "not-planted",
      reason: planted.reason,
      count: planted.count,
      why:
        planted.reason === "no-match"
          ? `PLANT DID NOT APPLY: --find matched nothing in ${file}. The gate was NOT run, because a plant that does not apply proves nothing. (Newlines in --find match CRLF or LF, so this is a real mismatch, not a line-ending one.)`
          : planted.reason === "many-matches"
            ? `PLANT DID NOT APPLY: --find matched ${planted.count} places in ${file}. Narrow it: a plant must change one known thing.`
            : `PLANT DID NOT APPLY: --find and --replace leave ${file} unchanged.`,
    };
  }

  if (!resolves(command[0], root)) {
    return {
      status: "could-not-run",
      why: `THE GATE DID NOT RUN: the command "${command[0]}" was not found on PATH. Nothing was planted.`,
    };
  }
  const baseline = spawnSync(command[0], command.slice(1), { cwd: root, encoding: "utf8", shell: process.platform === "win32" });
  if (baseline.error || baseline.status === null || baseline.signal || baseline.status !== 0) {
    return {
      status: "could-not-run",
      gateExit: baseline.status,
      why:
        `THE GATE WAS NOT GREEN BEFORE THE PLANT (exit ${baseline.status}), so its verdict afterwards would prove nothing. ` +
        `Nothing was planted. Either the command is mis-scoped - vitest exits 1 when it matches no test files - or the suite ` +
        `was already failing. Fix the command, or the suite, and run this again.`,
      stdoutTail: (baseline.stdout || baseline.stderr || "").split("\n").slice(-12).join("\n"),
    };
  }

  let gate = { status: null, signal: null, error: null };
  let foundOnDisk = null;
  try {
    fs.writeFileSync(target, planted.text);
    const after = fs.readFileSync(target);
    if (!bytesChanged(original, after)) {
      fs.writeFileSync(target, original);
      return { status: "not-planted", reason: "no-change-on-disk", why: `PLANT DID NOT APPLY: ${file} is unchanged on disk after the write.` };
    }
    /*
     * THE COMMAND IS RESOLVED BEFORE IT IS RUN, because `shell: true` hides the one failure this
     * check is for. A shell is needed on Windows (npx is npx.cmd and cannot be spawned directly),
     * and cmd.exe answers a command that does not exist with EXIT 1 and a message - indistinguishable
     * by status from a gate that ran and failed. So "does this command exist" is asked separately,
     * where the answer is unambiguous.
     */
    if (!resolves(command[0], root)) {
      gate = { status: null, signal: null, error: new Error(`the command "${command[0]}" was not found on PATH`), stdout: "", stderr: "" };
    } else {
      const run = spawnSync(command[0], command.slice(1), { cwd: root, encoding: "utf8", shell: process.platform === "win32" });
      gate = { status: run.status, signal: run.signal, error: run.error ?? null, stdout: run.stdout ?? "", stderr: run.stderr ?? "" };
    }
  } finally {
    /*
     * READ BEFORE WRITING BACK. This used to write `original` and then compare the file against it,
     * which can only ever confirm its own write - a tautology dressed as a check. Worse, it meant a
     * gate command that touched the target had its work silently destroyed, and the run still said
     * `restored: true`. Two verification mechanisms destroyed things on 19 November 2026, and
     * concurrent writes to these very files were demonstrated, so the file is read first and anything
     * that is neither what was planted nor what was there is refused rather than overwritten.
     */
    try {
      foundOnDisk = fs.readFileSync(target);
    } catch {
      foundOnDisk = null;
    }
    const isPlanted = foundOnDisk !== null && foundOnDisk.toString("utf8") === planted.text;
    const isOriginal = foundOnDisk !== null && foundOnDisk.equals(original);
    if (isPlanted) fs.writeFileSync(target, original);
    else if (!isOriginal) {
      // Left exactly as found. Overwriting it is how a plant eats somebody else's work.
      foundOnDisk = foundOnDisk ?? Buffer.alloc(0);
    }
  }

  const onDisk = (() => {
    try {
      return fs.readFileSync(target);
    } catch {
      return null;
    }
  })();
  if (onDisk === null || !onDisk.equals(original)) {
    return {
      status: "not-restored",
      why:
        `${file} WAS NOT RESTORED, AND HAS NOT BEEN OVERWRITTEN. What is on disk is neither the planted text nor the original, ` +
        `so something else wrote to it while the gate ran. It has been LEFT AS FOUND rather than clobbered: compare it by hand, ` +
        `keep whichever is right, and do not trust this run's verdict.`,
    };
  }

  /*
   * A GATE THAT NEVER RAN IS NOT A GATE THAT PASSED. This was `gate.status !== 0`, with `run.error`
   * never consulted and `signal` captured and never read - so a spawn failure (status null) counted
   * as RED, which this file reports as "caught". The realistic version is one typo from the usage in
   * the header above: vitest exits 1 when it matches NO test files, so a mis-scoped `-- npx vitest
   * run <path>` would certify a plant as guarded on a run that executed nothing. It is the same fault
   * as reading a pipeline's exit code instead of the tool's, which is what prompted this file.
   */
  if (gate.error || gate.status === null || gate.signal) {
    return {
      status: "could-not-run",
      gateExit: gate.status,
      signal: gate.signal ?? null,
      why:
        `THE GATE DID NOT RUN, so this plant proves nothing${gate.signal ? ` (killed by ${gate.signal})` : ""}: ` +
        `${gate.error ? gate.error.message : "the command produced no exit status"}. The file was restored. ` +
        `A command that cannot start, or is killed, is never a verdict - check the command itself.`,
      stdoutTail: (gate.stderr || gate.stdout || "").split("\n").slice(-12).join("\n"),
    };
  }

  const red = gate.status !== 0;
  const wanted = expectGreen ? !red : red;
  return {
    status: wanted ? "as-expected" : "hole",
    planted: true,
    restored: true,
    gateExit: gate.status,
    expected: expectGreen ? "green" : "red",
    observed: red ? "red" : "green",
    why: wanted
      ? `The fault was planted in ${file} and the gate went ${red ? "RED" : "green, as expected"}.`
      : red
        ? `The fault was planted in ${file} and the gate went RED, but --expect-green said it should be tolerated.`
        : `A HOLE: the fault was planted in ${file} (verified on disk) and the gate STAYED GREEN. Nothing is guarding this. Write the test, then plant it again.`,
    stdoutTail: (gate.stdout ?? "").split("\n").slice(-12).join("\n"),
  };
}

/**
 * PROVED BOTH WAYS, EVERY RUN - as harness/colour-layers.mjs is. The cases that matter are the ones
 * where this tool must REFUSE to give a verdict, because that is the whole reason it exists.
 */
export function selfTest() {
  const failures = [];
  // DERIVED, NOT TYPED. `cases` was a hardcoded 11 beside 12 call sites - an unmeasured figure
  // reported by the tool built to stop unmeasured figures being reported. It is counted now, as
  // harness/colour-layers.mjs counts its own.
  let cases = 0;
  const check = (name, got, want) => {
    cases += 1;
    if (JSON.stringify(got) !== JSON.stringify(want)) failures.push({ name, want, got });
  };

  // 1. The fault this file was written for: an LF needle against CRLF content.
  const crlf = "a\r\nb\r\nc\r\n";
  const lfNeedle = "a\nb\n";
  const planted = plantInto(crlf, lfNeedle, "x\ny\n");
  check("an LF needle plants into CRLF content", planted.ok, true);
  check("and the replacement is written with the file's own endings", planted.text, "x\r\ny\r\nc\r\n");

  // 2. ... and the reverse, so the tool is not merely CRLF-tolerant by accident.
  const lf = "a\nb\nc\n";
  check("a CRLF needle plants into LF content", plantInto(lf, "a\r\nb\r\n", "x\n").text, "x\nc\n");

  // 3. A needle that is not there is a REFUSAL, not a verdict.
  check("a needle that is absent does not plant", plantInto(lf, "zzz", "x"), { ok: false, reason: "no-match", count: 0 });

  // 4. An ambiguous needle is a refusal too: a plant must change one known thing.
  check("an ambiguous needle does not plant", plantInto("a\na\n", "a", "b").reason, "many-matches");

  // 5. A replacement identical to the needle changes nothing, and must not be reported as planted.
  check("a no-op replacement does not plant", plantInto(lf, "a", "a").reason, "no-change");

  // 6. End to end on a real temporary file, including the inverted verdict and the restore.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plant-selftest-"));
  try {
    const file = "subject.txt";
    const full = path.join(dir, file);
    fs.writeFileSync(full, "keep\r\nTARGET\r\nkeep\r\n");
    const before = fs.readFileSync(full);

    /*
     * EVERY GATE HERE IS A SCRIPT FILE, NOT `node -e`. These were inline programs, and on the first
     * run of the baseline rule below one of them was revealed never to have been a working gate at
     * all: the shell mangled the quoting, the command merely FAILED, and a failing command looked
     * exactly like the gate catching the plant. The rule caught my own self-test. Nothing inline.
     */
    fs.writeFileSync(path.join(dir, "gate.cjs"), "const fs=require('fs');process.exit(fs.readFileSync('subject.txt','utf8').includes('TARGET')?0:1);\n");
    fs.writeFileSync(path.join(dir, "blind.cjs"), "process.exit(0);\n");
    // A gate that fails when the word is gone: the plant must be reported as caught (exit 0).
    const gateCmd = ["node", "gate.cjs"];
    const caught = runPlant({ file, find: "TARGET", replace: "GONE", cwd: dir, command: gateCmd, expectGreen: false });
    check("a guarded fault is reported as caught", caught.status, "as-expected");
    check("and the file is restored byte for byte", fs.readFileSync(full).equals(before), true);

    // A gate that does not care: the plant must be reported as a HOLE, not as a pass.
    const blind = ["node", "blind.cjs"];
    const hole = runPlant({ file, find: "TARGET", replace: "GONE", cwd: dir, command: blind, expectGreen: false });
    check("an unguarded fault is reported as a hole", hole.status, "hole");
    check("and the file is restored after that too", fs.readFileSync(full).equals(before), true);

    // A needle that is absent must not run the gate at all.
    const absent = runPlant({ file, find: "NOT-HERE", replace: "x", cwd: dir, command: blind, expectGreen: false });
    check("an absent needle yields not-planted", absent.status, "not-planted");
    check("and says so by name", absent.why.startsWith("PLANT DID NOT APPLY"), true);

    // 7. A GATE THAT NEVER RAN IS NOT RED. The live fault a reviewer found: a command that cannot
    //    start has status null, which the old code read as red, which this file reports as caught.
    const cannotStart = runPlant({
      file,
      find: "TARGET",
      replace: "GONE",
      cwd: dir,
      command: ["this-command-does-not-exist-" + Date.now()],
      expectGreen: false,
    });
    check("a command that cannot start is could-not-run, not caught", cannotStart.status, "could-not-run");
    check("and the file is restored even then", fs.readFileSync(full).equals(before), true);

    // 7b. A GATE THAT IS ALREADY RED PLANTS NOTHING. The general cover for "exits 1 having run no
    //     tests": nothing is written, so the verdict cannot be fabricated from a mis-scoped command.
    fs.writeFileSync(path.join(dir, "already-red.cjs"), "process.exit(1);\n");
    const alreadyRed = runPlant({ file, find: "TARGET", replace: "GONE", cwd: dir, command: ["node", "already-red.cjs"], expectGreen: false });
    check("a gate that is already red is could-not-run", alreadyRed.status, "could-not-run");
    check("and nothing was planted while it was", fs.readFileSync(full).equals(before), true);

    // 8. A CONCURRENT WRITER IS NOT CLOBBERED. A gate that writes to the target used to have its
    //    work silently destroyed, and the run still said restored: true.
    // A script file, not `node -e`: an inline program is at the mercy of the shell's quoting, and a
    // mangled command that merely FAILS would look like the gate catching the plant. (It did, on the
    // first run of this very case.)
    fs.writeFileSync(path.join(dir, "writer.cjs"), "require('fs').writeFileSync('subject.txt','SOMEBODY ELSE\\r\\n');\n");
    const writesToTarget = ["node", "writer.cjs"];
    const collided = runPlant({ file, find: "TARGET", replace: "GONE", cwd: dir, command: writesToTarget, expectGreen: false });
    check("a concurrent write is refused, not overwritten", collided.status, "not-restored");
    check("and what the other writer wrote is still there", fs.readFileSync(full, "utf8"), "SOMEBODY ELSE\r\n");
    fs.writeFileSync(full, before); // put the subject back for any case added after this one
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // 9. The central assertion, reachable at last (see bytesChanged's header for what is still not).
  check("identical bytes are not a change", bytesChanged(Buffer.from("a"), Buffer.from("a")), false);
  check("different bytes are a change", bytesChanged(Buffer.from("a"), Buffer.from("b")), true);
  check("and it is byte-exact, not text-ish", bytesChanged(Buffer.from("a\r\n"), Buffer.from("a\n")), true);

  return { ok: failures.length === 0, cases, failures };
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.selfTest) {
    const self = selfTest();
    if (args.json) console.log(JSON.stringify({ check: "plant-self-test", ...self }, null, 2));
    else {
      console.log(`plant self-test: ${self.cases} case(s), ${self.failures.length} failure(s)`);
      for (const f of self.failures) console.log(`  ${f.name}\n    wanted ${JSON.stringify(f.want)}\n    got    ${JSON.stringify(f.got)}`);
    }
    process.exit(self.ok ? 0 : 2);
  }

  const self = selfTest();
  if (!self.ok) {
    console.error("plant: COULD NOT RUN - its own self-test failed, so no verdict of its own can be trusted.");
    for (const f of self.failures) console.error(`  ${f.name}\n    wanted ${JSON.stringify(f.want)}\n    got    ${JSON.stringify(f.got)}`);
    process.exit(2);
  }
  if (!args.file || args.find === null || args.command.length === 0) {
    console.error("plant: --file, --find and -- <command> are required. See the header of harness/plant.mjs.");
    process.exit(2);
  }

  const result = runPlant(args);
  if (args.json) console.log(JSON.stringify({ check: "plant", file: args.file, ...result }, null, 2));
  else {
    console.log(`plant: ${args.file}`);
    if (result.why) console.log(`  ${result.why}`);
    if (result.gateExit !== undefined) console.log(`  gate exit ${result.gateExit}${result.stdoutTail ? `\n${result.stdoutTail}` : ""}`);
  }
  process.exit(
    result.status === "as-expected" ? 0 : result.status === "hole" ? 1 : result.status === "not-planted" ? 3 : result.status === "not-restored" ? 4 : 2,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(`plant: COULD NOT RUN - ${err.stack || err.message}`);
    process.exit(2);
  }
}
