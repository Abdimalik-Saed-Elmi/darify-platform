# M2 lane `m2-associations`: 16 read routes, 1 December 2026

The MongoDB to PostgreSQL comparator, run on the 16 GET routes of `admin/associations` and `admin/assoc`.

**Verdict: PASS, on both channels, twice.** The verdict comes from the `verdict` field of `comparator-report-run1.json` and `comparator-report-run2.json` (both `"PASS"`) and from the comparator's exit code (both `0`, `run-retake.log`). The runbook `apps/api/scripts/m2/retake-associations.sh` asserts the two agree. The runbook's own exit code was `0` (`run-retake.log`, last line).

A PASS here means every difference is declared by name and content. It does not mean the two databases answer the same everywhere. **Four of the 16 routes do not answer at all on PostgreSQL.** See cause 1 below.

## The four numbers

All four come from `summary.txt`, which `apps/api/scripts/m2/summarise-associations.mjs` computes from the two committed reports and `money-tables.json`.

| | count | from |
|---|---|---|
| routes compared | **16** of 16 | `routeTable.readRoutes` (16) minus `coverage.unplanned` (0) |
| routes identical (zero differences on every request) | **3** | `/associations`, `.../levies/:levyId/notice` (36 requests), `.../levy-payments/:levyPaymentId/receipt` (3 requests) |
| routes with declared differences | **13** | 169 differences in 30 classes (`judgement.classesDeclared`), 0 undeclared (`judgement.unexpected`) |
| routes unreached | **0** | `coverage.unplanned` = `[]`, `coverage.foreign` = `[]` |

Comparisons: 93 per run (`coverage.comparisons`). Money-tagged differences: **0** (`differences[].money`). Stale normalisation rules: 0. NULL legacy ids: 0. Id-resolved rows: 2321.

## What was decided, and why

1. **The source holds no association, so the lane seeded its own copy.** This was measured, not assumed. In `sukaan_b23_test` every `assoc_*` collection is empty and the Company's `assoc` Entitlement is `suspended` (current use `none`). A faithful copy answers `403 MODULE_DISABLED` on all 16 routes on both sides. That is identical and proves nothing. `seed-associations.mjs` wrote an association graph into the **lane's own copy** (never the shared source) through **the application's own write routes**, served from the MongoDB provider:
   - the entitlement switched on by platform staff;
   - 2 buildings attached as associations;
   - a Cash & Bank account of the association's own;
   - 3 budgets, 4 exclusions and 3 levy runs (36 levies);
   - 3 payments, one cancelled by reversal;
   - 1 reconciliation.

   Every request and answer is in `seed-report.json` and `seed.log`. Two levy runs were refused for unowned Units. The seed then recorded exactly the exclusion the refusal's own text asks for, and ran again.
2. **The seed is captured and replayed, not re-run.** The application mints new ObjectIds and timestamps on every write, and those ids are in request names and in declared content. So the seed ran once, and its 285 new or changed documents (25 collections) are committed as `apps/api/scripts/m2/seed-delta-associations.ejson` (sha256 `f1a62759...`). A from-nothing run applies them and reads each one back equal (`seed-delta-apply.txt`). The classes recorded against the first seeded copy matched this run by `membersSha`, which shows the replay is exact.
3. **The harness clock is frozen at `2026-12-01T12:00:00.000Z` on both sides** (`apps/api/scripts/m2/freeze-clock.cjs`, stated in `harness-identities.txt`). Three answers stamp the request time: `generatedAt` on the notice and the receipt, and the arrears `asOf` when none is named. The judge pins a class by content, so a value that moves every run can never be declared stably. With the clock frozen, those 41 differences vanished: the two sides stamp the same instant. The freeze applies only to the harness; the seed and the loads ran on the real clock.
4. **The loader is a lane-owned copy** (`apps/api/scripts/m2/fixture-lane.ts`) of the core-admin retake's `fixture.ts`. Main's shared `ab-comparator/fixture.ts` is untouched. It has two declared additions:
   - **Polymorphic ids**, such as `JournalEntry.sourceId`, are translated when they name a fixture row and carried unchanged, and counted, when they don't.
   - **Ids embedded in strings and Json**, such as `bookRef = "assoc:<id>"`, `postingKey`, `LedgerAccount.uniqueKey` and `LevyRun.plannedLevies[].unitId`, are rewritten id by id.

   The books are read by those strings, so a verbatim copy leaves every association's Book empty on PostgreSQL. That would be a migration artifact, not a product difference. Counts are in `load2-report.json`, e.g. `JournalEntry.bookRef` 40 rewritten and 0 left; `JournalEntry.postingKey` 396 rewritten and 310 left, where the ids left name Invoices and other rows outside the fixture. **This is a finding for the import:** every column that embeds an id needs a rule like this.
