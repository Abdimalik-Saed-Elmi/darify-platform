# The review of the kept part — and the fault I had closed an hour earlier

The third of the five paths went to a reviewer that had not seen it built. It ran the suite, the
type-check and **eleven probes of its own**, and the first thing it found is the worst finding of the
night.

## 1. I reintroduced path 1's fault, in path 1's file, forty lines above the comment forbidding it

The refund scan used `cashTransactionsByReference`, which keeps **one movement per reference**. Two
refunds of 100 and 600 on a payment of 1000 leave 300 in the bank; the catch-up posted **Dr Cash 900
/ Cr Other Income 900** and printed no warning. **600 of income and 600 of cash, invented, silently.**

The comment that forbids it is in the same function, written by me an hour earlier:

> *a helper that keeps one of them would post the first refund's amount and date and never mention
> the second … invisible because the row it kept is a DEBIT so the type warning cannot fire*

Reachability is the same as path 1's: both refund entry points return early on `status === "REFUNDED"`,
so a second movement needs legacy data — the same standing as path 1's legacy two-refund lease, which
was judged worth naming. Every movement is read now, the refunds are summed, and more than one is
**named**, because the live path could only ever have posted the first (one source, one entry) and the
two then disagree.

**What it says about method.** Writing the rule down, in the file, forty lines away, was not enough.
The thing that caught it was a second pair of eyes with a probe harness. That is the argument for the
review, made by the review.

## 2. A vacuous guard, caught by reading and not by any test

Both guards I wrote tested `payment.fromHoldingDeposit` — and that field is in the **global omit
config** (`prisma-client-options.ts`), so it is `undefined` on every whole-row read. **The
holding-deposit half of each guard could never have fired.**

`holdingDepositPaymentIds` exists precisely to prevent this, and its own comment sits twelve lines
above one of the guards:

> *every reader that re-posts or reverses Payments asks for it here, by a filter, rather than
> trusting a row*

I trusted the row. Both now ask by filter.

## 3. The warning I replaced was a regression in its own right

The old warning was untrue of a partial refund. My replacement was true — and **counted every full
refund in the company's history**, including ones correctly inside the Opening Balances. Worse: that
preview runs on **every System Start page load, polling every four seconds**, so it would have told
the reader, continuously, to go and check records that were never their problem. And it was
inconsistent with the branch beside it, which kept the date filter I had dropped.

It is now filtered on the refund's own day — the same basis the candidate is filtered by — and the
brief says which, because "pick one and say which" was the right instruction.

## 4. Five more, each with a plant behind it

- **A refund dated before the start was dropped in silence**, where path 1 warns on the mirror image.
  The cash is not lost — the Opening Balances carry it as equity — but the **period** is, and nobody
  would have been told.
- **Refunded-then-cancelled lost the kept part.** `cancelPaymentInBooks` cancels an already-refunded
  payment by setting `isDeleted: true`, posts no cash movement and reverses only the payment's own
  entry — so the kept money stays in the bank. My scan filtered `isDeleted`. **Deleting the record
  does not put the cash back**, which is the same sentence as the cancelled advance, two paths
  running.
- **A refund larger than the payment** was unguarded at the root, and the warning would then say
  *"all of it back out"* over a payment that went negative.
- **A payment whose money came from a deposit** was unguarded too: the reversal debits a Cash & Bank
  account for money it never received, taking the bank to −300, and the catch-up would then post a
  kept part on top — a 1,000 drift. The sibling cancel path has had that guard all along.
- **The kept figure was computed twice**, in the listing and in the plan. One arbiter now.

## 5. And the test did not prove the thing the change is named after

- The claim — *the old warning was false of a partial refund, on every run, to everybody* — **was
  asserted nowhere.** The reviewer checked by hand that it is true; my suite did not know.
- **The date was load-bearing and untested**: a plant of `date: payment.paidAt` passed all five
  cases.
- The seeded cash reference type was `"FINANCIAL_PAYMENT"` with a comment saying *"as the Payment
  route brings it in"*. The route writes `"PAYMENT"`; `"FINANCIAL_PAYMENT"` is the **Owner Ledger's**
  reference type, used by no cash writer. A string no route produces, described as the one they all
  use.
- **No invoice-linked refund** — the case a reader actually cares about.

Thirteen cases now, ten plants, each reddening exactly one. The tenth needed a case of its own: once
the root refuses a deposit-sourced refund, the catch-up's skip can only ever see legacy rows, so the
case seeds one directly.

## 6. The one finding I did not fix, because it is the owner's

**On an owner's unit the kept part becomes the company's income.** `reverseOwnerRentCollection`
soft-deletes the owner's rent and fee rows in full, and `planRefundKeptJournal` credits
`OTHER_INCOME` with no `ownerId`. So the tenant's retained rent on an owner's unit is booked as
company income, with no liability to the owner and no fee split.

**That is the live path's judgement, not this change's** — the same plan function, called from
`rent-postings.service.ts`, and the golden master's own intent line says *"the 140 kept is Other
Income"*. The reviewer did not refuse the change for it, and nor would I: the alternative is cash
with no entry at all.

But it sits against the rule that **owner rent is a liability and only the fee is income**, and this
change will replay that judgement over every historical partial refund the moment a company sets its
System Start Date. **So it is a money decision, and it is in TO-OWNER as a question.**

## And one thing the reviewer did that is worth copying

`npx vitest run` exits 1 with every test passing, from a worker RPC timeout with no project frame in
its stack. It reproduced it three times, confirmed `--reporter=json` says `success: true`, narrowed
it to the whole-suite run only — **and reported the cause rather than running it again until it looked
fine.** That is why the gate reads the JSON reporter and not the exit code, and it is the owner's
rule of 16 November doing its work.
