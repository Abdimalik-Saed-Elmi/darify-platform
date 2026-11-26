# M2, five lanes — 144 read routes compared, **0 unreached**, **32 reviewer-free**

> **NOT A CLAIM — withdrawn under the owner's ruling J, 26 November 2026.**
>
> **The reports behind these 144 routes are not in git.** Each lane wrote its
> `comparator-report.json` into an untracked `.m2out/`, and one of those directories was then
> deleted during a disk reclaim by the same session that wrote it. The lanes' declaration files
> (`apps/api/scripts/m2/expected-differences-*.json`) **are** committed, on branches
> `m2-core-admin`, `m2-core-manager`, `m2-financial-admin`, `m2-accounting` and
> `m2-financial-manager` — so half the evidence exists and half does not.
>
> **So the numbers in the table below cannot be recomputed, checked or disputed by anybody**, which
> makes them a story rather than a measurement. *A coverage claim is a declaration file and a
> committed report, or it is not a claim.* The findings beneath this line are still worth reading -
> each was reproduced at the time and several were independently verified - but the route counts
> are withdrawn until the lanes are re-run with their reports committed.

**25–26 November 2026.** Five workers, five named worktrees, one mongod and one PostgreSQL database
each. Every lane reports PASS with its exit code and its report's own `verdict` field agreeing.
**Under the owner's unlock, PASS is not the number. 32 is.**

> **A declared difference is not a pass.** Somebody decided that difference was acceptable, and that
> is a human verdict again — it goes to a reviewer.

| lane | compared | **reviewer-free** | identical but unproved | **declared → reviewer** | unreached |
|---|---|---|---|---|---|
| `m2-core-admin` | 34 | 7 | 3 | 24 | **0** |
| `m2-core-manager` | 27 | 3 | 1 | 23 | **0** |
| `m2-financial-admin` | 28 | 10 | 1 | 17 | **0** |
| `m2-accounting` | 27 | 2 | 2 | 23 | **0** |
| `m2-financial-manager` | 28 | 10 | 5 | 13 | **0** |
| **TOTAL** | **144** | **32** | **12** | **100** | **0** |

**144 of the 452 read routes in the inventory. 308 untouched.** Unreached is 0 *within* the 144,
which is the honest reading of the coverage rule.

**The 12 that are identical and prove nothing** — counted apart because a combined "44 identical"
would be a lie: two routes answering **501 on both sides**; four **404/404** because the source holds
zero `WaafiPayTransaction` rows; one a **matched 500 in 38 of 42 comparisons**; two **empty on both**
because only a POST creates the records; and four **MIXED**, non-empty in 6 of 12 comparisons and
404/404 in the other 6.

---

## The four findings that are about the product, not the port

### 1. Float money summed in a different row order is a different number

`/invoices/kpis` returned `amountOutstanding` as **4812.3 on MongoDB and 4812.299999999999 on
PostgreSQL**, and in another lane **2598.3 against 2598.2999999999997**. Both lanes **declared it as
MONEY and refused to call it a rounding tolerance.**

**The second lane then found something sharper: it did not reproduce.** Five later passes were
clean, because `upsert` moves rows between runs and a float sum's last bits depend on the order they
arrive in. **It was recorded and deliberately left undeclared** — a declaration matching nothing
fails too — which is the correct handling of a non-deterministic difference.

**This is the argument for ticket 34 in one line.** Integer minor units are not tidiness: they are
what makes the sum order-independent. No epsilon can substitute, because the difference is real.

### 2. A GET that posts to the books

`/invoices/:invoiceId/waafi-status/:referenceId`: with a pending transaction, **that GET settles it**
— creating a `FinancialPayment` and posting the books
(`waafi-invoice-payment.service.ts:1154–1229`). It compares identical only because the source holds
no `WaafiPayTransaction`, **"and that is also the only safe form."**

Separately, `core_unit_events` grew **109 → 202 from reads alone** on PostgreSQL and stayed 109 on
MongoDB (`unit-history.service.ts:117, :242`). **Two lanes measured 0 drift across 174 and 210
requests** on their own route sets, so this is route-specific rather than general — but a GET that
writes makes every comparison downstream of it depend on how many times it has been run.

### 3. `isSet` is a MongoDB-only filter in live money query code, and its reach was underestimated

`PrismaClientValidationError: Unknown argument 'isSet'`. **`m2-accounting`: 15 of its 27 routes
answer 500 on PostgreSQL and 200 on MongoDB.** Measured reach: **22 direct sites across 20 files,
58 helper call sites across 44 files** — `utils/mongo-filters.ts` emits it from `notTrue`,
`nullOrUnset` and `notCancelled`, and **`books.service.ts:63 COMPANY_BOOK` is on every accounting
read.**

