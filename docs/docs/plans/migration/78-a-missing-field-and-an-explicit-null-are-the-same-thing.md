# 78 — Normalise the data: a missing field and an explicit null are the same thing

**The ruling (owner, 5 Dec — RUN.md §4):** fix this in the DATA, once, not in 28 queries.

**The defect class.** On MongoDB a Prisma filter `{ field: null }` compiles to `$eq: null`, which
does **not** match a document whose field is ABSENT. After migration that column is NULL and
PostgreSQL **does** match it. So every `: null` filter over ragged data answers differently on the
two engines. F11 (`BROKEN-81-CAUSES.md`) is one instance, found only because a plant created a
missing `buildingId`: `/admin/reports/occupancy` answered total **48 on Mongo, 49 on PostgreSQL**.

**Measured on `sukaan_b23_test`, 5 Dec** (`mongosh`, read-only):

| | field-sites | documents |
|---|---|---|
| optional **id** fields with a missing value | 24 | 269 |
| optional **non-id** fields with a missing value | 50 | 668 |
| **total ragged** | **74** | **937** |

Explicit nulls across the whole fixture: **3**. The legacy Mongoose code omitted fields rather
than nulling them. Worst sites: `Unit.propertyId` 42 of 48, `Tenant.userId` 29 of 32,
`Expense.unitId` 19 of 20, `Invoice.notes` 60 of 93, `Unit.serviceChargeOverride` 46 of 48,
**`Ownership.endDate` 42 of 48**.

**Why the scope is every optional field, not only ids.** `endDate: null` is a live predicate at
four sites — `mandate.service.ts:267`, `auto-invoice.service.ts:72`,
`bulk-invoice-generate.service.ts:240`, `occupancy.service.ts:229` — and **two of those are
invoice-generation money paths**. The code holds **28** `: null` filter sites and **29** `isSet`
sites (the MongoDB-only operator that is correct for Mongo and throws on PostgreSQL).

**Why normalising beats patching:** one backfill fixes all 28 filter sites without editing any of
them, and makes the 29 `isSet` clauses unnecessary. Patching leaves the data ragged, so the next
query on any of the other ~46 ragged fields reintroduces the bug — and **no sweep can catch it,
because the broken form contains nothing to grep for.**

## What to build

1. **Enumerate from the SCHEMA, not from a sample.** The 5 Dec measurement read field names from
   up to 60 documents per collection, so a field absent from *every* sampled document was not
   seen: the true list is **every optional scalar in `schema.prisma`**, intersected with the
   collections. Report the difference between the schema list and the 74 measured sites — a field
   missing from all documents is the dangerous case, not the safe one.
2. **One idempotent, reversible backfill**: write explicit `null` where an optional field is
   absent. A re-run must write 0. A `-down` script must exist, and must restore the measured
   before-state exactly (prove it on a copy, both directions).
3. **Prove response-neutrality where it is claimed.** Prisma already returns `null` for a missing
   field, so a RESPONSE changes only where a `: null` filter or `isSet` is involved. Prove it:
   re-run one lane with no such filter and show its comparator bodies byte-identical before and
   after; then re-run the affected lanes (occupancy, mandate, invoice-generation reads) and show
   the intended change and nothing else.
4. **Run order:** dry-run, then a LANE COPY, then the shared fixture — never the shared fixture
   first. Per-field before/after counts committed, plus an EJSON backup and the sha256 of every
   collection the backfill does not claim to touch (the Phase 0 step-8/9 precedent).
5. **Then simplify:** delete the `isSet` clauses the backfill makes redundant, proven by a harness
   boot plus the affected lanes' runs — not by `tsc` alone.
6. **Then release ticket 77's hold**: re-run the admin-reports lane and show
   `/admin/reports/occupancy-vacancy` and `/admin/reports/occupancy` agreeing, 49 of 49, with the
   building-less Unit counted on both engines.

**Blocked by:** nothing. **Blocks:** ticket 77's hold, ticket 79's one-line fix, and any Phase 2
write that filters an optional field.

## Acceptance criteria

- [ ] Schema-derived list of optional scalars committed, with its difference from the 74 measured
      sites explained field by field
- [ ] Backfill idempotent (second run writes 0, proven) and reversible (down script restores the
      before-state on a copy, proven both directions)
- [ ] Per-field before/after counts, EJSON backup, and untouched-collection sha256s committed
- [ ] Response-neutrality proven on an unaffected lane (bodies byte-identical) and the intended
      change proven on each affected lane
- [ ] Redundant `isSet` clauses deleted; harness boots; affected lanes PASS twice from nothing
- [ ] Ticket 77's hold released with the occupancy route agreeing 49 of 49 on both engines
- [ ] `node scripts/coverage-across-refs.mjs` quoted with its ref, delta attributed with unmerged
      branches set aside
