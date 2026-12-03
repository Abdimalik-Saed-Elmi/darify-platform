# Ticket 72 — the invoice list gets a total order, measured onto both arms (3 December 2026)

`listInvoices` (`apps/api/src/controller/admin/financial/InvoiceController.ts`) was
`orderBy: { invoiceDate: "desc" }` with no second key, over `skip`/`take`, and `invoiceDate` is a
DAY. One handler serves both held routes — `/api/v1/manager/financial/invoices` and
`/api/v1/admin/financial/invoices` are the same `listInvoices` mounted twice — and both engines run
that one query, so a key added here lands on BOTH ARMS by construction. It now reads:

    orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }, { invoiceNumber: "desc" }]

Branch `fix/72-invoice-tiebreak`, cut from `origin/main` `6d250afe`.

**Own resources.** Lane mongods on **27413** (financial-manager, replset `t72fm`) and **27414**
(financial-admin, `t72fa`), and **27411** for the measurement build; dbpaths under
`C:/dev/t72-dbs/`, each created from nothing per run and removed once its evidence was committed;
harness ports **4891/4892** and **4893/4894**; PostgreSQL `t72_financial_manager_pg`,
`t72_financial_admin_pg` and `t72_fm_measure_pg` in the `sukaan-pg` container, dropped at the end
(`pg-databases-dropped.txt`). The fixture source `sukaan_b23_test` on 27017 was **READ ONLY**: the
probes only read it (find/aggregate/explain), and the one probe that writes (the layout control) ran
on a lane copy, into a scratch database it created and dropped itself.

## 1. The measurement came first — and it falsified two of the ticket's own assumptions

`measure/commands.txt` holds every command next to its output. The ticket names PR #43's precedent
(`measure-staff-building-order.mjs`: `resolveStaffBuildingIdsForUser` took `[createdAt, id]`
BECAUSE that was MongoDB's measured order) and this followed it — measure, then choose.

### 1a. What MongoDB actually returns inside an `invoiceDate` tie

`measure-invoice-tie-order.mjs`, 12 reads per company through the pipeline Prisma's MongoDB
connector runs for a `findMany` with an `orderBy` and a `skip`/`take` (`$match`, `$sort`, `$skip`,
`$limit`), plus `find().sort()`, plus the four paged shapes the comparator requests. Run twice: on
the read-only fixture source (`measure/fixture-source.json`, exit 1) and on a lane copy
(`measure/lane-copy-layout-control.json`, exit 1).

| measured | value |
| --- | --- |
| live invoices in one company (`isDeleted: false`, status ≠ CANCELLED — the handler's default tab) | 93 |
| distinct `invoiceDate` values / tie groups / rows inside a tie group | 4 / 3 (28, 32, 32) / **92 of 93** |
| page boundaries this route serves that fall INSIDE a tie group | after row 5 ✔, after row 10 ✔, after row 50 ✔ |
| `stableAcrossReads` / `distinctOrders` / `find` agrees with the connector's aggregate | true / 1 / true |
| **`reproducibleByADeterministicKey`** | **false** |

**No candidate key reproduces Mongo's order** — `_id` asc, `_id` desc, `createdAt` asc, `createdAt`
desc, `invoiceNumber` asc, `invoiceNumber` desc and `$natural` each reproduce **0 of 1** companies,
while every one of them IS a total order on this data (`isATotalOrderEverywhere: true`). So the
failure is not a residual tie: MongoDB's blocking `$sort` simply does not return ties in any of
those orders, and `$natural` is not it either.

### 1b. The layout control: Mongo's tie order is decided BY the layout — and is not the layout's order

The same documents were inserted into two scratch collections — one in `_id` ASCENDING order, one in
`_id` DESCENDING — with the same (absent) indexes, and the SAME `$sort` pipeline run against both.
**All six fields, including the three that rule out `$natural`:**

    insertionOrderChangedTheSortOutput   true     the output MOVES when the layout changes
    eachStableOnItsOwnLayout             true     and is stable for a given layout
    ascSortedEqualsMeasuredDbOrder       true     (the loader inserts sorted by _id)
    descSortedEqualsMeasuredDbOrder      false
    ascSortedEqualsItsNatural            false  <- the sorted output is NOT that collection's own
    naturalEqualsObserved                false  <- natural order, and $natural does not reproduce
    candidates.natural.reproduces        false  <- the database's order either (0 of 1, diverging
                                                  at the SECOND ROW)

**PR #58's review caught an overstatement here and it is corrected:** this is NOT "the collection's
physical scan order". The sorted output is not equal to the natural order of the very collection it
came from (`ascSortedEqualsItsNatural: false`), and `$natural` reproduces the database's observed
order 0 of 1 times. What the measurement supports is the weaker and stranger statement: Mongo's
within-tie order is a **deterministic function OF the layout through a non-stable blocking `$sort`** —
decided by the layout without being readable off it. The distinction is operational, not pedantic:
a later engineer who reads "scan order" may try to restore the old behaviour with
`hint({ $natural: 1 })`, and this data says that does not reproduce it.

**And it is weaker still than a function of the layout: it depends on the MATCHED SET.** Re-derived
from this ticket's own pre-fix captures (PR #58's review found it; recomputed here from the two
manifests in `mongo-bytes/before`): hassan's `?buildingId=` list and his unfiltered list share **31
invoices and put them in a different relative order, diverging at the FIRST shared row**. The same
two rows come back in opposite order depending on which OTHER rows the query matched.

