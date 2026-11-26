# M2 `manager/reports` — 23 compared, 13 identical, 10 to a reviewer

**Worker** `m2-reports-manager` · branch `m2-reports-manager` from `main` at `3a710496` ·
mongod `27222` (replica set `m2rm`) · PostgreSQL `m2_reports_manager_pg` · harness `4711`/`4712`.
Every number below is copied from a file in git, named beside it. The evidence directory is
`apps/api/scripts/m2/evidence-reports-manager/` (written `E/` below).

## The headline

`E/verdict/comparator-report.json`, taken `2026-11-26T04:48:18.469Z`, verdict **PASS**, exit **0**
(`E/verdict/exit.txt`), the two channels asserted to agree. **A declared difference is not a pass**,
and ten of these routes carry one.

| | routes |
|---|---|
| **compared** | **23 of 23** (`E/verdict/route-table-vs-inventory.json`: served = inventory = compared) |
| **UNREACHED** | **0** |
| identical | **13** — split below, because a combined count is a lie |
| declared → reviewer | **10** |

**The 13 identical, split by what each comparison actually carried**
(`scripts/m2/classify-identical-from-dump.mjs`, `E/verdict/identical-by-substance.txt`):

| | n | routes |
|---|---|---|
| **answered on non-empty 200s on both sides — reviewer-free** | **8** | `tenant-statement`, `tenant-history`, `lease-analytics`, `maintenance-summary`, `occupancy`, `occupancy-vacancy`, `outstanding`, `overdue` |
| answered, but **one pointer identical by construction** — NOT reviewer-free | 1 | `account-statement` |
| answered **in part**, on a one-row fixture | 2 | `communication/sms-delivery`, `communication/sms-export` |
| identical **only as a matched error** | 0 | — |
| identical **only because both sides are empty** | 2 | `communication/sms-failed`, `communication/rent-reminder-effectiveness` |

What stands behind each line, so that "8" is not taken for more than it is:

- **Six of the eight carry matched `403/403` refusals as well** — the plan's own negative controls
  (26 of them, all `403/403`), not accidents. Their data comparisons are all non-empty on both sides.
  The older `split-identical-routes.mjs` files these six as "mixed"; its output is kept beside the
  new one (`E/verdict/split.txt`) and the two disagree for the reason in the next bullet.
- **`split-identical-routes.mjs` said 7 reviewer-free and two of the seven were empty.** It calls a
  200 non-empty when its payload is not empty or absent, and a report is never empty in that sense:
  `sms-failed` over no failed message answers `{"rows":[],"pagination":{…"total":0}}`. The new tool
  scores non-zero numeric leaves instead, per comparison, from the dumped bodies.
- **`tenant-history`** has 12 answered comparisons and 2 empty ones; the two empty ones are the
  requests for the building assigned to nobody, where empty is the right answer. Counted answered.
- **`overdue` is compared by MEMBERSHIP, not order** — see the narrowing below.
- **`account-statement`** prints each row's `reference` from `AccountTransaction.referenceId`, a
  polymorphic row id the migration carries **verbatim**. So the PostgreSQL side prints **338 MongoDB
  ObjectIds** and that pointer compares identical *because the migration made it so*. Every money
  figure on the route (debit, credit, running balance, opening and closing balance) is a real
  comparison; the reference is not. *Reviewer's question: after cutover, what does a statement's
  reference column show — and should a user ever have been shown a row id there?*
- **The SMS fixture is one message.** The live source holds 1 `SmsMessage` and 1 `OutboundMessage`,
  no failed message and no rent reminder. Five routes rest on that.

## The ten declared, by cause, each with the reviewer's question

`scripts/m2/expected-differences-reports-manager.json` — 48 classes, 274 members, written by
`declare-differences.mjs` from `difference-reasons-reports-manager.json`, which is matched **per
route** and refuses an unwritten or an unused reason.

**A. `isSet` is a MongoDB-only Prisma filter — 8 routes answer 200 on MongoDB and 500 on
PostgreSQL** (232 members). Site read out of the PostgreSQL side's own stack, per route:

| route | site |
|---|---|
| `dashboard-financials` | `collected-income.service.ts:123,:150`, `dashboard-financials.service.ts:137` |
| `rent-collection` | `rent-collection-report.service.ts:143` |
| `monthly-income` | `monthly-income.service.ts:31` |
| `expense-analysis` | `expense-analysis.service.ts:36` |
| `expenses` | `expenses-report.service.ts:27` |
| `maintenance-costs` | `maintenance-costs.service.ts:40` |
| `building-performance` | `building-performance.service.ts:41,:49` |
| `stock-valuation` | `services/stock/stock.service.ts:164,:165` (hand-typed `isSet`, not the helper) |

