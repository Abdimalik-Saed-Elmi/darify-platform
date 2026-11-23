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
