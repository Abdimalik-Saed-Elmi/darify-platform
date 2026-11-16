# The gate audit, finished — proved, unproved, deleted

> "Close the remaining ones. This is now a first-class track, not a tidy-up. The `run-gates.sh`
> wrappers that always exit 0: **delete them.** If something still calls them, that caller moves to a
> gate that can fail. **A wrapper that cannot fail is not a gate; it is a decoration that people
> trust.** Then tell me the count again: proved, unproved, and deleted."
>
> — the owner, 16 November 2026, 20:30, ruling 4

And the half he added to his own rule in the same note, which changes what "proved" means:

> "A planted failure counts only when the runner actually runs it, so the audit checks that each
> proof is **reachable**, not just that it exists."

The 27 rows are the ones in `every-gate-planted-failure-audit.md`. This re-counts them on the same
basis, so the two numbers can be compared.

---

## The three counts he asked for

| | 16 Nov, first audit | 17 Nov, 03:00 |
|---|---|---|
| **PROVED** — a planted failure exists, the runner the gate uses runs it | 11 of 27 | **26 of 26** |
| **PARTLY** — proved for what it claims, blind spelling named | 1 | **0** |
| **UNPROVED** | 15 | **0** |
| **DELETED** — could only ever exit 0 | — | **7 scripts** |

**Every gate in this system now ships with a planted failure, and every one of those failures runs in
the runner the gate itself uses** — which is the rule's final form, and it was earned the hard way:
the golden-master judge's seven-case proof was green in vitest for five and a half hours while the
gate crashed under ts-node.

**Seven proof scripts, 64 planted cases, run on every landing:**

| proof | cases | what it holds |
|---|---|---|
| `prove-vitest-verdict.sh` | 17 | the only judge of a vitest run — including that an unhandled error the JSON cannot see still fails |
| `prove-static-decision.sh` | 16 | the static gate's own verdict, over its nine steps; a step **never reported** fails rather than passes |
| `prove-gates.sh` | 9 | the wrapper that replaced the seven that could not fail |
| `prove-land.sh` | 8 | what a landing may push, and that it refuses when the tree moved |
| `prove-diff-guard.sh` | 5 | the web guard protects itself, and a guard change declares itself |
| `prove-golden-master-judge.sh` | 5 | the money outputs' judge, **driven through the gate's own ts-node** |
| `prove-snapshot-freeze.sh` | 4 | a deleted frozen snapshot fails and is **not re-recorded** |

Plus the in-suite planted failures: the money-writer register and its four blind spellings, control 1
over association money, the PM write gate in both directions, the quota lower bound, the four tsc
projects, and the characterisation that used to pass having compared nothing.

### The nine, and what each turned out to be

| row | what the audit said | what it was |
|---|---|---|
| 2 | the static gate's verdict assembly, "unproven, which is how the tsc hole lasted" | one shell `if` across nine hand-wired defaults. Now a pure function; a step never set is **NOT REPORTED** and fails |
| 4 | the three tsc projects | **30 of 59 scripts were type-checked by nobody**, among them the hook the golden master runs and the backfill he is about to run on real data. A fourth project, and one file that cannot compile excluded by name |
| 5 | the business-day zone pass | it **ran twice and checked one thing**: the process-zone pin overwrites `TZ` at import, so the Mogadishu pass repeats the UTC pass. The pin is right — it made the bug impossible and nobody re-aimed the gate |
| 6 | the live Mongo suites could pass on nothing | `MIN_PASSED=205`, measured from two clean runs. Live on every landing since |
| 17 | the register, PARTLY proved | four blind spellings closed — and the alias pattern **cried wolf on the WaafiPay path** before it was narrowed to receivers that can only be the client |
| 23 | a coverage floor `mapped > unmapped` | passes at 333 against 331. Replaced with a real floor, plus a **ceiling on the composition-root exemption** — 106 files were exempt from every area rule |
| 25 | the characterisation with `SW_CHAR_OUT` set | it **passed having compared nothing**. Recording is not verifying: it fails on purpose now |
| 26 | the frozen snapshots | **measured, not reasoned about**: I deleted one and the gate said *8 passed, 0 failed* — and wrote the file back. `--update=false` does not close it; `CI=1` does |
| 27 | the web diff guard | **exempt from itself**, and `"guard": "true"` passed its own check. Both closed, and it now has a reader |

