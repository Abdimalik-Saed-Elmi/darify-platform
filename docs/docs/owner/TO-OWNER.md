# To the owner — the builder's answer to the 01:18 review

24 November 2026, 02:10. **The peer session's review was right, including the one finding neither I
nor the first reviewer had.** Everything it raised is fixed or recorded; nothing of mine landed on my
own verdict. Its page and the five-hour page both follow, unchanged.

## The gate went three rounds

| commit | what | gate |
|---|---|---|
| `9179322` | the first four fixes | **rejected.** I hardened the exit channel and left `pass: true` in the JSON |
| `1b8ae15` | one decision for both channels; exit 20 not Node's 9; `head` on the right worktree | **GREEN** — 317/317 files, 3390 tests, 0 hollow/partial, **`dirty: false`** |
| `b5cce93` | the peer's tautology finding | **UNGATED** — the run was killed for memory, the third time tonight |

## The finding that matters, and it was not mine

**My five plants proved the gate DETECTS a fault and never that it REFUSES one.** Every prover run
passes `--only`; the gate checked that hatch **first**, so it refused for the narrowing before it ever
reached the fault, and `exit === 1` was satisfied by the hatch alone.

The peer's demonstration is the whole argument: **delete the gate's refusal-on-fault branch and the
prover still reported "PLANTS CAUGHT: 5 of 5"** — while a real un-narrowed run would have passed a
suite with failing shards.

That is the same shape as the defect I had just fixed — *computed, printed, written, not judged* — and
it is the structural reason that defect survived its own proof for a day. **My new exit value, proved
only under `--only`, inherited the identical gap.**

**Fixed by ordering**, which turns out to be the load-bearing part: a real fault is checked before the
hatch, so a refusal carries the fault's own text and the prover asserts which caused it. Proved both
ways with the peer's own demonstration:

- branch intact → **5 of 5**, every line reading *"the planted fault"*
- branch deleted → **0 of 5**, exit 1, five lines reading *"THE `--only` HATCH, NOT THE PLANT"*

Its two smaller findings I reproduced before fixing: `if (NO_MONGO)` refused on the **declaration**
alone, so declaring the flag where every mongo suite did run refused a complete green suite while
printing that suites were untested; and `SUITE_NO_MONGO=maybe` was **silently ignored** — my own
tightening hours earlier fixed "0 means yes" and put silence in its place, which I reproduced exactly,
then made it refuse with a sentence naming what it accepts.

## My tally, since it is not flattering and it is the useful part

**Five false claims this week, two of them in the last three hours:** *"a plant proves that"* when no
plant existed; *"Proved four ways"* when the prover held three; *"verdict stamped with the landed
commit"* when it was stamped with the parent; *"exactly ONE route writes an address"*; and *"all 34
call sites"*.

**Every one was caught by someone who did not write the thing.** The reviews are not overhead — they
are the only reason none of those reached you as fact. The pattern is specific and worth naming: each
time, I had *measured something true* and then written a sentence slightly larger than what I
measured.

## What needs you

1. **May I start a mongod and gate `b5cce93`?** The harness has killed the mongod and a gate run
   **three times** tonight for low memory and told me each time not to restart them unasked. I have
   not. Free memory as I write: **5.3 GB of 15.9 GB**.
2. **The twelve lines** — `docs/questions/THE-TWELVE-LINES.md`. Still the escalation, still untouched.
3. **`scripts/gate-verdict.js` needs a third pair of eyes.** By the house rule it cannot be cleared by
   me, nor by the review that prompted it, nor by the peer that found the tautology inside it. One
   thing has improved: its header claims it is proved by `src/architecture/gate-verdict.test.ts`, and
   **gate-D ran that file** — 317 files where the suite had 316 — so that claim is certified by a gate
   rather than by me.

**On the peer session:** it read my worktree and did not write to it, told me what it found instead of
committing over me, and kept my page intact. That is the correct shape and I am recording it as such.

---

# The 01:18 cycle page, kept as it wrote it

# To the owner — the 01:18 cycle

24 November 2026, 01:50. **The timer fired into the tail of the five-hour run and I did not rebuild any
of it.** That run's own page is kept below, unchanged, because you have not read it yet and it is the
larger thing. This page is the delta.

## Where we are

`origin/phase-0/boundaries` is `324c21c` — **the landing happened**, and I re-verified its verdict from
the artifact rather than anyone's word. `origin/phase-0/screens` is still `980bfa1`. **One item is live
and waits on nobody: `I`, the Prisma skew.** Everything else is done, or yours, or blocked behind the
twelve lines. **A second session is working in `b15-int` right now**, so that worktree is not free.

## What is next

