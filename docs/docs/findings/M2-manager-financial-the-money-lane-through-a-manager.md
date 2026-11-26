# M2 `manager/financial` — the money lane seen through a manager's scope

**Worker** `m2-financial-manager` · branch `m2-financial-manager` from `main` at `569ead84` ·
mongod `27212` (replica set `m2fm`) · Postgres `m2_financial_manager_pg` · harness `4641`/`4642`.
Every number below is copied from the artifact named beside it.

## The verdict

`.m2out/verdict4/comparator-report.json`, taken at `2026-11-25T18:33:15.939Z`:

| | |
|---|---|
| verdict | **PASS**, exit code **0**, and the two channels asserted to agree |
| read routes | **28 of 28** compared, **0 uncompared** (`route-inventory.json`, group `manager/financial`) |
| comparisons | 174, built from the MongoDB side's own rows |
| differences | **1,371, every one declared by name AND content** |
| undeclared / stale / changed / classes moved / classes stale / stale rules | 0 / 0 / 0 / 0 / 0 / 0 |
| money | compared **exactly**, `epsilonUsed: false`, **167 pointers: 99 derived from a column, 61 declared computed money, 7 declared rendered money** |

**Identical routes split three ways, because a combined count is a lie**
(`scripts/m2/split-identical-routes.mjs`, `.m2out/split.txt`):

- **10 reviewer-free** — identical over **non-empty 200s on both sides**: `/invoices/kpis`,
  `/invoices/:invoiceId/reminder-context`, `/owner-invoices`, `/owner-invoices/kpis`,
  `/owner-invoices/generate/preview`, `/owner-invoice-payments`, `/owner-payments`,
  `/payments/:paymentId/receipt-context`, `/tenants/:tenantId/payment-context`,
  `/waafipay/availability`.
- **1 identical only because both sides return the same error** — and it proves nothing about the
  data: `/invoices/:invoiceId/waafi-status/:referenceId` (404/404; the live source holds **zero**
  `WaafiPayTransaction` rows, so no real reference exists on either side).
  **There were two.** `/utility-charges/report` was a matched `400/400` only because this plan sent
  neither of the two query parameters its own schema requires. Giving it `type` and `month` turned it
  into a real comparison — and into **cause E below, a 500 on PostgreSQL**. A matched error is not
  only weak evidence: it can be hiding a difference.
- **0 identical only because both sides are empty.**
- **4 identical but MIXED** — 6 of 12 comparisons non-empty on both sides and 6 answering 404/404
  on both: the four `/owner-invoices/:id`, `/owner-invoices/:id/message-context`,
  `/owner-invoice-payments/:id`, `/owner-invoice-payments/:id/message-context`. **Not counted
  reviewer-free.**
- **13 carry a declared difference** — not a pass; each goes to a reviewer.

**Non-empty on BOTH sides was asserted before any identical verdict was believed.** The scope is a
row set: hassan holds two of the company's four buildings (41 + 23 invoices), sahra one (28), and
**the fourth building is assigned to nobody and carries one invoice of its own** — the negative
control, whose refusal is compared for both managers on both sides. `totalItems` read 64 and 28,
equal on both sides.

## The five declared differences, each with the reviewer's question

Written into `scripts/m2/expected-differences-financial-manager.json` by
`scripts/m2/declare-financial-manager-differences.mjs`, which **refuses to write the file unless
every class matches exactly one named root cause** — it refused once, on a class two causes both
claimed, which is the behaviour wanted.

**A. `legacy_id` leaks into the API response — 729 members, 10 classes.** These handlers pass no
`select`, so Prisma returns every column including the migration's own `legacy_id` (ADR-055). A
client reading these endpoints after the port sees an internal migration id it never saw before.
*Fix by a per-handler `select`, by a global `omit`, or accept it?*

**B. the invoice list's order is not a total order, so a paged read returns a different page — 559
members.** `listInvoices` is `orderBy: { invoiceDate: "desc" }` (`InvoiceController.ts:260`) and
`invoiceDate` is a **day**. Measured, ids resolved through `legacy_id`: **46 of 50** rows in common
on the default page, **2 of 5** on `?page=1&limit=5`, **2 of 5** on `?page=2&limit=5` (hassan) and
**3 of 5** (sahra). Where paging does not cut the list the sets agree exactly — 41 of 41, 28 of 28 —
and only the order differs. *This is an application defect the port merely made observable; the fix
is an id tiebreak.*

