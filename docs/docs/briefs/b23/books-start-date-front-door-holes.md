# The Books Start Date lock: where the front door is missing

> "The twelve posting paths with no Books Start Date check are not part of that decision. They are a
> hole in a lock we already own. **Measure them separately and close them** — they are the reason the
> 47 is soft, and they are wrong today whether or not a month close ever exists."
>
> — the owner, 16 November 2026, 20:30, ruling 6

Measured by me (Opus 5). The agent started on this died on a rate limit without writing anything, so
nothing here is relayed. The number it was replacing was soft because nobody had read each path; this
one is counted.

---

## First, the question that decides how bad the rest is

**`writeEntry`, the one journal writer, does NOT check the lock.**
`src/services/books/books.service.ts:469`. It asserts two things before it writes — that the entry
balances within its fund, and that the entry's Book matches its lines' Book — and that is all.
`assertBooksOpenFor` is *defined* in the same file, at line 163, and `writeEntry` never calls it.

So **a missing front-door check is a real hole, not a worse error message.** Nothing further down
catches it. Had the writer asserted, every finding below would have been cosmetic.

---

## The count

| | files | posting sites |
|---|---|---|
| post a journal entry | 21 | 53 |
| …and call `assertBooksOpenFor` somewhere in the file | 8 | 27 |
| **…and do not** | **13** | **26** |
| of those, covered by their only caller | 1 | 4 |
| of those, **exempt by design** (they post *at* or *around* the start date) | 5 | 8 |
| **the real holes** | **7** | **14** |

"About twelve" was close: thirteen files, and seven of them are holes.

---

## The seven, ranked by how reachable they are

A path a user can reach from a screen today is worse than one only another service reaches.

| # | path | sites | reached from | what a person could do |
|---|---|---|---|---|
| 1 | `services/hrm/payroll-money.service.ts` | **4** | `PayrollController.ts`, `AdvanceController.ts` | post a payroll, a payslip or a salary advance **dated before the books opened**, from the payroll screens |
| 2 | `services/books/accounting.service.ts` | 2 | `AccountingController.ts` | post a **manual journal entry** into a period the books have closed — the most direct door of all, because a manual journal names its own date |
| 3 | `services/financial/owner-money.service.ts` | 2 | `OwnerFinanceController.ts` | post an owner top-up or payout before the start date, from the owner's finance screen |
| 4 | `services/financial/supplier-utility-repost.service.ts` | 2 | `pm-books-adapter.ts` (unguarded) and `payment-split.service.ts` (guarded) | re-post a supplier or utility charge through the unguarded adapter |
| 5 | `services/stock/stock-postings.service.ts` | 2 | `stock.service.ts` and `supply-usage.service.ts` **(both guarded)**; `stock-books-adapter.ts`, `shop-books-adapter.ts`, `shop-postings.service.ts` (unguarded) | reach stock postings through an adapter rather than the guarded service |
| 6 | `areas/assoc/levy-run.service.ts` | 1 | `LevyController.ts` | raise a levy run dated before the books opened |
| 7 | `services/shop/shop-postings.service.ts` | 1 | `shop-account.service.ts`, `shop-sale.service.ts` **(both guarded)**; `shop-books-adapter.ts` (unguarded) | reach a shop posting through the adapter |

**Numbers 1, 2 and 3 are the ones I would close first.** Each is reached straight from a controller
with no check anywhere on the way, and each lets a person name the date.

**Numbers 4, 5 and 7 share one shape** and it is worth naming on its own: the *service* is guarded
and the *adapter beside it* is not. Anything that reaches the posting through
`pm-books-adapter.ts`, `shop-books-adapter.ts` or `stock-books-adapter.ts` bypasses a check that the
service in front of it does make. A guard on the front door and a side door with none is the pattern
this whole register exists to catch.

### Covered, and I am saying so rather than padding the list

`services/books/owner-postings.service.ts` — **4 sites, no check of its own, and no hole**: its only
importer is `owner-invoice.service.ts`, which does assert. It should still get its own check when the
others are done, because "my only caller checks" is a fact about today.

### Exempt by design — 5 files, 8 sites

`opening-balances.service.ts` (3), `books-start-change.service.ts` (1), `account-opening.service.ts`
(2), `books-catch-up.service.ts` (1), `opening-catch-up.service.ts` (1).

These are the paths that **set or move the Books Start Date, or post the opening entry at it**.
Asserting the lock inside them would be circular: they are the lock being established. They are
correctly unguarded.

**But the exemption is nowhere in writing.** It is inferred from the file names, by me, tonight. A
future reader closing the other holes will find these five and either add a check that breaks the
opening balances, or skip them without knowing why. **Each needs one comment saying it is exempt and
why** — that is part of closing this, and it is the cheapest part.

---

## What it costs, and the thing to decide before it is built

| | hours |
|---|---|
| the check at 14 sites, with the right date on each | 5 |
| the five exemptions written down as comments, with their reason | 1 |
| the three adapters: decide whether the check belongs in the adapter or the posting service | 2 |
| the planted failure: post into a closed period through each previously unguarded path, assert the refusal | 4 |
| reviewing what breaks (see below) | 3 |
| **total** | **15**, range 12–19 |

**One test can cover them all**, driven by a table of (path, how to reach it, the date to use), which
is also the thing that stops a fifteenth site arriving unguarded. A per-path test would be 14 nearly
identical files.

### This changes what a user can do today, and that is his call, not mine

**Every one of these 14 sites currently accepts a back-dated posting and would start refusing it.**
Someone's working practice may depend on that — a payroll posted for last month before the books were
switched on, an opening adjustment entered as a manual journal. Closing the holes is right, and it is
still a behaviour change on a money path, so:

- it is **not** something to ship on my own verdict tonight;
- by his own standing rule — *one money change at a time, reviewed by someone who did not write it* —
  it belongs in the money queue, behind the charge path, with a reviewer;
- and the demo seed should be checked first: if any seeded company has postings dated before its own
  Books Start Date, the fix makes the seed unloadable, and I would rather find that before building
  than during.

The measurement is done and the design is above. **What waits is the switch being thrown, not the
work being decided.**