5. **The allowlist is derived, not written.** `resolve-id` rules (61) come from `derive-resolve-id-rules.mjs`, which takes the model of each rule out of PostgreSQL by `legacy_id`. `sort-array` rules (9) always carry `reportOrder`, so a sort is never allowed to hide an order change.
6. **Money is checked at table level too, both arms** (`money-tables.json`, `money-tables-undeclared.json`). 15 models and 5881 numeric values were compared exactly, MongoDB row against PostgreSQL row by `legacy_id`. With its declaration withheld the check fails, and with it the check passes; the runbook requires both.
7. **The merge of main and m2-inventory into this branch dropped the closing `return; }` of this lane's block in `postgres-boot/lane-mounts.ts`.** The harness could not compile. The block end is restored, and this evidence was re-taken from nothing afterwards.
8. **Not changed: any product source under `apps/api/src`.** The only edits to shared files are the lane registrations, `lanes.ts` (one import and one map entry) and `postgres-boot/lane-mounts.ts` (two lanes).

## The declared differences, for a reviewer

There are three causes, in `expected-differences-associations.json`, with the reasons in `apps/api/scripts/m2/difference-reasons-associations.json`.

1. **`objectid-shape-refusal-on-postgresql`: 56 differences on 4 routes. THIS IS A PRODUCT FINDING.** `controller/admin/association/AssociationStatementController.ts` tests path ids against `/^[a-f0-9]{24}$/i`, which is the shape of a MongoDB ObjectId. On PostgreSQL, the association statement, the owner statement, the reconciliation list and the unresolved list answer `400 "associationId must be an id"` for every association. **Their money (statement totals, closing balances, the reconciliation's bank, book and cash figures) is never compared over HTTP.** Item 6 covers the tables those figures come from. The fix belongs to the cutover: the id check must accept PostgreSQL ids.
2. **`legacy-id-field-added-by-the-migration`: 91 differences on 4 routes.** Budgets, levies, levy exclusions and levy payments return whole rows, so `legacyId` appears on PostgreSQL. That's an ADR-018 change the migration introduces. It is declared, not normalised.
3. **`order-by-an-id`: 22 differences on 6 routes.** These arrays are ordered explicitly, but by an id or with an id tie-break. An ObjectId sorts by creation time and a surrogate doesn't, so **the order moves while the members don't.** The members were compared one for one by resolved identity and are identical. A reviewer decides whether these orders are frozen answers.

There is also one money-table declaration, in `apps/api/scripts/m2/money-tables-declared-associations.json`. `Account.balance` of Premier Bank is the BSON double `20757.399999999998`, which the application's own MongoDB Prisma client reads as `20757.4`. The check verifies that on every run. PostgreSQL holds `20757.4`, what the product already shows, and the value is on none of the 16 bodies. **A finding for the import:** a BSON-level importer would carry the other double.

## Re-runnability and identity

- **Two loads are byte-identical.** `byte-identical-proof.txt` holds 42 tables of row counts, legacy-id counts and in-PostgreSQL sha256 over `to_jsonb(row)`. `cmp` produced 0 bytes of output, and both loader id maps share sha `662de272...` (2327 rows). The same 42 checksums also equal the exploratory load taken earlier in the session.
- **The verdict is stable.** `stability.txt` shows run 1 and run 2 with the same verdict, coverage and starting point, the same 169 differences by key and content sha, and the same URLs and statuses on every request.
- **Each side's identity was read from its live connection before any request** (`harness-identities.txt`): MongoDB 8.2.5 `m2_associations_mongo` on 127.0.0.1:27301, and PostgreSQL 16.16 `m2_associations_pg` on port 5432.
- **The source copy** was 146 collections, each count read back from the target (`source-copy.txt`). The starting point was asserted equal on both sides before any request, for 41 models (the report's `startingPoint`). The 42nd loaded model, `EntitlementChange`, is left out of the comparator's model list on purpose:
  - No route of this lane reads it, and no id in any answer names one.
  - Naming its raw collection in the lane file would breach ADR-043's append-only gate (`src/architecture/entitlement-change-append-only.test.ts`).
  - It is still loaded, and its table is in `byte-identical-proof.txt`.

## Reproduce

```
bash apps/api/scripts/m2/retake-associations.sh <outdir>
```

Run it from the worktree root, on a running lane mongod (prefix the steps `mongod replset` when it isn't running). The default steps are `dropdbs source seeddelta pgdb ddl lane serve compare compare2 moneytables`. Exit code `0` means it crossed the line, `1` means FAIL, `2` means it could not answer. `seedlive` re-runs the application seed and recaptures the delta, which invalidates the declarations (new ids), so those must then be re-recorded.

Recorded on monorepo main `88e27335`.
