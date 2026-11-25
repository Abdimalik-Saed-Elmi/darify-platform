# 06 — the web diff guard (`harness/diff-guard.mjs`)

**The claim, in one sentence:** a branch may not modify or delete a file that **exists on the base
ref** and is not on the allowlist; `package.json` may change only inside its `scripts` block and
never in the `guard` or `typecheck` script itself; a guard-protected file may change only when the
same diff **declares** the guard change; a declared deletion answers exactly one `D` and then
expires — and the guard fails with the colour-layer check, never without it.

**Entry point:** `node harness/diff-guard.mjs` (= `npm run guard`), cwd = the web app root.

- baseline: `C:\dev\sukaan-wt\b13-land-web`
- monorepo: `C:\dev\darify-platform\apps\web`

**Carried:** **YES, after a path fix** — four git call sites in `harness/diff-guard.mjs`, listed
with their line numbers below. No rule was loosened, no allowlist entry was added, no skip was
introduced, and the allowlist is byte-for-byte (parse-for-parse) the one the baseline ran against.

Exit codes, from the file's own header: **0** = green, **1** = violations, **2** = the guard itself
could not run. The verdict is the exit code; the stdout report is this gate's only artifact, since
it has no `--json`, and the counts below are copied from it.

---

## Baseline — `C:\dev\sukaan-wt\b13-land-web`, web `spike/b21-ui` at `9b80e0e`

| | |
|---|---|
| exit code | **0** (`EXIT=$?` immediately after the run) |
| artifact | `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3b\06-base.txt` (315 lines; stderr empty) |
| base ref | `origin/phase-0/screens` |
| merge base | `980bfa1c758e` |
| changed paths | **233** |
| untracked | **0** |
| new files | **78** |
| allowed modifications | **155** |
| violations | **0** |
| colour layers | 1170 files read, 549 references, 4 pinned, self-test 30/30, **0 refused** |
| final line | `diff-guard: OK` |

## In the monorepo — `C:\dev\darify-platform`, `main` at `b77c40f8`

### Before the fix, because the size of the breakage is the finding

| | |
|---|---|
| exit code | **1** |
| artifact | `…\scratchpad\l3b\06-mono-unfixed.txt` |
| merge base | `5dd190f23306` |
| changed paths | **2797** |
| new files | **2642** |
| allowed modifications | **0** (the line is absent: nothing matched anything) |
| violations | **159** |
| colour layers | 1170 / 549 / 4 / 30/30 / 0 refused |
| final line | `diff-guard: FAIL` |

Every one of the 159 reads like
`M apps/web/app/auth/sign-in/page.tsx — … exists on origin/phase-0/screens and is not on the
allowlist (status M)`. The allowlist keys are web-relative (`app/auth/sign-in/page.tsx`); the diff
now spoke in monorepo-relative paths; nothing could match.

### After the fix

| | |
|---|---|
| exit code | **0** |
| artifact | `…\scratchpad\l3b\06-mono-fixed.txt` (315 lines; stderr empty) |
| base ref | `origin/phase-0/screens` |
| merge base | `5dd190f23306` |
| changed paths | **233** |
| untracked | **0** |
| new files | **78** |
| allowed modifications | **155** |
| violations | **0** |
| colour layers | 1170 files read, 549 references, 4 pinned, self-test 30/30, **0 refused** |
| final line | `diff-guard: OK` |

**`diff 06-base.txt 06-mono-fixed.txt` returns exactly one hunk**, and it is the merge-base SHA:

```
1c1
< diff-guard: base origin/phase-0/screens (merge base 980bfa1c758e), 233 changed path(s), 0 untracked
---
> diff-guard: base origin/phase-0/screens (merge base 5dd190f23306), 233 changed path(s), 0 untracked
```

Two different commits naming **the same tree** — `980bfa1c`'s tree and `5dd190f2:apps/web` are both
`960432b9a1e8b431d216a1e638a02cc47d6767e7` — because the merge rewrote the web history under
`apps/`. The 233-entry status+path lists are byte-identical between the trees (`78 A`, `4 D`,
`151 M` on both sides; `diff` of the two sorted lists is empty).

## The difference, and the fix

The gate's **file** paths carried untouched (`repo = path.resolve(here, "..")`, line 30, is the web
app root in both trees). Its **git** paths did not, because git speaks two different languages about
paths and the web repository was the one place they coincided:

- rooted at the **repository top level**: `git diff --name-status`, `git show <rev>:<path>`;
- rooted at **cwd**: `git ls-files --others` — and so are the allowlist's own keys.

In the web repository `repo` *was* the top level, so nothing had to say which language a call was
in. In the monorepo `repo` is `apps/web/`, and the two diverge. Four sites, all in
`C:\dev\darify-platform\apps\web\harness\diff-guard.mjs`:

