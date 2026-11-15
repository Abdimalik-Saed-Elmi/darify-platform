# Ruling D: two processes re-posting one company's supplier bills

Built 15 November 2026, 13:05 to 13:20, as Phase 1 item 1. **Not landed** until the gates below
are run as a set.

> "Correctness must not depend on the deployment running one process. 'Today we run one' is true
> until the day someone scales it, and on that day nobody re-reads this decision. A supplier
> balance that can be left wrong with no alarm is worth four hours whatever the topology is today."

## The ledger review found my own account of this wrong, and two harms I had introduced

The review the ruling requires was run before this was committed, and it is the reason the section
below says what it says. **Three things it caught, all of them mine:**

1. **My premise was wrong (F2).** I wrote that two runs could post twice "with no alarm". They
   could not: `JournalEntry.postingKey` is unique, and a reversal updates the original entry's own
   document, so a double post and a double reversal were both already impossible. What two runs
   really produced was **duplicate-key failures that each raised the books alarm and left the
   re-post due** — noise and waste, not silence. The guard turns that into a clean conflict the
   runner retries. That is still worth having, and it is still what the ruling asks for, but the
   claim to make for it is this one. This is the second time in two days I have stated a cause in
   the same confident voice as a measurement; the file and this brief now say what is true.
2. **My test proved almost nothing (F1, a MUST-FIX).** The reviewer re-ran my concurrency test
   with the guard stubbed out: **every ledger assertion still passed.** The in-memory client
   detects a conflict only at commit and conflicts on any overlapping write, so the property the
   design rests on is invisible to it. The tests are rewritten below, and the file now says in its
   header what it cannot prove and where that is proved instead.
3. **I introduced two new harms.** A lost claim raised an M4 alarm **per invoice** — on a company
   with 800 invoices and two processes, hundreds of alarm rows that mean nothing, on the very
   screen ruling B had just built (F5). And an unwrapped throw from the claim or the stamp would
   **abort the whole books catch-up** for that company — every waiting invoice, payment, expense
   and owner payout left unposted because one small document could not be claimed (F6). Both are
   fixed: a contention is counted and logged, never alarmed, and it suppresses the stamp exactly as
   a failure does; and neither the guard's making nor the stamp can throw past the re-post.

Also fixed from the same review: the counters were being added up inside the retried transaction
body, so a rolled-back attempt was counted (F9); a missing guard document wore the retryable
error's clothes although nothing in the retry loop re-creates it (F7); the maker was typed as a
transaction client when it must never be given one (F8); the architecture rule passed with either
claim deleted (F13); and the Tenants figure in the same batch still disagreed with Occupied and
Vacant because those exclude units outside Property Management and it did not (F14).

**What the review cleared explicitly:** the claim is in the right place (nothing that the posting
decision reads escapes it); the per-invoice failure path is right (atomic, alarmed, stamp
suppressed); Brief 18's lost-update fix is intact in both directions; nothing else writes the
guard; and no non-negotiable is touched — no journal line altered, no fund mixed, no money field
added, nothing deleted.

## What was unprotected, exactly

The Supplier-utility re-post (`repostSupplierUtilities`) walks a Company's Invoices and, for each,
**reverses the journal entry on its own date and posts it again** with the Supplier's share, then
does the same for that Invoice's Payments. Each Invoice is its own transaction.

Two guards already existed, and neither covers two processes:

- The version stamp at the end is conditional on the number the run read (Brief 18), so a Supplier
  or buying rate changing mid-run is not stamped over, and a second run's stamp is refused.
- The transaction runner retries a write conflict.

**What was missing is anything stopping two runs from walking the same Invoices at the same time.**
Two transactions that each read an Invoice's entry before either committed could each reverse what
they saw and post again — and the Supplier's balance is left holding whatever the interleaving
produced, with **no alarm**, because each run believed it had done the right thing. That is the
owner's sentence word for word: a supplier balance left wrong with nothing raised.

## The fix: the database's own guarantee, not a lock

One document per Company, `books_repost_guards`, its `_id` the Company's id. Every transaction of
the re-post writes it **first**. Two transactions that write the same document cannot both commit:
the loser gets a write conflict, its runner runs it again on a fresh snapshot, and there
`syncJournalEntry` sees the entry the winner committed, finds nothing differs, and posts nothing.

