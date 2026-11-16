# The month close, measured

For the owner, 16 November 2026. Your 18:45 note, section 5: *"No month close at all: measure it.
Not built, measured — I want the number before I decide where it sits."*

**Nothing was built and no source file was changed.** This is a reading of the API at
`/c/dev/sukaan-wt/b15-int` (HEAD `76865e1`) and the web at `/c/dev/sukaan-wt/b13-land-web`
(HEAD `3e7b2a2`). Nothing was run. Where I did not read a path line by line, it says so.

## The number

**47 hours** for the smallest honest close. **30 hours** for the smallest *useful* cut (section 5).

Neither figure includes the other half of what Phase 1 calls the period lock: owner statements that
never change after their month closes (`docs/plans/PHASE-1-tasks.md`, P1-M5, 10–15 engineer-days).
Section 1 says why the lock alone gets most of that for free, and what it does not get.

## What was already decided — I measured that, not an invention

The specification and the plans describe a close in five places. All five agree.

| Where | What it says |
|---|---|
| Specification 3.8.5 **[decided]** | "There is no period close yet. When one is built, it reads the latest reconciliation and refuses unless it is matched." |
| Specification 3.9.4 | The owner ledger rewrites history on correction; "the period lock and immutable statements that fix this are Phase 1." |
| Specification 3.9.2 **[built]** | A cancelled levy payment's reversal and replacement are posted no earlier than the reversal, "so closed balances between the two dates do not move." |
| ADR-045 control 4, and `RUN-DECISIONS.md` E-12 | A bank/fund/owner difference "blocks the period close"; it reads the latest `AssocReconciliation` and refuses unless MATCHED. |
| `PHASE-1-tasks.md` P1-M5 | "A period close per Company. Owner ledger rows are never edited after their period closes. Corrections post as contra rows in an open period." |

So: **one close per Company, by period, that refuses over an unmatched reconciliation, after which
the period's balances do not move.** That is what is measured below.

## 1. What a close must do here

### Refuse

Every journal entry dated on or before the last closed day. That is the whole lock, and it has one
place to live: **every journal entry in the system is written by one function**,
`writeEntry` in `src/services/books/books.service.ts:469` — the only `journalEntry.create` in
non-test source (`:498`). Twenty-two files post through it.

A refusal there is the backstop. It is not enough on its own, for one reason that matters:

- **A rent invoice and its journal entry are not one transaction** (`PHASE-1-tasks.md` P1-M4 says
  so, and it is not built). A refusal inside the posting would leave the invoice saved and its
  entry missing: a document with no books, and a posting-failure alarm.
- So the refusal has to come **before the document is written**, the way the Books Start Date's
  already does: `assertBooksOpenFor` (`books.service.ts:163`), called at **31 sites in 14 files**
  before money moves.

### Compute — nothing new, five existing reads, as conditions

A close computes no new figure. It **reads** what the books already compute and refuses unless:

1. the month has ended, and the month before it is closed (months close in order, from the System
   Start Date);
2. the Opening Balances are confirmed (`booksMeta`, `src/services/report/accounting-reports.service.ts:55`);
3. nothing dated in the month is still waiting for its journal entry (the catch-up's dry run,
   `src/services/books/books-catch-up.service.ts`) and no posting failure is open
   (`src/services/books/posting-failure.service.ts`);
4. the books agree with their records — the health check, zero differences
   (`getBooksHealthCheck`, `accounting-reports.service.ts:207`);
5. every association's reconciliation as at the month's last day is MATCHED
   (`runAssocReconciliationsForPeriod`, `src/areas/assoc/reconciliation.service.ts:240`) — the one
   condition the specification names.

### Store

One row per close, append-only, never edited:

- the Company, the last closed day, who closed it and when, an optional note;
- **the trial balance as at that day** — every account's debit and credit;
- if re-opened: who, when, and the reason (section 4).

The stored trial balance is what makes "closed" checkable rather than asserted: section 6's third
planted failure depends on it.

### Print

**Nothing new.** Profit & Loss (from/to), Balance Sheet (as of) and Account balances (as of) already
print and export CSV. A close adds one line to them: "Closed through 31 October 2026".

### What the lock gets for free, and what it does not

If the lock refuses **cancelling** as well as recording in a closed month — which is what the
Books Start Date guard already does at its 31 sites — then a closed month's owner ledger rows cannot
be hidden by a later cancellation, because the cancellation is refused. That is most of "immutable
owner statements" without the contra-row rebuild.