| line (fixed file) | was | now |
|---|---|---|
| 70–97 | — | the note above as a comment, then `prefix = git(["rev-parse", "--show-prefix"]).trim();` inside `main()`'s own `try`/`catch` (line 92), and `const fromTop = (p) => ` + "`${prefix}${p}`" + `;` (line 97) |
| 162 | `git(["diff", "--name-status", "--no-renames", "-z", mergeBase])` | `git(["diff", "--relative", "--name-status", "--no-renames", "-z", mergeBase])` |
| 201 | `git(["show", ` + "`${mergeBase}:harness/allowlist.json`" + `])` | `git(["show", ` + "`${mergeBase}:${fromTop(\"harness/allowlist.json\")}`" + `])` |
| 227 | `git(["show", ` + "`${mergeBase}:${p}`" + `])` | `git(["show", ` + "`${mergeBase}:${fromTop(p)}`" + `])` |

(Line numbers in the pre-fix file: 131, 170, 196.) The whole change is **34 insertions and 3
deletions** — `git diff --stat` — of which 3 are the three call sites and the rest is the prefix
block and its comment. The file is uniformly CRLF before and after (429 CRLF, 0 bare LF), so the
edit produced no whole-file line-ending noise.

### A second defect, in my own fix, caught before it shipped

The first version of this fix put `const prefix = git([…])` at **module scope**. That is wrong in a
way this project has a name for. A `git` call at module scope throws during module evaluation,
*before* `main()` is ever called, so `main().catch()` at the bottom of the file never sees it: node
prints an uncaught error and exits **1**. In this gate's vocabulary **1 means "violations"** — so a
guard that could not run at all would have answered "this branch is dirty", with a stack trace
where the violation list should be. The reporter and the exit code would have disagreed, which the
contract calls a failure rather than a question.

So the call lives inside `main()`, in its own `try`/`catch`, and exits **2**. Proved both ways on a
throwaway tree — `harness/` copied into a directory that is **not** a git repository
(`git rev-parse --show-toplevel` there: `fatal: not a git repository`):

| placement | exit | what it printed |
|---|---|---|
| inside `main()` (shipped) | **2** | `diff-guard: cannot read this tree's prefix inside its repository (fatal: not a git repository …)` |
| at module scope (counterfactual) | **1** | a node `Error` stack trace, no verdict |

Artifacts: `…\scratchpad\l3b\06-nogit-fixed.txt` and `…\scratchpad\l3b\06-nogit-modulescope.txt`.
Nothing in `C:\dev\darify-platform` was involved: the throwaway tree and the counterfactual copy
both live in the scratchpad.

After the move, the gate was re-run in the monorepo and its report is **byte-identical** to the one
in the "After the fix" table (`diff -q` of the two runs: identical; exit **0**), so the relocation
changed the failure mode and nothing else.

**Why `--relative` and not a pathspec.** `--relative` does both jobs the single flag has to do: it
**scopes** the diff to the cwd and it **emits paths rooted at the cwd**, which puts `git diff` on
the same base as `git ls-files --others` (line 186) and as the allowlist keys. A bare pathspec would
have scoped it and left the paths prefixed, so the classification would still have missed. Measured
from `apps/web`, against merge base `5dd190f23306`:

| | entries |
|---|---|
| `git diff --name-status --no-renames -z <mb>` | 5594 NUL-fields = **2797** paths |
| `git diff --relative --name-status --no-renames -z <mb>` | **466** NUL-fields = **233** paths |

**It is not a weakening, and that is measurable rather than arguable.** `--show-prefix` is the empty
string wherever `repo` is the top level, and `--relative` then has nothing to strip and nothing
outside the cwd to exclude. Run in the baseline worktree, `git diff --relative --name-status
--no-renames <mb>` gives `78 A / 4 D / 151 M` — **identical to the same command without
`--relative`**. The fix is a no-op in the old repository by construction. What it excludes in the
monorepo is `apps/api` and `docs/`, which this guard's allowlist does not describe and never
judged; those are gates 01–03 and 08–09.

### A latent hole the move exposed, reported and *not* changed

Line 201's `git show` sits inside `try { … } catch { baseBlock = null; }`. With the pre-fix spelling
the call **fatals** in the monorepo (`fatal: path 'harness/allowlist.json' does not exist in
'5dd190f23306…'`), the `catch` swallows it, and `baseBlock` becomes `null` — at which point
`nowBlock !== baseBlock` is **true**, the reason is ≥ 60 characters, and `declaredGuardChange` is
set. The guard then **accepts every modification to every guard-protected file**, including
`harness/diff-guard.mjs` itself, on a declaration the branch never made in that change. That is the
guard permitting its own rewrite.

Demonstrated, both ways, with `--base HEAD` (see "The plant", plant C):

