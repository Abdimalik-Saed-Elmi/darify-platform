# M2 `manager/financial` — the money lane seen through a manager's scope

**Worker** `m2-financial-manager` · branch `m2-financial-manager` from `main` at `569ead84` ·
mongod `27212` (replica set `m2fm`) · Postgres `m2_financial_manager_pg` · harness `4641`/`4642`.
Every number below is copied from the artifact named beside it.

## The verdict

`.m2out/verdict-final/comparator-report.json`, taken at `2026-11-25T15:21:02.931Z`:

| | |
|---|---|
| verdict | **PASS**, exit code **0**, and the two channels asserted to agree |
| read routes | **28 of 28** compared, **0 uncompared** (`route-inventory.json`, group `manager/financial`) |
| comparisons | 172, built from the MongoDB side's own rows |
| differences | **1,355, every one declared by name AND content** |
| undeclared / stale / changed / classes moved / classes stale / stale rules | 0 / 0 / 0 / 0 / 0 / 0 |
| money | compared **exactly**, `epsilonUsed: false`, **97 pointers, DERIVED from response bodies** |

**Identical routes split three ways, because a combined count is a lie**
(`scripts/m2/split-identical-routes.mjs`, `.m2out/split.txt`):

- **10 reviewer-free** — identical over **non-empty 200s on both sides**: `/invoices/kpis`,
  `/invoices/:invoiceId/reminder-context`, `/owner-invoices`, `/owner-invoices/kpis`,
  `/owner-invoices/generate/preview`, `/owner-invoice-payments`, `/owner-payments`,
  `/payments/:paymentId/receipt-context`, `/tenants/:tenantId/payment-context`,
  `/waafipay/availability`.
- **2 identical only because both sides return the same error** — and they prove nothing about the
  data: `/invoices/:invoiceId/waafi-status/:referenceId` (404/404; the live source holds **zero**
  `WaafiPayTransaction` rows, so no real reference exists on either side) and
  `/utility-charges/report` (400/400).
- **0 identical only because both sides are empty.**
- **4 identical but MIXED** — 6 of 12 comparisons non-empty on both sides and 6 answering 404/404
  on both: the four `/owner-invoices/:id`, `/owner-invoices/:id/message-context`,
  `/owner-invoice-payments/:id`, `/owner-invoice-payments/:id/message-context`. **Not counted
  reviewer-free.**
- **12 carry a declared difference** — not a pass; each goes to a reviewer.

**Non-empty on BOTH sides was asserted before any identical verdict was believed.** The scope is a
row set: hassan holds two of the company's four buildings (41 + 23 invoices), sahra one (28), and
**the fourth building is assigned to nobody and carries one invoice of its own** — the negative
control, whose refusal is compared for both managers on both sides. `totalItems` read 64 and 28,
equal on both sides.

## The four declared differences, each with the reviewer's question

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