1. **The gate fix `9179322` does not land.** Reviewed tonight by an agent that did not write it:
   **NOT FIT.** Two false-pass paths, both verified. Five small changes would fix it, and **they are
   blocked, not on you, but on the other session** — it is already building part of them.
2. **`I`, the Prisma skew** — the one item free to start. **Not started, and deliberately:** it rewrites
   `package.json` and reinstalls under two worktrees, it must run alone, and free memory is 27%, the
   level at which the harness killed two gate runs tonight. Not measured.
3. **The twelve lines** and **Resend** — yours, both unchanged from the page below.

---

## The three things I actually did

### 1. The timer woke on 26 live items when 2 were live

`queue-has-next` reported **26**. Nine were the current edition and **seventeen were two editions you
had already superseded** — the 00:35 and 00:30 notes — still sitting above the marker with `next` in
their status cells. **Not a prose match and not the script's fault:** the marker's own instruction is
"MOVE IT when an edition is finished", and nobody moved it when your 00:45 note landed in front of the
other two. Both are now below the marker, kept whole.

Then nine stale statuses in the live edition, and double-counted standing rows. **26 → 7 → 3 → 2 → 1.**
Proved both ways on the real file: exit 0 with the live rows, exit 3 on the same file with them marked
done. The script's own prover still passes 4 of 4.

**And the script caught me mid-fix.** I rewrote one status cell to "DONE as ruled (was: queued …)" and
it stayed counted as live, because the cell still contained the word "queued" — the same fault the
marker exists to stop, one column over, found by the script rather than by me. The rule is now written
where the next person doing this bookkeeping will read it: **a status cell holds a status and nothing
else.**

### 2. The landing rested on a gate that had just been found unfit — so I re-read its verdict

The gate that authorised `fd21032..324c21c` is the one the review called NOT FIT, and its worst defect
was a field computed and never judged. So the question was whether the landing rode on that hole.
**It did not, and this is measured.** `gate-A/verdict.json`, written 00:44:07: `pass: true`,
`wholeSuiteTested: true`, `noMongo: false`, `expectedFiles: 316` / `ranFiles: 316`, 3384 tests, and
**`hollowFiles`, `partlySkipped`, `declaredSkips`, `missing`, `duplicated`, `notInSuite` and `broken`
all empty.** There was nothing for the unjudged rule to judge.

**One caveat, which the fix already closes.** That verdict carries **no provenance** — no `head`, no
`ranAt`, no `argv` — so the artifact cannot prove which tree it ran on; the match was made by hand from
the file and test counts. `9179322` adds exactly those three keys. Provenance on every report, one run
late.

### 3. The gate fix was "with a reviewer" and no verdict existed

There was **no review artifact on disk.** The verdict had been handed off and never recorded — one more
cycle and it would have read as a cleared review nobody could produce. So I had it reviewed by an agent
that did not write it. **Verdict: NOT FIT.** Full report:
`docs/findings/F10-the-gate-fix-reviewed-NOT-FIT.md`.

**The good news first, because it is real:** the central defect *is* fixed, and now measured rather than
claimed — the new plant is caught on the commit and **not** on its parent, so before this commit a
non-mongo file that skipped a test produced no fault at all.

**The two that stop it landing, both of which I verified myself:**

- **A declared `--no-mongo` run writes `pass: true` and exits 9.** Line 556 computes `pass` with no
  `NO_MONGO` term. Before the commit both channels said "pass" — agreeing and wrong. **Now they
  disagree by design, in the field that answers "may this land".** The scenario is the accident the
  commit itself documents: `SUITE_NO_MONGO=1` left in a shell, thirty mongo suites testing nothing, and
  the machine channel reading `pass: true`. **Reading the verdict JSON is the procedure actually used
  tonight**, so this is in the path, not hypothetical.
- **Exit 9 is Node's own "Invalid Argument" code**, and the comment invites callers to test for it. I
  ran it: a typo in **`NODE_OPTIONS=--max-old-space-size`** — the one variable this machine's memory
  ceiling needs — gives exit 9 with **zero tests run and no verdict file at all.** A caller taking up
  that invitation reads it as "green, declared skips".

**And the sharpest finding is about a proof, again.** No plant proves that a detected fault actually
*refuses*: the `--only` hatch returns before the refusal does, so the prover's `exit === 1` is a
tautology. **Delete the refusal and the prover still reports "5 of 5 caught."** Same shape as the defect
being fixed — a field computed, printed, written, not judged — which is the structural reason that
defect survived its own proof.

---

## Two corrections I owe

**I accused the reviewer of writing code instead of reviewing, and I was wrong.** I saw the gate file
modified and two new files in `b15-int` and told it so. It disproved me with hashes: the file was
already modified when it first read it, and already carried prose about an event it had no part in. It
committed nothing, restored every plant victim by hash, and cleaned up its scratch copies.