Declared, **not fixed**. The sites above are where Prisma **rejected the query**, not where the
operator is written: on most of these routes it arrives through a shared where-builder
(`scopedFinancialPaymentWhere` and the `utils/mongo-filters.ts` helpers), so the edit is in fewer
places than the table has rows and reaches further than this group. *Question: what is the PostgreSQL form of `notTrue` / `nullOrUnset` /
`notCancelled`, and does the migration write NULL or `false` where MongoDB had no field, so that the
ported filter selects the same rows?*

**B. A translated rename the application still queries by its old name — `utility-profit`**
(32 members). `Unknown argument parentCompanyId. Did you mean parentCompany?` at
`utility-profit.service.ts:24`. The same cause the financial-manager lane declared.
*Question: rename back or change the call sites, and what records the pair?*

**C. The old system crashes and the port answers — `communication/sms-by-building`** (10 members).
**500 on MongoDB, 200 on PostgreSQL**: `groupBy({ by: ["buildingId","status"] })` panics the MongoDB
query engine (`PrismaClientRustPanicError: called Option::unwrap() on a None value`) because the
source's one SmsMessage has **no `buildingId` field at all**. PostgreSQL has a NULL and answers.
*Question: is the PostgreSQL answer the intended one, and is the old system patched before cutover?*

**Nine of the ten routes are the money reports.** What M2 can say about the figures of
`dashboard-financials`, `rent-collection`, `monthly-income`, `expense-analysis`, `expenses`,
`maintenance-costs`, `building-performance`, `stock-valuation` and `utility-profit` on PostgreSQL is
**nothing**: the route never answered.

**One declaration reads the clock and expires.** `dashboard-financials` computes its overdue figures
as of *now* and its 12-month chart from *now* (`dashboard-financials.service.ts:81-87,:145`), and
the declared `/data` class pins the MongoDB side's body. It holds until **2026-12-01T00:00Z** — the
month rolls and the fixture's next rent schedule falls due at the same instant. Every other request
in the plan pins its range (`from`/`to`, `month`, `asOf`, `fromMonth`/`toMonth`).

## The money map: 13% of it is a column

`scripts/m2/money-pointers-reports-manager.json`, gate output `E/verdict/money-map-derivation.txt`:

| | |
|---|---|
| numeric pointers in the bodies | **170** |
| found by the derivation, i.e. money that is a column | **22 (13%)** |
| declared **computed money** by hand | **77** |
| declared **not money**, with the reason | **71** |
| unclassified | **0** — the gate refuses to write the map otherwise |
| strings carrying a currency sign | **0**; a wider sweep of all 101 string pointers flagged 2, both read by hand, neither money |

The sibling lanes measured 47% and 51%. A report group is the far end of that scale: **87% of its
numbers are in no column.** Two cautions that belong beside the table:

- **The map is keyed by pointer, not by route**, and `/data/total` is collected income on
  `monthly-income` and a count of requests on `maintenance-summary`. It is tagged money.
- **Nine routes were classified from the MongoDB side alone.** When they are fixed the gate re-runs.

## The plants — in PostgreSQL, on a field a total is computed from

Both went through `scripts/m2/plant-core-manager.sh`: landed by value and by the table checksum
moving, comparator FAIL exit 1, reverted, checksum back **exactly**, clean verdict back (exit 0).

| | `invoice.balance` 175.8 → 175.81 | `financial_payment.amount` 425.8 → 425.81 |
|---|---|---|
| evidence | `E/plant-invoice-balance/` | `E/plant-payment-amount/` |
| checksum | `34a0f8d5…25e8cd` → `f8785217…dd8123` → back | `49f077d5…1582bc` → `b779cdf9…48ef86` → back |
| undeclared differences | **15, all 15 money-tagged** | **18, all 18 money-tagged** |
| on a pointer only the hand classification tags | 12 of 15 | 7 of 18 |

The first reddened `overdue` (`rows/[]/outstanding`, `totalOutstanding`, a bucket amount),
`outstanding` (by lease, by building, total) and `tenant-history /data/balance`. The second reddened
`tenant-statement`'s **running balance (six values)**, its `closingBalance` (0 → -0.01) and
`totalCredit`, plus `tenant-history`'s `totalPaid`. Without the hand classification **19 of the 33**
would have been untagged (`plant-06-undeclared-by-pointer.txt` in each directory).

**What the plants could not show: a one-cent change in PostgreSQL is invisible on the nine routes
that answer 500 there.** `dashboard-financials` sums the same `invoice.balance`; it did not redden,
because it had nothing left to redden.

