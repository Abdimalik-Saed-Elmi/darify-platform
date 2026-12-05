# Ticket 64, option C — handover

> **SUPERSEDED, 5 December 2026 — steps 3, 4 and 5 are DONE: PR #68, branch
> `fix/64-option-c-step3`, evidence in `option-c/step3/`.** The mechanism of section 2 is built
> (0004's 16 generated companions, the 16 overlap columns moved into 0003, one extension seam), all
> three of the coordinator's conditions are proven with exit codes, the lane is green from nothing
> twice, and the three suppliers holds are released: COVERED 448 → 451.
>
> **AND SECTION 4 OF THIS FILE IS WRONG, which is the one thing the next reader most needs to know.**
> It says the lane's non-ASCII search "is red on purpose and is what must turn green", citing
> `review-pr61/lane-sees-the-class/` (exit 1). That run was taken at `f3d73b0b`, when 0003 collated
> EVERY text column. `91795214` narrowed 0003 to 48 and put `supplier.name` back on `en_US.utf8`,
> whose ctype folds non-ASCII exactly as MongoDB's `i` does on the measured pairs — so on the branch
> this file describes, that comparison was already **GREEN**, and the red arm had to be manufactured
> (`scripts/m2/plant-fold-rewrite-off.mjs`). Measured three ways on one database in
> `step3/three-states-of-the-same-column.txt`. An instance of ticket 83's class: a committed FAIL is
> evidence about the code that produced it, and re-citing it after the code moved asserts something
> nobody measured.

For a worker with no memory of this. The owner ruled **option C** on 5 December 2026: `COLLATE "C"`
on the compared-only text columns, and for the columns that are both sorted *and* searched, byte
order for `ORDER BY` plus a search path that is collation-independent, with the fold **measured
against MongoDB across the BMP**.

Branch `fix/64-text-collation-c`. PR #61 is the previous round and is **not** this work.

## 1. Built and proven

- **The split.** `gen-text-collation-ddl.mjs` **runs** `measure-text-column-roles.mjs` as a child
  process and keeps only `comparisonOnly` — **48** columns of 1280 — so the DDL cannot drift from
  the measurement; if the measurement cannot answer, the generator exits 2. The two excluded bands
  are named in the generated file. The read-back derives its expectation from 0003's own `ALTER`
  statements and asserts `atttypid = 'text'::regtype` as well as the collation. Proven both ways
  plus the converse: `supplier.name`, an overlap column, **reads back untouched**.
- **The fold, 397 pairs** over Latin-1 Supplement, Latin Extended-A/B, Greek, Cyrillic, Letterlike
  Symbols and twelve named hard cases, asked of a real mongod in the application's own query shape:

  | candidate | divergences from MongoDB |
  |---|---|
  | js `toLowerCase()` | 5 |
  | **PostgreSQL `lower()` under `en_US.utf8` — today's behaviour** | **4** |
  | PostgreSQL `lower()` under ICU | 5 |
  | PostgreSQL `unaccent(lower())` | 6 |
  | `toUpperCase().toLowerCase()` | 5 |
  | **F — `src/lib/case-fold.ts`** | **0** |
  | **G — the same fold in SQL** | **0** |

  MongoDB's `$options: "i"` is Unicode **simple case folding**, not lowercase mapping — which is why
  the first four failed: `ſ`→`s` and `ς`→`σ` are already lower case, so no `lower()` reaches them.
  **Row two is a finding: today's `lower()`/`ILIKE` path already diverges from MongoDB on four
  pairs**, so this fold is strictly closer to MongoDB than main.
- **The two folds produce byte-identical strings** — `theApplicationFoldAndTheDatabaseFoldAreTheSameString`,
  0 differing of 397. That is the property a companion column needs, since the column holds one fold
  and the needle carries the other.
- **On the real container:** `sukaan_case_fold` is `IMMUTABLE` even over an ICU collation; a `STORED
  GENERATED` column is legal; on a `C` column `ILIKE` finds **1** row while the folded companion
  finds **2**; `ORDER BY` is still byte order. **Both properties on one column** — what no single
  collation can give.
- `case-fold.test.ts`: 7 tests, exit 0, JSON reporter agreeing. `case-fold.ts` states its own limit
  (an approximation validated over the measured ranges and nowhere else; a production version should
  carry Unicode `CaseFolding.txt`).
- The orderBy sweep judges **three bands** from the same roles report: 0 uncovered, 16 pending-fold,
  9 pending-resolution. The plant **refuses** the shared fixture (ticket 84), proven both ways.

## 2. Validated but NOT built — step 3, and the coordinator's three conditions verbatim

The mechanism is a **PostgreSQL-generated** folded companion column with the search rewritten by the
ticket-53 translation extension: zero write paths, no backfill, MongoDB documents untouched, zero
call sites instead of 30 across 22 files. Approved, with three conditions. **None is implemented:**

- **(a) It must be hidden by the ADR-018 omit**, like every other translation-added column, so it can
  never surface in a frozen response. *(The coordinator's answer to the open question: yes, the
  extension that hides translation-added columns should hide this one — it is a translation artifact
  by definition, and a response that carries it is a response MongoDB cannot produce.)*
- **(b) Prove the write refusal rather than describe it** — a committed failing **INSERT** and a
  committed failing **UPDATE**, each with its error, so "Prisma may SELECT but must never INSERT" is
  a demonstrated property and not a comment.
- **(c) Record the Phase 2 consequence in the ticket.** Phase 1 never writes, so this is free today;
  a Phase 2 write path that includes the column will hit that hard error. Name it where the writers
  will look.

Nothing of the mechanism itself is built either: no `sukaan_case_fold` in the raw DDL, no `0004`, no
generated columns, no extension rewrite.

## 3. The constraint that sets the order

```
ERROR: cannot alter type of a column used by a generated column
```

PostgreSQL **refuses** to re-collate a column a generated column depends on. So the migrations are
**ordered, not independent**: 0003 must set `COLLATE "C"` **before** 0004 adds the companion.
Therefore **the 16 overlap columns move into 0003 only when 0004 lands, and not before** — until the
companion exists, their exclusion from 0003 is what keeps their search working. Any later
re-collation of one of the 16 must drop its companion first.

A hard database error as the guard is better than a convention.

## 4. The regression test, and two stale things

- **The lane's non-ASCII search failure is red on purpose and is what must turn green.**
  `review-pr61/lane-sees-the-class/`: `RETAKE-EXIT-CODE 1`, `FAIL (3 undeclared)` on
  `GET /api/v1/admin/suppliers`, the three being `/data/length`, `/data/0` and `/data/(order)` —
  `/data/length` meaning **the two arms return a different number of rows for the same search**. It
  must go green from nothing, **twice**, with the planted `Ömer`/`ömer` Suppliers present, and the
  ASCII control still passing. The ordering proof must still hold at `take: 1`.
- **The gate figure in PR #61's body is stale.** It quotes COVERED 450 against main's 447 from an
  earlier round. Main has since moved several times, and the three suppliers holds are **restored**
  on this branch (`held-routes.json` carries 4: these three and ticket 77's occupancy-vacancy), so
  the release is not earned and the figure must be retaken after steps 3 and 4.
- **The overlap is 16, not 13.** My own resolver under-counted: adding `Prisma.XWhereInput[]` arrays,
  function return types and `name.push({…})` took resolution from 80 to 90 of 99 insensitive sites
  and **revealed more** overlap — `inventory_category.name`, `owner_invoice.invoice_number`,
  `sale_product_category.name`. Any column split is only as trustworthy as the resolver that drew it,
  which is the argument for ticket 80.

## 5. The one open measurement

`measure-by-name-band-routes.ts` answers whether any **COVERED** route reads the nine
**by-name-only** columns, whose order the split leaves diverging. It reads the coverage gate's own
emitted set (`coverage-across-refs.mjs --covered-routes=<file>`, added for this) rather than
re-deriving the doctrine, and maps column → orderBy site → the handlers that file exports → routes,
via the application's own Express route table.

**ANSWERED, and the answer is NOT SAFE** (`by-name-band-routes.json`, exit 1): **6 of the 9**
by-name-only columns are read by COVERED routes — `account.name`, `allowance.name`, `company.name`,
`deduction.name`, `designation.name`, `expense_category.name`. Covered GET routes among them include
`GET /api/v1/admin/financial/accounts`, `GET /api/v1/admin/hrm/allowances`,
`GET /api/v1/admin/expenses/categories` and `GET /api/v1/global/companies/billing`. The other 3
columns' sites serve no route at all. None of the nine has a site on a paged read, so the exposure is
order, not membership.

**It is NOT a regression this branch introduces**, and that distinction decides what to do about it:
on main no text column collates `"C"`, so those six already diverge from MongoDB today wherever a
discriminating value exists, undeclared. The split leaves them exactly as they were — this ticket's
sweep is simply the first thing to COUNT them. What must not happen is releasing the three suppliers
routes while presenting the class as fixed, which is why those holds are **restored**.

**For the next worker:** the six need a declared difference or a hold *before anything is released*,
or their 18 insensitive-search sites need resolving so the columns leave the by-name band and can be
collated with the rest. The second is the better fix and ticket 80 is where that resolver work lives.
One caveat on the lists in the report: attribution is handler-name → exporting file, so it
over-attributes (every route sharing a file with a site is listed, including POST/PUT/DELETE that
never do the ordering read). That is the safe direction — it cannot hide an affected route — but a
narrower attribution would shorten each list.
