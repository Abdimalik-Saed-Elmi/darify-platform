# To the owner — 16 November 2026, after the 20:30 note

Seven rulings. Five built, one needed nothing, one put back to you in part. **Nothing landed**: the
charge path's sixth verdict is still out, and it governs.

---

## The one sentence, if you read nothing else

**The seven hours you refused to let me cut paid for themselves in the first hour.** The 22 hours
were costed against a prefix list I wrote by hand, and checked route by route against the
architecture's own record of who owns what, **it called eight mounts Property Management's that are
not**: `/buildings`, `/units`, `/unit-types`, `/facilities` and `/ownerships` are core models;
`/owners` writes a platform record; `/utility-companies` and `/bulk-utility-bills` belong to the
utility area.

Your own ruling 1 is the reasoning, applied wider than the mount you were asked about. An
association-only company has buildings, units, unit types, facilities and ownerships. **Gating their
writes would have taken five screens from a company that paid for them** — the exact harm you said
the review exists to catch, five times over, in the same change that was meant to prevent it.

---

## 1. `/branches` is core — taken, and it reached further than you asked

All 16 writes ungated, and it is now an assertion rather than a sentence: a test walks the real
router and **fails if any core route carries the gate**. That direction is proved with planted cases,
not just the obvious one.

**Five routes where two of your rulings collide, and you should know which way I went.** Ruling 1
says leave all 16 `/branches` writes ungated. Your 18:45 ruling says maintenance is Property
Management, "because a maintenance request lives on a unit that is let to a tenant". Five of the "16"
are `/branches/:branchId/maintenance-requests` writes — the 16 came off my own prefix census, which
lumped them in with the branch.

**I gated the 5 and left the 11**, because maintenance data is PM's data whichever path reaches it,
and a second open door to it is the hole the gate exists to close. One line from you reverses it.

## 2. The 22 hours — bought, built, and the review kept

**The gate asks one layer, and the other three would have been an outage.** The mechanism I told you
existed asks four: the deployment's release list, the entitlement, the user's module grant, the role.
**Three of the four are unset for `pm` everywhere** — no deployment names it, no user holds a grant —
so putting PM behind them would have refused every Property Management write for every company on
the first request after the deploy. The same landmine the backfill was bought to defuse four hours
earlier. So it asks the only layer that answers your question: has this company been sold Property
Management? Reads pass untouched.

**20 mounts gated. `/financial` is not, and it is the one piece still open:** its 35 writes mix PM's
invoices and payments with the books' accounts, bank deposits and payment methods, so a mount-level
gate would stop an association-only company **recording its own bank deposit**. It needs the gate
inside that router, route by route. I did not guess at it.

**The characterisation, reviewed one answer at a time as you insisted.** 448 routes swept, **49
answers changed**: every one a write, every one now a layer-1 refusal, **not one GET moved by a
byte**, nothing added or removed. Forty-nine and not 126, because 126 was counted over the list that
called core mounts PM.

**Three of the 49 were succeeding** for a company with no entitlement rows at all — deleting a lease,
un-archiving a lease, and setting a unit's fee settings. Those are the only three where the gate
changes an outcome rather than swapping one error for another.

**And the tooling was lying.** The first walk reported the gate on 446 routes when it applies to 78.
The route walker inherited any path-mounted middleware into every later route, ignoring its mount —
blind since the day it was written, because nothing had ever been mounted that way on that router
before. A test that over-reports a gate is worse than none: it would have shown fourteen phantom
violations tonight and could bury a real one on another night.

## 3. Control 1 — built, and §3.8.1 corrected rather than quietly replaced

**Measured at four models, four create sites, two files — well under your day. Built on your word.**

Two halves, because listing a site makes it visible and does not make it refused. The register now
covers the association's money, and **`ASSOC_MONEY_WRITERS` is the control itself**: a create of a
levy, an allocation, a payment or a run outside the association's two money-writing services fails
the build by name, saying *this is other people's money*. Five planted failures, proved both ways.

**The specification now records that it was wrong**, in a new §3.8.1.1, rather than being edited to
look as though it never said it — because the fault was not the missing control. It was a
specification that said a control existed, so for eleven days nobody looked.

