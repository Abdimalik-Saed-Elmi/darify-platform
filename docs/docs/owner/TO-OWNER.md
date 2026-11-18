# To the owner — 18 November 2026, morning

## One question for you, and it is the only one

**On an owner's unit, the kept part of a partly refunded payment becomes the *company's* income.**

A tenant pays 1,000 against an owner's unit; 300 is refunded; 700 stays. Today the refund
soft-deletes the owner's rent **and** the service fee in full, and the 700 is credited to Other
Income with **no liability to the owner and no fee split**.

**That is the existing live behaviour, not something the five-paths work invented** — the same plan
function, and the golden master's own intent line says *"the 140 kept is Other Income"*. I have
reproduced it rather than changed it, because the alternative was leaving cash with no entry at all,
which is worse.

But it sits against your rule that **owner rent is a liability and only the fee is income**, and the
third path means it will now be replayed over **every historical partial refund** the moment a
company sets its System Start Date. So the question is yours and not mine:

> When a tenant's payment on an owner's unit is partly refunded, is what the company keeps its own
> income, or is it still the owner's money less the fee?

Nothing waits on the answer — the path is built either way, and changing it later is one plan
function.

---

## The five paths: three built, three reviewed, three landed

> "Five paths declare a catch-up kind or refuse. Two of the five are cash leaving a bank account,
> which is the whole argument."

| | path | landed |
|---|---|---|
| 1 | **A Security Deposit refunded** | `ca6482c` |
| 2 | **A cancelled salary advance** (and the payment out it took with it) | `52f787f` |
| 3 | **The kept part of a partly refunded Payment** | in the gate |
| 4 | **The move-out settlement** | next |
| 5 | **An advance recovered through payroll** | records the recovery first |

Every gate green on each: the full suite, 215 mongo tests, the golden master, and both proof scripts.

**Path 1 had three faults, not one.** The refund date you type was stored and **ignored** by the
books; nothing asserted the books were open, so a refund dated before the start took cash out with no
entry; and there was no kind. Your ruling — *"which side of the line it falls on is decided by a date
the user types"* — is now true of it.

**Path 2 lost two entries.** Cancelling an advance soft-deletes it, and the catch-up listed advances
`where isDeleted: false` — so the **payment out**, cash that left the bank weeks earlier, dropped out
with the cancelled row. Deleting the record does not put the cash back.

**Path 3 also corrected a warning that was untrue.** The catch-up told everyone that a refunded
payment *"moved money in and back out"* — true of a full refund, **false of a partial one**, on every
run.

**Path 4 changed its answer when I re-measured it.** I had written that it must refuse. Only one
function writes `remainingBalance`, and only ever to zero — so **the amount survives**; it is the
date and the attribution that do not. So it records the recovery instead, and your own caution is
why: a company with no System Start Date is every company in its first week, and refusing to process
payroll because a staff member has an advance would meet a real person on day three.

---

## What the three reviews found, and what I would want you to know about it

**Twenty-one findings across three reviews. Five were claims of mine that were bigger than the
facts, and two were faults in the work done to uphold your new rule.**

The ones worth your time:

**A refusal that came back as a 500.** Path 1's refusal — the whole subject of your rule — matched
nothing in the route's catch and returned `500 "Failed to update lease"`. **The hint was written,
logged and thrown away.** And the reviewer's line on why nothing caught it: *"the new test never goes
through a route."* There is a second test file that does now.

**My own proof of your rule pointed at the wrong route.** The test imported the handler that *sets* a
System Start Date for the first time — which **refuses once journal entries exist**, the exact
situation the hint addresses. The hint was honest; my evidence for it was not.

**I reintroduced path 1's fault in path 3, in path 1's file, forty lines above the comment that
forbids it.** Two refunds of 100 and 600 on a payment of 1,000 posted 900 of income for 300 of cash,
silently. Writing the rule down in the file was not enough; a second pair of eyes with a probe
harness was.

**A guard of mine that could never fire.** It tested a field that is in the global omit config, so it
is `undefined` on every whole-row read — and the helper that exists to prevent exactly that has a
comment saying so twelve lines above.

**And two claims I withdrew.** Path 1 does not fix an ordering fault (the transaction rolls the cash
back either way — I planted the old order and every case stayed green). Path 2 corrects the **audit
trail, not a balance**: the Opening Balances formula absorbed both legs into equity, measured in
three scenarios, identical trial balance.

Full accounts: `docs/briefs/b23/the-review-of-the-deposit-refund.md`,
`the-review-of-the-cancelled-advance.md`, `the-review-of-the-kept-part.md`.

---

## Three faults in the gates themselves, and one that was not

- **The mongo gate had never released its slot** — its trap `rmdir`s a directory holding the pid file
  the script itself wrote, so it failed every run and printed *"slot released"* on the next line. I
  watched a gate that had already finished for half an hour.
- **The judge proof cried wolf**: `THE JUDGE HAS STOPPED JUDGING`, about a judge that had just done
  its job. Its control case tested *"exit 0 and the PASS sentence"*, which is not "it judged" but
  "it judged and today is clean".
- **A bug I put in the new label step**: `$API_WT` does not exist. It would have failed closed and
  for the wrong reason. *I had proved that check three ways and never once run it the way the gate
  runs it.*
- **And one that was not a fault:** two of 215 mongo tests timed out while the machine was critically
  short of memory. The gate said FAIL, which was right. I re-ran it on the same commit — 215 passed —
  and only then called it environmental.

**A new gate, and it has earned its place three times in one night.** The two catch-up label maps
must agree, or a customer reads `SECURITY_DEPOSIT_REFUND` where every other chip reads words. It
caught all three new kinds before I thought to look. Its sharpest proof drops one label and adds one
orphan: the counts stay equal and it still fails, because it compares membership and not a total.

---

## The prices: in, and one thing to see before that build comes up

The versioning machinery is ready and your numbers drop into it — `SubscriptionPlanVersion` with a
**required reason**, a membership pinned to a version, exactly as you described.

**But your prices are per product, and nothing records which products a company has.** No enum, no
flag, no join table. And the three seeded plans contradict **all five** of your numbers: tiers by
size, with unit caps, staff caps and setup fees of $650 to $1,500. Nothing is mis-sold, because that
seed is the demo's — but it is what a new environment is born with.

**The recommendation I am taking rather than leaving as a question:** the plan row becomes the *rate
card* — a price per product — and a company's charge is *(the products it has) + ($5 × buildings over
5)*. One membership, one version pin, one audit trail, and your $200-not-$300 arithmetic becomes a
property of the products instead of seven rows for seven combinations.
`docs/briefs/b23/the-prices-and-what-they-land-on.md`.

---

## And the queue says what an hourly tick cannot do

At the top, where it will be read: a cloud wake-up has no worktrees, no mongod and no `land.sh`, so
**it cannot land code** — and nobody, you included, should read a tick as the work continuing. Your
words, in your file.

---

## Next

Path 4 of the five: the move-out settlement. It needs the same correction path 1 needed — the live
path dates the settlement entry *today*, while the Opening Balances decide whether those deductions
are pre-start by reading `terminatedAt ?? moveOutDate`, **the date the user types**. One caller, one
route, one plan function.

Then the default flip, un-record item 2, and the money items in your order.