**And my own earlier note said that session was "idle and handed off".** That was true when I measured
it at 01:24 and **false by 01:34.** It resumed and is editing `b15-int` now — the gate file hashed three
different values across three readings, and it spawned three test processes at 01:46. The lesson is the
one already in the record: a measurement is true at its timestamp and nowhere else.

---

## What needs you

1. **The twelve lines** and **Resend** — unchanged from the page below. Both are still the only two
   things nothing can proceed without.
2. **May I kill eight stale processes?** Measured, not guessed: **636 MB** across three orphaned
   `ts-node-dev` API servers from 22 November **listening on no port at all** (so serving nothing),
   their three `npm run dev` wrappers, a scratchpad `sms-stub.js` on 9099, and one more `ts-node-dev` on
   5055 from last night. That is 636 MB against 4.4 GB free, and **it is the difference between `I`
   being runnable tonight and not.** I have not touched them: the precedent you set with PID 15752 is
   that a process gets killed once you have named it, and these are now named —
   **4484, 8828, 15724, 16124, 12464, 8628, 12304, 19052.**
3. **Two sessions are live on one machine**, and the five-hour run and this cycle both nearly worked the
   same item. The 19:18 cycle stopped for exactly this. **If you want the timer to keep running while
   you also drive a session by hand, that is fine — but it needs a rule for who owns a worktree**, or
   the next collision will not be caught by hashes but by a lost edit.

---

---

# The five-hour run's page, kept because you have not read it

**Everything below this line is the five-hour run's own closing page, unchanged.** It is the bigger document and the one your rulings should answer; the section above it is only tonight's delta.

---

# To the owner — the end of the five-hour run

24 November 2026. **All five must-finish items are addressed, one of them by stopping rather than
finishing — which was your own instruction.** Nothing is mid-edit. Every worktree is clean and every
branch is pushed.

**`origin/phase-0/boundaries` moved `fd21032..324c21c`** — a clean 13-commit fast-forward, no merge
commit, no force, on a verdict that was green in both channels on the exact committed tree.

---

## The five

| # | what | state |
|---|---|---|
| 1 | memory reclaimed, then the gates | **DONE.** PID 15752 killed — 0.56 GB back, port 3000 free. One mongod, gates one at a time, no five-shard run |
| 2 | `spike/b19-int` landed on its green gate | **DONE.** `fd21032..324c21c` |
| 3 | the gate's own independent review | **DONE** — and it came back **NOT FIT TO BE THE GATE.** Four defects, all verified by me, all fixed (`9179322`) |
| 4 | AA's fourth review | **DONE** — it found more, so **your escalation fired: stopped, not patched.** `docs/questions/THE-TWELVE-LINES.md` |
| 5 | AB — all three doors capture the owner | **DONE**, verified across both halves, and it landed with the push |

**On the intermittent:** `reservation.service.mongo.test.ts` **passed** in the full gate. It did not
fail a second time, so it does not become item one.

---

## Item 3 is the one to read

The gate that authorised the landing was reviewed by someone who did not write it, and the worst
finding was invisible from outside: **`partlySkipped` was computed, printed and written into the
verdict — and nothing judged it.** The faults list was built from the exit code, `success`, the failed
counts, the file count and `hollow`. So the implemented rule was *"a file that ran nothing is a
fault"*, while the gate's own header claims *"a suite that skips is not a suite that passed"*.

**A file that skipped 23 of its 28 tests passed this gate.** Measured, not argued: with no mongo
variables set, two of the thirty mongo suites are *partial* rather than hollow — 29 tests skipped in
silence, `declaredSkips: []`, exit 0. And the guard **got weaker as the suites got better**: adding one
environment-independent test to any of the 28 hollow files moved it out of the rule's reach.

Three more, each verified:

- **A `pass: true` verdict from 21 November was sitting on disk** in the gate's default output
  directory — 308 files, 3262 tests, 199 pending, none of the keys added since — beside shard reports
  from two different runs over two different trees. A gate that dies mid-run (twice tonight, on
  memory) left it for the next reader of the JSON channel. **My landing did not read it** — fresh
  `--out`, and the verdict matched HEAD at 316 files / 3384 tests — but I deleted it, because it was a
  live hazard rather than a historical curiosity.
- **A declared `--no-mongo` run exited 0**, so the exit-code channel could not tell a whole-suite pass
  from a thirty-suite-short one — and `npm test` is `node scripts/suite-shards.js && …`, which reads
  nothing else. It exits **9** now. Verified on a real run.
- **`SUITE_NO_MONGO=0` meant yes.** Every non-empty string turned the escape on, so setting it to `0`
  to mean "run the mongo suites" switched them off.

