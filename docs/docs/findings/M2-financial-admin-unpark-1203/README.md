# The financial-admin unpark (3 December 2026) — ticket 71, BROKEN-81-CAUSES F3

The lane was a wall at the load-order gate: `Company.currentMembershipId <-> CompanyMembership`
is a genuine cycle of optional relations (F3), so no linear load order exists and PR #48's boot
exited 1. This run builds the recorded need — **a declared deferred edge, written in a second
pass and admitted by name in the gate** — and then runs the lane from nothing.

Branch `rerun/financial-admin-unpark`, cut from origin/main `77f86f54`.

**Own resources** (run-fa-unpark.sh): lane mongod on 27391 (hrm boot on 27392), replset `fap66`
(`fap66h`), harness ports 4871/4872 (4873/4874), dbpaths under `C:/dev/fa-dbs` (removed after
every run, the runner logs it), PostgreSQL databases `fa_unpark_*` in sukaan-pg (dropped at the
end, proof committed). Fixture source `sukaan_b23_test` on 27017, read only.

## The mechanism

- `model-set-financial-admin.json` declares `deferredEdges["Company.currentMembershipId"]`
  (target CompanyMembership, with the why).
- `prove-load-order.mjs` (shared gate) admits a forward edge ONLY when declared deferred by that
  exact name. An undeclared cycle still exits 1. A declaration matching no forward edge is stale
  and exits 2. Only an OPTIONAL edge may defer. **And the target must have a REQUIRED edge back**
  (added by PR #54's review round): a required reverse edge is what makes the pair a CYCLE, and a
  cycle is the only thing a second pass is for — an optional forward edge with no required edge
  back is a mis-ordered `models` list, whose fix is to move the model earlier, so declaring one
  exits 2. A set with no `deferredEdges` key takes exactly the old path.
- `migrate-financial-admin.mjs` (lane-owned loader): pass 1 writes the declared column NULL and
  remembers the source value; pass 2, after every model has loaded, writes the resolved id —
  pinning every `@updatedAt` field to the value pass 1 landed — and verifies the read-back from
  the database. A deferred value that resolves to nothing is exit 1, never a silent null. **And a
  declared column that remembered NOTHING is not a pass** (added by PR #54's review round): pass
  1's `if (!(mongoName in doc)) continue;` precedes the deferred branch, so an absent or renamed
  source field remembered nothing, pass 2 wrote nothing, and `0/0/0` satisfied "the three must
  agree" — a silent null with the gate green, F3 again. Such a column must now prove from the
  MONGO SOURCE that there was nothing to remember, or the loader STOPS. The report carries
  `deferredEdges` (rowsHoldingValue / written / verified) and the row never appears under
  `nulledForeignKeys`.

## The plants (gate-plants/, plant-c-dangling/, plant-d-vacuous/)

| plant | claim exercised | exit |
|---|---|---|
| (a) declared | the financial-admin set passes the gate, the one edge admitted by name | **0** |
| (b) `--plant-undeclare=Company.currentMembershipId` | an undeclared cycle still reddens | **1** |
| (c) `--plant-dangling-deferred=Company.currentMembershipId` | a deferred value naming no row is a loud stop at pass 2 | **1** |
| (d) `--plant-rename-source=Company.currentMembershipId` | a renamed source field cannot pass as `deferredEdges 0/0/0` | **1** |
| (e) `--plant-declare=Company.currentPlanId,SubscriptionPlan` | an ordinary optional edge, target with no required edge back, buys NO second pass | **2** |
| (f) `model-set-hrm-branches.json` (no `deferredEdges` key) | the amended gate takes exactly the old path | **0** |

Plants (d), (e) and (f) are PR #54's review round; (e) and (f) are the two sides of the
reverse-required-edge check, whose other side is the real edge still admitting
(`gate-plants/reverse-edge-real-admits.txt`, exit 0, one edge admitted by name). Each plant's
exact command and exit code sit next to its output; `plant-d-vacuous/what-this-proves.txt` holds
the vacuity plant's three verdicts (setup 0, plant 1, revert 0).

## Boots

- **boot-a-updatedat-caught/** — the first boot FAILED its own byte-identical gate
  (BOOT-EXIT-CODE 1): pass 2's update let the client auto-bump `@updatedAt`, so load 2 could not
  reproduce load 1 (company's checksum moved and nothing else). The fix pins `isUpdatedAt`
  fields in the pass-2 update; the FAIL evidence is kept because the idempotency gate catching
  the new pass is the point of having it.
- **boot/** — BOOT-EXIT-CODE **0**: 52 tables, loads 1 and 2 byte-identical on every row count
  and in-PostgreSQL checksum, legacy_id coverage full, the gate admitting exactly one deferred
  edge, route table 65 registrations / 30 GET on both sides. (Ran on the working tree carrying
  only the pin on top of `e2340c51`; committed unchanged as `946f290d` — loader blob `22b778b9`.)
- **hrm-branches-boot/** — the backward-compatibility measurement: a lane with NO `deferredEdges`
  key boots through the amended gate unchanged, BOOT-EXIT-CODE **0** (73 registrations / 30 GET).

## Runs

| run | steps | verdict |
|---|---|---|
| pass-a | full | RETAKE-EXIT-CODE **1**: 632 undeclared (19 id-spelling groups, all derived into resolve-id rules), 41 classesStale (retired on the report's naming), 1 class moved (the ticket-57 enum-order class, re-pinned to the comparator's own foundSha, needsReviewer) |
| pass-b | full | RETAKE-EXIT-CODE **1**: 8 undeclared + 40 moved, ALL on `GET /api/v1/admin/financial/invoices` — see F4 below |
| pass-c | full | comparator PASS ×2 (345 comparisons, 719 differences identical by key and content sha), drift clean; RETAKE-EXIT-CODE **1** only at moneytables: 1 of 10,659 values undeclared — the known Account.balance one-ulp BSON artifact, then declared (`applicationReadsOnMongo` 20757.4 = the PostgreSQL value) |
| pass-d | full | RETAKE-EXIT-CODE **0**: comparator PASS ×2, stable, drift clean, money tables PASS (50 models, 10,659 values, 1 different, 0 undeclared) |
| pass-e | full | RETAKE-EXIT-CODE **0**: same shape as pass-d |

**Cross-build stability:** `compare-two-reports.mjs` across builds exits 0 twice —
pass-c vs pass-d and pass-d vs pass-e each hold 345 comparisons and 719 differences identical
by key and content sha (`runs/compare-pass-c-vs-pass-d.txt`, `runs/compare-pass-d-vs-pass-e.txt`).
The pass-b order flip (F4) did not recur in three later builds; its evidence stands committed.

## The lane is GREEN-CONDITIONAL on the tie mode — it is NOT closed

An earlier commit on this branch (`be5fdb14`) said "the lane's hygiene closed". **That claim is
withdrawn, and this section is what stands instead.** It overstated what two consecutive zeros
prove, and PR #54's review measured why:

`cmp` on `measure-run2.txt` across pass-a, pass-b, pass-d and pass-e makes all four BYTE-IDENTICAL
(md5 `286c8c1d153a84271552fb7067171808`; the item-4 run of 3 Dec makes it five). The PostgreSQL
content is the same content every time — and pass-a/pass-b still produced the OTHER tie mode on
`GET /api/v1/admin/financial/invoices`, with 40 moved classes, while the committed declarations pin
only the pass-c/d/e mode. **So the next from-nothing retake can RETAKE 1 with nothing changed**, and
this PR's own F4 says plainly that no declaration can fix that: a declaration set pins at most one
order mode, and the judge reds on the other either as moved classes or as stale ones.

What that means for reading this lane: **GREEN-CONDITIONAL on the tie mode until ticket 72 lands.**
The deferred-edge mechanism (F3), the three plants, the backward-compatibility boot, the money gates
and the read-back check are proved independently of the tie mode and do not depend on it. The lane's
PASS verdict does. The route is held out of COVERED for exactly this reason.

## F4: the `/invoices` cross-build tie order (BROKEN-81-CAUSES, dated 3 Dec)

Between pass-a and pass-b — two from-nothing builds whose PostgreSQL content is byte-identical
(`diff pass-a/measure-run2.txt pass-b/measure-run2.txt` empty; identical sourceCounts) — the
route's PostgreSQL arm returned a different tie order under `orderBy: { invoiceDate: "desc" }`
(no tiebreak), while the Mongo arm's reported order is byte-equal across passes. A different
tie order across the skip/take boundary is a different page 1, so 40 declared classes moved and
8 new pointer families appeared. **A declaration set can pin at most one order mode, and the
judge reds on any other mode either as moved classes or as stale ones — no declaration can make
a multi-modal route pass twice from nothing.**

**TICKET 72 holds the route out of COVERED** (`scripts/held-routes.json`) and owns the fix: a
deterministic second key after `invoiceDate` on both arms —
`docs/docs/plans/migration/72-invoice-date-tiebreak.md`, which is **on main** (it landed with the
sibling PR #53, merge `6d314959`, where the identical ruling was applied to the manager mirror;
this branch's held-routes entry for that mirror is now main's landed text, verbatim). The admin
hold first cited ticket 57 ("enum order"), and
PR #54's review refused that citation — rightly: `schema.postgres.prisma:159-163` declares
`enum UtilityType { ELECTRICITY WASTE WATER }` (ticket 57 / PR #39 landed), so PostgreSQL's
declaration order and MongoDB's alphabetical order are THE SAME ORDER and no enum-order difference
is possible on this branch. The 9 cited `(order)` differences are LENGTH differences on the same 9
requests as the `/length` class — left `["ELECTRICITY","WASTE"]` vs right
`["ELECTRICITY","WASTE","WATER"]`, `/length` 2 vs 3 — plus `/data/0/id` naming a DIFFERENT invoice.
That is F4, measured, not an enum.

**Why the hold is required, not optional:** without it the route counts COVERED through a stale
Nov-26 hygiene-run1 PASS report while THIS branch measures it broken. The gate holds BY ROUTE, not
by report. And it is declared sort-semantics breakage rather than a ticket-58 set-comparable tie:
the paged response's CONTENT differs — different rows in the same slot, money included — not merely
the order of the same rows. `scripts/coverage-across-refs.mjs` now states that distinction where it
decides it (`countsAsCovered`).

**The `(order)` declaration was refused too, and is gone.** The class
`GET /api/v1/admin/financial/invoices /data/[]/utilityCharges/(order)` claimed "the members are the
same charges" and an enum cause; its 9 members have 2 vs 3 members, so they are not the same
charges. It is deleted and folded into the page-misalignment family: the reason and `cause`
(`a-page-boundary-inside-a-tie-returns-a-different-page`) its identically-sized `/length` sibling
carries, verbatim, with the fold note on top. Membership and content are untouched, so `membersSha`
`fac27e7c6965…` and `members 9` remain the comparator's own measurement. `needsReviewer: true`
stands until an owner signs it. The judge takes ONE `keyPattern` per class, so the fold is by
REASON AND CAUSE and not by merging the two patterns — merging would make one class claim another's
members and pin the wrong `membersSha`, the defect the `#` narrowing exists for.

The edited declaration was then re-judged by the gate's own judge alone, against the committed
pass-e and pass-d PASS reports: **exit 0, CLEAN** — 0 undeclared, 0 stale, 0 changed, 0 unhashed,
0 classes moved, 0 classes stale (`rejudge-item2/`, with the commands and a plant that reddens it).
No retake was spent, because the fold moves no membership and no content; the lane's own
from-nothing verdicts remain pass-d and pass-e, RETAKE-EXIT-CODE 0 both.

## What the report does not surface: `needsReviewer`

**All 40 declared classes carry `needsReviewer: true` — not one is signed off — and a reader of the
comparator's report cannot see that.** `judgement.classesDeclared` (run.ts) emits
`{ members, reason }` per class and drops both `needsReviewer` and `cause`, so pass-d's and
pass-e's reports surface **0 of the 40** unsigned declarations while reporting verdict PASS. The
field a fix belongs in already exists and is named: `judgement.classesDeclared` — adding
`needsReviewer: c.needsReviewer` (and `cause`) to that map is the whole change. **It is NOT made in
this PR**: the comparator is shared by nineteen lanes and changing its report shape is its own
change with its own proof. Recorded here, and in BROKEN-81-CAUSES as a second defect, so it cannot
be read as an oversight. Meanwhile `rejudge-committed-report.ts` prints the count (40 of 40) under
every judgement it gives, so this round's own evidence cannot be mistaken for a signed-off one.

## The read-back check (readback-deferred.json)

`readback-deferred-financial-admin.mjs`, both ends from the databases: every source Company
holding a `currentMembershipId` vs the landed row, each landed value resolved to the
CompanyMembership row whose `legacy_id` is the source's ObjectId, spot sha256 over the sorted
match lines. Command and exit code recorded next to the output.

**It is a STEP OF THE DRIVER now, not a hand run** (PR #54's review round, item 4). It is the only
check in the mechanism that compares a landed value against the MONGO SOURCE, and it had been run
once by hand while `retake-financial-admin.sh` knew nothing about it — so every future retake would
have crossed without it and the one check that can catch a wrong-but-consistent id would have
quietly lapsed. `readback` is now a step of `retake-port66-lane.sh` (in its DEFAULT_STEPS) and of
`run-fa-unpark.sh`'s boot mode, running after the loads and before anything serves, on the LANE'S
OWN source copy — the database the loader actually read. A lane that declares `deferredEdges` and
has no read-back script now CANNOT ANSWER (exit 2) rather than skipping; a lane with neither says so
in one line, which is how the other seven ported lanes pass through it unchanged. Run by the driver
on 3 Dec: 1 source value, 1 non-null PostgreSQL row, 1 matched, 0 mismatches, **exit 0**
(`plant-d-vacuous/08b-readback-command.txt`, `08b-readback-deferred.json`).

## Money

A money lane: `assert-money-verdicts` ran in every boot/retake's lane step (exit 0, command in
`08-money-verdicts-command.txt`), and the `moneytables` step's exact command is recorded in
`money-tables-command.txt` next to `money-tables.json`.

## Coverage gate — BOTH ENDS of the arithmetic, each measured

`node scripts/coverage-across-refs.mjs`, gate exit 0 at both ends.

| end | file | COVERED | how |
|---|---|---|---|
| baseline | `coverage-gate-baseline.txt` | **434** | the gate script and the held/ruled files of this branch's base commit `77f86f54`, run over the same refs with **this branch's two refs removed** |
| main (control) | `coverage-gate-main-control.txt` | **442** | main's own three gate files at `6d314959`, run from this worktree over the same 49 lane rows — 9 holds |
| final | `coverage-gate-final.txt` | **441** | the same gate from this worktree at `17161afd`, all refs, this branch's `held-routes.json` (10 holds instead of 9) |

**Net: 434 → 442 → 441 = +8 newly covered − 1 newly held, and every term is a run:** 434 → 442 is this branch's eight routes entering `DISTINCT routes ANSWERING IDENTICALLY`, 442 → 441 is the new hold subtracting `/api/v1/admin/financial/invoices`. The 434 was asserted before and nobody could
recompute it (PR #54's review, item 5). It cannot be measured from this worktree, because the gate
unions the routes of every committed report on EVERY ref, so a run here always counts this branch's
own reports. So it was taken from a throwaway `git clone --mirror` with this branch's two refs —
`refs/heads/rerun/financial-admin-unpark` and `refs/remotes/origin/rerun/financial-admin-unpark` —
deleted IN THE CLONE, using the three files the gate reads taken from `77f86f54`. The gate script's
blob is byte-identical at `77f86f54` and on this branch before this round (`d0802601` both), so both
ends are the same judge; only `held-routes.json` and the ref set differ. The baseline file records
the command and the hashes.

**Which refs the union held, at each measurement:** the per-ref table printed in each file — **48
lane rows at the baseline, 49 at the final run**. The difference is ONE row for TWO deleted refs,
because the gate prefers `origin/<lane>` over a local `<lane>` of the same name and counts them as
one lane. `origin/main` is at `6d314959` — the merge of the sibling
PR #53 — which is why the baseline is **434 and not main's old 429**: PR #53's financial-manager
unpark landed its own PASS reports and its +5 before this branch was measured. The sibling's branch
ref `origin/rerun/financial-manager-unpark` is in the union at both ends and carries the same
reports. The two measurements differ in exactly two refs and one file.

Attribution (keyed on each report's own lane field, in the final file's tail note): no PASS report
on any ref served the 8 target routes status-clean before this branch — the Nov-26 hygiene PASS
report answers each with a [200,500]/[200,400] request — and this branch's pass-d/pass-e PASS
reports serve all 8 clean. `/api/v1/admin/financial/invoices` was already covered at baseline and
the new **ticket-72** hold subtracts it.

## Hygiene

- dbpaths under `C:/dev/fa-dbs` removed after every run (each run log's last line).
- `fa_unpark_*` PostgreSQL databases dropped at the end: `pg-databases-dropped.txt`.