**The coverage plant** (`E/coverage-plant/`): an N+1th GET on the mounted router → FAIL, exit 1,
`unplanned: ["/api/v1/manager/reports/:buildingId/planted-n-plus-one"]`. **A missing report**
(`E/no-report/`): the runner exits **2**, not 1.

## Order: one list narrowed to membership, and what is paged without a tiebreak

`GET /reports/overdue` is two queries `orderBy: { dueDate: "asc" }` concatenated. Measured, ids
resolved through `legacy_id`: **22 of 22 members in common and 2 of 22 in the same position**
(22 rows on 2 distinct due dates); 14/14 and 1/14; 11/11 and 5/11. Under the ruling of 26 November
the comparison is **narrowed to membership** — sorted by resolved id, then compared record for
record, `reportOrder` not set — and the justification is written on the rule
(`scripts/ab-comparator/rules-reports-manager.ts`). The list is unpaged, so order cannot change
which rows return.

`scripts/m2/find-id-ordered-reads.mjs` over the 26 files behind these routes
(`E/static/id-ordered-reads.txt`): **0** primary-id-ordered, **5** id-tie-broken, **15 with no id
tiebreak**. Paged with no tiebreak, noted separately:

- `communication-report.service.ts:127` — `sms-failed`, `createdAt desc` with `skip`/`take`.
- `tenant-history.service.ts:118` — `createdAt desc, take 20` (the survey counts `skip`, not `take`).
- `occupancy-vacancy.service.ts:62` and `overdue.service.ts:106` — `take: 1` inside an include.
- `account-statement.service.ts:65` — `createdAt desc, id desc, take 1` picks the row the **opening
  balance** is read from. The tiebreak is an id, and ids order differently on the two sides. It did
  not bite on this fixture; it is one tied `createdAt` away from a different opening balance.

## Writes: none measured, one by design

`scripts/m2/measure-all-tables.mjs` before and after the whole 162-comparison pass — **every** table
and collection, not only the declared set: **149 PostgreSQL tables and 53 MongoDB collections, no
row count and no checksum moved** (`E/verdict/tables-diff.txt`, 0 bytes; PostgreSQL's checksums
computed inside PostgreSQL).

**`stock-valuation` is a GET that writes by design**, and this run did not exercise it:
`openLegacyStockItems` (`stock-valuation.service.ts:44-62`) opens a Stock Batch, in a transaction,
for every stocked item with no `stockOpenedAt`. The fixture holds 0 such items, so MongoDB wrote
nothing; PostgreSQL 500s on the query that would find them.

## The migration

`E/migrate/`, gate exit **0** (`gate.rc`): **59 declared tables**, run 1 and run 2 **byte-identical**
on counts and per-table sha256 computed inside PostgreSQL; `legacy_id IS NOT NULL` equals the source
count for every table (3,488 documents; `06-coverage.log`, 0 bytes). Schema: 149 tables, `0002`
52 of 52 (`E/schema/apply-0002-report.json`), 17 partial unique indexes. **110 Floats, each with its
verdict, every scale 1.** Counted, not silent (`migrate-run2.json`): 45 nulled foreign keys (41 of
them `UnitFeeSettings.mandateId`) and 29 polymorphic ids carried verbatim.

Three stock id columns (`StockBatch.itemId`, `StockBatchDraw.itemId`, `StockAdjustment.itemId`) are
polymorphic by `itemKind` and are declared so, as is `OutboundMessage.relatedId`.

## Changes to shared tools, and M1c

- `run.ts`: a `text/csv` body is read as rows, so `sms-export`'s id column resolves; a `resolve-id`
  rule may name several `models`, because `overdue`'s `scheduleId` holds an Invoice id on some rows
  and a RentSchedule id on others.
- `prove-m1c-unmoved.sh`: its two ports are variables (default unchanged).
- **M1c re-proved after those changes**, on this lane's own ports (`E/m1c-unmoved/`): exit 0, PASS,
  lane m1c, 6 routes, 0 uncompared, **142** differences.

## A finding that is not about the port: the manager scope is applied by 13 of the 23 handlers

Thirteen handlers call `managerReportScope` and refuse a building that is not the manager's — 26
refusals, `403/403`. The other ten do not, and the same answer on both sides is still an answer
worth reading (`E/verdict/identical-by-substance.txt`):

- `tenant-history` and `tenant-statement` answer **200 with money** for a tenant whose every lease
  is in a building the manager is not assigned.
- `utility-profit` answers **200 with figures** on MongoDB for the building assigned to nobody.
- `account-statement` and `stock-valuation` are company-wide for a manager, payroll lines included.
- The five `communication/*` reports take any building of the company.

*For the owner: is a manager meant to read these?*