**Not verified:** that no other path rewrites an earlier owner ledger row. The un-record list
(section 1, row 7) says a cancellation rewrites "every later running balance"; I did not read
`owner-ledger.service.ts` to prove nothing reaches back.

**The price:** a mistake found in a closed month is fixed by re-opening the month, with a reason.
The better answer — the correction posts in the open month and the closed one never moves (P1-M5,
specification 3.9.2) — is the 10–15 days this number leaves out.

## 2. What already exists that it leans on

**A close is not a new idea here. It is a second boundary on a line the books already have one end
of.** The Books Start Date is a lock on everything *before* a day; a close is the same lock on
everything *up to* a later day.

API paths are under `src/` in `/c/dev/sukaan-wt/b15-int`; web paths are in `/c/dev/sukaan-wt/b13-land-web`.

| Piece | File | What a close takes from it |
|---|---|---|
| The one journal writer | `services/books/books.service.ts:469` (`writeEntry`) | where the backstop goes |
| "Before the books start" gate | `services/books/journal-rules.ts:76` (`booksGate`) | the pure rule a closed-gate sits beside |
| The front-door refusal | `services/books/books.service.ts:163` (`assertBooksOpenFor`), 31 callers | extended once; every caller inherits it |
| The day in the Company's own zone | `journal-rules.ts:94` (`booksStartInstant`), `books.service.ts:145` (`businessDay`) | a month ends at the Company's midnight, not UTC's |
| Reversal never dated before its original | `books.service.ts:594` (`reverseEntry`) | a reversal made today lands today, in an open month |
| Trial balance as at a day | `services/report/accounting-reports.service.ts:179`; route `/accounting/reports/trial-balance?asOf=` | the snapshot the close stores |
| Health check | `accounting-reports.service.ts:207`; route `/accounting/reports/health-check` | condition 4 |
| Catch-up, dry run | `services/books/books-catch-up.service.ts`; route `/accounting/catch-up` | condition 3 |
| Opening Balances, confirm and re-open | `services/books/opening-balances.service.ts:583`, `:617` | condition 2, **and the re-open pattern** |
| System Start Date change, with a reason | `services/books/books-start-change.service.ts:92` | the "reason required, nothing deleted" pattern |
| Association reconciliation | `areas/assoc/reconciliation.service.ts:190`, `:240`; model `AssocReconciliation` | condition 5 |
| Web: Account balances + health panel | `app/dashboard/admin/accounting/account-balances/page.tsx:60`, `:235` | where the close sits |
| Web: "Re-opened before" list and re-open dialog | `app/dashboard/admin/accounting/_components/OpeningBalancesPanel.tsx:96`, `:603`, `:673` | the re-open screen, already drawn once |

Nothing under `app/dashboard/admin/reports/` knows a closed period either; its Profit & Loss entry
(`_components/reportDefinitions.ts:101`) points at the books' own statement.

**Two corrections to the brief I was given**, because the measurement depends on them:

- **The trial balance does not read a period.** It reads one day, `asOf`, and sums everything up to
  it. That is exactly what a close needs, but it is a date, not a month.
