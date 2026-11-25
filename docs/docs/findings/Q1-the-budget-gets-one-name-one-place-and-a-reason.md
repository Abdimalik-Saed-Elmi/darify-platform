# Q1's build — the money retry budget gets one name, one place and a reason, and the case stops throwing before its own assertions

**The owner's ruling (25 November 2026, 17:15), option 1:**

> **A budget nobody chose is not a budget. If a number decides what a money operation does, it is
> named in one place, with the reason it is that number written beside it.**
>
> **A test that throws before its assertions has not tested anything. A failure that skips the
> assertions is not a weaker pass; it is no observation at all.**

Four things were asked for. All four are built, and each one's evidence is below.

---

## 1. One named constant, in one file, with the measurement beside it

`apps/api/src/services/financial/cash-and-bank-posting.service.ts`:

```ts
export const CASH_AND_BANK_RETRY_BUDGET_MS = 1_000;
export const CASH_AND_BANK_RETRY_MAX_ATTEMPTS = 10;
```

**Why that file and not a books-specific one.** The owner suggested `BOOKS_REPOST_RETRY_BUDGET_MS`.
The number does not belong to the books: `withCashAndBankTransaction` is the retry runner for **all**
money posting — Cash & Bank, Stock (`withStockTransaction` delegates straight to it), levy runs,
Deals, Reservations. Naming it after the re-post would have put the one number in the wrong place
and invited a second one for everybody else, which is the fault being removed. It is named for the
runner that owns it.

**The reason, written beside it in full, is the arithmetic rather than a preference:**

| the measurement (Q1, through this code, against a real mongod) | ms |
|---|---|
| the longest realistic hold a loser must outlast | 100 |
| one losing attempt, min | 8.5 |
| one losing attempt, p50 | 12.7 |
| one losing attempt, p90 | 68.6 |
| **one losing attempt, max** | **248.4** (idle machine) |
| one losing attempt, mean | 40.2 |

- **Floor:** hold + one attempt's own tail = **348 ms**, and that is the floor on an *idle* afternoon.
- **1000 ms** = that floor doubled for a machine under load — the tail is the part that stretches,
  and load is exactly when contention happens — and rounded. One second is also the longest a
  synchronous money request should spend losing a race before the caller is told and can decide;
  past that we are holding a request thread instead of answering it.
- **Q1b is the ticket that re-derives it** from the per-attempt cost measured on a *loaded*
  machine. The arithmetic above is the thing to re-run, not a number to nudge.

**And the reason is executable, not only prose.** A unit case asserts
`CASH_AND_BANK_RETRY_BUDGET_MS > 100 + 248.4`, so a later "let us lower it a bit" has to argue with
the measurement instead of with a preference. That is the owner's *"the reviewer checks the reason
rather than the number"* turned into something a machine checks.

## 2. BOTH bounds, whichever ends first

```ts
if (!isRetryableWriteConflict(err)) throw err;      // not ours to retry
if (attempt >= maxAttempts) throw err;              // the count ended it
const remainingMs = budgetMs - (Date.now() - startedAt);
if (remainingMs <= 0) throw err;                    // the clock ended it
await sleep(Math.min(Math.random() * 20 * attempt, remainingMs));
```

**Why a count alone is meaningless here, as measured:** one attempt costs 8.5 ms to 248.4 ms — **a
factor of 29** — so "ten attempts" is 85 ms or 2.5 s depending on the draw.

**Why a clock alone is not enough either:** when attempts come out nearly free, a clock-only bound
spins for the whole second. The count stops that.

**Why ten, so that neither bound is decorative:** at the measured *mean* attempt cost (40.2 ms) plus
the mean backoff (10 ms × attempt), ten attempts is ~850 ms — just inside the 1000 ms budget. So in
the ordinary case the clock ends it, and the count binds only when attempts are far cheaper than
measured, which is the case a count is for.

**The clamp is the thing that keeps it ONE number.** `Math.min(backoff, remainingMs)` means the
backoff shapes the jitter and cannot add to the budget. Without it, `20 * attempt` multiplies into a
budget of its own again — the exact fault this constant exists to remove.

**The honest limit, stated in the code and not glossed:** the budget bounds when a new attempt may
**start**. An attempt already in flight is not aborted, because nothing here can abort it, so the
worst case is the budget plus one attempt's cost. That is *why* the constant's reason counts the
per-attempt tail instead of pretending the sleeps are the whole cost.

## 3. The case asserts the caller's contract, not the arrival of a retry

`apps/api/src/services/books/repost-guard.mongo.test.ts`, the fourth case.

**What was wrong, and it is the owner's sentence:** it ran both racers through `Promise.all` and
asserted `expect(entries).toBeGreaterThan(2)` — the arrival of a retry. When the loser's retries ran
out, `Promise.all` **rejected**, and the case threw before a single `expect` executed. The two
failing runs of twenty examined nothing about the database at all, and the assertion they never
reached was the money one.

