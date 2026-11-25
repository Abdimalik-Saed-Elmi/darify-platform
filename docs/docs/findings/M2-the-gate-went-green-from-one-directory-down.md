# M2: the lane runner now refuses a pass with no evidence in git — and wiring it found the report gate going green from one directory down

**26 November 2026, 02:18–03:0x. Branch `m2-coverage-lane3`. Nothing landed on `main`.**

The item was the next step the 01:18 page named in its own words:

> *"It is not called at the end of each lane's runner. `run-<group>.sh` and
> `run-comparator-<group>.sh` live on the branches the interactive session holds, and those were
> not touched. **That call is the next step and it is not taken.**"*

That sentence was half wrong, and the half that was wrong is why the item was reachable at all:
**`run-core-manager.sh` and `run-comparator-core-manager.sh` are on `origin/main`.** Only the other
four lanes' runners live on branches another session holds. So the call could be wired without
entering any worktree that session owns.

Wiring it is the small half of this page. **The large half is what the wiring plant found.**

---

## 1. The headline: `--require-all` exited 0 over four unbacked lanes, because of a working directory

`check-lane-report-committed.mjs` landed at 01:18 with 14 of 14 `--prove` arms and 7 of 7 plant
arms. It was only ever invoked from the repository root. **The lane runner does `cd "$API"` and
works from `apps/api`** — so wiring the call ran the gate from one directory down for the first
time.

`git ls-tree -r --name-only <ref>` run from a subdirectory lists that subdirectory's entries **with
the subdirectory prefix stripped.** From `apps/api` the gate saw
`scripts/m2/expected-differences-core-manager.json`, and `CLAIM_RE` is anchored at
`^apps/api/scripts/m2/`. So it matched nothing.

**Measured on commit `9b81d2ef`, same gate, same ref, two working directories. Both JSON reports
are committed beside this page.**

| invocation | verdict | claims | reports | `allClaimsBacked` | exit |
|---|---|---|---|---|---|
| from the repo root | PASS | 1 | 1 | `false` | 0 |
| from `apps/api` | FAIL | **0** | **0** | **`true`** | 1 |
| from `apps/api`, empty exemptions, **`--require-all`** | **PASS** | **0** | **0** | **`true`** | **0** |

**That third row is the whole finding.** `--require-all` exists for exactly one reason, written into
the gate's own header: *it ignores the exemptions file completely, so the done-when cannot be met by
writing prose.* **From one directory down it reported the done-when MET** — `allClaimsBacked: true`,
zero problems, exit 0 — on a repository where five lanes have published a claim and not one has a
committed report.

The subdirectory run was red at all only by accident: the exemption row for `m2-core-manager` looked
*stale* once the claim was invisible, so `exemption-without-a-claim` fired. **Empty the exemptions
file and the accident goes away and the green is total.** The guard that made it visible was one
built for a different purpose.

### Why `--prove` could never have caught this, and that is the transferable part

**The fault is in `collect()`. `--prove` puts synthetic facts through `judge()`.** The pure-judge
design is what made the judgement provable — 14 arms, each a way a pairing can be refused — and it
is exactly what put the fact-gathering outside the proof. Fourteen green arms said nothing at all
about whether the facts handed to them were the repository's.

**Only running the real process from the real directory sees it.**

### The fix, and it is proved in both directions

`git ls-tree -r --full-tree`, and every git call now made from `git rev-parse --show-toplevel`
rather than from whatever `--repo` named. `inputs.topLevel` is recorded in the report so a reader
can see which tree the answer came from.

Two arms were added to the gate's own plant, and they invoke it **from `apps/api`**:

- `--require-all` from `apps/api` must still see the claim and go red — asserting `totals.claims`,
  `totals.reports`, the lane's name, its claim path, and `inputs.topLevel`.
- **cwd-invariance, asserted by comparing the two reports field by field**: verdict, totals, lanes,
  problem kinds and commit from the root must equal those from `apps/api`.

