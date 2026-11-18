# The five paths, as a rule — the build

> "**Five paths declare a catch-up kind or refuse.** A day, not a project, and then the default flip
> has nothing left to catch. Two of the five are cash leaving a bank account, which is the whole
> argument."
>
> — the owner, 18 November 2026, 03:10

The number was five and he made it a rule. This is the build: **which of the five gets a kind, which
gets a refusal, and what each one reads to rebuild its entry.** The test for a kind is simple and it
is not a preference — *does the record left behind contain enough to post the true entry later?* If
it does, a kind; if it does not, a refusal, because a kind that guesses is worse than a refusal that
says no.

| # | path | journal source | verdict | what it reads |
|---|---|---|---|---|
| 1 | **A Security Deposit refunded** | `SECURITY_DEPOSIT_REFUND` (leaseId) | **kind — built, reviewed, landed** | the `AccountTransaction` DEBIT (account, amount, day) and `Lease.refundDate`, the date the user types |
| 2 | **A deposit settlement at move-out** | `DEPOSIT_SETTLEMENT` (leaseId) | **kind — LANDED `36b1ed6`** | the `OwnerLedgerTransaction` `DAMAGE_DEDUCTION` (damages, which Owner) and the Lease's own `depositDeduction*` fields; dated by `moveOutDate` |
| 3 | **The kept part of a partial refund** | `PAYMENT_REFUND_KEPT` (paymentId) | **kind — LANDED `80316cd`** | `payment.amount` less the `PAYMENT_REFUND` `AccountTransaction` — and the blanket "not REFUNDED" filter and its untrue warning both have to change |
| 4 | **An advance recovered from pay** | `ADVANCE_RECOVERY` (payrollLineId) | **recorded, then a kind — built, in review** | the amount survives; the date and the attribution do not — see below |
| 5 | **An advance cancelled** | `SALARY_ADVANCE_CANCEL` (advanceId) | **kind, two legs — built, reviewed, LANDED `52f787f`** | the `AccountTransaction` CREDIT; and the disbursement's `isDeleted: false` filter has to go, or the DEBIT is lost with it |

## Why #4 is the odd one: record the recovery, then a kind — and a correction of my own

**I first wrote that this one had to refuse, because nothing durable records the recovery. Half of
that was wrong, and I found it by checking the one fact the claim rested on: who writes
`remainingBalance`.**

Only `recoverSalaryAdvances` writes it, and only ever to `0`. So a LUMP_SUM advance's remaining
balance *is* its own `amount` until the recovery zeroes it — **the amount survives.** Two things do
not:

- **The date.** A payroll line going `PROCESSED` stores no date at all; `paidAt` belongs to the later
  `PAID` step, and the `ADVANCE_RECOVERY` entry is dated the processing moment, which is kept
  nowhere.
- **The attribution.** Every outstanding advance for that employee is recovered at once, so an
  employee with advances recovered across two months cannot be told apart afterwards.

And `PayrollLine.advanceDeduction` is not the recovered figure either: it is computed when the line
is **drafted** (`getLumpSumAdvanceDeduction`), while the recovery takes whatever is outstanding when
the line is **processed**.

**So the answer is not a refusal: it is to record the recovery.** Two fields — when it happened and
which line did it — and this path has a kind like the rest. That is better than refusing, because his
own caution applies hardest here: *a company with no Books Start Date is every company in its first
week*, and refusing to process payroll because a staff member has an advance would meet a real
person on day three.

**Rows that already exist keep the gap**, because nothing can invent their date. Those are warned
about in the catch-up, not refused and not guessed — the same answer as the deposit refund whose
typed date and cash date disagree.

*(A separate thing this turned up, which is payroll correctness and not books: when the draft figure
and the actual recovery disagree, the net salary that was already paid was computed from the draft.
It goes on the list, not into this change.)*

## The order, and why

One money change at a time, each reviewed by someone who did not write it:

1. **#1, the Security Deposit refund** — cash leaving, and his "next of the seven". *Built.*
2. **#5, the advance cancellation** — the other cash leaving, and the only one that loses *two*
   entries, because cancelling sets `isDeleted` and the disbursement drops out of the catch-up with
   it. The worst of the five on the measurement.
3. **#2, the deposit settlement** — an owner's money, and it travels with #1 through the same Lease
   route.
4. **#3, the kept part** — income, and it carries a correction with it: the catch-up today warns
   that refunded payments *"moved money in and back out"*, which is simply untrue of a partial
   refund and has been telling people so.
5. **#4, the recovery** — last, because it is the only one that needs a schema change, and because
   what it records is easier to get right once the other four have shown what a kind needs.

Then the default flip of `postJournalEntry` (his item 2) has nothing left to catch.

## The two mechanisms that already enforce the rule, so it cannot rot

- **`assertCatchUpKindsCovered`** refuses to run the catch-up when a kind has no provider. Adding a
  name to `CATCH_UP_KINDS` without listing it somewhere fails loudly, and `ports.test.ts` checks the
  app's own registration covers every module kind exactly once.
- **`prove-static-decision.sh`** generates a case per step, so a new step is proved by the gate's own
  proof without anyone remembering to add one. That is how the lint ratchet went from 16 cases to 17
  on its own last night.

What neither of them enforces is the rule itself — *that every money-writing path has a kind or
refuses*. That wants a gate of its own, and it is the last item of this build: a check that walks the
`postJournalEntry` call sites and fails on one that neither declares a kind nor refuses.