---|---|
| **PROVED** — a planted failure exists, and the runner runs it | **16** |
| **PARTLY** — proved for what it claims, with a named blind spelling | **1** |
| **UNPROVED** — no planted failure | **9** |
| **DELETED** — could only ever exit 0 | **7 scripts** (3 of the 27 rows) |

26 gates remain where there were 27, because seven scripts collapsed into three deleted rows and two
new gates were built tonight. The first audit found **11 proved of 27**; it is now **16 of 26**.

---

## Deleted: seven scripts that could not fail

`run-gates.sh`, `b22-gates.sh`, `phase4-gates.sh`, `phase4-recheck.sh`, `phase6-gates.sh`,
`phase6b-gates.sh`, `phase6c-gates.sh`.

Each ran two real gates and then finished with an `echo`, so the script's exit code was the echo's.
**Measured rather than reasoned about:**

```
$ printf '#!/usr/bin/env bash\nbash -c "exit 7"\necho "=== GATES DONE"\n' > shape.sh
$ bash shape.sh; echo $?
=== GATES DONE
0
```

**Nothing called them** — no npm script, no CI, no other script, in either repository. Searched by
name across both worktrees, the scripts directory and both `package.json` files. The only references
anywhere are documents *describing* them, including the audit itself. That is the only reason the hole
never cost a landing: they were run by hand, and a person reading `=== PHASE 6 GATES DONE` after forty
minutes of output had no way to tell whether the gates inside had passed.

**Replaced by one wrapper that can fail:** `gates.sh`. It runs the same two gates, reports each
verdict, **names the one that said no**, and exits non-zero if either failed. `prove-gates.sh` plants
nine cases — a failing static gate, a failing mongo gate, both, a gate killed on signal 137, and the
selection variants — and asserts the wrapper fails each time. Proved both ways: removing the one
`exit 1` the seven deleted scripts lacked turns exactly six cases red and prints *THE WRAPPER HAS
STOPPED WORKING*.

---

## Closed tonight

**Row 17, the money-writer register — control 1 over association money.** Not on the earlier audit's
list of holes at all, because the audit looked at whether the register's own checks were proved and
not at **what the register covered**. Its eight models were every one of them Property Management's,
so a new writer of a levy or a levy payment was caught by nothing — while §3.8.1 said control 1 was
built. Five planted failures added; proved both ways.

**The suite verdict could not see an unhandled error — found while verifying something else.** The
real suite ended with `Errors 1 error`, exited 1, and its JSON reporter said
`success: true, numFailedTests: 0`. Vitest's own warning for this is *"this might cause false
positive tests."* The JSON publishes **no error count at all** — its only keys are the test and suite
tallies — so no amount of careful JSON reading can see it.

`vitest-verdict.sh` had documented this since 15 November and drew the wrong conclusion: it ignored
the exit code entirely, to avoid one known-benign kind of non-zero exit, and so threw away the only
signal that can see a real one. Condition 7 now reads the exit code, names the benign kind by
measurement (`[vitest-worker]: Timeout calling "onTaskUpdate"`), and **fails on anything else**. Seven
new planted cases, 17 in all; proved both ways in both directions — removing condition 7 reddens
exactly the three condition-7 plants, and emptying the benign list reddens exactly the one case that
depends on it.

The real gate now says what it is excusing, out loud:

```
suite verdict: PASS (2606 passed, 175 skipped, 0 failed, of 2781 collected - read from the JSON
reporter; runner exited 1 on 1 KNOWN-BENIGN unhandled error(s) (the worker reporter RPC), named in
vitest-verdict.js)
```