**The translation is mechanical and safe** — always `OR: [{ f: null }, { f: { isSet: false } }]`,
meaning "null or absent", and on PostgreSQL a column is always present so the OR collapses to
`{ f: null }`. **Declared, not fixed, in every lane that met it:** it is a money path with 58 call
sites and belongs to ticket 25 onward with its own reviewer.

### 4. Paging without a total order returns a different page

**Not the fault we expected.** Primary-id-ordered reads: **0** in every lane that counted. The class
that actually bites is **paging on a non-total order**: `orderBy invoiceDate desc` on a *day* column
with `skip`/`take`, measured at **46 of 50 rows misaligned** and 2 of 5; `getExpenses` paging over 20
rows with **only 5 distinct `createdAt`**; and **21 paged reads with no id tiebreak across 6 files.**
Which rows are page 2 is the database's choice.

---

## The three findings that are about our own instrument, and they matter more

### A. The derived money map finds only money that is a column — twice over

A hand-typed money map was short: one lane's plant reddened 4 pointers and **only 1 was
money-tagged**. Deriving the map from the response bodies fixed that and was taken by every later
lane. **Then two lanes measured the derived map's own completeness, and it is about half:**

| lane | numeric pointers | derived from a column | declared computed money | declared not money |
|---|---|---|---|---|
| `m2-accounting` | 91 | **31 (47%)** | 40 | 20 |
| `m2-financial-manager` | 194 | **99 (51%)** | 61 | 34 |

**"The derived map only finds money that IS A COLUMN, and a balance sheet is made of money that is
in no column."** A closing balance, a running balance, a KPI, an outstanding total: money in no
column.

**And a second blind spot the first lane did not have: MONEY AS TEXT.** A plant reddened
`mergeVars/amount`, `mergeVars/remainingBalance` and `preview/{sms,whatsapp,emailBody}` as
**`"$0.00"` versus `"$0.01"`**. **Before closing it, 11 of that plant's 13 differences were untagged;
after, 13 of 13.** The only untagged numerics left in a planted run were 22 HTTP status codes and 3
array lengths.

### B. Planting the obvious money field would have produced false confidence

One lane's first plant was `invoice.total_amount` and it **did not redden `/invoices/kpis` at all —
the KPIs sum `balance`.** The plant that worked was `invoice.balance`. **A plant on a money field
that nothing computes from proves only that the field is echoed.**

### C. Three ways a run could have looked like a pass while proving nothing

1. **A missing harness registration.** `registerBooksModulePorts()` was absent, so **4 routes 500'd
   on both sides** — *"without it the run would have looked like a pass on identical errors."*
2. **A sort key that does not exist.** `invoiceCharges` carries no `id`, so `sort-array by id` was a
   **silent no-op worth 1,096 differences** until a `naturalKey` was used instead.
3. **A port answering from another worker's server.** Servers died `EADDRINUSE` while `curl`
   answered from a sibling lane's harness, and the comparator reported `28 uncompared / 6 foreign
   plans` — which *"reads exactly like M1c having moved."* `serve-both.sh` now **refuses (exit 2) if
   its port already answers**, proved both ways.

**All three were found by running the gate, not by reading it.**

---

## What the lanes fixed rather than declared, because declaring it would have been declaring our own defect as the port's

- **`OwnerLedgerTransaction.referenceId` is polymorphic.** Carried verbatim it left `GET /payments`
  answering `ownerAccount: null` against **80 real money figures**. Now mapped per `referenceType`,
  value by value, **with an undeclared value a STOP.**
- **`JournalEntry.sourceId` declared `false`** had cost **1,016 journal lines their tenant** and
  shrunk Tenant Receivable from 32 parties to 1. The map was **measured from the data**, and the
  lane notes `OPENING_BALANCES→Company` and `TRANSFER→BankDeposit` **would both have been guessed
  wrong.**
- **A foreign key onto a natural key** (`SubscriptionPlanFeature.featureKey`) must be declared
  `false`, not translated.

## Migration discipline held in every lane

Two runs **byte-identical** on row counts *and* per-table checksums **computed inside PostgreSQL**
over `to_jsonb(row)::text`; `legacy_id` coverage equal to the source document count on every
non-join table; **every Float carrying its `MONEY-VERDICTS.md` verdict and every scale 1**, because
ticket 34 has not run and scaling into a column still typed `Float` would be an undeclared scale
change. Largest lane: **53 tables, 3,665 rows.** `0002` applied **17 partial unique indexes and one
total**, per the owner's Q3 ruling, with an empty exception file.

**M1c re-proved from every lane's tree after its changes:** exit 0, verdict PASS, lane `m1c`, 6 read
routes, 0 uncompared, **142 differences.**
