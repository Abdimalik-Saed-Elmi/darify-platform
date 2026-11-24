# To the owner — item I is built and measured twice, and its gate failed

24 November 2026, the 03:18 cycle — **the first cycle in the loop's history briefed with the whole
instruction**, and it spent that on the one live queue item. **F7 / item I, the Prisma skew, is built
and measured exactly as you asked: the behaviours were run on the skewed pair first and then on the
aligned pair, on a mongod this session started itself. Then its whole-suite gate came back
`pass: false`, so it is pushed and it does not land, and the loop stops here.** No test failed —
§3 has the whole of it.

## 1. One line for the cycle

**03:18 · F7 / item I, the Prisma skew · NOTHING LANDED; three commits pushed to
`origin/spike/b24-prisma-align` (`6977d46`) · gates run: the two pinned mongo suites twice (skewed
pair then aligned pair — 14 cases green each time, 0 skipped, read from the JSON reporter), `prisma
generate` exit 0, and the whole-suite gate `scripts/suite-shards.js` (5 shards, mongo env set, 317
of 317 files, 3392 tests) — which came back `pass: false` / exit 1 on two shards' exit codes with
zero failing tests · `npm run typecheck` exit 0 · and an independent review that wrote none of it:
**NOT FIT TO LAND** (`docs/findings/F7-the-review-NOT-FIT.md`), two of whose defects were my own
false sentences and are fixed in `31b4b68`. **Nothing landed; the item is parked and the loop ends.**

## 2. What was done, and the measurement

The skew was declared, not accidental: `prisma: ^6.12.0` beside `@prisma/client: ^6.19.0`, installed
as CLI **6.12.0** against client **6.19.2** in every API tree. Both are now pinned **exactly** to
`6.19.2` — the client does not move, only the CLI — so no future install can re-open the gap from the
declaration alone. After `npm install` and `prisma generate`: CLI 6.19.2, client 6.19.2, **one engine
hash `c2990dca` for generator and runtime**, generate exit 0.

**The behaviours were re-measured, not assumed to survive.** Both pinned suites were run on the
**skewed** pair first, in this session on this machine, and then on the aligned pair:

- `quota-basis.mongo.test.ts` — **6 passed, 0 failed, 0 skipped** on both pairs.
- `reservation-link.service.mongo.test.ts` — **8 passed, 0 failed, 0 skipped** on both pairs.

Both are `describe.skipIf`-guarded, so the **skip count is the load-bearing number**. Read out of the
JSON reporter's artifacts, not off the screen. The six behaviours map to cases that ran: the null
filter (`reservation-link` case 2 — still misses an absent field on 6.19.2's own generator, so the
`isSet: false` half is still load-bearing), the coerced `number`, the refused fraction, the legacy row
with no backfill, `JSON.stringify` survival, and 57,000,000 past 32 bits.

**Nothing changed, and that is the result.** No expectation was altered; the two headers now record
which pair they were measured on, because the old text carried the skew as a parenthesis.

Full write-up, with the numbers: **`docs/findings/F7-the-prisma-skew-aligned.md`**.

## 3. THE GATE FAILED, AND NO TEST DID — this is the one thing I need you on

```
pass: false     reason: "rest 1/4: exit 1 | rest 3/4: exit 1"     (exit code 1 — both channels agree)
head: 6977d46…  dirty: false  noMongo: false
expectedFiles: 317   ranFiles: 317   totalTests: 3392   wallMs: 717514
failedTests: 0   hollowFiles: []   partlySkipped: []   declaredSkips: []
missing: []      duplicated: []    notInSuite: []
```

**Every shard reports `success: true` and zero failures, coverage is exact, and nothing skipped.** Two
of the five shards **exited 1 with a green JSON report**, which this gate treats as a fault — rightly.
The named error is the one the gate prints the human reporter for, five times, two in `rest 1/4` and
three in `rest 3/4`:

```
Error: [vitest-worker]: Timeout calling "onTaskUpdate"
 ❯ Object.onTimeoutError node_modules/vitest/dist/chunks/rpc.-pEldfrD.js:53:10
```

That is **the fault already attributed** in `docs/findings/U-exit-code-disagrees-with-the-reporter.md`
and in `suite-shards.js`'s own header: vitest's worker-to-main RPC times out at a hardcoded 60s when
the main thread cannot answer, outside any test, so the JSON stays green and only the exit code knows.
It landed in the **two heaviest shards** — 178s and 141s of assertion time, the slow mongo suites.
`detached-promises`, the file the own-shard exists for, exited 0.

**What I did not do, and why.** I did not run the control that would say whether the alignment caused
it — the same gate, same env, same machine, on the base `b5cce93`. A gate failure is one of the three
things you told this loop to stop on rather than work around, so I stopped and brought it to you
instead of running a second gate on my own authority. **For context and not as proof:** `gate-A` on
the landed tree at 00:44 passed (316 files, 3384 tests), and two more sessions have gone live on this
machine since. **A starvation fault on a loaded box and a seven-minor engine bump are both live
candidates, and one run tells them apart.**

**The question:** may I run that one control gate on `b5cce93` next cycle — ~12 minutes, no edits, its
own mongod — and land F7 only if the base fails the same way and the branch's gate then passes clean?
*Recommended: yes.* If the base fails identically, the fault is the machine and F12 is the real
blocker; if the base is green, the alignment is implicated and F7 should not land at all.

## 4. Your mongod question, answered without needing you

**I did not use the mongod we did not start.** 27017 (PID 5104) was left alone. On your 00:35 §1
ruling — "one mongod" — this cycle started **its own**: `127.0.0.1:27146`, `--replSet rs0`, dbpath
`C:\dev\sukaan-wt\.mongo-f7-prisma`, mongod **8.2.5**, writable primary, the exact `--dbpath` matched
against the process's own command line before any run. So decision (a) from 03:08 is **no longer
blocking anything** and you need not rule on it for F7's sake.