| line 201 | `harness/diff-guard.mjs` (modified, protected) | violations |
|---|---|---|
| fixed | **REFUSED** — "this branch has NOT declared a guard change. Its guardChange block is identical to the one on the base ref." | 5 |
| pre-fix spelling | **ACCEPTED** — "declared guard change: 18 November 2026 - THE TWO CATCH-UP LABEL MAPS MUST AGREE…" | 4 |

Note what did **not** move: the exit code stayed **1** in both, because four stale declared
deletions are also red under `--base HEAD`. The *verdict on the protected path* flipped; the process
status did not. A reader who had grepped the exit code would have seen no difference at all.

**On this branch and against the real base ref the hole is unobservable**, because
`origin/phase-0/screens`'s allowlist has **no `guardChange` block at all** — so the working read and
the swallowing `catch` both yield `null`, and the 155/0 verdict above is the same either way. The
read itself is proved directly: `git show <mb>:apps/web/harness/allowlist.json` resolves to blob
`93682215a78d8a6fdef30989108ea67028cd75cf`, which is **the same blob** the baseline gets from
`git show origin/phase-0/screens:harness/allowlist.json` — so the base ref resolves to the right
history, not merely to *a* history.

**I did not change the `catch`.** Turning that swallow into an exit 2 would strengthen the gate, and
strengthening it is still changing it: it is a guard change, it needs a `guardChange` declaration,
and it is not link 3's to make. It is written here so the owner can decide.

### The base ref itself, verified rather than assumed

| | baseline | monorepo |
|---|---|---|
| `allowlist.json` `baseRef` | `origin/phase-0/screens` | `origin/phase-0/screens` (unchanged) |
| the ref resolves to | `980bfa1c758e73d3dfa2ac6b7f5b54f49156117c` | `5dd190f23306948980dace3322c9a43004663001` |
| `origin/web/phase-0/screens` | — | `5dd190f23306…` (**the same commit**: the merge kept an unprefixed alias) |
| ancestor of `HEAD`? | YES | YES |
| the web tree at that ref | `960432b9a1e8b431d216a1e638a02cc47d6767e7` | `960432b9a1e8b431d216a1e638a02cc47d6767e7` |
| `harness/allowlist.json` blob at that ref | `93682215a78d8a6fdef30989108ea67028cd75cf` | `93682215a78d8a6fdef30989108ea67028cd75cf` |

## The plant

Three plants, because I made three path fixes and each one needed its own evidence. All in the
monorepo. Plants A and B ran through `harness/plant.mjs`, which asserts its own application; plant C
could not, and why is stated.

### Plant A — the gate's central sentence

**The sentence it is on the side of:** *a modification to a file that exists on the base ref and is
not on the allowlist is refused.*

```
node harness/plant.mjs --json \
  --file app/api/proxy-image/route.ts \
  --find 'export async function GET' \
  --replace '// plant 06A: …<newline>export async function GET' \
  -- node harness/diff-guard.mjs
```

The target was chosen by asking the allowlist, not by eye: of the 1114 `.ts`/`.tsx` files present at
the base ref, 879 are neither allowlisted, nor `scriptsOnly`, nor protected, nor under an exempt
prefix (`harness/`, `scripts/demo/`, `docs/demo/`), nor already modified on this branch.
`app/api/proxy-image/route.ts` is one of them.

**It landed:** `"planted": true` from `plant.mjs`'s own read-back byte comparison.
**Verdict with it in:** `gateExit` **1**, artifact `…\scratchpad\l3b\06-plantA.json`:

```
  VIOLATIONS (1):
    M app/api/proxy-image/route.ts
        app/api/proxy-image/route.ts exists on origin/phase-0/screens and is not on
        the allowlist (status M)
diff-guard: FAIL
```

This plant also exercises the line-149 fix: the file is reported as `app/api/proxy-image/route.ts`,
not `apps/web/app/api/proxy-image/route.ts`.

### Plant B — `package.json`, and the proof that line 227 is on the right base

**The sentence it is on the side of:** *`package.json` may change only inside its `scripts` block.*

```
node harness/plant.mjs --json --file package.json \
  --find '  "version": "0.1.0",' --replace '  "version": "0.1.1-plant06B",' \
  -- node harness/diff-guard.mjs
```

**It landed:** `"planted": true`. **Verdict:** `gateExit` **1**, artifact
`…\scratchpad\l3b\06-plantB.json`:

```
  VIOLATIONS (1):
    M package.json
        package.json changed outside its scripts block (Appendix B A3: only the
        scripts block may change)
```

This is the only plant that reaches line 227, and the **1** is the point of it. Had the prefix been
missing there, `git show <mb>:package.json` would have thrown — measured:
`fatal: path 'package.json' exists on disk, but not in '5dd190f23306…'` — the throw would have
escaped `main()`, and the guard would have exited **2** ("could not run"), not 1. Exit 1 is the
evidence that the `git show` resolved. With the prefix, the same command on
`apps/web/package.json` returns the file.