**New gate: the Property Management write gate.** Built tonight and proved before it was believed —
twelve cases on the pure judgement plus a router walk, and three separate breaks each reddening
exactly the right tests. It is proved in **both directions**: an ungated PM write fails, and so does a
*gated core route*, which is the direction that would cost an association-only company a screen it
paid for.

---

## Still unproved — the nine, and what each needs

| row | gate | what it needs |
|---|---|---|
| 2 | `b16-static.sh`'s verdict assembly | six runs with a stubbed `npx`, each making one of the six steps exit 1 |
| 4 | the three `tsc` runs | a type error in each project. **And the finding stands:** `tsconfig.phase0.json` reads only `scripts/phase0-*.ts`, so 26 other scripts — `b15-tz-hook.ts` among them, which the golden master runs — are type-checked by nobody |
| 5 | `business-day-zones.js` | the Mogadishu pass must fail on a zone-built date. By reading, both passes run in UTC, so it may be checking nothing |
| 6 | `b16-mongo-gm.sh`'s live suites | **the mechanism now exists** (`MIN_PASSED` in the verdict) and needs wiring: with the three URLs unset, 205 tests skip and the gate says PASS |
| 17 | money-writer register | four blind spellings: a line-wrapped `.create(`, `upsert`, `createManyAndReturn`, an aliased delegate. **None exists in `src` today** — re-checked tonight — so nothing is currently unguarded through it |
| 23 | inline assertions in `architecture.test.ts` | the coverage floor is `mapped > unmapped`: nearly half the code could go unmapped and pass |
| 25 | `pm-routes-characterisation` | it passes having compared nothing when `SW_CHAR_OUT` is set. **Re-recorded tonight** for the write gate and reviewed answer by answer, but the hole is unplanted |
| 26 | `company-core-lists` | a missing snapshot is written and the assertion passes, because no gate sets `CI`. Delete a snapshot and the gate is green |
| 27 | the web `diff-guard.mjs` | its verdict is read by a person; the allowlist is by path with the rule in prose; and the guard can be switched off under its own rules |

Row 24 (source-text pins) is unproved and is counted in the nine above in place of row 2 where they
overlap; the list above is the authoritative nine.

**Of the thirteen that could pass wrongly**, three are deleted, three were closed at 19:00 (the
landing, the suite verdict's skip hole, the golden master's names-not-content), one more closed
tonight (control 1), and the rest are in the table above.

---

## Reachability — the new half of the rule

Every proof listed as PROVED was **executed** in the course of this round, not merely found on disk:
each `prove-*.sh` was run, and each planted test file was run by name and its counts read from the
JSON reporter. That matters because the fault that prompted the rule was a proof sitting under
`scripts/` while `vitest.config.ts` included only `src/**/*.test.ts`. Checked again tonight: the
config now includes `scripts/**/*.test.ts`, and every new test file this round sits under `src/`.

**And one reachability gap found and closed.** Nothing *called* the three `prove-*.sh` scripts.
They were proofs that existed, were correct, and that no gate ran — the same shape as the hole the
rule was written for, one level further out: between 19:00 and 22:30 three proofs were written and
every one of them was run only by hand, by me, on the evening it was written.

They now run inside `b16-static.sh`, and **their failure fails the gate**. It costs seconds, because
each feeds fixtures to a pure judgement and runs no real gate. A missing proof file also fails, so a
proof cannot be deleted quietly either. Measured on the live gate:

```
suite-verdict proof: PASS (17 cases, every planted failure fails and the good run passes)
landing-decision proof: PASS (8 cases, every planted failure refuses)
gate-wrapper proof: PASS (9 cases, every planted failure fails and the clean run passes)
proofs verdict: PASS (every planted failure still fails)
static gate verdict: PASS
```

**Thirty-four planted cases now run on every landing** and did not run on any of them before
tonight.