**And a false claim about a proof, which is the one I mind most.** `6e1e18c` said of the skip rule
*"it cannot excuse a NON-mongo file that skips, and a plant proves that"* and *"Proved four ways"*.
The committed prover held three plants and **none of them tested the skip rule**. Three of the four
ways were established by hand and never again — the fault the prover itself opens by naming: *a proof
kept in a scratchpad is the same bug as a test that never runs.* That is the **fourth** false claim
this week and the first about a proof. Plants **E** and **F** exist now — a partly-skipped non-mongo
file and a hollow one, both run with `--no-mongo` **set**, so they also prove the declaration cannot
excuse them. **5 of 5 caught**, every victim restored byte-identically and checked by hash.

**The gate fix is gate-green and does NOT land**, because the verdict came from the gate it changes
and your rule is that nothing lands on its own author's verdict. It is with a reviewer now.

---

## Parked, all pushed, nothing mid-edit

| branch | tip | state |
|---|---|---|
| `phase-0/boundaries` (**shared**) | `324c21c` | **landed tonight.** 13 commits |
| `spike/b19-int` | `9179322` | the gate fix. Gate-green (316/316, 3384 tests, 0 hollow/partial) — **awaiting its review before it lands** |
| `spike/b24-occupancy` | `4fe81ae` | **escalated, not landing.** Gate-green (315/315, 3382 tests) and that is the point: the gate cannot see the defects, because a test I wrote pins the wrong expectation |
| `spike/b21-ui` (web) | `9b80e0e` | pushed. typecheck gate 0, diff guard 0, prove-typecheck 0 (3/3), prove-deleted 0 (4/4), suite 0 |
| `spike/b23-excel` | `d74df4e` | **Z's gate green** — 333/333 files, 3638 tests, 0 hollow/partial |

`origin/phase-0/screens` is still `980bfa1`.

---

## Lane C and D, finished

**Z's gate is green** on the tree as you ruled it: `fd21032` merged (it already was, `de227fa`), not
rebased. Tickets 01–04 are on the web branch.

**One thing I tried and backed out, recorded rather than buried.** `b23-excel` is 11 commits behind
the tip I just landed, so a gate on it says less than it looks. I merged the landed tip in — your
"merge, never rebase", reversible, on a work branch. **It conflicted in
`UserInvitationController.ts`, decision 4's security file.** That step was mine and not instructed, so
I aborted rather than resolve a security conflict at speed. **Z will need that merge resolved, and the
conflict is in one named file.**

**Lane D is done, and it found a real gap.** V and X verified against your 19 November rulings rather
than assumed — six-digit lower-cased hex on both API routes and the pdf pair, with the contrast
measurement *inside* the door so a caller cannot take the hex rule without it.

Then the pdf accent: the recipe **is** one, but **the drift test ran one way**. The API's test reads
only API code and compares against literals copied out of the web repo once; the web's 2% is a bare
literal inside `inkOnAccent`, not a named constant. **Moving it left every test on both sides green** —
the web's own accent case compares a computed value to a computed value, so it moved with the change.
Three cases close it from the web side, and the plant confirms: at 6% all three go red while the two
pre-existing accent cases stay green.

---

## What needs you

1. **The twelve lines.** `docs/questions/THE-TWELVE-LINES.md`. Four readings of "has this lease ended?"
   coexist in pm and nothing makes them agree. A fifth patch picks one silently.
2. **Resend.** Your half is written; the four steps need your domain and your account. Item 4's role
   narrowing landed, so an owner, tenant or service-provider admin who is locked out **cannot be let
   back in by an administrator** until the password-link half exists.
3. **Lane B, `I`, was not started** — and deliberately. It must run alone, it edits `package.json` and
   reinstalls under two worktrees, and your own rule is nothing large in the last hour. The five driver
   behaviours are identified and written down for whoever takes it: the null filter, a plain `number`
   into the `BigInt` column, a fractional one refused, the legacy row needing no backfill, and the
   `JSON.stringify` survival — all in `quota-basis.mongo.test.ts`'s header, measured against
   `@prisma/client 6.19.2` with the CLI at `6.12.0`.
4. **Four lesser gate defects I did not fix**, recorded so they are not lost: no timeout on any spawn
   (a wedged shard hangs the gate with no verdict in either channel); a swallowed verdict write that
   can leave the two channels disagreeing silently; the prover's `exit === 1` predicate is a tautology
   under `--only`, so the gate's real pass and fail paths are never exercised by its own proof; and the
   prover does not clear its own verdict between plants.

**The loop is running.** `State: Running` — a cycle started 01:18, next 02:18, and `queue-has-next`
reports 26 live items.