**C. `isSet: false` is a MongoDB-only Prisma filter, so three reads 500 on PostgreSQL — 24
members.** 200 on MongoDB, **500** on PostgreSQL with `Unknown argument isSet`:
`GET /accounts` (via `services/books/books.service.ts:63`, `AccountController.ts:32`),
`GET /invoices/bulk-generate/preview` (`services/financial/invoice.service.ts:34`) and
`GET /utility-charges/units` (`UtilityChargeController.ts:125`). **25+ sites across
`apps/api/src`** — a sweep, not three edits. M1c already met one of them on units-of-measure. The
**13 one-sided money pointers** the derivation reported are all consequences of these three 500s,
not a separate finding.

**D. a request validator shaped like an ObjectId refuses a `cuid` — 43 members.**
`ownerInvoiceDraftQuerySchema.ownerId` is `z.string().trim().regex(/^[a-f\d]{24}$/i)`
(`OwnerInvoiceValidation.ts:9,30`). A `cuid()` is 25 characters beginning with `c`, so the same
logical request is admitted on MongoDB and refused **400 `{"ownerId":["Invalid id"]}`** on
PostgreSQL *before any handler runs* — and that refusal also **hides** the application's own
`403 BUILDING_ACCESS_DENIED`, which the MongoDB side gives correctly on 5 of the 12. This is the
`expected 400 to be 200` shape asked about at 12:15, and here the answer is unambiguous: **a
regression the port introduces, not a defect the old client was hiding.**

## Two findings about the port that the migration had to fix, not declare

**1. A polymorphic reference column silently nulled a money block on a read route.**
`OwnerLedgerTransaction.referenceId` is a row id whose target model is decided by `referenceType`.
Carried across untouched it still held the MongoDB ObjectId while the `FinancialPayment` it points
at now has a `cuid()`, so `owner-ledger.service`'s lookup by
`{referenceType: FINANCIAL_PAYMENT, referenceId: payment.id}` matched nothing and **`GET /payments`
answered `"ownerAccount": null` on the PostgreSQL side against a real owner-account block of 80
money figures on the MongoDB side.** `opaqueIdColumns` has only two words for such a column —
translate through one model, or carry verbatim — and both are wrong. A `polymorphicIdColumns`
declaration now maps it per `referenceType` (168 `FINANCIAL_PAYMENT` rows translated) and **counts
the 4 rows carried verbatim by name** in the migration's own report. *This is the column-carrying-
two-kinds fault in a fourth costume; the real fix is the polymorphic split with a CHECK constraint.*

**2. A nested array that cannot be compared by identity at all.** `invoiceInclude`'s
`utilityCharges` returns `{type, periodStart, periodEnd, previousReading, currentReading, unitsUsed,
amount}` — **no `id`** — so `sort-array` `by: "id"` read `undefined` on both sides, every element
had the same sort key, the sort was a silent no-op, and **1,096 differences were reported across
five money and quantity pointers for one fact**: the two engines return an unordered `include` in a
different order. Matched on `(type, periodEnd)`, the **81 charges of one request agree exactly on
every field**. `naturalKey` now sorts by those fields' own values on both sides, and they are still
compared element for element afterwards.

## The plant, in the database, on the side of the claim

`.m2out/plant/` · `scripts/m2/plant-core-manager.sh` (now field-parameterised; m2-core-manager's
defaults unchanged). `invoice.total_amount` of `INV-26-000001` (`legacy_id
6afd593ccb73743928a0211c`), **700 → 700.01**, in **PostgreSQL**:

- **landed by value** (read back 700.01) **and by checksum** —
  `34a0f8d5…25e8cd` → `0e35f16a…c6afe6`, computed inside PostgreSQL over `to_jsonb(row)::text`;
