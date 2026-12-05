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

## The schema-derived enumeration (criterion 1, done 5 Dec — and it corrects the numbers above)

`apps/api/scripts/m2/audit-optional-scalars.mjs` takes every optional scalar out of
`schema.prisma` (resolving collection names through `@@map`) and asks MongoDB per field how many
documents lack it. Read-only; verdict is the exit code. Run and committed:
`docs/docs/findings/M2-optional-scalar-audit-1205/optional-scalar-audit.json`, **exit 0**.

| | sites |
|---|---|
| optional scalars in `schema.prisma` (126 models) | **754** |
| measured (collection exists and holds documents) | 487 |
| fully present — no document lacks the field | 240 |
| **RAGGED** — some documents lack it | **78** (1738 documents) |
| **ABSENT FROM EVERY DOCUMENT** | **169** |
| in a collection with 0 documents | 267 |

**The sample undercounted, and the part it could not see is the dangerous part.** The 5 Dec
measurement reported 74 ragged sites and 937 documents; the schema-derived audit finds **78 and
1738**. More importantly it finds **169 sites absent from EVERY document** — invisible to any
sampling, and the WORST case rather than a safe one: there, `{ field: null }` matches **nothing**
on MongoDB while after migration the column is NULL in **every row** and PostgreSQL matches
**all** of them. The ragged case loses some rows; this case inverts the filter completely.
Examples: `Company.taxNumber`, `Company.domain`, `UtilityCompany.email`,
`CompanySettings.smtpHost`.

**So the backfill's scope on this fixture is 78 + 169 = 247 field-sites**, not 74. The 267 sites
in empty collections carry no documents to normalise today, but the same divergence arrives with
their first row — the backfill must therefore be a step that can be re-run, not a one-off, and
its idempotency is what makes that safe.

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

- [x] Schema-derived list of optional scalars committed, with its difference from the 74 measured
      sites explained field by field — `scripts/m2/audit-optional-scalars.mjs`, exit 0, and the
      section above
- [x] Backfill idempotent (second run writes **0**, proven) and reversible (down script restores
      the before-state on a copy, proven both directions: the round trip is **byte-identical across
      all 85 collections**) — `prove-backfill-roundtrip.sh` PASS, 17 exit codes, and
      `judge-backfill-roundtrip.mjs` exit 0 with all twelve claims holding
- [x] Per-field before/after counts and untouched-collection sha256s committed — **51 of 51**
      claimed collections changed, **0 of 34** unclaimed collections changed, exit 0.
      **EJSON backup: NOT TAKEN, and not needed yet** — nothing has been written to
      `sukaan_b23_test`; the backup is the first step of the shared-fixture run
- [x] Response-neutrality proven on an unaffected lane (**166 of 166 bodies byte-identical** on
      m2-hrm-branches, whose data the backfill changed by 8349 field-writes) and the intended change
      proven on the affected lane (m2-admin-reports, four arms, the red control taken first)
- [ ] Redundant `isSet` clauses deleted; harness boots; affected lanes PASS twice from nothing —
      **the lane half is done** (m2-admin-reports and m2-hrm-branches each PASS twice from nothing,
      harness booted on both sides in each arm); **no `isSet` clause is deleted**, and F16 is the
      measured reason why: where the sibling arm is `false` rather than `null` the arm has to be
      REPLACED, not deleted, and the deletion belongs with the shared-fixture run
- [x] Ticket 77's hold released with the occupancy route agreeing **49 of 49** on both engines —
      `totals {total 49, occupied 33, vacant 16, occupancyRate 0.6735}` and **5** building rows on
      both sides, 49 rows on both for occupancy-vacancy, quoted from the dumped bodies
- [x] `node scripts/coverage-across-refs.mjs` quoted with its ref, delta attributed with unmerged
      branches set aside — **COVERED 448 -> 449 of 452**, both figures taken in a throwaway
      `clone --single-branch --branch main --no-tags` so that "main alone" means main alone
      (`docs/docs/findings/M2-ticket78-backfill-1205/gate/`, exit 0 both times). The delta is +1
      and fully attributed: `/admin/reports/occupancy-vacancy` comes out of the holds (4 -> 3), and
      `/admin/reports/communication/sms-by-building` moves from owner-ruled (9 -> 8) to answering
      identically (443 -> 444), net 0. **The gate reads `held-routes.json` from the WORKING TREE,
      not per ref** — fetching the branch without checking it out still reported 4 of 4 held and
      COVERED 448.

## What this ticket measured that its own text had wrong (5 Dec 2026)

1. **The scope is 8438 field-writes, not 1738.** The 169 absent-from-every-document sites carry
   **6700** documents; the text counts only the ragged ones.
2. **The fixture holds 16 explicit nulls over the 247 sites, not 3 over the whole fixture.** That is
   why the down script is a **journal of `_id`s** and not the rule "unset every optional scalar that
   is null": the rule would unset those sixteen and hand back a database that was never there.
3. **The plant has to run BEFORE the audit.** `Unit.buildingId` is FULLY PRESENT in
   `sukaan_b23_test`, so in an unplanted audit it is not in scope — and it is the one site F11 turns
   on. The order in `retake-with-backfill.sh` is plant, audit, backfill, for that reason.
4. **"The 29 `isSet` clauses become unnecessary" is false for one of them, and it is a money
   filter.** `notTrue`'s MongoDB arms are `{ f: false }` and `{ f: { isSet: false } }`; an explicit
   null matches neither, so the backfill *removes* 90 of 90 `FinancialPayment` rows from four money
   paths on MongoDB — 157 undeclared differences, MongoDB 0 against PostgreSQL 60882.3. Cause
   **F16**, fixed in this change with a null arm on both engines plus a syntactic gate. An arm like
   that is REPLACED, never deleted.
5. **The backfill also fixes an owner-ruled MongoDB PANIC.** A `groupBy` by `SmsMessage.buildingId`,
   absent from 1 of 1 documents, answers 500 on MongoDB and 200 on PostgreSQL (issue #32, ruled (a)
   on 2 Dec). With the explicit null it answers 200 on both, and the lane's last five declared
   classes go stale — so m2-admin-reports now declares nothing at all. A `groupBy` by an optional
   field is an absence test too, and it was being carried as an owner ruling rather than as a defect
   (ticket 85).