- **The health check reads no date at all.** It compares *today's* books with *today's* records
  (the stored Cash & Bank balance, today's unpaid invoices). So a close on 5 November can prove the
  books are clean on 5 November. **It cannot prove 31 October was clean.** A health check "as at" a
  past day does not exist and is not small — unpaid-as-at needs every payment date replayed. It is
  left out of both numbers, and the screen must not claim it.

## 3. What is refused, and with what sentence

The style already in the code: name the thing, name the date, say why, say what to do.
The existing one, for comparison (`books.service.ts:172`):

> "The payment date is dated before the Books Start Date (2026-01-01). Money before that date is
> part of the Opening Balances and cannot be recorded or changed."

**Recording or changing money in a closed month** (the 31 sites, plus the paths in section 5):

> "The payment date is in October 2026, which is closed (closed through 2026-10-31). A closed month
> cannot be recorded into or changed. Use a date from 2026-11-01, or re-open October 2026 first."

**Closing:**

| When | Sentence |
|---|---|
| The month has not ended | "November 2026 has not ended. A month is closed after its last day." |
| Out of order | "Close September 2026 first. Months are closed in order." |
| Already closed | "October 2026 is already closed." |
| Opening Balances not confirmed | "The Opening Balances are not confirmed. Confirm them first, then close the month." |
| Records without an entry | "3 record(s) dated in October 2026 are waiting for their Journal Entry. Post them first, then close the month." |
| Health check not clean | "The books and their records differ in 2 place(s). Resolve them first, then close the month." |
| Reconciliation missing or unmatched | "The reconciliation of Hodan Towers as at 2026-10-31 is not matched. A month is not closed over a mismatch." |

**Re-opening:**

| When | Sentence |
|---|---|
| No reason | "Give a reason for re-opening October 2026" (the words of `opening-balances.service.ts:628`) |
| Not the latest closed month | "Re-open November 2026 first. Months are re-opened latest first." |
| Not closed | "October 2026 is not closed." |

**Three existing acts that must now refuse while a month is closed**, because each one re-posts
history on its original date:

| Act | Sentence |
|---|---|
| Changing the System Start Date (`books-start-change.service.ts`) | "10 month(s) are closed, through 2026-10-31. Re-open them first, then change the date." |
| Re-opening the Opening Balances (`opening-balances.service.ts:617`) | "The Opening Balances are dated in a closed month. Re-open the closed months first." |
| Re-posting on the original date (`reverseOnOwnDate`: `account-opening.service.ts:120`, `:147`; `services/financial/supplier-utility-repost.service.ts:144`, `:259`) | "This change would re-post entries dated in October 2026, which is closed. Re-open October 2026 first." |

**One naming point, yours:** the existing refusals say "Books Start Date" and the screen says
"System Start Date" (the guide agent's finding 8). The new sentences should use whichever you rule.

## 4. Re-opening

**A close is withdrawable**, in your three words: it is never edited; it is taken back by an
explicit act, and the original stays readable.

**The re-opening itself is neither** — and rightly. It is history. It ends only when the month is
closed again, and that is a new row, not an edit of the old one.

What you have already ruled about taking things back, and how each lands here:

| Your ruling | Here |
|---|---|
| "If it must be undone, it is **reversed and visible**, never removed." (17:50, item 5) | The close row is never deleted. A re-opened month shows both: closed by whom and when, re-opened by whom, when and why. |
| "One explicit adjustment, dated, with a reason … visible for ever, rather than quietly corrected." (the $52,000) | Re-opening takes a required reason. The shape exists: re-opening the Opening Balances (`opening-balances.service.ts:617`) and its "Re-opened before" list on screen. |
| A restatement "would rewrite closed books of a live client." | That is the act a re-open permits. So **what moved while it was open must be recorded**: on closing again, the new trial balance is stored beside the old one, and the difference per account is printable. This costs little, because both snapshots are already stored. |

**Who may:** today, any company Admin. The accounting routes are mounted on the admin router only
(`routes/admin/accounting/Accounting.Routes.ts`, the comment above the router); a Building Manager
cannot reach the books at all.

**The question that is yours:** may the person who closed a month re-open it? The system has one
precedent for "no": nobody clears their own double-sale hold (specification 4.6.3, R7-SA-3). A company with one
Admin could then never re-open. I have measured **any Admin, reason required, recorded for ever**; a
second-person rule adds about 2 hours and needs your word on the one-Admin company.

**Latest month first, one at a time.** To change March, you re-open October, September … March, each
with its reason. That is deliberate friction, and it is the cheap version: no cascade to build.

## 5. Hours, with the reasoning

| # | Piece | Hours | Why that many |
|---|---|---|---|
| 1 | The close record in the schema, and the read "closed through which day" | 1.5 | one model, one helper |
| 2 | The pure rule and the month's last instant in the Company's zone, with tests on the zone boundary | 2 | Mogadishu's midnight is 21:00 UTC; the Books Start Date already failed review on exactly this (ledger review F2) |
| 3 | The backstop in `writeEntry` and the extension of `assertBooksOpenFor` | 2 | two sites; 31 callers inherit the second |
| 4 | The three history re-posting acts refuse, each with its sentence | 1 | section 3's last table |
| 5 | **Front-door refusals on the paths that post without `assertBooksOpenFor`** | 9 | about twelve: rent invoice create / edit / cancel, owner top-up, owner payout, the four payroll postings, the levy run, deposit settlement and refund, manual journal and its reversal, the two opening-figure edits. **Each must refuse before its document is saved.** About 45 minutes each with its test |
| 6 | The close itself: five conditions, the snapshot, the re-open, four routes | 6 | every condition is an existing read |
| 7 | Its tests | 4 | each refusal in section 3, by name |
| 8 | The closed-month check: recompute each closed month, compare with its snapshot, alarm on a difference; a row on the health check | 3 | this is the gate that proves the lock held |
| 9 | Golden master, harness and the standing gates re-run; the one-writer pin | 2 | |
| 10 | Review by someone who did not write it, and the fixes | 6 | it is a money change; your rule |
| | **API** | **36.5** | |
| 11 | Web: the close on Account balances — status, the five conditions with their links, the confirm, the list of closed months, the re-open dialog with its reason | 6 | the health panel and the re-open dialog both exist to copy |
| 12 | Web: "Closed through …" on the three statements | 1.5 | |
| 13 | Web: refusals reach the person; harness baseline | 1.5 | the API's sentence is already what the toast shows |
| | **Web** | **9** | |
| 14 | The Admin guide's screen and its capture | 1.5 | the guide currently says "weli laguma dhisin" |
| | **Total** | **47** | |

**Where the number is soft.** Row 5. I counted the files that post without the front-door check
(`levy-run`, `owner-money`, `payroll-money`, `owner-postings`, `stock-postings`, `shop-postings`,
`accounting.service`, `account-opening`, and the invoice paths of `rent-postings`). **I did not read
each to see whether its document and its posting are already one transaction.** Where they are, the
backstop is enough and the row shrinks; if most are, row 5 is 5 hours, not 9. If one of them hides a
second un-transacted pair like the invoice's, it grows. **Call it 43 to 52.**

### The smallest useful first version: 30 hours

Cut, and what each cut costs:

| Cut | Saves | What you lose |
|---|---|---|
| The stored trial balance and the closed-month check (row 8, part of 6 and 7) | 5 | "Closed" becomes a date that is believed, not checked. **I would not cut this**: it is the planted failure in section 6. Listed because it is the largest single saving. |
| Conditions 3 and 4 — nothing waiting, health check clean | 3 | A month can be closed while the books disagree with their records. The lock still holds. |
| The three statements' "Closed through" line (row 12) | 1.5 | Nothing wrong is shown; a true thing is not shown. |
| The guide screen (row 14) | 1.5 | It moves to the guide's part two. |
| The per-account difference on closing again (part of 6 and 11) | 2 | A re-open still records who and why; it stops recording *what moved*. |
| Web reduced to one button, one dialog, one list | 4 | No checklist: the person learns a condition failed from the refusal sentence. |

That is 17 hours off: **30.** It keeps the lock, the order, the reason on re-opening, condition 5
(the specification's own) and condition 2.

**My recommendation if you take the cut:** keep the snapshot and the closed-month check and drop the
other five. **35 hours.** A lock nobody can test is the fourth gate hole.

## 6. The planted failures

Three gates, so three plants. Each ships with its gate, per your new rule.

**1. The lock — a run-time gate.** Close October in a test company. Then, through the real routes:
record a payment dated 15 October; edit an October expense; cancel an October invoice; post a manual
journal dated 31 October. **Each must be refused with section 3's sentence, and each must leave
nothing behind** — no payment row, no cash movement, no journal entry. The last clause is the
plant's point: a refusal that arrives after the document was saved would pass a lazier test.

**2. The one writer — a build check.** Today there is exactly one `journalEntry.create` in non-test
source. Plant a second, inside `src/services/books/` itself, that writes an entry without the gate:
**the build must fail and name the file.** The existing pinned check does not cover this —
`src/architecture/money-writers.ts:23` deliberately leaves `JournalEntry` and `JournalLine` out — so
this is a new pin, about an hour, inside row 9. I did not verify whether the area-ownership test
already stops a second writer *outside* Books; the plant belongs inside Books, where that test
cannot see it.

**3. The closed-month check — the one that catches what the other two missed.** Close October.
Write one journal line dated 20 October **straight into the database**, round the writer. **The
check must say FAIL, name October, name the account, and give the difference.** Then a second plant:
move an existing October entry's date into November. Same demand.

If plant 3 ever stops failing, a closed month can change and nobody is told.

**And one for the close's own conditions:** make a Cash & Bank balance differ from its ledger
account by two cents, then try to close. **The close must refuse.** (Two, not one: the health
check's tolerance is one cent, `services/books/financial-statements.ts:386`.)

## What I would ask you before a line is written

1. **Cancelling in a closed month: refused (re-open first), or allowed with the reversal dated
   today?** I measured "refused". "Allowed" is what the specification describes for levy payments
   (3.9.2) and it is P1-M5's contra rows — the 10–15 days.
2. **May the closer re-open?** (section 4)
3. **"Books Start Date" or "System Start Date"** in the sentences.
4. **Is a month the only period?** I measured calendar months in the Company's zone. A year-end
   close is not in this number; the Balance Sheet already computes "Profit of earlier years" on the
   fly and needs no closing entry.

Built by the month-close measuring agent (a Claude Code subagent), on Fable 5.2 (`claude-fable-5-2`).