- the comparator went **FAIL, exit 1**, and **named 4 pointers from that one value**:
  `/invoices /data/[]/totalAmount`, `/invoices/:invoiceId /data/totalAmount`,
  `/invoices/:invoiceId/reminder-context /data/invoice/totalAmount`,
  `/payments/:paymentId /data/invoice/totalAmount` — **all four carrying the MONEY tag**, which is
  exactly what the derived pointer map exists for and what a hand-typed list would have missed on
  three of them;
- **reverted**, checksum back to `34a0f8d5…25e8cd` **exactly**, and the clean verdict returned
  (exit 0).

**The coverage plant too:** `HARNESS_PLANT_ROUTE=1` registers an N+1th GET on a router *this lane
mounts*, and the run went FAIL with `coverage.ok false` and
`unplanned: ["/api/v1/manager/financial/accounts/:accountId/planted-n-plus-one"]`
(`.m2out/coverage-plant/`). The old target was `managerBuildingCoreRoutes`, which this lane does not
mount — the plant would have registered on an unmounted Router and could not have reddened.

## The two findings the brief told me to expect

**`orderBy` on an id column, and the paged intersection** (`scripts/m2/find-id-ordered-reads.mjs`,
`.m2out/id-ordered-reads.txt`, 22 named files): **0 primary-id-ordered reads** — no read of this
group puts an id first, so nothing here reorders wholesale under `cuid()`. **6 id-tie-broken**
(`paidAt → id`, `createdAt → id`), which is the correct way to make an order total and still differs
wherever the leading key ties. **The intersection that actually bit is a third class the first two
do not name: 21 paged reads with NO id tiebreak at all**, across 6 files — and finding B above is
that class measured on `/invoices`.

**A GET that writes:** **none in this group.** Across a whole 172-request pass, **no row count and
no per-table checksum moved on either side** — 40 PostgreSQL tables (`diff` of
`.m2out/counts-before.pg.txt` and `counts-after.pg.txt`, exit 0, checksums included) and 36 MongoDB
collections (`counts-*.mongo.txt`, exit 0). **This lane's runs are repeatable.**

## One money difference observed once and not reproduced, recorded rather than dropped

`.m2out/cmp2/comparator.log`: `GET /invoices/kpis | /data/amountOutstanding`
**left 2598.3, right 2598.2999999999997**. It did not appear in any of the four later passes over
logically identical data. A float sum's last bits depend on the order the rows are summed in, and
`upsert` can move a row in the heap between migration runs — so this is **non-determinism, which is
worse than a stable difference**. It is not in the declared set, because a declaration that matches
nothing fails the run as loudly as an undeclared difference. **It is the strongest argument in this
report for ticket 34's integer minor units**, and if it reappears it is a declared difference and a
reviewer's.

## The migration

