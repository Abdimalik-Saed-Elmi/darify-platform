# To the owner — 18 November 2026, early morning

## 1. The first of the five paths is landed

**The Security Deposit refund.** `LANDED ca6482c on phase-0/boundaries, every gate green (05:16)` -
2,685 tests, 215 mongo, the golden master passing with its one new difference declared by name and
content, and both proof scripts green. Three things were wrong on it, not one:

- **The date you type decided nothing.** `Lease.refundDate` was stored and the books dated the entry
  `new Date()`. Your ruling was that this path's side of the line is *"decided by a date the user
  types"* — now it is.
- **Nothing asserted the books were open.** A refund dated before the start date took cash out of a
  Cash & Bank Account with no Journal Entry behind it and nothing refusing.
- **There was no catch-up kind**, so for a company that has not set its System Start Date nothing
  would ever post it.

One function owns the whole path now, so the two Lease routes cannot write the sequence differently.

**A claim I withdrew.** I first wrote that the cash moving *before* the assertion was a fault of its
own, like the WaafiPay refund. I planted the old order and **every case stayed green** —
`withCashAndBankTransaction` is a real `$transaction`, so a throw after the cash write rolls it back.
What made WaafiPay different is that the rail call had already left the building. The comments say
that now instead of claiming a fix I did not make.

## 2. The review found eight things. Two were inside the work done to uphold your new rule

**The refusal came back as `500 "Failed to update lease"`.** The route's catch is a substring
allow-list, so a books rule error matched nothing and fell through to the generic 500. **The hint —
the whole subject of your rule — was written, logged and thrown away.** It is 400 with the message
now, and there is a second test file that goes through the *route*, because the reviewer's own line
on why nothing caught it was that my first test never did.

**And my proof that "move the System Start Date" is a real action proved the wrong route.** I
imported the handler that *sets* a start date for the first time — which **refuses once journal
entries exist**, the exact situation the hint addresses. The route that moves a started date is the
change route. The hint was honest; my evidence for it was not. **That is your rule failing on its
first outing, in the test written to uphold it.**

Three more were real money:

- **A second refund on one Lease walked out of the bank with nothing behind it**, and the run
  reported no failure. The journal source is `(SECURITY_DEPOSIT_REFUND, leaseId)` and posting is
  idempotent on it, so **one Lease can only ever hold one refund entry.** Refused now — on the cash
  movement, because `refundStatus` is a free string and REFUNDED → PENDING → REFUNDED re-arms the
  route. **This closes a hole that was there before this change.**
- **A `refundDate` of 2099 posted an entry in 2099.** New, and mine, created by making the typed date
  the entry's date. Refused, as a future System Start Date already is.
- **Moving `refundDate` after the refund is paid takes the same money off twice** — the entry keeps
  its day while the Opening Balances net the refund off Security Deposits Held. One `PUT`.

One finding I did not take, with the reason written down: it called the catch-up's use of the typed
date wrong, but Opening Balances reads the same field the mirror way, so the two agree. What it does
point at is real, narrower and **not mine** — a refund with no typed date, paid before the start, is
counted by neither — and that is now row 10 of the money lane.

Full account: `docs/briefs/b23/the-review-of-the-deposit-refund.md`.

## 3. Three faults in the gates themselves. Two are mine, from the last thirty hours

An intended difference in the golden master put the gates through something they had not met before.

- **The mongo gate has never released its slot.** Its trap calls `rmdir` on a directory holding the
  pid file the script itself wrote, so it fails every run — and prints **"slot released" on the next
  line**. The takeover logic hid it. **I watched a gate that had already finished for half an hour.**
- **The judge proof cried wolf**: `THE JUDGE HAS STOPPED JUDGING`, about a judge that had just done
  its job. I wrote that case yesterday testing `exit 0` **and** the PASS sentence — which is not "it
  judged", it is "it judged and today happens to be clean". It now wants the verdict line either way,
  and loosening it was itself proved with a planted crash.
- **A bug I put in the new label step**: it read `$API_WT`, which does not exist. Under `set -u` that
  aborts the subshell, so it would have failed **closed and for the wrong reason**. *I had proved that
  check three ways and never once run it the way the gate runs it.*

And a fourth that was **not** a fault: two of 215 mongo tests timed out while the machine was
critically short of memory. The gate said FAIL, which was right. I re-ran it on the same commit —
**215 passed, 0 failed** — and only then called it environmental. `docs/briefs/b23/three-faults-in-the-gates-themselves.md`.

## 4. Path 4 of the five, re-measured — and the answer changed

I had written that an advance recovered through payroll must **refuse**, because nothing records the
recovery. **Half of that was wrong.** Only `recoverSalaryAdvances` writes `remainingBalance`, and only
ever to zero — so **the amount survives**. What does not survive is the **date** (a payroll line going
PROCESSED stores no date at all) and the **attribution** (every outstanding advance is recovered at
once).

**So that path records the recovery instead of refusing, and your own caution is why:** a company with
no System Start Date is every company in its first week, and refusing to process payroll because a
staff member has an advance would meet a real person on day three.

## 5. The prices: in, and one thing to see before that build comes up

The versioning machinery is ready and your numbers drop straight into it — `SubscriptionPlanVersion`
with a **required reason**, and a membership pinned to a version, exactly as you described.

**But your prices are per product, and nothing in the system records which products a company has.**
No enum, no flag, no join table — I looked. And the three seeded plans contradict **all five** of your
numbers: tiers by size, with unit caps, staff caps and setup fees of $650 to $1,500. Nothing is
mis-sold today, because that seed is the demo's, but it is what a new environment is born with.

**The recommendation I am taking rather than leaving as a question:** the plan row becomes the *rate
card* — a price per product, not a tier — and a company's monthly charge is *(the products it has) +
($5 × buildings over 5)*. That keeps one membership, one version pin, one audit trail, and makes your
$200-not-$300 arithmetic a property of the products instead of seven plan rows for seven
combinations. It needs one new thing: a record of a company's products.
`docs/briefs/b23/the-prices-and-what-they-land-on.md`.

## 6. And the queue says what an hourly tick cannot do

At the top, where it will be read: a cloud wake-up has no worktrees, no mongod and no `land.sh`, so
**it cannot land code**, and nobody — you included — should read a tick as the work continuing. Your
words, in your file.

---

## Still yours

**Nothing.** The commercial build needs a record of a company's products, and that is a
recommendation I have taken, not a question for you.

**Next, in your order:** the second of the five paths — the cancelled salary advance, the other cash
leaving a bank account, and the only one that loses *two* entries, because cancelling soft-deletes
the advance and the disbursement drops out of the catch-up with it. Patch and test are written and
waiting on the lane.
