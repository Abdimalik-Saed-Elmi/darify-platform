# Un-record item 2 — the one writer behind the owner's statement

> "Un-record: the one writer behind the owner's statement, first."
>
> — the owner, 18 November 2026, 03:10, item 3 of what is next

> "Fix the one writer — post a counter-line instead — and four rows fix themselves. That is the
> cheapest row on this page by a distance."
>
> — my own audit, which he took

**Measured, designed, and waiting for the money lane** — the Owner Ledger is money, and the lane is
single file. The security deposit refund is in it. This is what gets built the moment it is free.

## The writer

`reverseOwnerRentCollection`, `src/services/owner-ledger.service.ts:317`. Three call sites, all in
pm:

| call site | when |
|---|---|
| `payment-split.service.ts:189` | a payment's split is corrected |
| `rent-postings.service.ts:473` | a payment is cancelled |
| `rent-postings.service.ts:543` | a payment is refunded (in full or in part) |

It does rule 4 word for word: set `isDeleted: true` on the rows, then recompute every later running
balance, so the statement the owner was shown last month is not the statement they are shown today
and nothing says a line was ever there.

A fourth row fixes itself: `OWNER_INVOICE_PAYMENT`, whose own schema comment says *"Soft-deleted
when the payment is cancelled"* — `owner-invoice.service.ts:1141` runs the same pattern by hand.

## The design: a negative row of the same type, not a new type per reversal

Two ways were open, and the cheap one is also the truer one.

**Rejected — a reversal type per type.** `RENT_INCOME_REVERSAL`, `SERVICE_FEE_REVERSAL`,
`OTHER_FEE_REVERSAL`, and the same again for `OWNER_CHARGE` and `OWNER_INVOICE_PAYMENT`: five or more
new enum values, each needing a credit/debit rule in `owner-ledger-rules.ts`, a label in the web, a
line in the owner statement, and a decision in `pm-books-adapter.ts`, which reads owner rows **by
type** (`RENT_INCOME`, `SERVICE_FEE`, `OTHER_FEE`) when it rebuilds a payment's owner side for the
catch-up. Every one of those is a place to forget one.

**Taken — one row, same type, negative amount, pointing at what it reverses.** The arithmetic every
reader already does is `isOwnerLedgerCredit(type) ? +amount : -amount` (`ownerLedgerDelta`), so a
negative amount of the same type is *exactly* the opposite movement with no new rule anywhere. One
schema field carries the audit link:

```prisma
/// The row this row reverses (a counter-line). The original is never deleted or rewritten.
reversesId String? @db.ObjectId
```

`isDeleted` stops being written by this path. The original row keeps its amount, its date and its
running balance as the owner was shown them; the counter-line appends.

## What has to be checked before it lands, because this is money

- **29 read sites across 18 files** touch `ownerLedgerTransaction`. None filters `amount: { gt: 0 }`
  — I checked, because a positive-amount filter would silently drop every counter-line. This is the
  claim the whole design rests on and it is the first thing a reviewer should re-check.
- **`recalculateOwnerRunningBalances` stays**, but after this change it only ever *appends* a balance
  for the new row; the earlier rows' balances must come out unchanged. That is the test: the figures
  on the statement before the reversal are byte-for-byte the figures after it.
- **The books must still agree.** `expectBooksAgree` in the catch-up suite sums the ledger as
  `credit ? +amount : -amount` over non-deleted rows and compares it with Owner Funds Payable. A
  counter-line nets the same as a deletion did, so the invariant should hold untouched — and if it
  does not, the design is wrong and that test says so first.
- **`pm-books-adapter.ts` rebuilds a payment's owner side from its rows** for the catch-up. With
  counter-lines, a cancelled payment's rows are still there; the rebuild must net them, not count
  the original twice. This is the one place a double-count could get in.
- **The owner statement screen** must show a counter-line as a reversal rather than a baffling
  negative. The statement is credit-normal, so a negative credit reads as a debit; the label is the
  work.

## Proved both ways, how

A deliberate plant for each half: restore `isDeleted: true` and the "nothing says a line was ever
there" case must redden; drop the `reversesId` link and the audit case must redden; and leave the
counter-line out of the books' netting and `expectBooksAgree` must redden. A plant that leaves every
case green means the test is not testing the change — which is what the security deposit refund's
fourth plant taught tonight.
