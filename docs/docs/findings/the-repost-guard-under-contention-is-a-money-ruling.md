# The re-post guard under sustained contention — a money ruling, not a flake to retry away

**25 November 2026.** Ticket 12's env switches made 30 mongo suites execute for the first time. **The
first thing they found is this**, and it is the owner's to rule on. **Nothing was changed.**

**CORRECTED 25 November 2026, against myself.** This paragraph first read: *"It is NOT a
money-correctness defect. The safety invariant holds … and it is true in every run."* **The last
clause was wrong, and a 20-run count refuted it.**

**In the 2 failing runs of 20 the invariant was not checked at all.** The test throws inside the
transaction body — at `claimBooksRepost` — **before any of its three `expect`s run**. So those two
runs say nothing whatever about the database. I read a thrown budget-exhaustion as evidence that the
invariant held, and it is evidence of nothing: **a failure that throws early proves nothing, because
the assertions it never reached say nothing.** Reading it the other way is precisely how a money
defect would be missed here.

**What actually stands, measured with its own probe rather than inferred from a passing test:** a
latency probe put a loser against a holding winner **twelve times and all twelve were refused — none
committed**, and that probe is written to report a committing loser as its own finding. **So the
invariant rests on that probe, not on the 18 passing runs.** In those 18 it was checked and held; in
the 2 it was not examined.

**The status, by the owner's own rule: 2 of 20 is a failing test**, and it fails about one run in ten
on an idle machine. It is step 15, so it gates `Build`.

**So the original sentence, corrected:** this is not a *demonstrated* money-correctness defect, and
no observation shows an uncommitted attempt's work reaching the database. That is a narrower claim
than the one I made, and it is the one the measurements support. **What is undecided is what money posting
PROMISES under sustained contention.**

---

## The observations

| run | head | Test |
|---|---|---|
| `45590438211` | `9152637c` | **failure** — this test |
| `45594327674` | `3240bd28` | **success** |
| `45594...` (after the Turbopack fix) | `19fce2e1` | **failure** — this test |

**Two failures, one pass, on code that did not change between them.** And because it is step 15,
**it gates every step after it** — `Build` has executed exactly once all day, in the one run where
this passed.

## The mechanism, measured rather than inferred

`src/services/books/repost-guard.mongo.test.ts:198`, *"the work a lost claim protects never reaches
the database"*: two concurrent transactions each claim guard `A`, **hold it for `wait(100)`**, then
bump a probe document. It asserts `entries > 2` (at least one attempt was sent back) and
`versionOf(probe) === 2` (the probe moved once per **committed** run, not per attempt).

The failure is `PrismaClientKnownRequestError` P2034 — *"Transaction failed due to a write conflict
or a deadlock"* — escaping `withCashAndBankTransaction` at `repost-guard.ts:111` instead of being
retried to success.

`cash-and-bank-posting.service.ts:232`:

```
maxAttempts = options.maxAttempts ?? 5;
...
if (attempt >= maxAttempts || !isRetryableWriteConflict(err)) throw err;
await sleep(Math.random() * 20 * attempt);
```

**The backoff ceiling is 20, 40, 60, 80 ms — at most ~200 ms across all five attempts. The test
holds the claim for 100 ms.** So a retry can land while the winner still holds it, conflict again,
and exhaust the budget. On a developer machine the race resolves inside the budget; on a slower,
more contended runner it sometimes does not. **Nothing is wrong with either number on its own; they
have never been stated in relation to each other.**

## What is already settled, so it is not re-litigated

**The production caller handles both error forms, at both call sites.**
`supplier-utility-repost.service.ts:65` and `:161`:

```
isRetryableWriteConflict(err) || err instanceof BooksRepostConflict  ->  "another run held the guard"
```

and `isRetryableWriteConflict` (`cash-and-bank-rules.ts:367`) matches `P2034` and
`/write conflict|WriteConflict|TransientTransactionError/i`. The same pattern is used by
`levy-run.service.ts`, `building-roles.ts` and `person.service.ts`. **So a write conflict reaching
the caller is an expected, handled outcome — not an error path nobody considered.**

## The three ways out, and they promise different things

1. **Raise the retry budget** so the promise is *"a posting under contention eventually succeeds"*.
   This changes **production** retry semantics for every money posting, not just this test. It is
   the only option that makes the promise unconditional, and the only one that touches money code.
2. **Shorten the test's 100 ms hold** so it stops exceeding the budget. The test passes without
   changing what the system promises — **but it then no longer exercises the sustained-contention
   case it was written for**, which is the case ruling D exists to cover.
3. **Assert the caller's real contract:** that the loser either succeeds on a retry *or* surfaces a
   retryable conflict, both meaning "another run held the guard". **This is what production already
   does**, and it is arguably the truest statement of the contract — but it weakens the test's
   current claim that a lost claim is always retried to success.

**Option 3 is the one I would take**, because it makes the test assert what the system actually
promises rather than what it manages on a fast machine. **I did not take it.** It is money, it needs
a reviewer who did not write it, and options 1 and 3 differ on a real product question: whether a
money posting under contention may ever hand a retryable conflict back to its caller.

## What must not be done

**Retrying CI until it is green.** Two of three runs failed; a green run from a timing-dependent
money test says nothing, and `--no-mongo` would hide the suite that found it. The suite has been
refused that way four times.