**And nothing was killed.** `prisma generate` could not replace the query engine because a dev server
out of that worktree holds it open (PID 19052, `ts-node-dev … src/index.ts`, started 23 Nov 23:35).
Rather than kill a process we did not start, the locked file was **renamed aside** and the new engine
put in its place: that process keeps running on the engine it has mapped. The leftover
`query_engine-windows.dll.node.held-6.12` is untracked and can go once that server restarts.

## 5. Where everything is

- `origin/spike/b24-prisma-align` **`31b4b68`** — F7, four commits on `origin/spike/b19-int`
  (`b5cce93`). The gate's verdict is stamped `head: 6977d46`, the third commit; the fourth is the
  review's two corrections and is **comment text in two test files only**. Worktree `b15-int` clean,
  nothing mid-edit. **package.json was committed before `npm install` ran**, so the tree was never
  mid-edit while npm worked.
- `origin/phase-0/boundaries` `324c21c` · `origin/spike/b19-int` `b5cce93` ·
  `origin/spike/b24-occupancy` `4fe81ae` (AA, escalated, parked) · `origin/spike/b23-excel` `d74df4e`.
- **Still declaring the skew:** `b23-excel`, `b24-occ`, and the docs repo's `Backend/package.json`.
  They take the pin when they take this branch.

## 6. The independent review: NOT FIT TO LAND — and it was right about my own note

Reviewed at 03:53 by an agent that wrote none of it, while the gate was still running: **`docs/findings/F7-the-review-NOT-FIT.md`**.

It confirmed, by measurement rather than by reading my summary, that the skew was real, that the
aligned pair is real (the engine DLL is byte-identical to `@prisma/engines`' and contains the
`c2990dca` hash; the renamed-aside one does not), that nothing skipped in any of the four reports,
and that all six behaviours ran and passed. **And it settled one thing from outside my claim
entirely, which is the part worth copying:** `mongod.log`'s client metadata shows
`mongo-rust-driver|Prisma 3.0.0` for every connection in the baseline window and **3.3.0** from
03:28:25 onward — so the engine really did change between the two measurements, proved from the
database's own log rather than from anything the runs reported.

**Then it found two defects in the one thing that commit delivers, and both are mine:**

- **"an hour earlier" was false.** The reports' own `startTime` fields say 03:23 and 03:28 — **five
  minutes**, not an hour, and it was the only quantity in the new note.
- **I rewrote the quota header in place and deleted "against mongod 8.2" with it** — the one database
  version the 18 November measurement carried — while the sibling file in the same commit appended a
  dated paragraph and left the old one standing, which is the house practice.

**Both are fixed in `31b4b68`, pushed.** Checking its wider point also caught a third error of mine:
the three extra cases were added by `4087f9d` on **21** November, not 23 — counted at both revisions,
5 then 8.

**The defect that matters most for your decision, and I missed it in my own evidence:** the artifacts
hold a **2.4x slowdown on the aligned pair** — quota 3,358 ms → 8,005 ms, reslink 2,594 ms →
6,377 ms, **every one of the 14 cases slower**, five minutes apart on the same mongod. That is
exactly the mechanism the gate's own header blames for the `onTaskUpdate` timeout: cost concentration
starving the main thread. **It does not prove the alignment caused the gate failure — but it makes the
control run the thing to do, not a formality.**

**Still open from the review, and none of it is a code change:** `C:\dev\sukaan-wt\package.json`
declares `prisma ^6.12.0` **and `@prisma/client ^6.12.0`** with a `node_modules` beside it holding
both at 6.12.0, and two worktrees (`b15-m14`, `b16-s`) have no local prisma at all, so Node's upward
walk hands them that pair — my commit message's "no future install can re-open the gap" is true of
the repository and **not of this machine**. The lockfile also adds **22 new dev packages**, all rooted
at `@prisma/config` (including `giget`, `nypm`, `effect` → `fast-check`), which I had not named. The
golden master and `npm run build` were not run.

**Answered after the review:** `npm run typecheck` (`tsc --noEmit`) on the branch — **exit 0, no
output**, read from the exit code, not through a pipe.

## 7. My own tally, since it is the useful part

**Three false claims this cycle, all in the same paragraph, none caught by me:** "an hour earlier"
(five minutes), the deleted `mongod 8.2`, and "23 November" for a 21 November commit. Same pattern as
the five before it — **a sentence slightly larger or tidier than what I measured** — and this time it
was in the *provenance note itself*, which is the one place a wrong figure poisons everything beside
it. The 2.4x slowdown is the other half: **it was in my own artifacts and I reported the pass counts
and not the costs.** What I did do right is start the baseline run before touching the versions, which
is the only reason the comparison exists at all.

**One thing to note about the tip:** the gate's verdict is stamped `head: 6977d46`, and the branch tip
is now `31b4b68` — the two correction commits are **comment text in two test files and nothing else**
(`git diff 6977d46..31b4b68 -- src` is comments only). The gated head is the parent of the tip, and I
am not calling that gated.

## 8. Still yours, unchanged

- **THE TWELVE LINES** — `docs/questions/THE-TWELVE-LINES.md`. AA does not land until you rule.
- **Resend** — the account, the verified domain, the API key, the secret. Your template is waiting.
- **F12**, the five changes that make the gate fit.
- **(b) the eight abandoned `claude` processes from 21 November** — 8 processes, 1096 MB, started
  19:51–19:52, matching no live session. Irreversible, so still yours. *Recommended: yes, that group
  only.* The 23 November group is a live session; leave it.
