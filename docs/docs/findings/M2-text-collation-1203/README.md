# M2 ticket 64: how each engine orders text, and why a cut makes it a membership question (3–5 December 2026)

Ticket: `docs/docs/plans/migration/64-text-collation-matches-mongo.md`, with both amendments —
2 December (pagination makes collation a MEMBERSHIP question) and 3 December from PR #58's review
(`listInvoices`' `invoiceNumber` is a named site this ticket must cover).

Three COVERED routes were held in `scripts/held-routes.json` on this cause:
`/api/v1/admin/suppliers`, `/api/v1/manager/suppliers` (both `listSuppliers`, which carries
`take: 500`) and `/api/v1/admin/supplier-accounts`. All three are released by this change.

Resources, all this ticket's own: mongod 27431–27433 on dbpaths under `C:/dev/t64-dbs` (deleted
once each run's artifacts were committed), PostgreSQL `t64_*` in the `sukaan-pg` container
(dropped at the end, proof in `cleanup/`), harness 4795/4796 and 4797/4798. The shared fixture
`sukaan_b23_test` was only ever READ.

| What | Artifact | Verdict (exit code) |
|---|---|---|
| Both engines' text order, planted adversarial names + the fixture's own, both directions, every cut | `measure/measure-text-collation.json` | PASS, exit 0, 9 checks |
| The 1280-column DDL applied on a full baseline | `gate/apply-raw-ddl-0002-and-0003.json` | PASS, exit 0, 1332 of 1332, 0 failed |
| The collation check, clean / planted / restored | `gate/collation-check-{clean-PASS,planted-FAIL,restored-PASS}.json` | 0 / **1** / 0 |
| The sweep, and its N+1 plant | `sweep/sweep-text-orderby.json`, `sweep/sweep-with-plant.json` | PASS, exit 0 (143 text sites, 26 PAGED, 0 uncovered) |
| The sweep's coverage verdict reddened on purpose | `sweep/sweep-uncovered-control-FAIL.json` | **FAIL, exit 1** |
| The invoice-number page boundary (3 Dec amendment), money in the row | `invoice-boundary/prove-invoice-number-page-boundary.json` | PASS, exit 0, 6 checks |
| THE LANE, UNPLANTED - the acceptance criterion's run | `run-unplanted/` | **exit 0**, 114 comparisons, 0 differences |
| THE LANE, PLANTED, from nothing | `run1/` | **exit 0**, 129 comparisons, 0 differences |
| THE LANE, PLANTED, from nothing, again | `run2/` | **exit 0**, 129 comparisons, 0 differences |
| CONTROL: the fix in, UNPLANTED, tie class still declared | `control-tie-class/` | exit **1** on that class alone (§7) |
| CONTROL: `origin/main`'s CODE, no fix anywhere | `control-main-code/` | exit **1** on that class alone (§7) |
| The lane databases and dbpaths dropped at the end | `cleanup/` | §8 |

## 1. The measurement (`measure/measure-text-collation.json`, script `apps/api/scripts/m2/measure-text-collation.ts`)

20 Suppliers: 20 planted names covering every class the ticket asks for (punctuation-only,
case-only, leading non-alphanumeric, separator-vs-letter, non-ASCII diacritic, above the BMP) plus
the fixture's natural 5, read out of `sukaan_b23_test` read-only.

| Arm | What it is | asc, first row |
|---|---|---|
| **M1** | MongoDB, `@prisma/client`, `supplier.findMany({ orderBy: { name } })` — `listSuppliers`' own query. **THE REFERENCE** | `"Quoted" Supplies` |
| M2 | MongoDB, raw driver, `.sort({ name })` — the engine, not the client | identical to M1 |
| J1 | JavaScript `a < b` — UTF-16 **code unit** order | differs from M1 at position 23 |
| J2 | JavaScript **code point** order | identical to M1 |
| **P1** | PostgreSQL, bare generated client, same query, column on the database collation `en_US.utf8` | `1st Choice Supplies` |
| P2 | the same through the application's ticket-53/63 translation extension | identical to P1 |
| P3 | can a caller ask Prisma for a collation at all? | **all four shapes REJECTED** |
| **P4** | the same query after `COLLATE "C"` on the column | identical to M1, both directions |
| P5 | P4 through the application's extension | identical to M1 |

**The defect decides position 1, and at `take: 1` the two engines return a DIFFERENT ROW.** That is
the smallest cut there is, and it is already a membership difference and not an order one. Every cut
from 1 to 24 returns a different row SET on the locale arm; `COLLATE "C"` returns MongoDB's set at
every one of them (`cuts` in the report).

**MongoDB sorts by CODE POINT, not by code unit — the ticket and the brief are both wrong above the
BMP, and the fix is right anyway.** The planted pair that decides it is U+1F600 (a surrogate pair
whose lead unit `D83D` is *below* `FFFD`) against U+FFFD. MongoDB puts U+FFFD first, which is
code-point / UTF-8 byte order. JavaScript's `a < b` — which IS UTF-16 code-unit order — puts the
emoji first, disagreeing with the reference engine at position 23 (arm J1). Arm J2, code point,
equals MongoDB exactly. PostgreSQL's `COLLATE "C"` on a UTF-8 database is byte order, so it
reproduces code point and therefore MongoDB. **The consequence to carry forward:** anything that
reproduces this order in JavaScript with `<` is wrong where these two differ. Nothing does today —
tickets 57 and 58 compare ASCII enum names, where code unit and code point coincide — but the
wording "code unit" should not be copied forward again.

**Prisma 6.12 cannot express a collation on an `orderBy`**, so the ticket's first candidate
("`COLLATE "C"` on the translated `orderBy`") is closed by measurement, not by preference. The four
shapes and the engine's own messages are in `prismaExpressibility`:

| Shape | Engine's answer |
|---|---|
| `orderBy: { name: { sort: "asc", collate: "C" } }` | `Argument 'name': Invalid value provided. Expected SortOrder, provided Object.` |
| `orderBy: { name: { sort: "asc", collation: "C" } }` | the same |
| `orderBy: { name: "asc" }, collation: "C"` | `Unknown argument 'collation'.` |
| `orderBy: { name: { _collate: "C", sort: "asc" } }` | `Expected SortOrder, provided Object.` |

P2 == P1 confirms the existing `orderBy` seam does not reach collation, so the hold was real.

**Two things the measurement got wrong first, recorded because they are how it got right.**
A first run reported the plant as non-discriminating: the run before it had already applied the DDL,
so P1 read a column that was *already* collated C and silently agreed with P4. The script now puts
the column back to the database default and asserts the collation in force before reading P1 — a
measurement has to establish its own premise. And an `ALTER COLUMN TYPE` invalidates PostgreSQL's
prepared statements while Prisma pools cached plans, so a live pool fails the next read with
SQLSTATE `0A000` *cached plan must not change result type*. That is why this fix belongs in a
migration applied before the application connects, and the script cycles its pool after each DDL.

## 2. What the brief got wrong: the natural fixture DOES discriminate

The brief said the lane passed because the natural fixture does not exercise the difference, and
asked that this be understood before any fix was claimed. It does exercise it. The fixture's `BECO`
moves from slot 10 to slot 11, past `Bakaara Hardware Store` and `Banadir Waste Services`, because
`en_US.utf8` folds case at the primary level and byte order does not (`E` = 0x45 < `a` = 0x61).
**The lane passed because those three differences are DECLARED**, in
`expected-differences-maintenance-suppliers.json`, exactly as `held-routes.json`'s own rule says
declared sort-semantics differences are held out of COVERED rather than failing their lane.

The plant is still the point, for a different reason: the natural 5 names differ only in CASE. They
contain no punctuation difference, no leading non-alphanumeric, no diacritic and nothing above the
BMP, so a fix that handled case and nothing else would pass the unplanted lane unchanged.

## 3. The fix (`prisma/migrations-postgres/0003_text_collation_is_code_unit.sql`)

1280 `ALTER TABLE … ALTER COLUMN … TYPE text COLLATE "C"` across 149 tables — every non-list String
scalar of `schema.postgres.prisma` — generated by `scripts/m2/gen-text-collation-ddl.mjs`, whose
`--check` mode fails if the committed file is not what the generator produces.

- **THE CLAIM THAT WAS HERE WAS FALSE, and PR #61's review caught it.** This bullet said `"C"`
  "can only remove a difference between the arms, never add one". **It adds one.** `ILIKE` and
  `lower()`/`upper()` fold case through the collation's **ctype**; `C`'s ctype folds ASCII only,
  and MongoDB folds non-ASCII too — so on a column that is searched insensitively this migration
  turns an agreement into a **divergence**. The measurement, and the overlap that decides what the
  column set should actually be, are **§9** and `review-pr61/THE-FORK.md`. Equality, `LIKE`, regex
  ranges, `DISTINCT` and unique constraints really are unaffected; only the case-folding half was
  wrong, and it was wrong because all eight original arms were ordering arms.
  `m2-maintenance-suppliers` is still the only lane declaring the *collation-order* cause, so no
  other lane's committed expectations redden from the ordering half.
- **Free here and only here.** ADR-055 makes P3 schema-only and the import its own phase, so 0003
  runs on EMPTY tables. 1332 statements (52 from 0002 + 1280) applied in 28 seconds on a full
  baseline with every index and foreign key present, and not one ALTER was obstructed by a foreign
  key, an index or a view.
- `scripts/postgres-boot/apply-raw-ddl.js` applies both raw-DDL files instead of 0002 alone, so
  every caller that already runs the `ddl` step carries the collation — one edit, every lane.
- **And the step proves what it applied.** A statement that applied is not the same claim as a
  column that collates C: a String field added to the schema after 0003 was generated gets no ALTER
  and nothing would notice. So after applying, every text column of the data model is read out of
  `pg_attribute` and must collate `"C"`. Shown both ways in `gate/`: 1280 of 1280 (exit 0),
  `supplier.name` put back to `en_US.utf8` and named in the report (**exit 1**), restored (exit 0).
- **The drift that matters is caught by the outcome, not by comparing files.** The generator's
  `--check` mode guards hand-edits to 0003, but it is not the guard that counts: if a String field
  is added to `schema.postgres.prisma` and 0003 is not regenerated, the post-apply check fails
  either because the new column does not collate `"C"` (baseline regenerated) or because it is
  missing from the live database altogether (baseline not regenerated). No lane can go green with
  an unprotected text column, whether or not anybody remembers to re-run the generator.
- **Nothing but ordering is reachable by this change.** Equality is unaffected — `en_US.utf8` is a
  deterministic collation, so it was already byte equality — `mode: "insensitive"` compiles to
  `ILIKE` and `contains` to `LIKE`, neither of which is collation-decided, and a text RANGE filter
  (`gt`/`lt`/`gte`/`lte` against a string) does not exist anywhere in `src`: swept, 0 sites.

## 4. The sweep (`scripts/m2/sweep-text-orderby.mjs`)

407 `orderBy` sites, **143 on a text key, 26 of them PAGED, 0 uncovered**. The three required
sites — `listSuppliers` (TEXT, PAGED `take: 500`), `listSupplierAccounts` (TEXT) and `listInvoices`'
`invoiceNumber` (TEXT, PAGED) — are each asserted present with their expected tags, so the sweep
fails if the ticket's own named sites fall off it.

The N+1 plant runs in memory; neither the tree nor the schema is edited. Seven classes planted
(TEXT single-line, multi-line, PAGED, through a resolved `z.enum` dynamic key, through a relation,
under a `groupBy` aggregate, and a VIRTUAL schema model whose String column 0003 cannot contain),
each with a NEGATIVE carrying identical syntax on a `DateTime` key, and no negative is counted.
`--prove-uncovered-fails` counts the virtual uncovered column as real so the coverage verdict is
shown able to say FAIL (exit 1) as well as PASS.

**The sweep found two defects in the machinery it was copied from — see F12 and ticket 80.** The
inherited resolver attributes an `orderBy` to the nearest delegate within 40 LINES, and
`listInvoices`' delegate is 62 lines above its own `orderBy`; the first run of this sweep failed on
its own required site because of it. The same sweeps read COMMENT TEXT as code, which is how the
nested `payments: { orderBy: [{ paidAt }, { id }] }` site resolved to Invoice instead of
FinancialPayment. Both are fixed here by reading every delegate call to its balanced end and
blanking comments first; both are measurement defects in landed gates, not shipped behaviour.

## 5. The invoice-number page boundary (`invoice-boundary/`, the 3 December amendment)

`prove-invoice-number-shape.mjs` (ticket 72) proves today's 93 invoice numbers are all one skeleton
and that code-point order equals punctuation-stripped order on them. That proves the premise holds;
it does not protect the site if it stops holding. This probe plants the risk that probe names — a
legacy or imported number missing the second hyphen — on the **real `invoice` table with money in
the row**, tied on `invoiceDate` and `createdAt` so ticket 72's third key, the TEXT key, is the only
one that decides:

| | MongoDB | PostgreSQL, `en_US.utf8` | PostgreSQL, `COLLATE "C"` |
|---|---|---|---|
| order | `INV25-0001`, `INV-25-0002` | `INV-25-0002`, `INV25-0001` | `INV25-0001`, `INV-25-0002` |
| `take: 1` returns | `INV25-0001` | **`INV-25-0002`** | `INV25-0001` |
| its money | total 980.25, balance 0 | **total 1250.50, balance 1250.50** | total 980.25, balance 0 |

At position 4, `'-'` is 0x2D and `'2'` is 0x32, so byte order puts `INV-25-0002` below; `en_US.utf8`
ignores the punctuation and compares `INV250002` against `INV250001`, putting `INV25-0001` first.
Opposite orders, so the cut returns a different invoice **carrying different money in the same
slot** — which is the defect ticket 72 was opened to fix, reached by another route. `COLLATE "C"`
returns the same invoice and the same money.


## 6. The lane, FROM NOTHING, four times

All four on this ticket's own resources — mongod 27432 on a dbpath that did not exist, `t64_*`
created from empty in the `sukaan-pg` container, harness 4795/4796. The shared fixture
`sukaan_b23_test` was only ever READ; the plant script cannot even name it (it reads no `M2_SOURCE_*`
variable). The driver and the resource lines it patched into main's copy of the retake script are
committed as `four-runs-driver.sh` / `four-runs-driver.log`.

| run | code | fixture | `RETAKE-EXIT-CODE` |
|---|---|---|---|
| `control-main-code/` | `origin/main` `8e8ec8ad` | unplanted | **1** — ticket 58's tie class alone (§7) |
| `run-unplanted/` | this branch | unplanted | **0** |
| `run1/` | this branch | **planted** | **0** |
| `run2/` | this branch | **planted** | **0** |

The two planted runs, each from nothing:

- **the plant asserted, not assumed**: 5 Suppliers → 20, 15 planted, exactly one of them inactive
  so the lists' `includeInactive` request is exercised on a planted name too
- comparator run 1 **and** run 2: report verdict PASS **and** exit code 0, the two channels agreeing
- stable: both runs PASS, **129 comparisons each, 0 differences**, identical by key and content sha,
  every request's URLs and statuses identical
- judgement: 0 undeclared, 0 stale, 0 changed, 0 classes moved, 0 stale classes, and **0 declared
  classes at all** — the lane declares nothing and differs in nothing
- drift: neither database was changed by the comparator's reads
- money tables: 41 models, 9775 numeric values compared exactly, 0 undeclared
- and the lane's **own** `ddl` step proved the fix from nothing: 1332 statements across the two
  raw-DDL files, 0 failed, **1280 of 1280** text columns read back as collating `"C"`

`run-unplanted/` is the acceptance criterion's run — *"lane 51 re-run with its 3 collation classes
deleted, status- and content-clean"* — and is the same at **114** comparisons. The 15-request gap
between 114 and 129 is exactly the 15 planted Suppliers' `/supplier-accounts/:supplierId` requests,
which is where the 21-vs-6 came from.

## 7. Ticket 58's tie class came out too, and WHY is measured, not guessed

`expected-differences-maintenance-suppliers.json` ends this change declaring **nothing**: the three
text-collation classes (ticket 64's own, deleted because the fix removes the cause) *and* ticket
58's tie class on `GET /api/v1/admin/supplier-accounts/:supplierId /data/bills/(order)`, which came
out for a different reason — **it claims nothing any more.** The comparator named it STALE with
**0 members**, and a declared class that claims nothing is a false declaration that fails every
future run of this lane.

It is not ticket 64's class and **not a hold release**: tie classes are never held, so COVERED does
not move for it.

**The figure moved for two possible reasons, so each got its own control run.**

| run | code | fixture | expectations | tie class | verdict |
|---|---|---|---|---|---|
| `control-tie-class/` | **this branch (fix in)** | **UNPLANTED**, the lane's own 5 Suppliers | the tie class still declared | **STALE, 0 members** | exit 1 on that class alone — 0 undeclared, 0 stale, 0 changed, 0 classes moved, 0 differences |
| `control-main-code/` | **`origin/main` `8e8ec8ad`, no fix**, its own worktree and `node_modules` | UNPLANTED | main's own file: 3 collation classes + the tie | **STALE, 0 members** — while the **3 collation classes STILL CLAIM 2 MEMBERS EACH** | exit 1 on that class alone, same 0s |

The first control answers the first candidate: **the plant is not why.** The plant does change what
the comparator compares — 20 Suppliers means **21** `/supplier-accounts/:supplierId` requests instead
of **6** — and that was the obvious suspect. But the UNPLANTED run, with the lane's own 5 Suppliers
and nothing added, reports the same class stale with the same 0 members. So the 21-vs-6 is real and
irrelevant to this.

The second control answers the remaining pair — my fix, or ticket 58's own build-to-build
instability — by running the same lane from nothing at `origin/main`'s code, where no column
collates `"C"`. **It is not my fix either.** At main's code the three text-collation classes still
claim 2 members each — so main still has ticket 64's defect and the natural fixture still
discriminates, which is worth having measured on its own — and the tie class is stale *there too*,
the only failure. `control-main-code/still-valid-against-PR59.txt` shows PR #59 (which merged while
these ran) changed 617 files, **0** of them under `apps/api/src` and none of them this lane's
inputs, so the control still speaks about today's `origin/main`.

So it is ticket 58's own build-to-build tie instability, which that class's reason predicted in
writing. The consequence is recorded as **F13**: the `m2-maintenance-suppliers` lane cannot pass
from nothing on main today, and could not before this branch existed. This change repairs it as a
side effect. What nobody had written down is that a tie which *stops* differing is as fatal to a
lane as one that starts — the declaration goes stale and the lane goes red.

**What the lane no longer does, stated plainly.** `getSupplierProfile` still reads those bills with
NO `orderBy` and still sorts them in JS by `billDate` desc over ties, so the lane no longer
*exercises* that tie — it only no longer differs on it. If the tie returns on a future build it will
arrive UNDECLARED and fail this lane, and that is ticket 58's subject, not a new defect.

### The deleted class's own words, preserved so the deletion loses nothing

> TIED SORT KEYS OVER A READ WITH NO ORDER BY - TICKET 58'S CLASS. getSupplierProfile reads the Supplier's bills (SupplierBill and BulkUtilityBill) with NO orderBy, then sorts them in JS by billDate desc. Every bulk bill of a Supplier for one month carries the same billDate (measured on the lane copy: the 18 BulkUtilityBills hold two billDates, 2026-09-03 and 2026-10-03, three bills per Supplier per date), and Array.prototype.sort is stable, so among tied bills the answer keeps whatever order each engine returned an unordered query in - MongoDB's natural order on one side, PostgreSQL's physical order on the other. Neither engine promises that order. ONLY THE ORDER DIFFERS, MEASURED: the sort-array rule keys each bill by its RESOLVED id and compares every bill element-for-element after the sort - kind, number, reference, description, category, building, billDate, dueDate, status, overdue, cancelReason and totalAmount, paidAmount, balance (MONEY leaves, tagged) - all identical. BOUNDED: 2 members (BECO and Mogadishu Water Agency; Banadir Waste Services' tied bills happened to come back alike), pinned by membersSha. RECORDED, NOT FOUGHT: a tie order is exactly what ticket 58 says may move between from-nothing builds, so if this class moves on a rebuild that is ticket 58's subject, not a new difference. NEEDS A REVIEWER.

## 8. The sweep's 23 sites with no model named, and what the review's resolver did to them

The first version of §4's sweep reported **23 non-test `orderBy` sites whose model it could not
name** (and ticket 63's reports 57, 25 of them non-test). They were counted apart and never dropped,
but "counted apart" is not the same as judged: a site with no model has none of its keys classified
against any column, so it contributes nothing to a coverage check that is per column.

Writing `sweep-insensitive-text.mjs` for PR #61's review forced the fix, because the review's own
named site is one of them. `listInvoices` builds its filter on a variable and hands it over later:

```
const where: Prisma.InvoiceWhereInput = { … };                     // :198
where.OR = [{ invoiceNumber: { contains: search, mode: "insensitive" } }, …];   // :249
prisma.invoice.findMany({ where, skip, take, … });                 // :257
```

Line 249 sits inside no delegate call at all. So `lib/prisma-read-sites.mjs` now carries **three**
routes to a model, and only the first existed before: the enclosing delegate call; a
`Prisma.<Model>…Input`-annotated variable's object graph, including every `variable.path = value`
assignment into it; and a variable **bound by being handed to a call** as `where`/`orderBy`/`cursor`
(`const where: any = {}` names no Prisma type anywhere, which is how four controllers build their
search). That is what ticket 80's first acceptance criterion asks for, and it is landed.

## 9. PR #61's review: the fix's own invariant was false, and the column set is now a decision

**`COLLATE "C"` does add a difference.** The claim in §3 was wrong, and all eight arms of §1 were
ordering arms, so nothing tested it:

| probe | `en_US.utf8` | `COLLATE "C"` |
|---|---|---|
| `'Ä' ILIKE 'ä'` | **true** | **false** |
| `lower('ÄÉÖ')` | `'äéö'` | **`'ÄÉÖ'`** |
| `'A' ILIKE 'a'` (ASCII control) | true | true |
| `=`, `LIKE`, `DISTINCT`, unique | unchanged | unchanged |

`ILIKE` and `lower()`/`upper()` fold through the collation's **ctype**; `C`'s folds ASCII only.
MongoDB 8.2.5 **does** fold non-ASCII (`$options: "i"`, which is what Prisma compiles
`mode: "insensitive"` to), so end to end, through the application's own query shape on the lane's
own planted names:

| `supplier.findMany({ name: { contains: "öm", mode: "insensitive" } })` | |
|---|---|
| MongoDB (the reference) | `["Ömer Supplies", "ömer Supplies"]` |
| PostgreSQL `en_US.utf8` | the same — **agrees** |
| PostgreSQL `COLLATE "C"` | `["ömer Supplies"]` — **disagrees** |
| the same search as `"om"` | all three agree — it is the ctype, not the search |

Four ctype checks are now arms of `measure-text-collation.ts`, one of which **asserts the
regression**, so this is a measured fact of the ticket rather than a caveat in prose.

**The overlap decides the column set** (`review-pr61/measure-text-column-roles.json`): 73 text
columns are compared (72 ordered, 1 cursored, 1 ranged), 98 are searched insensitively, **13 are
both**, and 1135 have neither role. `invoice.invoice_number` is in the 13 — ticket 72 orders by it
and `InvoiceController:249` searches it on the same paged read — and so is **`supplier.name`, this
ticket's own column**. No collation satisfies both on one column, so the 13 are a design fork;
`review-pr61/THE-FORK.md` sets out four candidate resolutions with their costs and **picks none**.
Two of the four cost this ticket all three of its releases.

**What is fixed here regardless of the ruling:** the false invariant is deleted from the generator,
this README and the `held-routes.json` comment; the ctype arms exist; `sweep-insensitive-text.mjs`,
`measure-text-column-roles.mjs` and the shared resolver are committed so the overlap is
re-derivable; the generator now **exits 2** on any String field carrying a native type (every
statement it writes says `TYPE text`); the read-back asserts `atttypid = 'text'::regtype` as well as
the collation; and the comparator gained a **non-ASCII search request** so this class reddens a lane
run instead of passing on ASCII. Each of the last three is proven both ways in `review-pr61/`.

**Smaller things the review was right about, recorded:** 0003's `BEGIN`/`COMMIT` is **stripped** by
the runner, which applies the 1332 statements autocommitted so one failure is named rather than
hidden — the file header now says so, and the post-apply read-back is what turns a half-applied run
into a FAIL. `apps/api/scripts/m1b/run-m1b.sh:57` never applies 0003, so `sukaan_m1b` now differs
from every lane database; harmless today because nothing there has an `ORDER BY`, and listed so it
is not a surprise later. `gate/coverage-run-B-main-only.txt` is **not** a single-branch clone — it is
the full ref union with main's `held-routes.json` checked out, which is the better one-variable
comparison and is what `gate/README.md` now says.