**This is the finding that decides the shape of the fix**, and it decides it more sharply than first
argued. The financial-manager unpark measured that PostgreSQL breaks an `invoiceDate` tie by physical
row layout (`../M2-financial-manager-unpark-1203/README.md` §1); asked the same question, **MongoDB
is no better**, and the Mongo arm's apparent cross-build stability is only the loader inserting in
the same order every time. So:

- **ticket 72's acceptance criterion 1's "likely answer" is wrong** — `[{ invoiceDate: "desc" },
  { id: "desc" }]` does not match Mongo's order, and neither does anything else;
- **acceptance criterion 3 — "the Mongo arm's responses byte-identical before and after" — is
  unachievable, and not merely hard.** Because the order depends on the matched set, there is no
  per-row value to reproduce: no ORDER BY key, no index hint, no `$natural`, and not even a persisted
  rank column could preserve it. It was not quietly dropped: it was RUN, and the difference
  enumerated (§3 below).

The fix is therefore a deterministic key **chosen for both arms**, with the Mongo arm pinned at what
that key produces, and the change **declared as an intentional behaviour change rather than a
preservation**.

### 1c. Which key orders BOTH arms identically

`measure-tiebreak-portability.mjs` (`measure/tiebreak-portability.json`, exit **0**) read the same
row set from both live arms of a loaded lane copy under each candidate `ORDER BY`, mapped both to the
MongoDB ObjectId (PostgreSQL through `legacy_id`) and compared:

| candidate | orders both arms identically | a total order | portable value |
| --- | --- | --- | --- |
| `id` desc / asc | **NO — diverges at the SECOND ROW** | yes | **no** |
| `createdAt` desc / asc | yes | yes | yes |
| `invoiceNumber` desc / asc | yes | yes | yes |

And the handler as it stood: `armsIdentical: false`, **4 of 93 rows in the same slot on both arms**,
45 of 50 of the default page's rows in common — each arm stable across two reads of its own, and
still disagreeing with the other.

Why `id` fails, and it is not an artifact of the harness: the PostgreSQL row's id is
`@default(cuid())` in production (`schema.postgres.prisma`) and
`"c" + base36(sha256("m2|Invoice|" + objectIdHex))` in the lane loader
(`migrate-financial-manager.mjs:137`). Neither is order-isomorphic to an ObjectId, so `{ id: "desc" }`
orders the two arms by two unrelated things — "an order difference on every page", precisely the
trap the ticket warned of, measured rather than reasoned.

### 1d. Why these three keys

- **`createdAt` desc** — a timestamp the import copies verbatim, so no collation is involved; it
  orders both arms identically (measured) and is distinct in every tie group of this fixture.