Controls 2 (51h) and 3 (28h) stay deferred, and the approval record's shape is written out in
`docs/plans/ASSOCIATION-MONEY-CONTROLS.md` in enough detail to be **built** rather than invented the
week a client asks: one named payee, a ceiling, stated dates, recorded by one person and confirmed by
a different one, append-only, drawn down by every outflow, and never recycled by a refund.

**The register caught me too.** My first basis named a real guard it had never been told about, and
it refused the entry rather than believing it.

## 4. The gate audit, finished — and your three numbers

| | |
|---|---|
| **proved** (a planted failure exists *and the runner runs it*) | **16** |
| **partly** (proved for what it claims, blind spelling named) | **1** |
| **unproved** | **9** |
| **deleted** | **7 scripts** |

It was 11 proved of 27. It is **16 of 26**.

**The seven are deleted.** Each ran two real gates and finished with an `echo`, so its exit code was
the echo's — measured, not assumed. **Nothing called any of them**, in either repository, so the hole
never cost a landing; they were run by hand, and a person reading "GATES DONE" after forty minutes
could not tell whether the gates inside had passed. One honest wrapper replaces them, and it names
the gate that said no.

**Your reachability half caught two more things, and one of them was my own week's work.**

- **The suite verdict could not see an unhandled error.** The real suite ends with `Errors 1 error`,
  exits 1, and its JSON reporter says `success: true, numFailedTests: 0`. Vitest's own words:
  *"this might cause false positive tests."* The JSON has **no error key at all**, so no careful
  reading of it could ever have found this. My own script had documented the symptom since 15
  November and drawn the wrong conclusion — it ignored the exit code entirely, to avoid one benign
  kind of it, and so threw away the only signal that can see a real one. Now it reads the exit code,
  names the benign kind by measurement, fails on anything else, and **says out loud what it is
  excusing**.
- **The proofs themselves were unreachable.** Three `prove-*.sh` scripts written between 19:00 and
  22:30, and **nothing called any of them** — proofs that existed, were correct, and that no gate
  ran. Exactly the hole your rule was written for, one level further out. They run inside the gate
  now, a missing proof file fails it, and **34 planted cases run on every landing where none ran
  before tonight.**

## 5. The rename — held, as you ruled

Nothing to do, which was the point. The card still says *"everything collected, less expenses — not
profit"*. The rename travels with the arithmetic.

## 6. The twelve posting paths — measured, and worse than "soft" suggested

**First, the question that decides how bad the rest is: the one journal writer does NOT check the
lock.** `writeEntry` asserts that an entry balances within its fund and that its Book matches its
lines' Book, and nothing else. So **every missing front-door check is a real hole**, not a worse
error message. Had it asserted, all of this would have been cosmetic.

**Thirteen files, 26 posting sites, no check of their own. Seven are real holes, 14 sites.** One file
is covered by its only caller, and five — 8 sites — are **exempt by design**: they are the paths that
set or move the Books Start Date and post the opening entry at it, so a check inside them would be
circular.

The three I would close first, each reached straight from a controller with no check anywhere on the
way, and each letting a person name the date:

1. **payroll** — 4 sites, from the payroll and advance screens. A payroll, payslip or salary advance
   dated before the books opened.
2. **the manual journal** — 2 sites, from the accounting screen. The most direct door there is,
   because a manual journal names its own date.
3. **owner money** — 2 sites, from the owner's finance screen. A top-up or payout before the start
   date.

**And one shape worth more than the list:** for shop, stock and the supplier/utility re-post, the
*service* checks and the **adapter beside it does not**. `pm-books-adapter.ts`,
`shop-books-adapter.ts` and `stock-books-adapter.ts` each bypass a check the service in front of them
makes. A guarded front door and an unguarded side door is the exact pattern the money-writer register
exists to catch — and these are postings, which that register does not cover.

**Also: the five exemptions are nowhere in writing.** I inferred them from the file names tonight.
Whoever closes the others will either add a check that breaks the opening balances or skip them
without knowing why, so each needs one comment saying it is exempt and why. That is the cheapest part
of this and the easiest to forget.

