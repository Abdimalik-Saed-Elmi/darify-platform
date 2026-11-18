# The review of the deposit refund — eight fixes, two of them in my own work

> "One money change at a time, reviewed by someone who did not write it."

The first of the five paths went to a reviewer that had not seen it being built. It ran the suite,
the type-check and **seven probes of its own**, and it was worth every minute: **the change as I
first wrote it would have shipped a refusal that came back as a 500, a second refund that walked
out of the bank with nothing behind it, a Journal Entry dated 2099, and a test of mine that proved
the wrong route.**

I verified every load-bearing claim myself before changing anything — the 500 in the route's catch,
the Opening Balances' own read of `refundDate`, the golden master's P23 date against the frozen
clock, and the zod field with no upper bound. Two of its findings I did not take; they are at the
bottom with the reason.

## What it found, worst first

**1. The refusal came back as `500 "Failed to update lease"`.** `updateLease`'s catch is a substring
allow-list — `terminationReason`, `active lease`, `Unit already`… — and a `JournalRuleError` matched
none of it. The pre-transaction wrapper that *does* map rule errors to a 400 only covers *planning*
the entries; the new assertion throws inside the transaction, past it. So the hint, which is the
whole subject of the day's rule, was written, logged and discarded. `terminateLease` beside it
already answered 400 with the message.

**And the reviewer's own line on why nothing caught it:** *"The new test never goes through a
route."* That is the lesson, and it is now a second test file that does.

**2. A second refund on the same Lease left the bank with no entry.** The journal source is
`(SECURITY_DEPOSIT_REFUND, leaseId)` and posting is idempotent on it, so **one Lease can hold
exactly one refund entry — a second refund can never be posted, in any state of the books.** The
reviewer paid out 500 and then 300 on one Lease and watched the 300 go, with `failed: []`. The route
guards `refundStatus !== "REFUNDED"`, but `refundStatus` is a free string with no enum, so
`REFUNDED → PENDING → REFUNDED` re-arms it. It is now refused on the evidence that cannot be talked
round: the cash movement. **This closes a hole that was there before this change too.**

**3. A `refundDate` in the future posted an entry dated 2099.** `z.coerce.date()` with no upper
bound, and nothing downstream checks. It never mattered before, because the entry was always dated
`new Date()` — **so this exposure is mine, created by making the typed date the entry's date.**
`planBooksStartDate` already refuses a future start date for the same reason. Refused now.

**4. Moving `refundDate` after the refund is paid takes the same money off twice.** The entry keeps
the day it posted on, while `opening-balances.service.ts` nets a refund off Security Deposits Held
whenever `refundDate` is before the start. Move the date back across the start and the liability
comes down twice — **one `PUT`**. The date is settled once the money has gone; sending the same date
again is not a change, so an ordinary edit still works.

**5. My own proof of the new rule proved the wrong route.** The test imported `putBooksSettings` to
show that "move the System Start Date" is a real action. That route *sets* a start date for the first
time and **refuses once Journal Entries exist** — exactly the situation the hint addresses. The route
that moves a started date earlier is the system-start **change** route, with a direction and a
reason. The hint was honest; my evidence for it was not, and the comment claiming two routes were
proved was false. **This is the rule of the day failing on its first outing, in the test written to
uphold it.**

**6. The golden master will differ, and the compare refuses an undeclared difference.** Scenario step
P23 terminates a lease with `refundDate: "2025-03-17"` against a clock frozen at 2025-03-18. The
entry's date moves back a day, and `04-trial-balance/journal-lines.json` is **sorted by that date**,
so the file both changes and re-orders. `expected-differences.json` must gain an entry with the
candidate's own sha256 — the mechanism that was added on 16 November precisely so that a declared
difference cannot quietly become a different difference.

**7. The catch-up block warned about nothing** while every block beside it warns. It now says so
when the typed date is before the start and the money left after it — the one case the system cannot
decide for itself.

**8. The web would have shown the customer a constant.** The web keeps its own copy of the label map
with a `?? kind` fallback, so the new kind read `SECURITY_DEPOSIT_REFUND` on the System Start screen.
Found before the review, fixed, **and now gated**: `harness/catch-up-labels.mjs` compares the two
maps' membership across the two repositories. Its sharpest proof is the plant where one kind loses
its label *and* one orphan is added: the counts stay 18 and 18 and it still fails, because it
compares membership and not a total — the same judgement as the lint ratchet's per file per rule.

## Two findings I did not take

**The catch-up filters on the typed date, and the reviewer called that wrong** — the day the cash
moved being the only date that cannot lie. I disagree, and the reason is in the code:
`opening-balances.service.ts` reads **the same typed field the mirror way**, netting a refund dated
before the start off the deposit held *at* the start. The two agree as they stand. Switching the
filter to the cash day would make them disagree, and then a refund would be in both or in neither.

**What it does point at is real, narrower, and not mine:** a refund with **no** typed date whose cash
left before the start is counted by neither — the candidate is dropped on the cash day, and the
Opening Balances compute nothing because `refundDate` is null. **Security Deposits Held is
overstated.** That is an Opening Balances change, it is money, and it takes its own turn in the lane.

**A soft-deleted Lease is still listed as a candidate.** Every block beside it filters `isDeleted`.
I am leaving it listed deliberately: the cash really left the bank, and deleting the Lease does not
put it back — an entry is still owed. The inconsistency is now a comment rather than an accident.

## What this says about the method

The reviewer was given the diff, the claims and an explicit list of what I had already proved — and
told that saying a claim of mine was wrong mattered more than agreement. It then found two faults
**inside the work I had done to uphold the owner's new rule**: a refusal that never reached the user,
and a test that proved a route the hint does not mean. Neither would have been caught by the suite,
the type-check, or me reading my own diff again.