- **`invoiceNumber` desc** — unique per company BY CONSTRAINT (`@@unique([companyId, invoiceNumber])`)
  and this read is always company-scoped, so the order is **total by construction** and not by
  observation of one fixture. It is also the house precedent: `getOwnerInvoices` already orders
  `[{ periodStart: "desc" }, { invoiceNumber: "desc" }]` (`OwnerInvoiceController.ts:144`).
  Its comparison is a collation question, so that was measured too: the PostgreSQL database collates
  `en_US.utf8` and still agrees with MongoDB's code-unit order on this column. **And the premise
  under that agreement is now itself measured** (PR #58's review fix 2, which rightly pointed out
  that the lane proof never made this key decisive — `createdAt` is distinct in all three tie groups,
  so `invoiceNumber` never broke a tie in the 174 or 345 comparisons):
  `prove-invoice-number-shape.mjs`, exit **0**, scans every Invoice document of the snapshot — 93 of
  93 match `^INV-\d{2}-\d{4,6}$`, one skeleton `INV-NN-NNNNNN`, one length, no non-ASCII, no lower
  case — and sorts the distinct numbers by code unit and again with their punctuation stripped: the
  two orders are **IDENTICAL**, so no punctuation-level collation difference is expressible on this
  data. The named risk (a legacy number missing the second hyphen: `INV25-0001` vs `INV-25-0002`,
  where `'2' > '-'` by code unit but the hyphen is ignored at a locale's primary level) is real for
  FUTURE data, so **this site is now registered with ticket 64** (its 3 Dec amendment names the
  orderBy explicitly) and that probe is what reddens when the premise stops holding.
- **`invoiceDate` desc stays first**, so the route's answer keeps the order it advertises.
- **`legacy_id` was considered and rejected** (PR #58's review asked why it was not in the candidate
  set, and it is a fair question): it is the ONE PostgreSQL column that is order-isomorphic to the
  ObjectId, so it would have ordered the two arms alike — but ADR-055 makes it import-only (written
  once, never read by application code, and ticket 17's check proves that), so the product may not
  sort on it. It would not have preserved Mongo's order either, which §1b now shows is impossible for
  any key.

Both trailing keys are kept rather than one: `createdAt` carries the semantics (within a day, newest
first) without a collation, and `invoiceNumber` guarantees totality where `createdAt` ties — the
fixture has such a pair, and the exact-output test plants one on the page boundary on purpose.

## 2. The pin, and the exact-output tests

`known-bugs-row-order.test.ts`'s KNOWN BUG 5 pin for the invoice list is **replaced by a pin on the
new three-key order**, which is what that file's own header instructs when a tiebreaker lands. The
second half of KNOWN BUG 5 (`getOwnerLedger`, `startDate` alone) is not ticket 72's and its pin
stands untouched — the bug is half fixed, and the half that is not still reads as a known bug.

`invoice-list-tiebreak.test.ts` (7 tests) is the part a pin cannot do: 64 invoices over three
`invoiceDate` values whose third tie group straddles the row-50/51 boundary, with rows 50 and 51
sharing a `createdAt` MILLISECOND, run through an in-memory engine that applies the handler's own
`where`/`orderBy`/`skip`/`take` — the exact default page by id, `?page=1&limit=5`, `?page=2&limit=5`,
a `buildingId`-filtered uncut list, the pages partitioning the list, and **the same rows in three
different physical layouts answering identically**.

**The planted control says what those tests are worth** (`tests/plant-single-key-command.txt`,
`tests/plant-single-key-report.json`): with the handler reverted to the single key and nothing else
changed, vitest exits 1 and its JSON reporter says `numFailedTests 4, numPassedTests 3` — the three
exact-output tests and the layout-independence test redden. The three that still pass are recorded
as passing ON PURPOSE: an in-memory engine cannot reproduce MongoDB's top-K sort, so the partition
property holds there by construction and proves nothing about an engine. The engine evidence is
`measure/` and `mongo-bytes/`.

## 3. The Mongo arm's bytes, before and after (criterion 3, run rather than dropped)

`mongo-bytes/README.txt` has the commands and the enumeration; `capture-invoice-list-bytes.mjs`
drives the harness with the comparator's own request shapes and principal headers. Captured on the
same databases with nothing changed but the handler; `--compare` exits **1 = CHANGED**:

- all 8 requests' bytes changed — as they must, since the order they encode is now defined;
- the three UNCUT lists keep the **same set of rows** in a defined order;
- the five CUT pages re-cut (default page 47 of 50 rows in common; the limit-5 pages 0 and 2 of 5);
- **every invoice present in both captures keeps `invoiceNumber`, `totalAmount`, `paidAmount`,
  `balance` and `status` exactly** (`everySharedRowKeptItsMoneyFields: true` for all 8). No money
  moved; records did.

## 4. The 84 declared classes, deleted on the comparator's own naming

Each lane was run FROM NOTHING with the fix in place and its OLD declarations untouched, so the
judge had to say what became of them (`runs/fm-deletion-evidence`, `runs/fa-deletion-evidence`, with
their driver logs):

| lane | verdict channels | judgement | comparisons | differences |
| --- | --- | --- | --- | --- |
| m2-financial-manager | RETAKE-EXIT-CODE **1**; comparator exit 1 and report `verdict` FAIL, agreeing | 0 undeclared, 0 changed, 0 unhashed, **0 classes moved, 44 classes STALE** | 174 | **0** |
| m2-financial-admin | RETAKE-EXIT-CODE **1**; comparator exit 1 and report `verdict` FAIL, agreeing | 0 undeclared, 0 changed, 0 unhashed, **0 classes moved, 40 classes STALE** | 345 | **0** |

**ZERO DIFFERENCES is the figure to read.** The manager lane reported 548 differences at its unpark
and the admin lane 719, every one of them declared on this one route; after the tiebreak the two arms
answer identically on all 174 and all 345 comparisons. Nothing moved to another class and nothing new
appeared: the classes did not shift, they ceased to exist.

`scripts/m2/retire-stale-classes.mjs` then removed exactly the names each report's
`judgement.classesStale` holds — refusing any name the file does not carry — keyed on the report's own
`lane` field rather than on the branch it sits on: 44 and 40 retired, exit **0** both
(`runs/fm-retire-stale.log`, `runs/fa-retire-stale.log`). Both declaration files now hold **0 classes
and 0 differences**.

The comparator rules keep `by: "id"` and `reportOrder: true` on both lanes' `/invoices` `/data` rule
— members still matched on resolved identity, the order still reported — and the manager rule's
ticket-58 `tiesBy: ["invoiceDate"]` is **removed**: it existed to compare engine-dependent tie orders
as a SET, and keeping it would now compare as a set precisely the order this ticket makes
deterministic. The admin mirror never carried one.

## 5. The two lanes, from nothing, twice each

Each of the four runs is from nothing: a mongod on a dbpath that did not exist, the model set's
collections copied from the READ-ONLY fixture source to the lane's own mongod, PostgreSQL dropped and
created from empty, baseline + raw DDL, two loads proved byte-identical on every row count and
in-PostgreSQL checksum, `legacy_id` coverage equal to the source document count (40 and 52 tables).

| run | lane | verdict |
| --- | --- | --- |
| `runs/fm-pass-a` | m2-financial-manager | **RETAKE-EXIT-CODE 0** — comparator PASS x2 with report `verdict` and exit code agreeing both times; two-run stability exit 0 (174 comparisons each, **0 differences** identical by key and content sha); drift clean; money gate exit 0; money tables PASS (40 models, 10,631 numeric values compared exactly, 1 different, 0 undeclared) |
| `runs/fm-pass-b` | m2-financial-manager | **RETAKE-EXIT-CODE 0** — same shape, same figures |
| `runs/fa-pass-a` | m2-financial-admin | **RETAKE-EXIT-CODE 0** — comparator PASS x2 agreeing; stability exit 0 (345 comparisons each, **0 differences**); drift clean; read-back exit 0 (the declared deferred edge); money gate exit 0; money tables PASS (50 models, 10,659 values, 1 different, 0 undeclared) |
| `runs/fa-pass-b` | m2-financial-admin | **RETAKE-EXIT-CODE 0** — same shape, same figures |

The one money-table value that differs in each lane is the known `Account.balance` one-ulp BSON
artifact already declared in `money-tables-declared-<lane>.json` (0 undeclared); the money commands
are recorded next to their outputs in every run (`08-money-verdicts-command.txt`,
`money-tables-command.txt`), each with its exit code, and the driver's credential redaction is intact
- no `sukaan:sukaan@` in any file added here.

**CROSS-BUILD, AND THIS IS THE ONE F4 SAID COULD NOT HAPPEN.** `compare-two-reports.mjs` across the
two INDEPENDENT from-nothing builds exits **0** for both lanes - pass-a's run 2 against pass-b's run
2, 174 and 345 comparisons each, 0 differences identical by key and content sha, every request's URLs
and statuses identical (`runs/compare-fm-pass-a-vs-pass-b.txt`,
`runs/compare-fa-pass-a-vs-pass-b.txt`). F4's impossibility was "a declaration set pins at most one
of the engine's order modes, so no declaration can make a multi-modal route pass twice from nothing".
It is answered not by a better declaration but by the route having ONE mode: there is nothing left to
declare, and each lane passes twice from nothing with zero declared classes.

**And the two `(order)` classes PR #53 and PR #54 argued over are gone with the rest.** Both lanes'
`/data/[]/utilityCharges/(order)` classes are in the retired list (`runs/fm-retire-stale.log`,
`runs/fa-retire-stale.log`). Those reviews measured the "ticket 57 enum order" attribution FALSE and
re-pointed them at ticket 72's cut-page misalignment; fixing the invoice list's order deleted them,
which is that re-attribution proved rather than argued.

## 6. The holds released

`scripts/held-routes.json`: **10 holds → 8**, by route, these two and nothing else:

    /api/v1/manager/financial/invoices   (ticket 72)
    /api/v1/admin/financial/invoices     (ticket 72)

The four ticket-69 entries are untouched; a concurrent worker is removing those on its own branch, and
the correct merge keeps BOTH sides' removals (4 holds remaining, not 8 and not 6).

## 7. Coverage gate

`node scripts/coverage-across-refs.mjs`, four runs, each with its own exit code - `gate/README.md`
holds the method and the arithmetic; the four stdout files sit beside it.

**Main alone measures COVERED 442** (a fresh `--single-branch` clone of `main` at `6d250afe`, so no
unmerged branch is in the union), 10 holds, gate exit 0. **Main plus this branch measures COVERED
444**, 8 holds, gate exit 0:

    COVERED (identical + owner-ruled - held):      442   <- origin/main alone, at 6d250afe
    COVERED (identical + owner-ruled - held):      444   <- main + fix/72-invoice-tiebreak at 28c40949

`DISTINCT routes ANSWERING IDENTICALLY` is 443 in both, unchanged: the two invoice routes already
answered 200/200 on every request, and it was the hold that kept them out of COVERED. So **this
branch is worth exactly +2, and both come from the two holds it releases.**

The run taken from this worktree BEFORE the release still read 442 with the four PASS runs already
committed, which is the point worth keeping: the gate holds BY ROUTE, not by report. The runs earn
the release; the release is what scores it. And the run taken from this worktree over every ref is
reported separately, because this machine carries a sibling worker's branch and a figure from here
cannot be attributed to this branch alone. It reads **444 as well**, identical to the two-ref run in
every line - the sibling's branch holds no new reports yet and has not released its holds - and the
gate exited 0 in all four runs.

## 8. Second defects

**F10, appended to `BROKEN-81-CAUSES.md` and dated:** MongoDB answers its own paged read
inconsistently. `$sort` + `$limit` is a top-K sort that selects different tie members than the full
sort, so page 1 and page 2 of this route cover only **91 of 93 invoices — 2 are returned on BOTH
pages and 2 on NEITHER** (`measure/mongo-pages-overlap.txt`, computed from the probes' own `paged`
fields, identical on the fixture source and on a lane copy). No port involved: a user clicking to
page 2 sees that today. The same total order ends it, and the shape is a candidate wherever a paged
read orders on a non-unique key (`sweep-tied-order.mjs` enumerates those sites).

Also recorded there: the fact underneath F4, now measured on the REFERENCE arm — neither engine's
within-tie order is a property of the data.

**F10 IS A CLASS, NOT THIS ROUTE'S BUG, and it now has its own ticket:**
`docs/docs/plans/migration/76-paged-reads-without-a-total-order.md` (created on PR #58's review,
which refused to let F10 stand as one route's finding). The next site is named there and is a MONEY
read: `listPayments` (`PaymentController.ts:348-353`) is `skip`/`take` with
`orderBy: { createdAt: "desc" }` and no tiebreak, so payments sharing a deposit-settlement
millisecond can appear twice or never **today** — rarer than `invoiceDate`'s day and therefore worse,
because it will not appear in a fixture, it will appear in a reconciled month. Ticket 76 requires the
sweep's paged sites inventoried, each judged for totality, portability measured per site (the
`{ id: "desc" }` trap is measured, not hypothetical) and the pages-cover-the-set property proven on
the engine per fixed site, with this ticket as the worked example.

## 9. What this change does NOT do

- **Mask register R3 is not deleted, and leaving it is SAFE for a reason that is a run** (PR #58's
  review asked for the reason rather than the decision): the golden master requests this output as
  `?month=3&year=2025&limit=100` over a ~64-row list
  (`apps/api/scripts/golden-master/scenario.ts:351-354`), so **the page is UNCUT** — membership
  cannot move, only order can, and R3 tie-sorts by Building name / Unit number / `periodStartDate`
  regardless of the order the handler delivered. That is why all four golden-master suites pass
  unchanged here (`tests/full-suite-exit-code.txt`). Deleting R3 would change the recorded output
  order and so re-record the baseline, which is its own change with its own proof. **The consequence
  to watch:** if that March 2025 set ever exceeds `limit=100` the page becomes cut, membership
  becomes order-dependent again, and the baseline would diverge SILENTLY — R3 would tie-sort a
  different SET of rows and still satisfy its own `primary` assertion. Recorded in
  `PHASE-0-mask-register.md` and `known-bugs-phase0.md`.
- **`getOwnerLedger` is untouched** (KNOWN BUG 5's other half, R4).
- **The comparator's report shape is untouched** (F7 stands: `judgement.classesDeclared` still drops
  `needsReviewer`). It does not bear on this lane any more — there are no declared classes left to be
  unsigned.
