# The `postJournalEntry` audit

> The lane: "**The skipped journal · the `postJournalEntry` audit** · minor units · deposits out of
> income with the rename · the fourteen posting sites · Outstanding · Collected's two directions."
>
> — the owner, 17 November 2026, 15:10

**The skipped journal is not one site. It is a class, and the audit found seven more that are worse
than the one I reported.**

Measured across the whole tree, then every non-obvious site read by someone who did not write the
scan. Three readers, one per area; every load-bearing claim below I then verified myself, and two of
them corrected me.

---

## What `postJournalEntry` does when the books are shut

```ts
const gate = booksGate(input.date, await getBooksStartDate(tx, input.companyId));
if (!gate.post) {
  if (options.strict) throw new JournalRuleError(SKIP_MESSAGES[gate.reason]);
  return { status: "SKIPPED", reason: gate.reason };
}
```

**Silently, unless the caller asks otherwise.** Two reasons it refuses:

- **`BOOKS_NOT_STARTED`** — the company has no Books Start Date at all.
- **`BEFORE_BOOKS_START`** — the date precedes it.

## The count

**31 call sites**, not 32: one of mine was a line inside a comment, which the reader caught.

| | sites |
|---|---|
| pass `strict`, so a shut gate throws | **6** |
| discard the result, skipping in silence | **25** |

**And the correction that matters most: my first classification was wrong.** I counted 7 sites as
"protected, because `assertBooksOpenFor` runs earlier in the same function". It does not protect them.
Its own doc comment says so — ***"No-op until the date is set"*** — and the code is
`if (start && date < start)`. **An assertion only closes `BEFORE_BOOKS_START`. Every one of the 25 is
still exposed to `BOOKS_NOT_STARTED`.**

That is also why the line is not "25 defects". A skip is harmless where something posts the record
later. Two things do:

- **catch-up** posts records dated on or after a start date set afterwards;
- **Opening Balances** absorb the ones before it.

So the question per site is not "does it skip" but **"when it skips, does anything ever post it?"** —
and the answer is a list of named kinds: `CATCH_UP_KINDS` has 17 entries. **What is not in it is the
finding.**

---

## The defects, worst first

### 1. A refund moves cash with no entry, and its sibling refuses the same case

`refundPaymentInBooks` (`rent-postings.service.ts:507`) writes `status: "REFUNDED"` and calls
`postCashAndBank(...)` **before it even attempts the reversal, with no assertion anywhere on the
path**. Forty lines up, `cancelPaymentInBooks` does this:

```ts
if (!alreadyRefunded) await assertBooksOpenFor(tx, companyId, payment.paidAt, "This Payment");
```

**The same fault one route over, and the sibling route already knows the answer.** Verified by reading
both.

Worse, the partial case: the kept part of a partly-refunded payment posts only
`if (kept && reversed.status === "REVERSED")`. When there is nothing to reverse, the money refunded
leaves, the money kept posts nothing, and catch-up excludes refunded payments with a comment saying
they "moved money in and back out" — **which is untrue for a partial refund.** There is no
`PAYMENT_REFUND_KEPT` catch-up kind.

### 2. A security deposit is refunded and nothing ever posts it

`postSecurityDepositRefund` (`rent-postings.service.ts:637`). Cash leaves the account —
`AccountTransaction` DEBIT, reference `SECURITY_DEPOSIT_REFUND` — and **there is no catch-up kind for
it.** If the Books Start Date is later set on or before the refund date, nothing posts it, ever.

Which side of the start it falls on is decided by `Lease.refundDate`, **a date the user types**.

### 3. A deposit settlement deducts from an owner and nothing ever posts it

`postDepositSettlement` (`rent-postings.service.ts:604`). An `OwnerLedgerTransaction`
`DAMAGE_DEDUCTION` and the lease's deduction fields are written; no catch-up kind exists. Where it is
not posted, **Security Deposits Held stays overstated by the deductions.**

### 4. Salary advances: recovered and cancelled, with no way back

- `recoverSalaryAdvances` — advances zeroed and marked `REPAID`, the line `PROCESSED`, **no
  `ADVANCE_RECOVERY` kind.**
- `cancelSalaryAdvance` — cash returned, advance `CANCELLED`, **no kind** — and cancelling also drops
  it out of the disbursement catch-up, which filters `isDeleted: false`.

`paySalaryLine` and `disburseSalaryAdvance` are **not** in this group: `PAYROLL_LINE` and
`SALARY_ADVANCE` are both catch-up kinds, so a paid line does get its entry once a start date exists.
**My worry that a PAID line could be unrecoverable was refuted** — correctly, and with the adapter
line to prove it.

### 5. A back-dated owner invoice is never posted

`postOwnerInvoiceIssued`. `invoiceDate` is **user-supplied** (`calendarDay.optional()`), and
`createOwnerInvoice` has no assertion — the only two in that file are on the payment paths. With the
books already started, a back-dated invoice saves a receivable and posts nothing, and catch-up drops
it because its date precedes the start.

### 6. The bulk utility bill I reported, now properly bounded

`createBulkUtilityBillTx`. The `BOOKS_NOT_STARTED` skip is covered — `BULK_UTILITY_BILL` is a catch-up
kind. **The real hole is narrower and nastier than I said:** `billDate` is user-chosen with no
validation against the start, so a bill back-dated after Opening Balances are confirmed is in neither
catch-up nor the opening entry.

---

## What is fine, and why saying so matters

- `runCatchUp` — intended, and the only site that **inspects the result**: a skipped item is not
  counted done and waits for the next run.
- `syncJournalEntry`, `postOpeningCatchUp` — unreachable; the gate was already run, or the date is the
  start itself.
- `postCashAndBankOpening`, stock's `post` — the pre-start path is diverted or asserted, and Opening
  Stock is a written exception.
- `postOwnerInvoicePaymentBooks` — its assertion is in the **caller**, which my per-function scan
  could not see.

## The one thing true of all 25

**Every one discards the result.** `postJournalEntry` returns `{ status: "SKIPPED", reason }` and, apart
from `runCatchUp`, nothing checks it, logs it or surfaces it. The user is told "Payment recorded",
"Salary marked as paid", "Advance cancelled" — and the entry behind it may not exist.

**That is the root, and it is one change rather than twenty.** A skip that is returned and ignored is a
refusal nobody hears: the same shape as a wrapper that cannot fail, written as a return value.

## What I would do, in order

1. **The refund assertion** — one line, with the sibling as precedent, and the partial-refund hole
   named. Smallest, sharpest, cash-out.
2. **Deposit refund and settlement** — either catch-up kinds, or an assertion that refuses.
3. **Advance recovery and cancellation** — same choice.
4. **The two user-dated creates** (owner invoice, bulk bill) — validate the date against the start.
5. **Then the root**: make a skip impossible to discard, with the handful of intended sites opting in
   by name.

## What the readers could not settle

Said plainly rather than left out: whether a confirmed opening entry is ever recomputed; whether
`syncInvoiceBooks` can be reached with a pre-start `invoiceDate` after confirmation (**the same shape
as the utility bill, and not in the 31**); whether the Books Start Date can be cleared once set; and
how the Cash & Bank opening figure is derived.
