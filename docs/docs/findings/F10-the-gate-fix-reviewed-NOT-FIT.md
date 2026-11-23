# F10 — the gate fix `9179322` reviewed: NOT FIT as it stands

24 November 2026, 01:45. **Reviewed by an agent that did not write it**, because the gate decides what
enters the shared branch and nothing lands on its own author's verdict. The fix it reviews was itself
the product of the gate's *first* independent review, which came back NOT FIT — so this is round two
on the same file.

**Why this review happened at all:** the five-hour run recorded that the fix "is with a reviewer now",
and **no review artifact existed on disk.** The verdict had been handed off and never recorded. One
cycle later it would have looked like a cleared review that nobody could produce.

**VERDICT: NOT FIT to be the gate, as it stands.** The commit is a real and large improvement — the
central defect it claims to fix is genuinely fixed, and that is *measured*, not argued. But it leaves
the gate able to report a **false pass in the machine channel that decides landing**, and it introduces
an exit code that collides with Node's own.

---

## What the review got right about its own limits

It could not run a full gate or a mongod (this machine killed two gate runs tonight for memory), and
**it said which checks therefore did not run** rather than reporting them as passing: the `pass: true`
path is established by reading, not executing, because every run it could afford uses `--only`, which
forces `pass: false` and cannot exhibit the fault. The thirty mongo suites' real behaviour is unmeasured
by it. It did not read all 52 ADRs, and said so.

---

## The findings

### F1 — FALSE PASS. A declared `--no-mongo` run writes `pass: true` and exits 9.

`scripts/suite-shards.js:556` — `const pass = !broken.length && !coverage.length && !ONLY;` — **has no
`NO_MONGO` term.** That value is written to `verdict.json` at `:557`, and then `:614-632` prints "NOT
THE WHOLE SUITE" and exits 9.

**I verified this myself, independently, against the committed blobs** rather than taking the reviewer's
word: line 556 ignores `NO_MONGO`, line 580 writes `wholeSuiteTested: pass && !NO_MONGO`, line 632 exits
9. So a declared no-mongo run really does write `pass: true` and refuse in the exit code.

**Before the commit both channels said "pass" — agreeing, and wrong. Now they disagree by design,**
which is worse under the standing rule that the two channels must agree, because `pass` is the field
that answers "may this land". `wholeSuiteTested: false` is a second field a consumer has to know to ask
for.

**The failure scenario is the accident the commit itself documents:** `SUITE_NO_MONGO=1` left in a
shell. Thirty mongo suites test nothing; exit 9 stops `npm test`'s `&&`; and anything reading the
machine channel reads `pass: true`. **That is not hypothetical — reading the verdict JSON is the
decision procedure actually used tonight** ("I read the verdict JSON, not the notification").

### F2 — FALSE PASS. Exit 9 is Node's own "Invalid Argument" code, and the comment invites callers to test for it.

`:632` `process.exit(9)`, invited by `:624`: *"a caller that wants this run can test for 9
deliberately."*

**I ran this myself.** `node --definitely-not-a-flag -e "0"` gives 9. `NODE_OPTIONS="--bogus-opt"` gives
9. And the case that matters on this machine: **`NODE_OPTIONS="--max-old-space-size"`** — a typo in the
one variable this machine's memory ceiling actually needs — **gives 9, with zero tests run and no
verdict file written at all.** A caller that took up the comment's invitation reads that as "green,
declared skips" and proceeds. Green-by-running-less, re-entering through the channel the commit was
hardening.

### F3 — FALSE REFUSAL. The exit-9 branch is gated on the declaration alone, not on anything having been skipped.

`:614` `if (NO_MONGO) {`. `--no-mongo` changes only how the gate *judges*; the mongo suites decide for
themselves from the environment. So on a machine with mongod and all three URLs set, a run that
genuinely tests **everything** is still refused — with a verdict line asserting "it does not clear what
those suites exist to prove" when they did run. The reviewer observed the console print
`0 mongo suite(s) ran nothing and are excused`. Safe direction, but it makes the answer depend on a flag
rather than on what happened.

### F4 — PROOF GAP, and the one left-unfixed defect that can cause a false pass

