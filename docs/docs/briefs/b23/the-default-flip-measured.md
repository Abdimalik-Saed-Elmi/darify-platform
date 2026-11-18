# The default flip, measured — and the measurement changes the design

> "Fix the `postJournalEntry` root, not the twenty-five. **Flip the default**; measure first; build by
> area, each batch reviewed."
>
> — the owner, 17 November 2026, 20:40

**Thirty call sites, mapped one at a time by three readers, one per area.** Every load-bearing claim
below I verified myself. The measurement produced three things I did not expect, and the third
changes what the flip should be.

---

## 1. A catch-up kind only ever recovers *one* of the two shut states

`booksGate` refuses for two reasons:

- **`BOOKS_NOT_STARTED`** — the company has no Books Start Date at all.
- **`BEFORE_BOOKS_START`** — the date precedes it.

And `findPending` keeps only candidates dated **on or after** the start. So **a catch-up kind can
never recover a `BEFORE_BOOKS_START` skip.** Pre-start money is the Opening Balances' business, and
the Opening Balances are confirmed **once** — after that, nothing posts it at all.

**Both readers reached this independently, and it means the design I was about to build was wrong.**
`allowSkip: "<KIND>"` permitting both reasons would be **a false promise half the time**: the kind
named would never come.

**So the rule narrows, and it is better for it:**

> `allowSkip: "<CatchUpKind>"` excuses **`BOOKS_NOT_STARTED` only.**
> **`BEFORE_BOOKS_START` always throws** — because no declaration can be honest about it.

That is the owner's own instinct, sharpened by the measurement: *nothing except a declared catch-up
kind* — and a pre-start date has no kind to declare.

## 2. `syncJournalEntry` has its own gate, and the flip would not have touched it

`books.service.ts:716-719`:

```ts
const gate = booksGate(input.date, await getBooksStartDate(tx, input.companyId));
if (!gate.post) {
  const reversal = await reverseActive();
  return reversal ? { status: "REVERSED_ONLY", reversal } : { status: "SKIPPED", reason: gate.reason };
}
```

It returns before `postJournalEntry` is ever reached. **So every sync caller — the account opening,
the expense sync, the rent re-posts and the supplier-utility re-post — would have gone on skipping
silently while the flip congratulated itself.** Found by reading, verified by me.

A flip that leaves a second door open is not a flip. Sync gets the same treatment.

## 3. Three sites are in the defect class the ruling exists for, and two are new

| site | what moves | kind |
|---|---|---|
| `levy-payments.service.ts:294` — a levy payment | **cash into the association's bank** | **NONE** |
| `owner-postings.service.ts:29` — an Owner Invoice issued | Owner Receivable | `OWNER_INVOICE`, but it cannot reach a back-dated one |
| `bulk-utility-bill.service.ts:139` — the company's own utility bill | an expense and a payable | `BULK_UTILITY_BILL`, same limit |

**The levy payment is the sharpest.** Cash is credited to the association's own account, the result
is discarded, and **no provider lists any association source type** — so there is nothing to recover
it, ever. It must throw, and under the narrowed rule it will.

**The other two are the same shape as each other:** neither path asserts the books are open
(`createOwnerInvoice` has no `assertBooksOpenFor` — only its two payment siblings do; I checked),
and both take a caller-supplied date. So a back-dated Owner Invoice or utility bill is created today,
its entry silently skipped, and once the Opening Balances are confirmed **nothing will ever post it.**
The bulk utility bill is already recorded in `known-money-writers.ts` as an unfixed finding; the
Owner Invoice is new.

**The narrowed rule closes both, as a side effect of being honest about what a kind can promise.**

---

## The thirty sites

**Already throwing, nothing to declare (6):** the Opening Balances and the Manual Journal (both
`strict` today), the reservation holding-deposit funnel, the levy run, and the two sales deal sites.
Of these, only the Manual Journal can actually be refused by the gate — and that is the point of it.

**Cannot be refused by the gate at all (3):** `syncJournalEntry`'s inner post (sync gates first), the
opening catch-up, and the catch-up loop itself — except under a race, where an admin moves the start
date later while a background catch-up is mid-loop. Today that race is a silent skip; after the flip
it becomes one reported failure, which is the better outcome.

**Declare a kind (19):** every ordinary money path — payments, invoices, expenses, owner money,
payroll, advances, supplier bills and payments, utility bills and payments, transfers, cash-and-bank
openings, and the five paths landed last night.

**Cannot take a literal declaration (2):**

- `stock-postings.service.ts:93` is **a funnel for six source types across two kinds** — `STOCK` for
  the four stock events, `SHOP` for the two shop ones. The kind has to be passed in by the caller.
- `reservation.service.ts:154` is a funnel for the three holding-deposit types, **none of which any
  kind lists.** It already throws, which is the right answer and needs no change.

## The one consequence that needs its own work

**The demo seed deliberately relies on a pre-start skip.** `demo-company.ts:519` and `:551` open
stock dated before the Books Start Date, and the comment in `stock.service.ts` says so: *"normally
before the Books Start Date (Opening Balances)"*. Under the narrowed rule that **throws**, and the
golden master runs the seed.

That is not a reason to weaken the rule. It is a reason to fix the path: `postCashAndBankOpening`
already shows how, by **diverting** a pre-start opening to the opening catch-up instead of calling
`postJournalEntry` and swallowing the refusal. The stock opening should do the same, and then its
pre-start case is by design in code rather than by accident in a swallowed return value.

## What I am taking rather than asking

Three of these touch what a money route accepts, and under the standing rule I take the
recommendation and record it:

1. **`allowSkip` excuses `BOOKS_NOT_STARTED` only**; `BEFORE_BOOKS_START` always throws.
2. **`syncJournalEntry`'s own gate is flipped the same way**, or the flip is cosmetic for its callers.
3. **The stock opening diverts** its pre-start posting rather than relying on a swallowed skip.

And the consequence stated plainly, because it is a real change to two money routes: **a back-dated
Owner Invoice and a back-dated bulk utility bill will be refused where today they are accepted and
silently unposted.** The refusal is the honest outcome — the alternative is a record whose entry
nobody will ever write — and both routes already map a books rule error to a 400 with its message, so
the person is told rather than given a 500.

## The build order, as he set it

0. `allowSkip` added beside `strict`, both honoured — **no behaviour change.**
1. **The books' own nine**, including sync's gate and the stock opening's diversion.
2. **pm** — seven sites.
3. **hr, supplier, utility** — nine sites.
4. **stock, assoc, sales** — five sites, including the funnel's caller-passed kind.
5. **The flip**: `strict` deleted, the absence of a declaration throws, `BEFORE_BOOKS_START`
   unexcusable. One change, proved both ways, by which time every site already declares.

Each batch reviewed by someone who did not write it, as the five paths were.