### Plant C — the guard's own protected file, and line 201

**The sentence it is on the side of:** *a guard-protected file may change only when the same diff
declares the guard change.*

`plant.mjs` could not run this one, and refusing to pretend otherwise is the reason it exists: the
plant has to be evaluated against a base ref whose allowlist **has** a `guardChange` block, so
`--base HEAD` is the scenario — and under `--base HEAD` the gate is already **red** (four declared
deletions were applied in earlier commits of this branch, so they are stale against `HEAD`).
`plant.mjs` requires the gate green before the plant and would have answered `could-not-run`,
correctly. So this plant was run directly and both directions measured.

The plant is the working-tree modification to `harness/diff-guard.mjs` **that this document is
about** — the path fix itself, a protected file, undeclared in any commit.

**Verdict:** `node harness/diff-guard.mjs --base HEAD` → exit **1**, artifact
`…\scratchpad\l3b\06-plantC.txt`:

```
  VIOLATIONS (5):
    M harness/diff-guard.mjs
        harness/diff-guard.mjs is guard-protected (…) and this branch has NOT declared
        a guard change. Its guardChange block is identical to the one on the base ref.
        Change "guardChange" in harness/allowlist.json in this same commit, saying what
        you did and why.
    ! contexts/ThemeContext.tsx            (declared deleted, nothing deletes it here)
    ! …/ImportRentLedgerButton.tsx         (same)
    ! …/matchRentLedgerImport.ts           (same)
    ! …/parseRentLedgerExcel.ts            (same)
diff-guard: FAIL
```

The guard refuses the change to the file that judges — which is the correct answer, and which is
also why the fix is left **uncommitted** for review rather than pushed with a declaration written by
the agent that made it.

The four `!` lines are an artefact of `--base HEAD`, not a finding: against the real base ref those
same four paths appear as real `D` entries in the diff and are **accepted** as declared deletions
(they are 4 of the 155).

**The counter-direction, measured.** Line 201 was reverted to the pre-fix spelling, the same command
re-run, and the line restored:

- pre-fix: exit 1, **VIOLATIONS (4)**, and `harness/diff-guard.mjs` **accepted** under
  `declared guard change: 18 November 2026 - THE TWO CATCH-UP LABEL MAPS MUST AGREE…` — a
  declaration from an earlier commit, credited to a change that did not make it. Artifact
  `…\scratchpad\l3b\06-prefix188-broken.txt`.
- restored: SHA-256 of `harness/diff-guard.mjs` before the revert and after the restore,
  `75127e36612ef63ccc7c3c199eeceb4113ca630d58066ef27fbbdf1844ffeafc` both times — byte-identical.

### The removals, and the proof they are gone

- Plants A and B: `plant.mjs` reported `"restored": true` for both, and after both,
  `git status --porcelain apps/web/` in `C:\dev\darify-platform` lists **exactly one** path —
  `M apps/web/harness/diff-guard.mjs`, the path fix. Neither `app/api/proxy-image/route.ts` nor
  `package.json` appears.
- Plant C's revert: restored and proved by SHA-256 above.
- **The gate green again:** exit **0**, 233 / 78 / 155 / 0, final line `diff-guard: OK` — the
  "After the fix" table above, re-read after all three plants. Green → red → green.

## Its own prover

This gate ships no `--self-test` and no `prove-*` script of its own. What it does carry is the
colour-layer check's prover, which it runs on every invocation and **fails with**: `runColourLayers`
returns `could-not-run` if its 30-case self-test fails, and lines 408–411 of the fixed file exit
**2** on that — never 0. Observed on every run above: `self-test 30/30`, and `0 refused`. Gate 07's
own section records that prover's standalone verdict on both sides (exit 0, 30 cases, 0 failures).

`harness/prove-deleted-declaration.mjs` and `harness/prove-typecheck-gate.mjs` exist beside it and
belong to item W and the typecheck gate; neither is this gate's prover and neither was run as one.

## Skips

**None.** No rule was skipped, no path excluded beyond the fix's scoping to `apps/web`, and the
counts account for every path: 233 changed = 78 added + 155 accepted + 0 violations, both sides.
The `exemptPrefixes` (`harness/`, `scripts/demo/`, `docs/demo/`) and the 4 `pinned` colour-layer
entries are declared allowances in the committed allowlist, identical across the trees, and they are
counted inside the 155 rather than skipped.

## A note for tickets 10 and 11, not a link-3 failure

`turbo.json` declares `gate:diff-guard`, but `apps/web/package.json` has no script of that name —
the script is `guard`. The monorepo root has no `node_modules`, so `turbo` is not installed and
`turbo run` could not be exercised. Ticket 10/11 work.
