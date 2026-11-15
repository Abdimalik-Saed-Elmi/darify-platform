# Ruling D: two processes re-posting one company's supplier bills

Built 15 November 2026, 13:05 to 13:20, as Phase 1 item 1. **Not landed** until the gates below
are run as a set.

> "Correctness must not depend on the deployment running one process. 'Today we run one' is true
> until the day someone scales it, and on that day nobody re-reads this decision. A supplier
> balance that can be left wrong with no alarm is worth four hours whatever the topology is today."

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

**Against the in-memory client** (`supplier-utility-repost-guard.b21.test.ts`, 6 tests), in the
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

**Against a real mongod** (`repost-guard.mongo.test.ts`, 3 tests), because the design rests on a
guarantee the fake only imitates:

- two transactions claiming **one** Company's guard: one commits, the other is refused with a
  WriteConflict, and exactly one claim lands;
- two transactions claiming **two** Companies' guards both commit — one Company never blocks
  another;
- **the loser's whole transaction is lost, not just its claim** — the work it protects never
  reaches the database, which is why the claim is written first.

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
| Full suite, live Mongo and the golden master | Run as a set before landing |
| **Ledger review** | Required by the ruling; run on this change |