`scripts/m2/run-core-manager.sh` (lane now a variable; core-manager's defaults unchanged),
`.m2out/migrate/`, exit code **0** captured to `.m2out/migrate-gate.rc`:
**40 declared tables**, run 1 and run 2 **byte-identical** on every row count and every per-table
sha256 **computed inside PostgreSQL** over `to_jsonb(row)::text`, and `legacy_id IS NOT NULL` equal
to the source document count for **every** table (`06-coverage.log`, 0 bytes). `0001` applied clean
(**149 tables**); `0002` applied **52 of 52 statements, 0 failed, 0 declared skips** — the
declared-exception file stayed empty — and the database reads back **17 partial unique indexes**.
**78 Float fields**, every one with a verdict in `verdicts.json`, **every scale 1**: ticket 34 has
not run and the minor-unit columns do not exist.

**M1c unmoved:** `bash scripts/m2/prove-m1c-unmoved.sh C:/…` → exit **0**, `{"verdict":"PASS",
"lane":"m1c","readRoutes":6,"uncompared":0,"differences":142}`.

## Taken from the unmerged `m2-core-admin` branch (`56cb9943`)

1. **`keyMatches`'s `#` narrowed from one path segment to one array index** — a one-segment token
   also claimed the synthesised `length` and swallowed whole classes. Taken with **its cases**:
   `scripts/m2/prove-key-matches.ts` now holds **15, 6 of them saying NO**, exit 0.
2. **The money pointer map DERIVED from response bodies** rather than hand-typed. Taken as
   `scripts/m2/derive-money-pointers.mjs`, which derives from **bodies dumped by the judged run**
   (`run.ts --dump-bodies`) rather than re-fetching: a manager's scope is a principal resolved per
   side per request, and a re-fetch carrying only a company header reads 403 and would derive a map
   from refusals. **97 pointers**, and the plant above is what proves it earns its place.
3. Also taken, and said so: `generate-resolve-id-rules.mjs` (**136 rules, every model read out of
   the database, 0 a person had to decide**), `find-id-ordered-reads.mjs` (extended with the
   no-tiebreak class), `init-lane-replica-set.mjs` and `serve-both.sh`.

---

# ADDENDUM — the three findings the sibling lanes sent back, acted on

Everything above stands except where this addendum corrects it. The verdict was re-taken after each
change: `.m2out/verdict4/comparator-report.json`, **PASS, exit 0, 28 of 28 routes, 174 comparisons,
0 uncompared, 1,371 declared differences, 0 undeclared, 0 stale, 0 changed, 0 classes moved, 0 stale
rules.** M1c re-proved after the harness change: exit 0, PASS, lane m1c, 6 routes, 0 uncompared,
**142** differences.

## 1. The derived money map had a measured blind spot — and this lane found a SECOND one

`m2-accounting`'s sentence is exactly right and this lane confirms it: **the derived map only finds
money that IS A COLUMN, and a balance sheet is made of money that is in no column.** Taking its
`find-untagged-numeric-pointers.mjs` (adapted to read the dumped bodies, for the same
principal-resolution reason as the derivation) measured the gap on `manager/financial`:

| | |
|---|---|
| numeric pointers in the bodies | **194** |
| found by the derivation, i.e. money that is a column | **99 (51%)** |
| declared **computed money** by hand, in no column | **61** |
| declared **not money** by name, on the record | **34** |
| unclassified | **0 — and it is a gate, not a list** |

The 61 are what the derivation cannot see: `/data/[]/charges/RENT`, `/data/[]/collected/*` and
`/data/[]/chargeAllocations/*` (built in `services/financial/charges.ts`), `collectedRent`,
`collectedDeposit`, `rentAllocated`, `depositAllocated`, `/data/amountOutstanding`,
`/data/overdueAmount`, `/data/billed`, `/data/collected`, `/data/outstanding`,
`/data/outstandingBalance`, `/data/maxFromBalance`, `/data/ownerBalance`, the three
`ownerAccount/{creditedAmount,feesTotal,netAmount}`, `/data/totals/charge` and
`/data/rows/[]/charge`. **For this group the computed half is most of the money.**

`derive-money-pointers.mjs --classify=` now REFUSES to write the map if one numeric leaf is
unclassified, if a declaration matches nothing in the run, or if a `notMoney` pointer turns out to
have a verdict after all. It refused twice and both refusals were right: eight numbers the
newly-reachable meter report brought, and then —

**THE SECOND BLIND SPOT, which no numeric sweep can ever see: MONEY RENDERED AS TEXT.** The plant
below moved `invoice.balance` by one cent and reddened, besides the two numeric `balance` pointers,
**`/data/mergeVars/amount` and `/data/mergeVars/remainingBalance` as `"$0.00"` vs `"$0.01"`, and
`/data/preview/sms`, `/data/preview/whatsapp` and `/data/preview/emailBody` — the money rendered
inside the message a tenant receives.** Those are strings. **Before this was closed, 11 of the
plant's 13 differences were untagged; after it, 13 of 13 carry the money tag.** A money difference
that reaches a tenant's SMS is the most consequential form there is, and it was the one form the
completeness measurement itself could not count. The classifier now walks string leaves carrying a
currency figure too (8 of them; 7 declared rendered money, 1 declared not — an owner-ledger `note`,
free text somebody typed that happens to contain a figure).

**After both halves: the only untagged numeric differences left in a whole planted run are 22
`/(http status)` codes and 3 synthesised `utilityCharges/length` values. Neither is money.**

## 2. `isSet` — the reach measured, and declared rather than fixed

Cause **C** above stands and is **not** fixed here: it is a money path and it needs its own
reviewer. Measured reach on this tree, for the record beside the siblings' numbers
(`m2-accounting`: 15 of 27 routes, 22 direct sites across 20 files, 58 helper call sites across 44
files; `m2-financial-admin`: 3 routes): **3 of this group's 28 routes** — `GET /accounts`,
`GET /invoices/bulk-generate/preview`, `GET /utility-charges/units` — all 200 on MongoDB and 500 on
PostgreSQL. `books.service.ts:63 COMPANY_BOOK` is the site behind `/accounts`, exactly as that lane
found for its accounting reads.

## 3. A missing harness registration can manufacture agreement

`src/index.ts:53` calls `registerBooksModulePorts()` before the application serves anything and
**`serve-aggregate.ts` did not**. `m2-accounting` measured what that costs: four of its routes
answered **500 on BOTH sides**, which the comparator would have compared as identical errors — in
its words, *"without it the run would have looked like a pass on identical errors."* The harness now
calls it, logs that it has, and M1c was re-proved after the change.

**On this lane it changed no number, and that is said plainly rather than claimed as a save:** no
route of `manager/financial` answers 500 on both sides, before or after. The fix was taken for
faithfulness. **What DID hide a difference here was my own request plan** — see cause E and the
`/utility-charges/report` line above.

## 4. The plant, re-run on money a TOTAL is computed from

The first plant (`invoice.total_amount`, above) was on a column. The coordinator's instruction was a
plant on money a total is computed from, which is also what tests the completed map.
`.m2out/plant3/`: **`invoice.balance` of `INV-26-000001`, 0 → 0.01** in PostgreSQL —

- landed by value, and by the `invoice` table's checksum moving
  `34a0f8d5…25e8cd` → `1106db27…5a2cd907`, computed inside PostgreSQL;
- the comparator went **FAIL, exit 1**, with **13 undeclared differences, every one money-tagged**,
  across seven pointers: `/data/balance`, `/data/invoice/balance`, `/data/mergeVars/amount`,
  `/data/mergeVars/remainingBalance`, `/data/preview/emailBody`, `/data/preview/sms`,
  `/data/preview/whatsapp`;
- **reverted**, checksum back to `34a0f8d5…25e8cd` exactly, clean verdict returned, exit 0.

**And a note on `/invoices/kpis`: the FIRST plant did not redden it at all.** The KPI block sums
`balance`, not `totalAmount`, so a plant on the total left every KPI identical. A plant that reddens
four pointers is not evidence that it reddens the right ones; this one was chosen on the column the
totals are actually built from.

## 5. A fifth declared difference, found by acting on a matched error

**E. the translated schema renamed a field and the application still queries the old name — 16
members.** `GET /utility-charges/report` is 200 on MongoDB and **500** on PostgreSQL:
`Invalid prisma.utilityCompany.findFirst(): Unknown argument parentCompanyId. Did you mean
parentCompany?` (`UtilityChargeController.ts:451-452`). MongoDB's `UtilityCompany` calls the column
`parentCompanyId`; `schema.postgres.prisma` renamed it to `companyId` — the name every other model
uses, so the rename itself is honest — and **nothing in either schema records the pair.** This
lane's migration had to be told it by hand, and was told by the migration refusing to run, not by
reading. The application was not told at all. **Reach: `parentCompanyId` appears 208 times across 30
non-test files under `apps/api/src`.** *The reviewer's question: rename the column back, or change
208 call sites — and either way, what records the pair so the next translated rename is found by a
gate rather than by a 500 in production?*

## 6. Ports: refuse rather than compare

`serve-both.sh` now **curls each port's identity endpoint before starting anything and exits 2 if
something already answers**, naming what answered. `m2-financial-admin`'s servers died with
`EADDRINUSE` while curl answered from another worker's server, and its run then reported 28
uncompared routes and 6 foreign plans — which, in its words, *"reads exactly like M1c having
moved."* Proved both ways: it starts on free ports, and on an occupied 4641 it printed the stranger's
identity and exited 2.
