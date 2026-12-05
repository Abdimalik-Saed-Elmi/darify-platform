# 89 — Every place that tests for a field's ABSENCE, judged against a fixture that no longer has any

**Numbered 89, and the renumber is itself a finding.** This ticket was written as 83; PR #66 merged
a different 83 and 84 while it was being written, so it became 85; and it merged into main AS 85 —
while **ticket 85 was already spoken for by something else**. Three merged documents name ticket 85
as the owner of the by-name text-collation band: `64-text-collation-matches-mongo.md`,
`87-the-insensitive-refusal-does-not-walk-nested-not.md`, and `scripts/held-routes.json`'s own
PR-#68 paragraph ("the band is TICKET 85's, taken separately"). So main briefly held one number
meaning two subjects, with the file about one of them and three citations about the other — which is
exactly the class main's **ticket 83** exists for, a citation that resolves to the wrong thing.
This file moves to **89**, the band keeps **85**, and **ticket 85 now has no file**: the band's
owning ticket was referenced into existence by two other tickets and never written. That is worth
someone's attention and it is not this ticket's to fix.

**The lesson, measured three times in one day:** ticket numbers here are allocated by whoever merges
first, and a number is not yours until it is on main — nor even then, if somebody else's prose got
there first.

**Opened by:** ticket 78, 5 December 2026, out of cause **F16**
(`docs/docs/findings/BROKEN-81-CAUSES.md` §9). **Blocked by:** nothing.
**Blocks:** nothing today; it blocks the SECOND time ticket 78's backfill runs on data nobody
re-swept.

## Why this exists

Ticket 78's backfill writes an explicit `null` into every optional scalar that no document holds.
That makes `{ field: null }` mean the same thing on both engines — the whole point of it — and it
**breaks every predicate whose arms enumerate ABSENCE instead of null**. F16 is the measured
instance: `notTrue` offered MongoDB `{ f: false }` and `{ f: { isSet: false } }`, an explicit null
matched neither, and **90 of 90 `FinancialPayment` rows left four money filters** while PostgreSQL
kept them — 157 undeclared differences on three admin money reports, MongoDB answering **0**
against PostgreSQL's **60882.3**.

**The defect has nothing to grep for in its broken form, because the code does not change.** The
data does. That is why F16's fix shipped with a gate rather than only a patch:
`apps/api/scripts/m2/sweep-isset-without-null-arm.mjs` reads the TypeScript AST of `src/` and
refuses any `{ isSet: false }` arm in an `OR` array with no sibling arm selecting the same field as
null (exit 1 before the fix, naming the one offending site and nothing else; exit 0 after).

**That gate's reach is one shape in one directory, and this ticket owns the rest of it.** The same
test-for-absence is also written as:

- a raw `$exists: false` or `$exists: true` in an aggregation pipeline or a `$runCommandRaw`;
- a **partial index filter** — which is exactly how **F14** happens: `isDeleted: false` in a
  `partialFilterExpression` over a collection with no `isDeleted` field, and a unique index over an
  empty set;
- `in`/`notIn` arms built from a list that cannot contain null;
- a `groupBy` by an optional field. (Ticket 78 measured this one from the other side: the backfill
  **fixed** a live-MongoDB panic. `communication-report.service.ts` groups
  `prisma.smsMessage.groupBy({ by: ["buildingId", "status"] })`, the fixture's one `SmsMessage`
  lacked `buildingId`, and `GET /api/v1/admin/reports/communication/sms-by-building` answered
  **500 on MongoDB against 200 on PostgreSQL** — issue #32, owner-ruled (a) on 2 Dec. With the
  backfill applied the same route answers **200 on both**, and the lane's five declared classes go
  stale. So a `groupBy` by an optional field is an absence test too, and this one was being carried
  as an owner ruling rather than as a defect.)
- the same shapes in `scripts/` — a migration or measurement script that counts "how many lack
  this" and is re-run after a backfill answers 0 and reports success.

## What to build

1. **One sweep over the whole repository, not only `src/`**, finding every syntactic test for a
   field's absence, with the shape and the file named. Three search shapes that must agree, the
   `sweep-inline-isset.mjs` precedent.
2. **Each site classified by MEASUREMENT, not by reading**: after ticket 78's backfill, does the
   site still select what it was written to select? A site whose answer moves is a defect; a site
   whose answer does not is recorded as swept.
3. **The partial-index arm is ticket 81's**, and this ticket must not duplicate it — but the sweep
   has to FIND it, or the sweep is not a sweep.
4. **Retire the owner ruling the backfill makes moot**, or say why it stands:
   `scripts/owner-ruled-differences.json` registers `/api/v1/admin/reports/communication/sms-by-building`
   and its manager twin under issue #32 as "live MongoDB panics; PostgreSQL keeps working". Ticket
   78 measured the admin mount answering 200 on both sides after the backfill. **Only the owner
   retires an owner ruling**; this ticket brings the measurement and asks.

## Acceptance criteria

- [ ] A repository-wide sweep for absence tests, exit-code verdict, report committed
- [ ] Every site it finds either measured unchanged under the backfill, or fixed, or owned by a
      named ticket
- [ ] `sweep-isset-without-null-arm.mjs` folded into the new sweep or kept and cited, not quietly
      superseded
- [ ] The issue-#32 ruling either retired by the owner with ticket 78's measurement cited, or its
      standing restated

**A note from main, merged the same day.** Ticket 84 asks every plant for a POSITIVE refusal of
the shared fixture rather than a comment about an absent environment read. Ticket 78`s backfill and
its down script already have that shape — they refuse port 27017 and a database named
`sukaan_b23_test` whatever URI they are handed, unless `SUKAAN_BACKFILL_ALLOW_SHARED=yes` appears
on the command line — and it is offered here as the pattern, not as ticket 84`s answer.
