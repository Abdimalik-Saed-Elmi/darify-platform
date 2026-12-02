# M2 `m2-financial-admin` - declaration hygiene, 26 Nov 2026

**Reports in git (ruling J):** the comparator reports behind this claim are committed beside this
README - `m2-financial-admin-hygiene-run1-comparator-report.json`, `m2-financial-admin-hygiene-run2-comparator-report.json`,
and the control `before-the-fix-old-declarations-FAIL-comparator-report.json`.

**28 of 28 read routes compared, 0 UNREACHED, verdict PASS twice (exit 0 and the report's `verdict`
field agreeing), `money.comparedExactly` true, `epsilonUsed` false. PASS means every difference is
declared by name and content. 16 of the 28 are DECLARED and go to a reviewer, and one of those is
a money screen showing a different page of invoices.**

| | routes |
|---|---|
| identical, both sides 200 with records (reviewer-free) | **11** (`probe-identical-bodies.txt`) |
| identical, matched error only | 1 - `invoices/:invoiceId/waafi-status/:referenceId`, 404 on both |
| identical, empty on both sides only | 0 |
| declared -> reviewer | **16** |
| of which MongoDB 200 / PostgreSQL 500 on `isSet` | **3** - `accounts`, `invoices/bulk-generate/preview`, `utility-charges/units` |
| UNREACHED | 0 |

## What the FAIL was

40 classes moved and 1 class stale, **all 41 on two routes**: `GET /invoices` (40) and
`GET /invoices/kpis` (1). The 40 are keyed by array index (`/data/14/balance`), and `listInvoices`
orders by `invoiceDate desc` alone, so which tied invoice lands on which page is decided by the
engine. A second PostgreSQL database built from empty today reproduces the 08:18 retake's whole
difference set - **1,594 of 1,594, identical** - so the membership is what the current migration
produces, and it is not what was recorded on 25 Nov.

## What was changed, and only this (`expected-differences-financial-admin.json`)

1. **39 classes on `GET /invoices`** ("THE LIST RETURNS A DIFFERENT PAGE"): `cause` named, reason
   extended to say what is measured and what the declaration does not claim, `membersSha`/`members`
   re-pinned where they had moved. Their keyPatterns are unchanged.
2. **`/data/[]/legacyId` and `/data/[]/utilityCharges/(order)` on `GET /invoices`**: re-pinned only.
   Their causes are per-row and unchanged; their members moved because the rows did.
   (40 moved classes = 38 of the 39 above + these two; the 39th had not moved and keeps its sha.)
3. **`GET /invoices/kpis /data/amountOutstanding` REMOVED - it matched nothing.** See below.

No class added. No keyPattern changed. The other 44 classes are byte-identical (86 before: 41 touched, 1 removed, 44 untouched).

**The cause is measured per member** - `scripts/m2/prove-a-different-page-is-a-tie.mjs`,
`prove-a-different-page-is-a-tie.json`, PASS exit 0:

- **A.** 710 members examined, which is the number the comparator found for these classes. 707 sit
  on one of the 22 rows where the report itself says *the two ids denote different records*; 3 are
  the page-order members; **0 sit on a row where both sides hold the same invoice.**
- **B.** On all three requests the left and right pages carry the same multiset of `invoiceDate`
  (default paging: 1 + 32 + 17 on both sides, 46 of 50 invoices on both pages).
- **C.** `GET /invoices/:invoiceId` was asked for all 93 invoices, 200 on both sides for all 93, and
  **no money pointer differs on any of them.**

Negative control: one misaligned row made to look aligned -> FAIL exit 1, 35 members named.

## What a reviewer should disagree with, if anything

- **The money in those 39 classes is the money of a different invoice.** That is not a tolerance and
  not a money defect in the migrated data (C), and it IS a defect on the screen: page 2 of the
  invoice list is not the same five invoices on PostgreSQL. The fix is a tie-break in
  `listInvoices`, which nobody has made. Declaring it does not make it acceptable.
- **The pin is an observation of what the current migration produces.** It can move on a rebuild
  with no code change. The declaration says so in its own reason.
- **The removed `kpis` class is a finding that went quiet, not one that was fixed.** It recorded
  `amountOutstanding` 4812.3 on MongoDB against 4812.299999999999 on PostgreSQL: a float sum whose
  last bits depend on row order. On both databases built today the two sides agree, so the
  declaration matched nothing and a stale declaration fails the run by design. **If it comes back
  it comes back UNDECLARED and the lane FAILs, which is the right failure for a money total that
  is not reproducible.** It is not declared as a tolerance and must not be.
- The five other paged lists (`payments`, `utility-charges`, `owner-invoices`,
  `owner-invoice-payments`, `owner-payments`) have the same shape and did not move. Untouched.

## Not changed

`isSet` is not fixed here (branch `m2-isset-translation`). No request was changed in this lane.

## Resources (all new)

mongod 27233 rs `m2hyg`, MongoDB db `m2_financial_admin_mongo_hyg`; PostgreSQL db
`m2_financial_admin_pg_hyg1126` from empty; harness 4761/4762. Built by the lane's own
`retake-lane.sh` (steps `pgdb ddl migrate`, then `compare`): load 1 = load 2, legacy_id coverage
PASS, `10-measure2.txt` sorted byte-identical to the 08:18 retake's.