**15 hours, range 12–19**, one test covering all 14 sites from a table.

**Why I did not just build it.** Every one of those 14 sites accepts a back-dated posting today and
would start refusing it — a behaviour change on a money path, on which somebody's working practice
may depend. By your own standing rule it belongs in the money queue with a reviewer, not shipped on
my verdict tonight. And the demo seed should be checked first: if a seeded company has postings dated
before its own Books Start Date, the fix makes the seed unloadable, and I would rather find that
before building than during. Full measurement in
`docs/briefs/b23/books-start-date-front-door-holes.md`.

## 7. "Sadar" — seven changed, two put back to you

Eighteen occurrences, not seventeen. **Seven are a journal entry and are now Gelin buug-xisaabeed.**
Nine are a row on a screen, a line of an invoice or a line of the source file, and "sadar" is right
for every one of them.

**Two are a journal LINE** — one debit or credit inside an entry, in an account's history with a
running balance after each. "Sadar" is correct for a line, the glossary has no term for a journal
line, and your reasoning (*"one recorded movement of money"*) is about the entry and not the line
inside it. Seven plus these two is nine, which is probably your nine — **but I did not change them to
match your arithmetic.** Your call.

**One caveat I am not hiding:** I made the seven edits with the glossary's term and standard definite
forms. A native reader should proof-read those seven sentences.

## 8. The glossary fits — and six pages you do not know about

**Verified, not asserted.** The builder paginates in a real browser and fails on overflow, so it
measures both ways: one column, the build fails with `glossary (115pt too long)`; two columns, the
glossary is **absent from the overflow list**. All 54 terms, no term split across the columns.

**And what that measurement turned up: the Admin guide has never passed its own builder.** Six of its
ten screen pages overflow — Create Invoice by **185pt**, System Start by 69, Dashboard by 66,
Balances brought forward by 37, Add user by 17, Chart of Accounts by 11 — and that is *after* the
screenshot has been shrunk from 240pt to 140pt to try to fit. Its content was written tonight and has
never been built. The Manager guide builds and prints at 11 pages.

**Shortening six pages of published Somali is a decision about what to drop, so it is yours.** Add
18pt to every figure above: the builder's own overflow message understates by that much, which is why
one page is reported as "-7pt too long" while failing.

---

## 9. Where the money work stands

| | |
|---|---|
| Charge path | committed at `76865e1`, **sixth verdict outstanding, not landed** |
| Minor units in platform billing | next, behind it |
| Deposits out of income | after that |
| The rename to Net profit | with the arithmetic, as you ruled |

One money change at a time, reviewed by someone who did not write it. **2,606 passed, 175 skipped,
none failing**, read from the JSON reporter against a declared floor; architecture 179; three tsc
projects clean; static gate PASS with all 34 planted cases inside it.

**Everything in this note was counted by me.** Four agents were started on the measurements and all
four died on the same rate limit without writing a line, so there is nothing relayed here. One had
got as far as a two-column glossary; I measured it both ways myself rather than trust it or throw it
away.

---

### What I need from you

1. **The five `/branches` maintenance writes** — I gated them (PM data) against your count of 16.
   Keep, or leave all 16 open?
2. **`/financial`** — 35 writes, PM's invoices mixed with the books' bank deposits. Gate it route by
   route, or leave PM writable there for now?
3. **`POST /tenants` answered 500 before tonight and now answers 403.** The gate hides a crash. Shall
   I fix the 500 next, or does it wait behind the money queue?
4. **"Sadar" in an account's history** (2 lines) — a journal *line*, where I think the word is right.
   Change them anyway, or leave them?
5. **The Admin guide's six overflowing pages** — which do I shorten, and by whose hand? Create
   Invoice alone is 185pt, a sixth of a page.
6. **The 14 Books Start Date holes** — into the money queue behind the charge path as I have assumed,
   or do the three controller-reachable ones (payroll, manual journal, owner money) jump it? They are
   a refusal being added, not an amount being changed, which is the argument for jumping.