**Why not a lease with a timeout.** A lease has to be released, and a process that dies holding one
leaves a Company unable to re-post until a human or an expiry clears it. A write conflict has no
holder and nothing to expire. This is the same shape, and the same reasoning, as pm's
`UnitLettingGuard` (brief 15 C) — the house already decided this question once.

Three calls:

- `ensureBooksRepostGuard(db, companyId)` — idempotent, **outside** any transaction, so the write
  inside one is always an update of an existing document, which is what reliably conflicts.
- `claimBooksRepost(tx, companyId)` — the first write of each per-Invoice transaction.
- the same claim inside the final stamp transaction, so the whole re-post is one shape.

`BooksRepostConflict` carries `code: "P2034"`, which is what `isRetryableWriteConflict` reads, so
the runner treats it as a conflict to retry rather than a failure to alarm.

## Proved twice, because one proof was not enough

**Against the in-memory client** (`supplier-utility-repost-guard.b21.test.ts`, 6 tests) — and its
header now states plainly that it cannot see the fast-fail property, only that every transaction
writes the guard, that a contended run does not alarm, and that the counters report committed work
— in the
world the existing supplier-utility suite uses — an Invoice of rent 300 plus 100 kWh at 0.40, paid
in full, posted before the Provider had a Supplier, so the re-post has to move Blue Sky's 33:

- every transaction of the re-post claims the guard (version = invoices + 1, the stamp included);
- `ensureBooksRepostGuard` is idempotent and leaves exactly one document;
- **two re-posts running at the same time leave the books exactly as one does**: Utility Income 7,
  Owed to Suppliers 33, Uncollected 0, **two reversals and not four**, and `a.invoices +
  b.invoices === 1` — the work was done once, not twice;
- neither run fails and **no alarm row is written**: a conflict is retried, not swallowed;
- a run started after the first has finished finds nothing due and does not even make the guard;
- a claim with no guard document is a P2034 / 409, the retryable kind, not a silent skip;
- one Company's guard is not another's.

**Against a real mongod** (`repost-guard.mongo.test.ts`, 4 tests), rewritten after the review
because the first version drove the raw driver and never called this code at all — it proved a
MongoDB property, not that we obtain it. Every case now goes through `claimBooksRepost` inside
`withCashAndBankTransaction`, which is how the re-post uses it:

- two runs claiming **one** Company's guard: both end correct, and the bodies are entered more
  times than there are runs — the conflict is real, surfaced through Prisma's `updateMany` and
  recognised by `isRetryableWriteConflict`;
- **a transaction whose snapshot predates the winner's commit cannot claim after it** — the case
  the design's own sentence rests on, and the one the first version missed;
- two Companies do not block each other: no conflict, no retry;
- the work a lost claim protects moves once per **committed** run, not once per attempt.

## One pinned architecture rule had to change, and what it still guarantees

`brief17-p21-slice7.test.ts` pinned the stamp's exact source text —
`run((tx) => stampSupplierUtilityVersion(tx, settings.id, settings.utilitySupplierVersion))` —
to hold two earlier guarantees: the stamp runs inside the re-post's transaction runner, and it
carries the version read at the top. The claim now sits in front of it inside the same
transaction, so the shape is `run(async (tx) => { claim; return stamp; })`. The rule now asserts
both of those guarantees **and** the claim, rather than one literal line. Nothing it protected was
dropped: pm still writes nothing of `BooksSettings`.

## Gates

| Gate | State |
|---|---|
| `npx tsc --noEmit` | Clean |
| The 6 in-memory tests | Pass |
| The 3 real-mongod tests | Pass (run against a local mongod, in their own database, dropped after) |
| `npx vitest run src/architecture` | 163 passed, with the pinned rule updated as above |
| Full suite | **2420 passed**, 0 failed |
| `node scripts/business-day-zones.js` | 81 passed |
| PM route characterisation | 448 routes, unchanged |
| Live Mongo and the golden master | Run as one set with K and A before landing |
| **Ledger review** | Run, and its findings fixed — see the top of this brief |