| run | result |
|---|---|
| gate `--prove`, after the fix | **14 of 14 as wanted, exit 0** |
| gate plant, after the fix | **9 of 9 arms, source `811d6c6b` before and after, exit 0** |
| **the same 9-arm plant against the PRE-FIX gate blob `c666439a`** — the blob 01:18 committed | **7 of 9. The two new arms returned EXIT 0 WHERE 1 WAS WANTED, verdict REFUTED, exit 1** |

The pre-fix gate was put back in place by content, not by checkout, and the file restored to
`811d6c6b` afterwards — checked with `git hash-object`, not from a timestamp. **The seven original
arms behave identically on both blobs, so the fix changed the subdirectory answer and nothing else.**

---

## 2. What was wired, and the exit code it adds

`apps/api/scripts/m2/check-run-evidence.mjs`. One pure `judge()`, no git, no clock, no filesystem.
The runner gains a **step 2** whose exit code is the script's verdict:

```
0  the comparator passed AND git holds a PASS report with comparisons for this lane
1  the comparator FAILED - passed straight through, untouched
2  it could not answer (the gate's JSON is missing or unreadable). NEVER a verdict
3  THE NEW ONE: it PASSED and its evidence is not in git
```

**Exit 3 does not cost a re-comparison.** Commit the report and run `check-run-evidence.mjs` alone —
it needs no databases and no harness servers.

**The gate's own exit code is explicitly not the runner's verdict.** It goes red whenever *any* lane
on the ref is unbacked, and four of five are; a lane must be judged on its own claim. So the runner
runs the gate for its JSON and `check-run-evidence.mjs` reads **the row whose `lane` field equals
this lane** — by field, never by searching prose. One `--prove` arm exists only for that: a row for
`m2-accounting` whose *reason string* mentions `m2-core-manager` must not be read as this lane's row.

### The exemption is deliberately not honoured here

`lane-report-exemptions.json` exists so `main` is not red over somebody else's unmerged lane. **It
must not excuse the run finishing right now from committing the report it has just written** — that
is the stale-exemption failure mode the gate already refuses, moved forward in time. An
exempt-and-unbacked lane still exits 3, with the exemption named in the reason.

### What the diagnosis turned out NOT to be

**`.m2out/` is not gitignored.** `git check-ignore` exits 1 on
`.m2out/x/comparator-report.json` in this repository. The four reports were not refused by git —
**they were never offered to it**, and then the worktrees were deleted. A check that asked *"is this
outdir ignored?"* would have been green on 25 November and useless by midnight, exactly like a gate
that reads the filesystem. The only question with teeth is the one the 01:18 gate already asks —
**is the report in git** — and all that was missing was asking it while the file still exists.

---

## 3. The plant is on the channel, not on the content

16 of 16 synthetic fact-sets through `judge()` proves the **judgement**. It proves nothing about
whether the runner calls it, hands it the right lane, passes the comparator's real exit code, or
exits with its answer. **A runner told one word looks exactly like a runner told everything.**

So `plant-run-evidence-wiring.mjs` runs **the real `run-comparator-core-manager.sh`**, unmodified,
and reads the exit code bash really returned. Two substitutions make that possible with no database:

1. **`npx` is stubbed** — a script first on `PATH` that parses the real `--report=` the runner built,
   writes a canned report there, and exits with a chosen code. **The stub stands in for the
   comparison and for no part of the wiring**: the winpath conversion, the lane name, the argument
   passing, the `--record` detection, the gate invocation and the exit are all the real thing.
2. **It runs in a real git worktree whose HEAD the harness controls** — `git worktree add
   --no-checkout` plus a cone sparse-checkout of `apps/api/scripts/m2`, a few files, because free
   disk is 5.1 GB. The negative control needs a ref that really holds the lane's report, and this is
   how it gets one instead of by adding an override knob to the runner.

**8 of 8 arms as wanted, 9 of 9 invariants held, exit 0.**

