# M2 reports-tie rerun (2 Dec 2026): admin-reports and reports-manager, unparked

Both report lanes were ported to main by PR #48 and parked on the same two routes
(`docs/docs/findings/M2-port66-followup-1202/README.md`, "Parked / walls" item 3): rent-collection
and stock-valuation. This round characterises both, gives them their rules under the ticket-58 / PR
#43 precedent, and takes each lane from nothing to PASS twice.

Branch: `rerun/reports-tie-rules` from `origin/main` (17ee09a1). Resources of this rerun: its own
mongod on port 27361 (dbpaths under `C:/dev/rpt-tie-dbs`, deleted after each run's evidence was
committed), PostgreSQL databases `rpt_tie_admin_reports` / `rpt_tie_reports_manager` in sukaan-pg
(dropped at the end: `pg-databases-dropped.txt`), harness ports 4871/4872. The runner gained one
line for that: `P66_PG_DB` overrides the PostgreSQL database name (retake-port66-lane.sh), in the
file's own `${VAR:-default}` pattern, so a rerun does not collide with a sibling worker's databases.

## The characterisation (measured, not assumed)

Both measurements are in each lane's `ties-measurement.txt`
(`scripts/m2/measure-report-ties.mjs`, run against the lane's own copies while they were live).

**rent-collection - a real cross-engine tie, narrower than it first looked.** The handler sorts
rows in JavaScript by `date` desc ALONE (rent-collection-report.service.ts:246), a STABLE sort
over the concatenation of an invoice read ordered by `periodStartDate` desc alone and an
orphan-payment read ordered by `paidAt` desc alone, payments appended AFTER invoices. So within a
`date` tie the order is not wholly engine-arbitrary: invoice rows precede payment rows and arrive
in `periodStartDate` desc order; only rows tied on ALL of (date, source, month) fall to engine
order (`month` = calendarMonthKey(periodStartDate) at :199, the row's own image of the inner sort
key). Measured on the lane copy (`ties-measurement.txt`): 93 invoice rows, 4 distinct dueDates and
4 distinct periodStartDates, 92 of 93 rows in 3 JOINT (dueDate, periodStartDate) tied groups on
BOTH sides; 0 orphan payments; each engine's sequence repeats in place across two runs of the same
query; and CROSS-ARM (PostgreSQL ids mapped through legacy_id) the raw sequences DIFFER while the
sequences of joint-tie groups-as-sets are IDENTICAL - every cross-arm order difference is inside a
joint tie. (Cited, not measured by this script: PostgreSQL's tie order also differs between two
from-nothing loads of byte-identical data - normalisation.ts's tiesBy note, measured on
M2-core-manager-merged-1202.) **Rule taken: the PR #43 `tiesBy` precedent, no product change** -
`sort-array` by the RESOLVED row id with `reportOrder: true` and
`tiesBy: ["date", "source", "month"]` (widened from `["date"]` on PR #51's review, so a
PostgreSQL arm that lost the `periodStartDate` desc orderBy, or sorted payments before invoices,
is still a difference): membership and every field of every member (money included) still compared
exactly, the order still reported, rows tied on the full key compared as a set. The response is
not paged, so no tie group is cut.

**stock-valuation /data/items - NOT a tie; an id spelling.** Characterised first, as required: its
sort is `(kind, name.localeCompare, itemId)` (stock-valuation-rules.ts:157-162). The final tiebreak
key is the item's own id, whose spelling is engine-specific - but that tiebreak only engages when
two items share a `(kind, name)`, and the fixture's 7 item names are ALL DISTINCT (0 tied groups on
either side, `ties-measurement.txt`). Both arms order identically, and every one of the route's 21
differences is at `/data/items/N/itemId` and nothing else: pure id spellings. A `tiesBy` was tried
here first and THE COMPARATOR ITSELF NAMED IT STALE (`record/derive-input-report.json`,
`staleNormalisationRules`), which is the measurement and the gate agreeing. **Rule taken: a
polymorphic `resolve-id` alone** - a SUPPLY item is an InventoryItem and a SHOP_PRODUCT item is a
SaleProduct (stock.service.ts:182,198); every PostgreSQL value at the pointer resolves through
legacy_id to the row the MongoDB side names - 9 InventoryItem + 12 SaleProduct on admin-reports,
18 + 24 on reports-manager, `unresolved: 0` and `mismatched: 0` printed explicitly - measured by
the committed `scripts/m2/probe-itemid-models.mjs` (the deriver refuses a two-model pointer by
design), output in each lane's `itemid-models-probe.txt`, reproduced against a fresh
from-nothing load (which also proves the surrogate ids are load-stable).