**What it asserts now**, over `Promise.allSettled` so a loser being told it lost reaches the
assertions instead of replacing them:

- every run either **committed**, or was **told it lost** in the one shape every caller branches on
  (`isRetryableWriteConflict` — what `correctPaymentSplit`, the Deal and the Reservation all key
  on). Never a silent partial.
- at least one of two racers for one guard **committed** — a write conflict needs somebody to
  conflict with, so "both lost" is a defect, not a budget outcome.
- the probe document moved **once per COMMITTED run, not once per attempt**, and so did the guard's
  own version. That is the money invariant, and it is now examined on **every** outcome.

**The arrival of a retry is not asserted here and does not need to be:** the first case in the same
file makes the collision deterministic with a barrier and asserts the retry there. What is still
claimed of `entries` is only the thing that cannot be false — at least as many attempts as commits.

## 4. Money retry semantics went to a reviewer who did not write them

See §6. Nothing landed on my own verdict.

---

## 5. The gates, and every verdict read from a JSON reporter

| gate | result |
|---|---|
| `tsc --noEmit` (apps/api) | **exit 0** |
| the runner's unit suite, `cash-and-bank-posting.service.test.ts` | **19/19 passed, 0 skipped**, `success: true` |
| **the counted gate — `repost-guard.mongo.test.ts` × 20**, the owner's own measurement repeated | **20 of 20 passed, 0 VOID**, 4/4 tests present and 0 skipped on every run, exit **0** |
| **the plant — `plant-the-budget-contract.mjs`** | **CONFIRMED, 3 of 3 predictions**, exit 0 |
| the money-touching suites (`services/financial`, `services/books`, `areas/assoc`, `areas/pm`, `areas/sales`) | see the cycle's TO-OWNER line |

Its own mongod — `127.0.0.1:27193`, replica set `rs0`, MongoDB 8.2.5, started for this measurement
alone and shut down after. The machine's unowned service on 27017 and the other session's mongods
were not touched. Its own named worktree, `C:/dev/sukaan-wt/q1-build` (ruling Q5).

### A green run does not close it, so the plant goes on the side of the claim

The claim is about what the **test** now detects. So the plant mutates the **production code** under
it, predicts the direction in advance, and reports a prediction that did not come true as its own
failure. Every file it touches is restored in a `finally`; `git diff` was identical before and after.

| variant | mutation | predicted | measured |
|---|---|---|---|
| **V1 — a tiny but honest budget** | the budget is cut to a **single attempt** | the case **passes**, because the contract holds whatever the budget is | **passed** ✓ |
| **V2 — the loser is silenced** | the give-up path **returns** instead of throwing, so a loser neither commits nor is told | the case **fails** | **failed** ✓ |
| **V3 — the claim is a no-op** | `claimBooksRepost` writes nothing | the case **and** the barrier case fail | **both failed** ✓ |

**V1 is the one that matters most**, and it is the owner's point 3 measured: with a one-attempt
budget the loser certainly loses, and the case still **passes** — having reached every `expect`,
which is the only way it can pass. The assertion holds whatever the budget is.

**V2 is the half a weaker test would have missed:** a test that asserted only "no error reached me"
would have gone green on a runner that swallowed the conflict and returned success while the
loser's work was rolled back. This one reddens, because the probe moved once while two runs claimed
to have committed.

**V3 answers "can the rewritten case pass vacuously?"** It cannot: the guard's version must equal
the number of committed runs. And the barrier case is the second net under it.

**One observation from V1 that is worth recording rather than hiding:** under a one-attempt budget
the *barrier* case fails. That is correct — that case exists to assert the retry, so it legitimately
needs a budget big enough for a second attempt. It is named here so nobody later reads it as
collateral damage from this change.

## 6. What is NOT claimed

- **The 20 green runs are not the proof, and are not quoted as one.** The owner's rule stands: a
  green run does not close it. What closes it is the explanation (Q1's finding) plus V1–V3 above.
- **A race that never happens would still pass this case.** If two runs serialised and both
  committed, the probe is 2, the guard is 2, and the case is green. That detection lives in the
  barrier case, deliberately, and V3 shows the pair catches what one alone would not. This case was
  asked to assert the contract and only the contract.
- **`budgetMs` and `maxAttempts` remain options on the runner** so a test can state a bound in its
  own terms. Neither is a second place the production number lives: both default to the named
  constants, and the unit case that reads the attempt default back would fail if any other number
  ever appeared there.
- **The per-attempt cost is not fixed by this change** — it is Q1b's ticket, and the number that
  matters is the one measured under the load a real month produces, not an idle afternoon's.
- **The whole-suite gate was not run inside this cycle's hour box.** What ran is in the table above.
