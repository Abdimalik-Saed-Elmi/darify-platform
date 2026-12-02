# M2 financial-manager unparked - the moved classes measured, re-pinned on the measurement, two from-nothing PASSes (3 December 2026)

The ticket 66 follow-up parked this lane (`../M2-port66-followup-1202/README.md`, "Parked / walls" item 2):
39 declared `/invoices` classes MOVED, re-pinning "a reviewer's verdict", plus 4 undeclared
`utilityCharges/(order)` differences it attributed to ticket 57's enum order. The unpark brief's hypothesis
was that step 0's #33 backfills (+2 open Mandates on `sukaan_b23_test`) moved the classes. **Both
attributions were measured before any pin was touched, and both are rejected by the measurement.**

Branch `rerun/financial-manager-unpark`, cut from origin/main `77f86f54`.

**Own resources.**
- lane mongod on **27381**, replica set `fmunpark`, dbpath `C:/dev/fm-dbs/fm-unpark-mongo` (created from
  nothing per run, removed after every run);
- PostgreSQL **`fm_unpark_financial_manager_pg`** in sukaan-pg, dropped and created from empty per run;
- harness ports **4881/4882**;
- the fixture source `sukaan_b23_test` on 27017 was READ ONLY (the driver copies the model set's
  collections to the lane's own mongod and loads from that copy).

## 1. WHY the 39 classes moved - measured, not assumed

`apps/api/scripts/m2/measure-moved-classes-financial-manager.mjs`, recomputable from this branch alone
(`moved-classes-cause-command.txt`; report `moved-classes-cause.json`, log `moved-classes-cause.log`, exit **0**).
Inputs: the 25-Nov PASS report (M2-coverage-artifacts-0018), the 26-Nov control report (committed here as
`nov26-control-run2-comparator-report.json`, extracted from origin/m2-financial-manager-retake-0818
`d76831b1`), the follow-up's pass-a and pass-b reports, and the parked declaration (`parked-declaration.json`).

| measured fact | result |
|---|---|
| the old pins' source | **proved**: all 43 declared membersSha recompute exactly from the 25-Nov PASS report |
| 38 of 39 moved classes | member content **byte-identical** across the 26-Nov control (PRE-backfill), pass-a and pass-b (POST-backfill) - three independent from-nothing builds; this run's own record is a fourth |
| the 39th, `/data/(order)` | every member's two id sequences hold the **same ids** in every report, backfill or no backfill; only the PostgreSQL-side permutation differs - **and it differs between pass-a and pass-b**, two same-day builds of byte-identical data |
| the backfill hypothesis | **REJECTED**: the backfill ran 2 Dec; the content of every stable class was already at its current value on 26 Nov, and no row entered or left any list across it |
| the cause | ONE re-deal of PostgreSQL's `invoiceDate` tie order between the 25-Nov and 26-Nov builds - the M2-financial-manager-retake-0818 control's own finding ("the two engines break the ties differently"; the loader changed at `cb53c121`, 05:33 that morning, between the two builds). Deterministic since: four builds agree byte for byte |

**Consequence drawn before re-pinning:** the 38 index-keyed classes are pinnable (their members are a pure
function of the cut pages' row sets, stable across four builds). `/data/(order)` as it stood was
**unpinnable by construction** - a membersSha over an engine's per-build tie permutation cannot hold across
two from-nothing builds, and the follow-up's own pass-a vs pass-b proves it. Pinning it unchanged would have
manufactured the next "moved class".

## 2. The ticket-58 tiesBy, and what is declared now

`rules-financial-manager.ts`'s `/data` sort-array rule takes **`tiesBy: ["invoiceDate"]`** (ticket 58;
`rules-core-manager.ts:213` and PR #51's rent-collection precedent): rows tied on the handler's ONLY
ORDER BY key (`orderBy: { invoiceDate: "desc" }`, InvoiceController.ts:260) are compared AS A SET, every
other order still reported. The per-build permutation is absorbed as ticket 58 designed; what remains
declared at `/data/(order)` is only the **cut pages** - where `skip`/`take` crosses an `invoiceDate` tie the
two sides return different row sets (5 members: hassan's default/page-1/page-2, sahra's page-1/page-2; the
three uncut lists left the class).

The declaration was re-recorded from this lane copy's own `--record` run (`record/`, exit 2 as designed) and
the reasons written by `scripts/m2/merge-unpark-reasons-financial-manager.mjs`, which refuses any class
outside the measured causes. **44 classes, all on `GET /api/v1/manager/financial/invoices`, all one cause**
(paged x non-total-order); 43 of 44 byte-identical to the follow-up's pass-b content, the 44th is
`/data/(order)` at 5 members as above.

## 3. The "4 utilityCharges enum-order differences" are not enum order

Measured on the members themselves (`pass-b`'s four undeclared differences, reproduced here): the two sides'
value-sorted type lists differ in **length** - left `[ELECTRICITY, WASTE, WATER]` against right
`[ELECTRICITY, WASTE]` - which an enum-against-string ordering of the SAME charges cannot do. And no aligned
row reports an (order) member at all, so the PostgreSQL arm already returns UtilityType in code-unit order
(ticket 57's declaration is on main and holds here). They are the utilityCharges arrays of MISALIGNED rows
on sahra's cut pages: cause B one level down, deleted by the `invoiceDate` tiebreak fix, not by ticket 57's.
They are declared as the class `/data/[]/utilityCharges/(order)` with exactly that reason.
`scripts/held-routes.json`'s note for this route cites ticket 57 on the same mischaracterisation; the hold
itself is right (the route stays out of COVERED until the tiebreak fix), the note's cause is for the
reviewer to correct when ruling. The route **stays HELD**; nothing here re-covers it.

## 4. The verdicts (every one an exit code or a report's own field)

| run | steps | verdict |
|---|---|---|
| record | mongod..serve compare (`--record`) | exit **2** as designed - A RECORDING RUN IS NOT A VERDICT (`record.driver.log`) |
| pass-a | full, from nothing, money steps included | RETAKE-EXIT-CODE **1**, on the moneytables step ALONE: comparator PASS twice with report `verdict` and exit code agreeing both times, stability `548 difference(s) identical by key and content sha`, drift none, money gate exit 0 - then `money tables: FAIL - 40 models, 10631 numeric values compared exactly, 1 different (1 undeclared)`. The one value is Account `6afd5936cb73743928a01e10` balance, BSON `20757.399999999998` vs PostgreSQL `20757.4`, `applicationReadsOnMongo 20757.4` - the SAME row, field and value pair accounting and pos declared in the follow-up. Declared in `money-tables-declared-financial-manager.json` on that precedent, from this pass's own measurement (`pass-a/money-tables.json`) |
| pass-b | full, from nothing, money steps included | RETAKE-EXIT-CODE **0** (`pass-b.driver.log`); comparator PASS twice, report `verdict` agrees with the exit code both times; two-run stability exit 0; drift none; money gate exit 0; money tables exit 0 |
| pass-c | full, from nothing, money steps included | RETAKE-EXIT-CODE **0** (`pass-c.driver.log`); same channels, same agreement |

Money lane evidence per PR #48's precedent: the exact commands are recorded next to their outputs in each
pass (`08-money-verdicts-command.txt`, `money-tables-command.txt`).

## 5. Coverage

`node scripts/coverage-across-refs.mjs` from this worktree, gate exit 0. Baseline at `77f86f54` and the
re-measurement after this branch's reports were committed are both in `coverage-gate.txt`; the COVERED lines
are quoted there and in the PR body. `/api/v1/manager/financial/invoices` itself stays held and out of
COVERED.

## Scratch

Every run's dbpath was removed after its stop (the driver logs the mongod shutdown; the removal is in the
run commands recorded in the PR). The lane's PostgreSQL database `fm_unpark_financial_manager_pg` was
dropped at the end: `pg-databases-dropped.txt`.
