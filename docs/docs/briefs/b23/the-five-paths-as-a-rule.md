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
| 1 | **A Security Deposit refunded** | `SECURITY_DEPOSIT_REFUND` (leaseId) | **kind — built** | the `AccountTransaction` DEBIT (account, amount, day) and `Lease.refundDate`, the date the user types |
| 2 | **A deposit settlement at move-out** | `DEPOSIT_SETTLEMENT` (leaseId) | **kind** | the `OwnerLedgerTransaction` `DAMAGE_DEDUCTION` (damages, which Owner) and the Lease's own `depositDeduction*` fields; dated by `moveOutDate` |
| 3 | **The kept part of a partial refund** | `PAYMENT_REFUND_KEPT` (paymentId) | **kind** | `payment.amount` less the `PAYMENT_REFUND` `AccountTransaction` — and the blanket "not REFUNDED" filter and its untrue warning both have to change |
| 4 | **An advance recovered from pay** | `ADVANCE_RECOVERY` (payrollLineId) | **refuse** | nothing durable records it — see below |
| 5 | **An advance cancelled** | `SALARY_ADVANCE_CANCEL` (advanceId) | **kind, two legs** | the `AccountTransaction` CREDIT; and the disbursement's `isDeleted: false` filter has to go, or the DEBIT is lost with it |

## Why #4 is the one that refuses

`recoverSalaryAdvances` zeroes the advances (`remainingBalance: 0`, `status: REPAID`) and posts
`ADVANCE_RECOVERY` against the payroll line. Afterwards **nothing says which payroll line recovered
which advances, or how much.** The nearest thing is `PayrollLine.advanceDeduction`, and it is not
that number: it is computed when the line is *drafted* (`getLumpSumAdvanceDeduction`), while the
recovery takes whatever is outstanding when the line is *processed*. An advance raised, or
cancelled, between those two moments makes them disagree.

So a catch-up here would post a figure it inferred. **A refusal is the honest one**, and it is
narrow: it only bites when a staff member has an outstanding lump-sum advance *and* the company has
not set its System Start Date. Under his other ruling of today it must name an action that exists —
and it does: setting the System Start Date, on Accounting → System Start.

*(And it surfaces a second thing, separately: if the draft figure and the recovery disagree, the net
salary already paid was computed from the draft. That is a payroll correctness question, not a books
one, and it goes on the list rather than into this change.)*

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
5. **#4, the refusal** — last, because a refusal is the cheapest to build and the one most likely to
   need its wording changed once the other four are in.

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
