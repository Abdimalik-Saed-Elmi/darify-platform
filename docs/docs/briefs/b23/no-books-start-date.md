# What a company with no Books Start Date can post today

> "**And the bigger thing underneath it:** `assertBooksOpenFor` is a no-op until a Books Start Date
> exists, so every one of the 25 is exposed for a company that has never started its books. **Measure
> what a company with no Books Start Date can post today.** My instinct is that the answer should be
> *nothing except a declared catch-up kind* — but that is a rule about money, so bring me the number
> before I make it one."
>
> — the owner, 17 November 2026, 20:40

**The number is five.**

A company with no Books Start Date can post **everything**. Nothing refuses it: `booksGate` returns
`BOOKS_NOT_STARTED`, `postJournalEntry` returns `{ status: "SKIPPED" }`, and 25 of the 31 call sites
discard that result. `assertBooksOpenFor` does not help — `if (start && date < start)`, and its own
comment says *"No-op until the date is set"*.

**So the question that matters is not what can be posted. It is what can never be recovered**, and that
is decided by one list: `CATCH_UP_KINDS`, which has 17 entries.

## The five with no catch-up kind

Every one of these writes money today, with no journal entry, and **nothing will ever post it**:

| what moves | the record left behind |
|---|---|
| **A security deposit refunded to a tenant** | an `AccountTransaction` DEBIT, reference `SECURITY_DEPOSIT_REFUND`, and the lease's refund fields |
| **A deposit settlement at move-out** | an `OwnerLedgerTransaction` `DAMAGE_DEDUCTION`, and the lease's deduction fields |
| **The kept part of a partial refund** | nothing posts it, and catch-up excludes refunded payments on the stated grounds that they *"moved money in and back out"* — **untrue for a partial refund** |
| **A salary advance recovered from pay** | advances zeroed and `REPAID`, the payroll line `PROCESSED` |
| **A salary advance cancelled** | cash returned, the advance `CANCELLED` — and cancelling also drops it out of the disbursement catch-up, which filters `isDeleted: false` |

**Two of them are cash leaving a bank account.** Two are an owner's money. One is income.

## What *is* recoverable, so the rule is not drawn too wide

The other paths are covered, and the coverage is real rather than assumed: `PAYROLL_LINE` and
`SALARY_ADVANCE` are kinds, which is why **a paid salary line does get its entry** once a start date is
set — the thing I was most afraid of, and I was wrong about it. So are invoices, payments, expenses,
transfers, cash-and-bank openings, owner top-ups and payouts, owner invoices and their payments, bulk
utility bills and their payments, supplier bills and payments, stock and shop.

**And two of them are deliberate**: the catch-up service and the opening services post *around* the
start date by design, and `runCatchUp` is the one site in the whole system that **inspects the skip** —
a skipped item is not counted done and waits for the next run.

## On his instinct

> "My instinct is that the answer should be *nothing except a declared catch-up kind*."

**The measurement supports it, and narrows what the rule has to do.** Twelve of the seventeen kinds
already exist and work. The rule would not be inventing recovery for the whole system — it would be
forcing five paths to either declare a kind or refuse, and that is a day's work rather than a project.

**One caution before it becomes a rule.** A company with no Books Start Date is not an error state: it
is every company before it starts its books, including on the day it is created. A rule of *"nothing
posts without a declared kind"* means a brand-new company cannot take a deposit refund or cancel an
advance until somebody sets a date. That is probably right — but it is a refusal a real person meets on
their first week, so the message has to say what to do, and **"Take the lines back to draft first" is
the example of how that goes wrong** when the way out does not exist.

## What I would build, if he makes it a rule

Not twenty-five changes. **Five**: a catch-up kind for the security deposit refund, the deposit
settlement, the kept part of a partial refund, the advance recovery and the advance cancellation —
or an explicit refusal where a kind makes no sense. Then the default flip he already ruled
(`postJournalEntry` throws unless the caller declares `allowSkip: "<kind>"`) has nothing left to catch,
and every new site is safe without anybody remembering.
