# The review of the cancelled advance — and the two things it caught me claiming

The second of the five paths went to a reviewer that had not seen it built. It ran the suite three
times, the type-check, and **five probes of its own**, and the two most valuable findings were not
defects in the code at all. They were **claims of mine that were bigger than the facts.**

## 1. The change corrects the audit trail, not a balance

I wrote, in the commit, in the test and to the owner, that *"two entries were being lost"*.

**True of the documents. False of the figures.** The Opening Balances line for Salary Advances is
*"outstanding now, less what the books recorded since the start"* — a mirror formula — and it
absorbed both legs into equity whichever way the catch-up behaved. The reviewer measured old against
new through the whole flow in three scenarios:

| scenario | old | new |
|---|---|---|
| plain cancel | CASH 3000, SAL_ADV 0, 0 mismatches | **identical** |
| recovered, then cancelled | CASH 2600, SAL_ADV 0, 0 mismatches | **identical** |
| the date straddle | CASH 3000, SAL_ADV 0, 0 mismatches | **identical** |

So the defect is real and it is **exactly** the one the owner's rule of 17 November names — *cash
leaving a bank account must have a document* — and nothing more. The test even carried the
overstatement in miniature: `expect(journalEntry).toHaveLength(0)` with the message *"the books were
off"*. The books were not off. **The entries were absent.** It now says so.

## 2. A bug I invented

I reported that `cashTransactionsByReference`, keeping *"the first row per referenceId"* from an
unordered `findMany`, could hand a caller the CREDIT when it asked for the DEBIT and lose a
candidate in silence. **It could not.**

`cancelSalaryAdvance` writes the CREDIT and `isDeleted: true` in the same transaction and is the
only writer of either — so **every** advance with a CREDIT movement had `isDeleted: true`, and the
old listing filtered those rows out. The map was never consulted for a two-movement reference.
**My own first established fact is what makes the claim unreachable**, and I had handed that fact to
the reviewer in the brief.

The ordering is still worth having, because "the first row of an unordered query" is not a thing to
build on. It is hardening, and the comments say hardening.

## 3. The finding that mattered most: a negative Opening Balance, and the obvious correction breaks it

`deleteAdvance` guards only `isDeleted`, so **an advance already recovered through payroll can be
cancelled.** Then `min(remainingBalance 0, disbursed) = 0` — nothing comes back, no CREDIT movement
is written — and the catch-up posts the disbursement alone. Its recovery has no kind yet (that is
path 4). So:

- the Opening Balances pre-fill offers **SALARY_ADVANCES = −400**, whose only itemised source is the
  unnamed *"Less: recorded in the books since the Books Start Date, −400"*;
- the Advances screen shows no outstanding advance, so **0 is what the admin would naturally type**;
- typing 0 leaves a 400 asset on the books that does not exist, and the health check reports the
  mismatch — *after* the fact.

Under the old filter the pre-fill was 0 and there was nothing to override. **So this is a
consequence of doing path 2 before path 4.**

**I did not suppress the disbursement to tidy the screen.** The reviewer's cheapest suggestion was
to warn and not post it — and that is hiding a cash movement to make a number look right, which is
what the owner ruled on, in those words, the day before. The payment out posts, and the catch-up now
**says** that its recovery has no entry yet and where the difference will appear. The real fix is
path 4, which is queued, and which makes the pre-fill 0 again.

## 4. And three it found that were plainly right

- **The hr provider was dropping the port's `start` and `warn`.** It literally could not report
  anything it declined to post — five lines of the same diff from a sibling provider that warns by
  name on the identical shapes. It has them now, and warns on the date straddle too: a cancellation
  after the start whose payment out is before it credits Salary Advances with nothing debited until
  the Opening Balances are confirmed.
- **A second refund debit on one Lease** — possible in data written before the one-refund guard
  landed a day earlier — was silently dropped by the helper that keeps one movement per reference.
  **That is the exact loss the first path's own comment refused to accept**, arriving through the
  other door, and invisible because the row it kept was a DEBIT so the type warning could not fire.
- **Both legs read the business row where the movement was in hand.** Equal in every reachable state
  today, and the movement is the authority on what crossed which account. One fewer place to drift.

## 5. Two plants of mine left the suite green, so two claims were not covered

- **The ordering case was *still* a tautology.** The reviewer showed the first version was; the
  rewrite sorted by `createdAt` instead of `date`, which looked like a real question. Reversing the
  provider's push order **changed nothing** — `findPending` sorts every candidate by date before
  posting, so this provider cannot get the order wrong however it lists them. The case guards the
  **catch-up's** invariant, not the provider's. Planting *that* sort does redden it, so the case is
  worth keeping, renamed for what it actually defends.
- **The orphaned-movement warning had no test at all** — defensive code with no proof, which is a
  comment that costs money to run. It has a case now.

## What the reviewer got wrong, for the record

It reported that the web's catch-up label map lacks both new kinds. It read
`C:\dev\sukaan property\Frontend` — the **live checkout on `main`** — not the worktree on
`spike/b21-ui`, where both labels are present. A branch difference, not a gap.

**But there is a true kernel inside it:** `CATCH_UP_LABELS` in the API is read by nothing in `src`,
because the web keeps its own copy. The label gate closes the drift; serving the labels from the API
would remove the duplicate entirely, and that is its own change.

## And one it attributed instead of re-running away

`npx vitest run` exits **1** with 2,689 passed and 0 failed, from a single unhandled
`[vitest-worker]: Timeout calling "onTaskUpdate"` with no project frame in its stack. It reproduced
3 of 3, only in the whole-suite run, and `--reporter=json` reports `success: true` while the process
still exits 1. That is already known and named in `vitest-verdict.js` as a known-benign unhandled
error, which is why the gate reads the JSON reporter and not the exit code — the owner's rule of 16
November doing its job. **The reviewer chased it to its cause rather than running it again until it
looked fine**, which is the right instinct and the reason that rule exists.