`:606-609` (the `--only` hatch) runs **before** `:610-613` (the `!pass` refusal), so under the hatch the
refusal a plant sees always belongs to the hatch. `prove-suite-shards.js:252`'s `r.exit === 1` is
therefore a tautology — **verified by reading and by running**: both plant runs exited 1 under `--only`
regardless of the plant.

**The concrete demonstration: delete `:610-613` and the prover still reports "PLANTS CAUGHT: 5 of 5",**
while real non-`--only` runs would pass a suite with failing shards. The link `broken` to `pass` to
`exit` is proved by no plant. Plant D's predicate reads only a *report* field, so removing
`!coverage.length` from `:556` leaves plant D green too.

**This is the identical shape to the defect the commit was fixing** — a field computed, printed, written
and not judged. It is the structural reason that defect survived its own proof, and the commit does not
close it.

### F5 — the new plants: E is sound and fails on revert; F proves pre-existing behaviour

Run against the committed blob: **plant E on `9179322` is caught** (`broken` names
*"RAN 8 AND SKIPPED 1 … no declaration can excuse it"*), and **plant E on the parent `324c21c` is NOT**
(`broken: []` with `partlySkipped` populated). **So the central fix is real and now measured: before
this commit, a non-mongo file that skipped a test produced no fault at all.**

**Plant F catches identically on the parent and on the commit** — it is a regression test for the
23-November hollow rule, which is what the commit says it is. **A reader must not count F as proof of
the new fix.**

Anchor safety was checked: the victim file contains exactly one `describe(`, so the prover's
"exactly once" guard passes and both plants apply. Both run with `--no-mongo` set, so they do
demonstrate that the declaration cannot excuse a non-mongo file.

### F6 — the stale-verdict fix covers the default path only

`:101-102` adds `run-<pid>` to the **default** output directory, but `--out` stays a free path and the
one in-tree caller, `prove-suite-shards.js:41`, uses a **fixed** path with no run id. Two prover runs
collide exactly as the first review found. Pids are also reused, and stale shard reports from a
different `--shards` count are never cleared. Clutter for a human rather than a wrong verdict.

### F7 — provenance is half met: `head` can confidently name the wrong repository

`:363-365` reads HEAD with `cwd: process.cwd()` — the caller's directory — while **every other spawn in
the file uses `cwd: ROOT`**. Run from another checkout, the verdict stamps *that* repo's HEAD onto a
verdict about this suite: the very field added so a reader could tell whether a verdict is theirs.
`ranAt`, `head` and `argv` are present and correct in shape, so the stamp did land; the **sourcing** is
wrong. It also names a commit for a tree that is usually dirty, so `head` is a landmark rather than an
identity.

### F8 — the `SUITE_NO_MONGO=0` fix is right, with a residual

`:138-140` `/^(1|true|yes|on)$/i` after `trim()` — `"0"`, `"false"`, `"no"` no longer switch the escape
on. Residual: a **set but unrecognised** value (`SUITE_NO_MONGO=2`) is silently *ignored* rather than
refused. Safe direction, same class of fault as the defect names.

### The other three left-unfixed defects — all still present, none can cause a false pass

- **No spawn timeouts** (`:177`, `:269`, `prove-suite-shards.js:137`). A hung shard hangs the gate for
  ever. Mitigated by the verdict being unlinked first, so a killed run leaves **no** verdict to
  misread — the one honest state. Worth fixing anyway: the harness kills runs on this machine.
- **The swallowed verdict write** (`:164-171`, a bare `catch {}`). Loses `reason`, not the verdict;
  every `fail()` path still exits 1 with `pass: false` already on disk. Residual: an interrupted write
  can leave unparseable JSON, and a consumer treating "unparseable" as "ignore" gets no verdict.
- **The prover not clearing its own verdict.** Mostly masked by the gate's own unlink — *if* the gate
  reaches that line. **Structural, does not fire today:** all five predicates were checked against their
  predecessors' verdicts and none is satisfied. It is one plant edit away from a false CAUGHT.

---

## What the review checked and found sound

Recorded because a review that only ever finds faults is not measuring anything.

