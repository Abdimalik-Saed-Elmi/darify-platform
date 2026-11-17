# To the owner — 17 November 2026, evening

## The 07:13 question, one line

**It did not resume because nothing resumes it.** The queue only moves while I am being spoken to; at
07:13 the gate went green, I recorded and pushed it, and the turn ended — and the next thing said to me
was about running the app, which I did, and then stopping it.

**What the mechanism needs from you**, since you asked: something that fires and is not a person.
"Five hours, no stopping" is real *inside* a turn — I do not stop at a pause, or because a note ran out
— but between turns I am not running at all, so there is nothing to resume from. Two shapes exist and
both need your word, because a thing that wakes up and changes the repository on its own is a standing
authority, not a convenience: **a repeating prompt** (re-enter *"read FROM-OWNER, take the first
unblocked item, carry on"* every N minutes), or **a scheduled run** on a clock, which survives a turn
ending for any reason, including the context running out. Say which and I will wire it tonight.

Two cautions so it is not another decoration: **the money lane must stay single-file across wake-ups**
— a timer firing mid-review would start a second change, so the prompt has to read `QUEUE.md` and
refuse, the way the landing script refuses a dirty tree — and **a wake-up with nothing to do must say
so and stop**, not invent work.

The rest is in `docs/briefs/b23/why-the-resume-did-not-happen.md`. The part that already works is
`QUEUE.md` being true when a turn ends: nothing was lost across eight hours and a different task.

---

## The `postJournalEntry` audit — it is not one site, it is a class

**31 call sites. 6 pass `strict`. 25 discard the result and skip in silence.** The writing-up is
`docs/briefs/b23/postjournalentry-audit.md`; three readers, one per area, and every load-bearing claim
verified by me afterwards. **Two of them corrected me**, which is the part worth your time:

- **My "7 sites are protected" was wrong.** `assertBooksOpenFor` is a **no-op until a Books Start Date
  exists** — its own comment says so. An assertion only closes *back-dating*. All 25 are still exposed
  to a company that has never started its books.
- **One of my 32 sites was a line inside a comment.** It is 31.

A skip is harmless where something posts the record later — catch-up, or the Opening Balances. So the
question per site is **"when it skips, does anything ever post it?"**, and `CATCH_UP_KINDS` has 17
entries. **What is missing from that list is the finding.**

**The seven, worst first:**

1. **A refund moves cash with no entry** — and its sibling `cancelPaymentInBooks`, forty lines above,
   has always refused the same case. *Fixed tonight; below.*
2. **A security deposit refund** — cash leaves, **no catch-up kind**. Permanent if the start is later
   set on or before the refund date, and which side it falls on is decided by a date the user types.
3. **A deposit settlement** — an owner ledger deduction, no kind. Security Deposits Held stays
   overstated by it.
4. **Salary advance recovery, and cancellation** — no kind for either.
5. **A back-dated owner invoice** — `invoiceDate` is user-supplied, with no assertion on the create.
6. **The bulk utility bill I reported** — narrower than I said: the no-books case is covered by
   catch-up; the real hole is a user-chosen `billDate` after Opening Balances are confirmed.

**My worry about payroll was refuted** — a PAID line is recoverable, because `PAYROLL_LINE` is a
catch-up kind. Good: it was the thing I was most concerned about, and it was wrong.

**And the root, which is one change rather than twenty:** every one of the 25 **discards the result**.
`postJournalEntry` returns `{ status: "SKIPPED", reason }` and, apart from `runCatchUp`, nothing checks
it. The user is told *"Payment recorded"*, *"Salary marked as paid"*, *"Advance cancelled"* — and the
entry behind it may not exist. **A skip that is returned and ignored is a refusal nobody hears: a
wrapper that cannot fail, written as a return value.**

## Tonight's money change — the refund assertion

One, as the lane requires, and the smallest and sharpest of the seven because it has a sibling to copy.
`refundPaymentInBooks` now asserts the books are open before it writes anything, on the **payment's**
date, exactly as `cancelPaymentInBooks` does. Two cases, proved both ways. **Reviewed by someone who
did not write it**, running as I write.

What it does **not** close, said plainly: the no-start-date case (the assertion is a no-op there), and
the kept part of a partial refund, which posts only when there was something to reverse — and catch-up
excludes refunded payments on the stated grounds that they *"moved money in and back out"*, **which is
untrue for a partial refund.**

## Un-record: the policy applied to all 119

**61 fit. 58 break at least one rule. None undecided.** Full result in
`docs/briefs/b23/un-record-policy-applied.md`; three readers, one per area, every load-bearing claim
verified by me after.

**The association is the model** — 12 of its 14 fit, and its levy payment is rule 3 done exactly: typed
reason, stays listed as cancelled, allocations kept, counter cash entry, reversed journal entry, and a
re-opening record beside it. Where the rest needs work, that is what it should look like.

**And your build order sharpens on one point: item 2 is one writer.** Owner statement lines are hidden
and the running balances recomputed in a single place, and a rent payment cancelled, a payment split
corrected, an expense edited and an owner invoice payment cancelled all pass through it. **Fix that one
writer and four of the five rule-4 rows fix themselves.** I would do it first for that reason.

The counts by rule: hiding 30, a typed reason 55, a computed-from figure 10, deletion 14, statements 5,
money reversed 2.

**Seven questions the policy does not decide** are at the foot of the brief. The one that moves the most
rows: **is a guarded soft delete "hiding" or "deletion"?** Almost every surviving "delete" is
`isDeleted: true`.

**Two defects found in passing, outside the 119:** a subscription payment can be marked paid twice (no
status guard, and the company in the URL is ignored), and the platform company edit computes `isActive`
as false whenever the body omits it — so an edit that does not send it appears to deactivate the
company.

## The review of tonight's money change found a regression I introduced

It did what the rule is for. `refundWaafiPayPayment` calls the WaafiPay rail **eighty lines before** the
transaction my assertion lives in — so for a pre-start payment the provider really refunded, everything
rolled back, and the Payment stayed PAID with no cash row, no entry and **no alarm**. Before my change
the refund was recorded wrongly; after it, not at all.

The refusal was right and stays; it now also happens **before** the irreversible call. Two more of mine
corrected: a seed using a status the schema cannot hold, and a comment giving the wrong reason for the
right check.

**And the test I did not have.** The reviewer measured that my cases do not pin the ordering — moving
the assertion after the cash write leaves all 21 green, because the fake's transaction rolls back
either way. The new case lives in the waafi service and asserts the rail was never called. **It took
three attempts to make it real**: the mock pointed at the wrong module, so "the rail was not called"
was true by construction.

Still open and named: the webhook refund branch has no recordable path and 500-loops on redelivery, and
the refund has no guard of its own against a second refund.

## Beside it

**ESLint runs again.** It could not run at all — it threw before reading a single file, because the
config passed `eslint-config-next` 16 through `FlatCompat`, the shim for converting *old* configs,
while that package already exports flat ones. Now: **1161 files, 338 errors, 292 warnings**
(unused-vars 259, set-state-in-effect 161, explicit-any 117). Wiring it into the gate is a guard change
that would fail on all 630, so it is a separate question **with a number attached**, not something
slipped in.

**Its first finding was mine.** My Record payment dialog reset its fields in a `useEffect`, which
renders once with the previous bill's amount and again with the new one — **the wrong number in front
of somebody about to record a payment, for a frame.** The form derives now.

## Still open

The prices — the one thing left waiting on you, as you said. And from last night: the recorder on
Record payment, the 269, the eleven captures. **Usage & collections and un-record are ruled and in
hand**, not waiting on anything.