**rent-collection row ids.** After the tie rule paired rows by resolved identity, the remaining 442
differences were id spellings; `derive-resolve-id-rules.mjs` derived `/data/rows/[]/id -> Invoice`
from the record report (`record/derive-output.txt`). The handler can also emit orphan
FinancialPayment rows at this pointer, but the fixture holds 0 orphan payments, so FinancialPayment
was never seen and is not declared.

## The runs

Each lane first ran a from-nothing derive phase: admin-reports a `--record` run plus a plain
comparator run (`record/`), reports-manager a plain comparator run (`derive-input/`) - each the
input to its own lane's rule derivation. Then each lane ran TWO full from-nothing retakes per
rule version: pass-a/pass-b under `tiesBy: ["date"]`, and pass-c/pass-d after PR #51's review
widened the key to `["date", "source", "month"]` (the earlier passes remain committed as the
narrow rule's evidence; the current rule is proved by pass-c/pass-d). Verdicts are exit codes and
the reports' own verdict fields, agreeing (`retake-port66-lane.sh` refuses a disagreement);
nothing was grepped from prose.

| lane | run | RETAKE exit | comparator runs 1 and 2 (exit codes) | report verdicts (both runs) |
| --- | --- | --- | --- | --- |
| admin-reports | pass-a | 0 | 0, 0 | PASS, PASS (5 declared differences: the sms classes; classesStale empty; stale rules empty) |
| admin-reports | pass-b | 0 | 0, 0 | PASS, PASS (same judgement) |
| reports-manager | pass-a | 0 | 0, 0 | PASS, PASS (10 declared difference members: the sms classes; classesStale empty; stale rules empty) |
| reports-manager | pass-b | 0 | 0, 0 | PASS, PASS (same judgement) |
| admin-reports | pass-c (widened key) | 0 | 0, 0 | PASS, PASS (5 declared sms diffs; classesStale empty; stale rules empty - the widened tiesBy absorbed real ties) |
| admin-reports | pass-d (widened key) | 0 | 0, 0 | PASS, PASS (same judgement) |
| reports-manager | pass-c (widened key) | 0 | 0, 0 | PASS, PASS (10 declared sms members; classesStale empty; stale rules empty) |
| reports-manager | pass-d (widened key) | 0 | 0, 0 | PASS, PASS (same judgement) |

sms-by-building stays as it was: its 5 declared classes per lane carry the #32 (a) owner ruling,
needsReviewer true, untouched here; they count now that a PASS report commits.

occupancy-vacancy ×2 stay HELD under ticket 68 (`scripts/held-routes.json`, a sibling worker's);
nothing here touches them and COVERED subtracts them.

## The gate

Quoted from `node scripts/coverage-across-refs.mjs` run from this worktree at `79c1dfc1` (the
pass-c/pass-d evidence commit; output committed as `coverage-gate.txt`, gate exit 0 - the first
round's run at `865d051d` gave the same number):

> COVERED (identical + owner-ruled - held):      427  <- the coverage number

That is **+18 over PR #48's final 409**: the 10 admin/reports and 10 manager/reports routes join
the union, minus occupancy-vacancy x2, which stay HELD under ticket 68 and are subtracted by the
gate (11 of 11 listed holds excluded, unchanged).

## Money

Neither lane is a money lane (`P66_MONEY=0` in both wrappers): the money gate still ran in every
retake (every Float carried by the model set has a verdict, exit 0, `08-money-verdicts.json`), and
money pointers in responses are compared exactly, never within an epsilon. The `moneytables` step
is not part of these lanes' contract.