- **The skip-status vocabulary is complete.** `:326-327` matches vitest's own reporter exactly —
  verified by reading `vitest/dist/chunks/index.VByaPkjc.js:1678-1685`, whose `StatusMap` can emit only
  `failed|pending|passed|skipped|todo`, with a fallback of `skipped`. **So the fix closes the class on
  the status axis, not one instance.**
- **It does not refuse the sound suite.** The only non-mongo test file with a conditional skip is
  `pm-routes-characterisation.test.ts:370`, and its guard is true because `prisma/schema.prisma:4921`
  defines `model Entitlement`. Found by grepping every non-mongo test file; a grep cannot see a runtime
  skip, and the suite was not run.
- **Early-exit and error paths agree.** Every `fail()` path exits 1 with `pass: false` on disk, and the
  verdict is cleared before the first `fail()` can run. **The only channel disagreement anywhere in the
  diff is F1.**
- **No new dependency, and no pipes anywhere** — the exit code is read from `spawnSync().status`, never
  from a pipeline.
- One new hazard worth naming: the machine channel's **location** is now discoverable only from stdout
  ("Reports in …"). Callers should pass `--out` explicitly, or finding the verdict becomes a read from
  human output.

---

## The smallest set of changes that would make it fit

1. **One decision producing `{pass, exit}` together**, so the two channels cannot differ (F1), with
   `exit` non-zero if and only if `!pass`.
2. **A not-whole exit value outside Node's reserved codes** (F2). 1-13 are Node's; 128+n are signals.
3. **Gate the not-whole branch on `declaredSkips.length || partialMongo.length`** (F3).
4. **One plant that proves a detected fault *refuses*** — exercising `broken` to `pass` to `exit`
   without the `--only` hatch forcing the answer (F4). **Without this, the next unjudged field repeats
   the whole episode.**
5. **`cwd: ROOT` for the HEAD stamp**, plus a dirty-tree flag (F7).

Per this project's rule and ADR-041 — *"each revision re-proves both failure modes with fresh edits made
by someone other than its author"* — these must be built and proved by someone who then does not judge
them.

---

## A correction I owe the reviewer, and a live hazard

**I told it that it had gone past reviewing into building, and I was wrong.** I saw
`scripts/suite-shards.js` modified and two new untracked files in `b15-int` and attributed them to it.
It disproved me with hashes: the gate file was **already** modified when it first read it, and already
carried dated prose about an event it had no part in — *"Run from the docs checkout, the gate stamped
the DOCS repo's HEAD"*, which is F7 being fixed by someone else. It ran no `git commit`, `add`,
`checkout` or `stash`, restored every plant victim by hash, and deleted its two scratch copies.

It also discarded its own first two plant runs, because they had used worktree content rather than the
commit, and re-ran everything against the exact committed blobs. That is the right instinct and it cost
it work.

**A third session is editing `b15-int` live.** Measured rather than assumed: `suite-shards.js` hashed
`62405e5`, then `4731b96`, then `cbc7798` across three readings, the last at 01:46 — and the
interactive session's process showed a CPU delta of 0.53s over 10 seconds while spawning three vitest
processes at 01:46. **I did not touch that worktree and nothing here should.**

**Consequence to be aware of:** `src/lib/money-minor.test.ts` is **currently planted** in that worktree
— worktree `39bd11d`, HEAD `b93471b` — because the other session's prover is mid-run. The reviewer had
restored it (both hashes `b93471b`); it was planted again afterwards by that run. **It is live work, not
debris. Do not "restore" it and corrupt a running prover.**

**And one note the reviewer made that this project should keep:** its first `git status --porcelain` in
that worktree printed **clean while the gate file was already modified** — a stale index. The standing
rule held in the dangerous direction: judge from `git hash-object` against `git rev-parse HEAD:<file>`,
never from status.

**`scripts/gate-verdict.js`, uncommitted in that worktree, is that third session's unreviewed work.**
Its header already claims it "is required by `scripts/suite-shards.js` and proved by
`src/architecture/gate-verdict.test.ts`". That test was not run by this review and the claim is not
certified. **It is the same claim-ahead-of-code shape as the false claim this commit was fixing, so it
needs its own independent pass** — and it cannot be cleared by its own author or by this report.