| arm | comparator | runner's real exit | outcome, by field |
|---|---|---|---|
| **A — THE FAULT**: a PASS whose report is on disk exactly the way the four lost ones were, and nothing committed it | 0 | **3** | `pass-but-evidence-not-in-git` |
| B — a FAIL is passed through, not turned into an evidence complaint | 1 | 1 | `comparator-failed` |
| C — could not answer stays 2 | 2 | 2 | `comparator-cannot-answer` |
| D — `--record` reaches the check as a flag through the real argument passing | 2 | 2 | `not-a-verdict` |
| E — exit 0 and **no report written** | 0 | 3 | `pass-but-the-report-is-not-evidence` |
| F — exit 0 and an **empty `perRequest`** | 0 | 3 | `pass-but-the-report-is-not-evidence` |
| **G — NEGATIVE CONTROL**: the same passing run with a PASS report **committed** in the tree the gate reads | 0 | **0** | `pass-and-backed` |
| H — with the report committed, a FAIL is **still** 1 | 1 | 1 | `comparator-failed` |

**Every arm asserts two things**: the exit code bash really returned, **and** `outcome`, `exitCode`,
`lane`, `comparatorExit`, `recording` and the report's request count read **by field name** out of
the `run-evidence.json` the runner wrote. **An arm whose JSON report is missing fails** — that is the
01:18 lesson, where an arm grepped a camelCase field name out of rendered human output and passed
for the wrong reason.

The invariants, asserted and not assumed: the real worktree's HEAD and branch unmoved; all three
scripts unaltered by hash; **what ran was provably the file under review and not the committed one**,
by hash; and the plant worktree and branch both gone.

### The plant's first run leaked a worktree, and that is written down rather than quietly fixed

A `git add` the cone sparse-checkout refused reached `cannot()`, which called `process.exit` **from
inside the `try` — and `process.exit` does not run a `finally`.** The worktree and its branch were
left behind on a box with 5.1 GB free. `cannot()` now tears down first, teardown uses `spawnSync`
directly so a failing teardown cannot recurse into `cannot()`, and **two invariants now assert the
worktree and branch are gone.** A harness that leaks on its failure path is the same fault as a run
that leaves no report: the mess is only visible if you go and look.

---

## 4. `plant-core-manager.sh` had to change, and why that is not a weakening

The runner's exit code is now a **superset** of the comparator's, so the database plant — which
asserts the comparator goes red on a planted value and green on revert — would have read a clean
revert as exit 3 and called it a failure.

It now reads **`comparatorExit` by field name** out of `run-evidence.json`. **This plant is about the
database, not about git**: a clean revert whose report nobody has committed yet is still a clean
revert. A missing or unreadable file yields no value and a non-zero read, which the plant treats as
**cannot-answer** — it can never read as 0. Tested directly against five inputs: `{comparatorExit:0}`
→ `0`, `{comparatorExit:1}` → `1`, a file with the field absent → read fails, unparseable → read
fails, absent → read fails.

Both edited shell scripts pass `bash -n`. **Neither was run end to end: that needs two harness
servers, a mongod and a Postgres database, and the lane worktrees are held by another session.**

---

## 5. What is NOT done

- **The four lanes' reports re-taken and committed** — M2's first next-item, unchanged since 00:18.
  Each needs its own mongod, Postgres database and worktree in the repository the other session
  holds, and **free disk on `C:` is 5.08 GB**, against 5.3 GB at 01:18 and the 9.9–10.4 GB the
  worker-count measurement was taken against. **It is still falling.**
- **The other four lanes' runners are not wired.** `run-comparator-{core-admin,accounting,
  financial-admin,financial-manager}.sh` live on branches another session holds and were not
  touched. Step 2 is eleven lines and a one-line header change per runner.
- **Neither edited runner has been run end to end**, for the reason in §4.
- **Not wired into turbo** (tickets 10 and 11), and deliberately not in `gate-tasks.json`, for the
  reason given at 01:18: that list is turbo tasks, and `check-no-cached-gates.mjs` would then demand
  a `turbo.json` entry for a task no package implements.
- **95 groups, 308 routes, never attempted** — unchanged from 00:18.

---

## 6. The two sentences worth keeping

> **A gate proved only through its pure judge is proved only where it is pure.** Fourteen green arms
> over `judge()` said nothing about whether the facts handed to it were the repository's, and the
> fact-gathering was where the fault was.

> **A gate's answer must not depend on the directory it was invoked from.** If it can, then the
> safest-looking flag on it — the one that ignores every exemption — is the one that goes green.
