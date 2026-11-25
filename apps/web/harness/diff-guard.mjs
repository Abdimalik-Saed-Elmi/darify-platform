#!/usr/bin/env node
/**
 * Brief 13 diff guard (docs/briefs/b13/RUN-DECISIONS.md decision 5; allowlist from
 * docs/ui/PATTERN-CATALOGUE.md Appendix B, kept in harness/allowlist.json).
 *
 * Fails when the branch (committed and uncommitted changes together, measured from the merge
 * base with the base ref) modifies or deletes any file that EXISTS on the base ref and is not on
 * the allowlist. New files are always allowed. package.json may change only inside "scripts".
 *
 *   node harness/diff-guard.mjs [--base <ref>]      (default: allowlist.json baseRef)
 *   npm run guard
 *
 * Exit code 0 = green, 1 = violations, 2 = the guard itself could not run.
 *
 * SINCE 18 NOVEMBER 2026, 21:10 IT ALSO HOLDS THE THREE COLOUR LAYERS APART (the owner: "--brand*
 * is forbidden inside a company surface. --company-* is forbidden inside a platform surface. The
 * meaning colours are forbidden from both settings screens. Put those three in the web diff guard
 * the same way the money-writer register is pinned."). The surfaces, the tokens, the pinned
 * exceptions and the scan are harness/colour-layers.mjs; this file runs it and fails with it. That
 * check reads the whole tree, not the diff: a layer crossed last month is as wrong as one crossed
 * today. If it cannot run, or its own self-test fails, this guard exits 2 - never 0.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runColourLayers } from "./colour-layers.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");
const allowlistPath = path.join(here, "allowlist.json");

function git(args, opts = {}) {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });
}

function parseArgs(argv) {
  const out = { base: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--base") out.base = argv[++i];
    else if (argv[i] === "--help" || argv[i] === "-h") {
      console.log("usage: node harness/diff-guard.mjs [--base <ref>]");
      process.exit(0);
    } else {
      console.error(`unknown argument ${argv[i]}`);
      process.exit(2);
    }
  }
  return out;
}

function stripScripts(jsonText, label) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`${label} is not valid JSON: ${err.message}`);
  }
  const { scripts, ...rest } = parsed;
  void scripts;
  return JSON.stringify(rest);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const allowlist = JSON.parse(fs.readFileSync(allowlistPath, "utf8"));
  const base = args.base || allowlist.baseRef;

  /*
   * THE REPOSITORY PREFIX, asked for once rather than assumed (25 November 2026, carrying this
   * guard into the monorepo).
   *
   * `repo` is this app's root. In the web repository that WAS the git top level, so the two path
   * languages git speaks coincided and nothing had to say which one a call was in. They do not
   * coincide in the monorepo, where this app is `apps/web/`:
   *   - `git show <rev>:<path>` and `git diff --name-status` are rooted at the TOP LEVEL;
   *   - `git ls-files --others` and this guard's allowlist keys are rooted at `repo`.
   * So the top-level spellings are built from the prefix, and `--relative` on the diff below puts
   * it on the same footing as `git ls-files` while scoping it to this app - the only app the
   * allowlist describes. In a repository where `repo` is the top level the prefix is the empty
   * string and `--relative` has nothing to strip, so the behaviour is identical by construction.
   *
   * AND IT IS ASKED FOR IN HERE, NOT AT MODULE SCOPE, which is where the first version of this fix
   * put it. A `git` call at module scope throws during module evaluation, before `main()` is ever
   * called - so `main().catch()` below cannot see it, node reports an uncaught error and exits
   * ONE. In this file's vocabulary 1 means "violations", so the gate would have answered "the
   * branch is dirty" when what actually happened is that it could not run. A gate that cannot
   * answer has to say so: in here, the throw lands in the catch at the bottom and exits TWO.
   */
  let prefix;
  try {
    prefix = git(["rev-parse", "--show-prefix"]).trim();
  } catch (err) {
    console.error(`diff-guard: cannot read this tree's prefix inside its repository (${err.stderr || err.message})`);
    process.exit(2);
  }
  const fromTop = (p) => `${prefix}${p}`;

  let mergeBase;
  try {
    mergeBase = git(["merge-base", base, "HEAD"]).trim();
  } catch (err) {
    console.error(`diff-guard: cannot find merge base of ${base} and HEAD (${err.stderr || err.message})`);
    process.exit(2);
  }

  const allowed = new Map();
  for (const e of allowlist.allow) allowed.set(e.path, `allow: ${e.rule}`);
  for (const group of ["displayGuards", "optionFilters"]) {
    const g = allowlist.r91[group];
    for (const p of g.paths) if (!allowed.has(p)) allowed.set(p, `r91 ${group}: ${g.rule}`);
  }
  // Named groups of accepted shared changes (Brief 13 run 2: the branding), same shape as the r91 groups.
  for (const g of allowlist.accepted || []) for (const p of g.paths) if (!allowed.has(p)) allowed.set(p, `accepted (${g.name}): ${g.rule}`);
  const scriptsOnly = new Map(allowlist.scriptsOnly.map((e) => [e.path, e.rule]));
  const exempt = allowlist.exemptPrefixes.paths;
  const protectedPaths = allowlist.protected.paths;

  /*
   * ITEM W: THE DECLARED DELETION (the owner, 19 November 2026, 06:30 section 3, authorising this
   * guard change: "The declared `deleted` list, answering only a `D`, with a stale declaration
   * failing. Renaming the hook to keep a dead file forever would institutionalise a lie in the pin
   * list.")
   *
   * The gap: a `D` on any path this guard watches was ALWAYS a violation, so a dead file could not
   * be removed at all without editing the guard. It bit when a dead, unmeasured second writer of the
   * company's theme tokens was deleted on the colour guard's OWN written advice and a different
   * guard refused it.
   *
   * CORRECTED 23 November 2026, after an independent review, because the description was narrower
   * than the thing: this paragraph used to quote the refusal as "on the allowlist for modification,
   * not deletion", which is the message an ALLOWLISTED path gets. The file that actually prompted
   * this - `contexts/ThemeContext.tsx` - is not on the allowlist at all, so it would have hit the
   * catch-all ("exists on origin/phase-0/screens and is not on the allowlist"), and the quoted
   * sentence described a refusal it would never have received.
   *
   * And the mechanism is correspondingly wider than that quote implies: because the declaration is
   * consulted before the allowlist check, **a declaration answers a `D` on ANY file that exists at
   * the baseline**, listed or not. That is what the owner authorised - "answering only a `D`" says
   * nothing about allowlist membership - and it is how the landed deletion worked. It is written
   * here because a reader of the old paragraph would have believed the narrower rule.
   *
   * THREE PROPERTIES, and the third is the one that keeps this from becoming a back door:
   *   1. a declaration answers ONLY a `D`. It says nothing about a modification, so it cannot be
   *      used to smuggle an edit past the allowlist;
   *   2. its reason must be a real sentence - the same 60-character bar `guardChange` uses, because
   *      a one-word reason is a rubber stamp;
   *   3. A STALE DECLARATION FAILS THE GUARD. If a path is declared deleted and is NOT deleted in
   *      this diff, that is a refusal. Without this the list would quietly become a STANDING
   *      PERMISSION to delete those paths - exactly the "lie in the pin list" he refused, one level
   *      up. A declaration is a statement about THIS change, and it has to expire by construction.
   */
  const declaredDeletions = new Map(
    (allowlist.deleted || []).map((e) => [e.path, typeof e.reason === "string" ? e.reason.trim() : ""]),
  );
  const isProtected = (p) => protectedPaths.some((x) => (x.endsWith("/") ? p.startsWith(x) : p === x));
  const isExempt = (p) => !isProtected(p) && exempt.some((x) => p.startsWith(x));

  // Working tree (and index) against the merge base: catches committed and uncommitted changes.
  // --no-renames: a rename shows as D + A, so the deleted side is judged like any deletion.
  // --relative: emit paths rooted at `repo`, and judge only this app (see the prefix note above).
  const raw = git(["diff", "--relative", "--name-status", "--no-renames", "-z", mergeBase]);
  const parts = raw.split("\0").filter((s) => s.length > 0);
  const changes = [];
  for (let i = 0; i < parts.length; i += 2) changes.push({ status: parts[i], path: parts[i + 1].replace(/\\/g, "/") });
  /*
   * W1, 23 November 2026, found by an independent review: a declaration is credited HERE, from the
   * diff itself, and not inside the branch that happens to handle the path.
   *
   * It used to be credited at the point of acceptance, which sits after the `scriptsOnly`,
   * `isProtected` and `isExempt` branches - each of which `continue`s first. So deleting an exempt
   * file (anything under `harness/`, for instance) and declaring it properly produced a refusal
   * reading "is declared in deleted but nothing deletes it in this change", while the diff plainly
   * showed a `D` for it. The verdict failed in the safe direction, but the SENTENCE was false, which
   * is the exact class of fault both this guard and item W exist to end: a false statement in the one
   * place the guard trusts.
   *
   * It has to come after `changes` is built, which the first attempt got wrong - and the guard said
   * so properly, exiting 2 ("the guard itself could not run") rather than pretending to a verdict.
   */
  const deletionsUsed = new Set(
    changes.filter((c) => c.status === "D" && declaredDeletions.has(c.path)).map((c) => c.path),
  );

  // Untracked files are new files: allowed, but counted for the summary.
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean);

  const violations = [];
  const accepted = [];
  let added = 0;
  /*
   * Is a guard change declared in THIS diff? Read `guardChange` at the merge base and now; it must
   * have changed, and its reason must be long enough to be a sentence somebody wrote on purpose.
   */
  let declaredGuardChange = null;
  let guardChangeProblem = "No guardChange block has changed in this branch.";
  {
    const nowBlock = allowlist.guardChange ?? null;
    /*
     * THE BARE `catch` THAT MADE THIS GUARD FAIL OPEN, AND SILENTLY (the owner, 25 November 2026,
     * 12:15 item 5: "a wrong path accepting every guard-protected file WHILE THE EXIT CODE DOES NOT
     * MOVE is the worst shape a guard has: it fails open and silently. This is exactly what the
     * declared-`deleted` machinery was built for - use it.").
     *
     * WHAT IT WAS:
     *
     *     try  { baseBlock = JSON.parse(git(["show", `${mergeBase}:${fromTop(...)}`])).guardChange }
     *     catch { baseBlock = null }
     *
     * Every reason that read could fail - a wrong prefix, a path spelled differently at the base
     * ref, an unreadable object, unparseable JSON - landed on the same `null`. And `null` is the
     * ONE value that makes `changed` true for any branch that has a `guardChange` block at all,
     * which every branch does. So one wrong path turned the question "did THIS branch declare its
     * guard change?" into "does this branch have an allowlist?", every guard-protected file was
     * accepted under `declared guard change:`, and THE EXIT CODE DID NOT MOVE - only the verdict
     * line, which nothing reads.
     *
     * THE FIX IS THIS REPOSITORY'S OWN RULE: A GATE THAT CANNOT ANSWER MUST SAY SO AND FAIL.
     *
     *   1. The base path is no longer built by string arithmetic. `git ls-files --full-name` is
     *      asked where the allowlist this guard just read actually lives inside the repository, so
     *      a wrong spelling cannot be produced here at all. It must agree with `fromTop`, and a
     *      disagreement means the prefix arithmetic the rest of this file depends on is wrong, so
     *      it is a refusal and not a shrug.
     *   2. ABSENT AT THE MERGE BASE IS A REFUSAL, NOT A `null`. With no base block there is
     *      nothing for this branch's block to have DIFFERED FROM, so the guard cannot tell a
     *      declaration from the mere presence of an allowlist - which is the fail-open in its
     *      purest form. It exits 2 and says which ref and which path.
     *   3. Present but unreadable, or present but not JSON, are refusals for the same reason.
     *
     * Every one of those exits TWO, which in this file's vocabulary means "the guard itself could
     * not run" - never 0, and never 1, because 1 would say "the branch is dirty" about a question
     * the guard never managed to ask.
     *
     * Proved in harness/prove-guard-change-declaration.mjs, five plants. The fifth is this
     * paragraph's own case and it is measured, not argued: at base 534053cd - a real ancestor of
     * HEAD, from before harness/allowlist.json existed - the old form printed
     * "declared guard change:" over a protected path and exited 0.
     */
    const basePathFromPrefix = fromTop("harness/allowlist.json");
    let basePath;
    {
      let listed;
      try {
        listed = git(["ls-files", "--full-name", "-z", "--", allowlistPath]).split("\0").filter(Boolean);
      } catch (err) {
        console.error(`diff-guard: cannot ask git where ${allowlistPath} lives in this repository (${err.stderr || err.message})`);
        process.exit(2);
      }
      if (listed.length !== 1) {
        console.error(
          `diff-guard: git lists ${listed.length} tracked path(s) for the allowlist it just read (${allowlistPath}); ` +
            "it needs exactly one to compare this branch's guardChange block against the base ref, so it cannot answer.",
        );
        process.exit(2);
      }
      basePath = listed[0];
      if (basePath !== basePathFromPrefix) {
        console.error(
          `diff-guard: the allowlist is tracked at "${basePath}" but this guard's prefix arithmetic spells it ` +
            `"${basePathFromPrefix}". Every other git call in here is built the same way, so the guard cannot answer.`,
        );
        process.exit(2);
      }
    }
    let baseBlock = null;
    {
      let listedAtBase;
      try {
        listedAtBase = git(["ls-tree", "--full-tree", "--name-only", "-z", mergeBase, "--", basePath]).split("\0").filter(Boolean);
      } catch (err) {
        console.error(`diff-guard: cannot ask ${mergeBase.slice(0, 12)} whether ${basePath} exists (${err.stderr || err.message})`);
        process.exit(2);
      }
      if (listedAtBase.length === 0) {
        console.error(
          `diff-guard: ${basePath} does not exist at the merge base ${mergeBase.slice(0, 12)}, so there is no ` +
            "guardChange block for this branch's to have changed from. A declaration is a CHANGE to that block, " +
            "and with no base copy this guard cannot tell a declared guard change from an undeclared one. " +
            `Run it against a base ref that has the allowlist (the allowlist's own baseRef is ${allowlist.baseRef}).`,
        );
        process.exit(2);
      }
      let baseText;
      try {
        baseText = git(["show", `${mergeBase}:${basePath}`]);
      } catch (err) {
        console.error(
          `diff-guard: ${basePath} is listed at ${mergeBase.slice(0, 12)} but could not be read ` +
            `(${err.stderr || err.message}), so this guard cannot tell a declared guard change from an undeclared one.`,
        );
        process.exit(2);
      }
      try {
        baseBlock = JSON.parse(baseText).guardChange ?? null;
      } catch (err) {
        console.error(
          `diff-guard: ${basePath} at ${mergeBase.slice(0, 12)} is not valid JSON (${err.message}), so this guard ` +
            "cannot tell a declared guard change from an undeclared one.",
        );
        process.exit(2);
      }
    }
    const reason = typeof nowBlock?.reason === "string" ? nowBlock.reason.trim() : "";
    const changed = JSON.stringify(nowBlock ?? null) !== JSON.stringify(baseBlock ?? null);
    if (!changed) {
      guardChangeProblem = "Its guardChange block is identical to the one on the base ref.";
    } else if (reason.length < 60) {
      guardChangeProblem = `Its guardChange reason is ${reason.length} characters; at least 60 are needed to say what was done.`;
    } else {
      declaredGuardChange = reason.length > 120 ? `${reason.slice(0, 117)}...` : reason;
    }
  }

  for (const c of changes) {
    if (c.status === "A") {
      added += 1;
      continue;
    }
    const p = c.path;
    if (scriptsOnly.has(p)) {
      if (c.status !== "M") {
        violations.push({ ...c, why: `${p} may not be ${c.status === "D" ? "deleted" : "changed this way"} (${scriptsOnly.get(p)})` });
        continue;
      }
      const before = git(["show", `${mergeBase}:${fromTop(p)}`]);
      const after = fs.readFileSync(path.join(repo, p), "utf8");
      let same;
      try {
        same = stripScripts(before, `${p}@${mergeBase.slice(0, 7)}`) === stripScripts(after, p);
      } catch (err) {
        violations.push({ ...c, why: err.message });
        continue;
      }
      /*
       * THE ONE SCRIPT THAT MAY NOT CHANGE IS THE ONE THAT RUNS THIS GUARD (17 November 2026, row 27
       * of the gate audit).
       *
       * `package.json` is `scriptsOnly`, and `stripScripts` removes the WHOLE scripts block before
       * comparing - so every script in it is free to change, including `guard` itself. A branch could
       * set `"guard": "true"` and this file would accept the change that stopped it running: the guard
       * permitting its own removal, which is the same fault as a verdict that can only be wrong in
       * the passing direction, one level further out.
       *
       * So the `guard` script is compared on its own, by name. Everything else in the block stays as
       * free as it was.
       */
      if (p === "package.json") {
        /*
         * AND `typecheck` JOINS `guard` (23 November 2026), because a reviewer found the new gate had
         * not inherited this protection. `harness/typecheck-gate.mjs` sat under the exempt `harness/`
         * prefix and outside `protected.paths`, and this block stripped the whole scripts list - so
         * `"typecheck": "true"` was an accepted change, and so was replacing the gate script with
         * `process.exit(0)`. Both are "the guard permitting its own removal", the fault the paragraph
         * above was written about, in a second place. The gate's four files are now protected and its
         * script is compared by name.
         */
        const scriptOf = (text, name, label) => {
          try {
            return (JSON.parse(text).scripts ?? {})[name] ?? null;
          } catch {
            throw new Error(`${label} is not readable JSON`);
          }
        };
        /*
         * ADDING A GATE IS ALLOWED; WEAKENING ONE IS NOT - and the difference needed stating, because
         * the first version of this rule refused the commit that introduced the typecheck gate. The
         * script was absent at the merge base, so "unchanged" was never going to be true for it.
         *
         * So: a script that EXISTED may not change at all. A script that did not exist may be added
         * only if what is added actually runs the gate file it is named for - otherwise
         * `"typecheck": "true"` on a branch whose baseline had no such script would be a free pass,
         * which is the same hole in a new place.
         */
        const RUNS = { guard: "harness/diff-guard.mjs", typecheck: "harness/typecheck-gate.mjs" };
        let pinnedScriptChanged = false;
        for (const name of ["guard", "typecheck"]) {
          const scriptBefore = scriptOf(before, name, `${p}@${mergeBase.slice(0, 7)}`);
          const scriptAfter = scriptOf(after, name, p);
          if (scriptBefore === null && scriptAfter !== null) {
            if (String(scriptAfter).includes(RUNS[name])) continue;
            violations.push({
              ...c,
              why:
                `${p} adds a "${name}" script that does not run ${RUNS[name]}: ` +
                `${JSON.stringify(scriptAfter)}. A gate script may be added, but it has to run the gate.`,
            });
            pinnedScriptChanged = true;
            break;
          }
          if (scriptBefore !== scriptAfter) {
            violations.push({
              ...c,
              why:
                `${p} changes the "${name}" script itself, from ${JSON.stringify(scriptBefore)} to ` +
                `${JSON.stringify(scriptAfter)}. A branch may change any other script; it may not change ` +
                `one that runs a gate.`,
            });
            pinnedScriptChanged = true;
            break;
          }
        }
        if (pinnedScriptChanged) continue;
      }
      if (same) accepted.push({ ...c, rule: `scriptsOnly: ${scriptsOnly.get(p)}` });
      else violations.push({ ...c, why: `${p} changed outside its scripts block (${scriptsOnly.get(p)})` });
      continue;
    }
    if (isProtected(p)) {
      /*
       * A GUARD IMPROVEMENT MAY LAND, IF IT DECLARES ITSELF (the owner, 17 November 2026, 01:20).
       *
       * These files are protected so a branch cannot rewrite the thing that judges it. That was right
       * and it had one bad consequence: the guard failed on every branch that IMPROVED the guard, so
       * the honest response was to stop running it - and a guard nobody runs "is the seven wrappers
       * again, one level out".
       *
       * His fix is the money-writer register's bargain: the change is allowed when somebody writes
       * down what they did, in the same diff, and refused when they do not. `guardChange` in
       * allowlist.json must DIFFER from the merge base's and carry a reason of real length. Clearing
       * it, shortening it, or leaving last change's text in place all fail.
       */
      if (declaredGuardChange) {
        accepted.push({ ...c, rule: `declared guard change: ${declaredGuardChange}` });
      } else {
        violations.push({
          ...c,
          why:
            `${p} is guard-protected (${allowlist.protected.rule}) and this branch has NOT declared a guard change. ` +
            `${guardChangeProblem} Change "guardChange" in harness/allowlist.json in this same commit, saying what you did and why.`,
        });
      }
      continue;
    }
    if (isExempt(p)) {
      accepted.push({ ...c, rule: `exempt: ${allowlist.exemptPrefixes.rule}` });
      continue;
    }
    /*
     * A declared deletion, answering only this `D` (item W). Checked BEFORE the allowlist branch,
     * because the whole point is that a path watched for modification may still be removed when
     * somebody says so in writing, in the same change.
     */
    if (c.status === "D" && declaredDeletions.has(p)) {
      const reason = declaredDeletions.get(p);
      // Credited above, from the diff, so that a `D` on an exempt or protected path counts too.
      if (reason.length < 60) {
        violations.push({
          ...c,
          why:
            `${p} is declared in "deleted" but its reason is ${reason.length} characters; at least ` +
            "60 are needed to say what the file was and why it is dead",
        });
      } else {
        accepted.push({ ...c, rule: `declared deletion: ${reason.length > 120 ? `${reason.slice(0, 117)}...` : reason}` });
      }
      continue;
    }
    if (allowed.has(p)) {
      if (c.status === "D")
        violations.push({
          ...c,
          why:
            `${p} is on the allowlist for modification, not deletion. Declare it in "deleted" in ` +
            "harness/allowlist.json in this same change, with a reason saying what the file was and " +
            "why it is dead",
        });
      else accepted.push({ ...c, rule: allowed.get(p) });
      continue;
    }
    violations.push({ ...c, why: `${p} exists on ${base} and is not on the allowlist (status ${c.status})` });
  }

  /*
   * A STALE DECLARATION FAILS (item W, property 3). Every entry in "deleted" must have answered a
   * real `D` in THIS diff. One that did not is either a leftover from a change that has already
   * landed, or a permission somebody is holding open for later - and either way the list would
   * otherwise grow into a standing licence to delete those paths, which is the "lie in the pin
   * list" the owner refused. A declaration expires by construction, not by anyone remembering.
   */
  for (const [p, reason] of declaredDeletions) {
    if (deletionsUsed.has(p)) continue;
    const present = fs.existsSync(path.join(repo, p));
    violations.push({
      status: "!",
      path: p,
      why:
        `${p} is declared in "deleted" but nothing deletes it in this change` +
        `${present ? " and the file is still present" : ""}. A declaration answers one deletion and ` +
        "then expires: remove the entry, or the list becomes a standing permission. " +
        `(reason on file: ${reason.length > 80 ? `${reason.slice(0, 77)}...` : reason || "(none)"})`,
    });
  }

  console.log(`diff-guard: base ${base} (merge base ${mergeBase.slice(0, 12)}), ${changes.length} changed path(s), ${untracked.length} untracked`);
  console.log(`  new files: ${added + untracked.length}`);
  if (accepted.length) {
    console.log(`  allowed modifications (${accepted.length}):`);
    for (const a of accepted) console.log(`    ${a.status} ${a.path}\n        ${a.rule}`);
  }
  /*
   * THE COLOUR LAYERS (see the header). Run after the diff so both verdicts are printed together,
   * and judged on what the check RETURNS, never on what it prints.
   */
  const layers = await runColourLayers(repo);
  if (layers.status === "could-not-run") {
    console.error(`diff-guard: the colour-layer check could not run: ${layers.reason}`);
    for (const f of layers.self?.failures ?? []) console.error(`    ${f.name}\n        wanted ${JSON.stringify(f.want)}\n        got    ${JSON.stringify(f.got)}`);
    process.exit(2);
  }
  console.log(
    `  colour layers: ${layers.scanned} file(s) read, ${layers.references} layer token reference(s), ${layers.pinned} pinned, self-test ${layers.self.cases}/${layers.self.cases}, ${layers.violations.length} refused`,
  );
  for (const v of layers.violations) violations.push({ status: "!", path: `${v.file} [colour layer: ${v.rule}]`, why: v.why });

  if (violations.length) {
    console.log(`  VIOLATIONS (${violations.length}):`);
    for (const v of violations) console.log(`    ${v.status} ${v.path}\n        ${v.why}`);
    console.log("diff-guard: FAIL");
    process.exit(1);
  }
  console.log("diff-guard: OK");
}

main().catch((err) => {
  console.error(`diff-guard: could not run (${err.stack || err.message})`);
  process.exit(2);
});
