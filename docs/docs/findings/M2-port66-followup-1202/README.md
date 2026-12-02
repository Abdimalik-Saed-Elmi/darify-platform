# Ticket 66 follow-up - the remaining port66 lane runs (2 December 2026)

This work was done under the follow-up contract in `../M2-port66-1202/README.md`. The branch is
`rerun/port66-followup`, cut from origin/main `2e53912e`.

**Own resources.**
- lane mongod on 27461, replica set `m2p66b`, harness ports 4861/4862;
- dbpath `C:/dev/m2-p66b-<lane>-mongo`, removed after every run (`run-port66-followup.sh` logs the removal).

Every verdict line and exit code is teed into the run's own outdir: `boot-retake.log` ends
`BOOT-EXIT-CODE n`, and `retake-verdict.log` ends `RETAKE-EXIT-CODE n`. The comparator report's own `verdict`
field agrees with the exit code in every run below; the driver asserts it.

## Step 0 - the #33 backfills

The evidence is in `backfill/README.md`. Phase 0 steps 8 and 9 ran on `sukaan_b23_test` (27017):
- **Mandates:** +2 BACKFILL_ASSUMED open Mandates, so 54 -> 56 rows and 46 -> 48 of 48 Units with an open one.
- **Index:** `one_active_mandate_per_unit` was created.
- **RentalProfile:** already 48/48, so 0 were created.
- **Unchanged:** UnitFeeSettings and RentalProfile have the same sha256; UnitEvent stays at 109.

## Per lane

| lane | boot (route table) | retired on the report's own classesStale | runs (RETAKE-EXIT-CODE) | entering COVERED |
|---|---|---|---|---|
| core-admin | 0 (76 reg, 36 GET) | - | pass-a **0**: PASS (503 comparisons), drift none. pass-b **0**, from nothing (one pass each, because the lane's reads write). `compare-two-reports.mjs` pass-a vs pass-b exits 0: 503 comparisons each, 1060 differences identical by key and content sha (`compare-two-reports.txt`) | +5 (391 -> 396 at `d0bcb79d`), including businesses and reservations/links |
| m1c | 0 (18 reg, 8 GET) | 13 (pass-a), among them the 5 location classes, now measured stale | pass-a 1; pass-b **0**: PASS x2 (66 comparisons, 0 differences); 2 derived rules for `.../report` | +0 (396 at `6646bccb`; already covered) |
| financial-admin | **1**: load-order gate | - | not run: wall (F3) | 0 |
| financial-manager | 0 (65 reg, 30 GET) | 31 (pass-a) | pass-a 1; pass-b 1 (4 undeclared = utilityCharges enum `(order)`; 39 `/invoices` classes moved); 18 derived rules; never-tying tiesBy removed | **-1**: `/api/v1/manager/financial/invoices` HELD (ticket 57). It was COVERED via M2-coverage-artifacts-0018, and pass-b measured its enum-order breakage |
| admin-reports | 0 (25 reg, 25 GET; sms-by-building mounted) | 43 (record pass) | record pass: verdict 1, record 2; pass-a 1 (rent-collection rows 5986, stock-valuation items 21); 10 derived rules; 5 sms classes carry the #32 (a) ruling | 0 (parked) |
| reports-manager | 0 (25 reg, 25 GET; sms-by-building mounted) | 43 (pass-a) | pass-a 1; pass-b 1 (rent-collection rows 2453, stock-valuation items 42); 11 derived rules (one replaces the stale sms-export rule); 5 sms classes ruled | 0 (parked) |
| hrm-branches | 0 (73 reg, 30 GET) | 43 (pass-a) | pass-a 1; pass-b **0**: PASS x2 (166 comparisons, 0 differences); 6 derived rules | +3 (399 at `c4b68e87`) |
| pos | 0 (50 reg, 24 GET) | 52 (pass-a) | pass-a 1; pass-b 1 (moneytables only: the Account.balance ulp, so accounting's declaration was copied forward); pass-c **0**: PASS x2 (142 comparisons), money tables PASS (81 models, 11,332 values); 112 derived rules | +10 (409 at `3c79dcf9`) |
| core-manager (post-#43, post-step-0) | 0 (60 reg, 29 GET) | - | pass-a **0** (fee-settings 500/500 on 38 of 42); pass-b 1 (loader STOP: 5 undeclared opaque ids); pass-c 1 (230 id spellings); pass-d **0**: PASS x2 (400 comparisons); ManagementMandate added to its set; 5 derived rules | +1 (410 at `88245af0`) |
| accounting (contract point 5) | - | - | pass-a **0**: PASS x2 (210 comparisons, 188 declared), drift none, money tables PASS (53 models, 10,873 values) | +0 (already covered) |

**core-manager and the #33 pair.** `manager/units/:unitId/fee-settings` answered 500/500 on 38 of 42 requests even after
step 0. The mongo side threw `FeeTermsStrandedError` because `ManagementMandate` was not in
`model-set-core-manager.json`, so the lane copy carried no Mandates. ManagementMandate was then added to the set:
- placed after Ownership, with the load order proved;
- its five opaque ids declared on the set's own precedent.

With it in the set, fee-settings is **200/200 on 42 of 42**. `assignment` is 200/200 on 40 of 42; **2 requests remain
500/500**.

## Coverage gate (`node scripts/coverage-across-refs.mjs`, all refs; gate exit code 0 every time)

- Baseline at origin/main `2e53912e`: **391**. PR #47 reported 392; the main it measured did not yet have `2e53912e`'s rulings.
- After core-admin: **396** at `d0bcb79d`.
- After m1c: **396** at `6646bccb`.
- After hrm-branches: **399** at `c4b68e87`.
- After pos: **409** at `3c79dcf9`.
- First final: `410` at `88245af0`. **That number was wrong.** It counted `/api/v1/manager/financial/invoices`, which
  is COVERED via main's M2-coverage-artifacts-0018 PASS report, but this follow-up's own financial-manager pass-b
  measured its ticket-57 enum-order breakage. The gate holds by route, so that route is now in `scripts/held-routes.json`
  (PR #48 review, blocking 1).
- **Final, after the review fixes: `COVERED (identical + owner-ruled - held): 409` at `ce3e145a`** (11 of 11 listed holds excluded), gate exit 0. The output is in `coverage-gate-final.txt`.
- The `ce3e145a` measurement ran before the push, so its union listed 189 reports for this branch — one short of
  the 190 that include core-admin pass-b. `coverage-gate-final.txt` holds the post-push re-measurement at `77aa62cc`:
  190 reports, same **409**, gate exit 0 (PR #48 verification, note 1).

## Parked / walls / open work

1. **financial-admin is a wall at the load-order gate (BROKEN-81-CAUSES F3).**
   - Cause: `Company.currentMembershipId <-> CompanyMembership` is a cycle of optional relations, and 1 of 1 Company
     holds the column.
   - Done: the gate's other finding, `User.utilityCompanyId`, was fixed by moving UtilityCompany after Company.
     Supplier moved with it, so the reorder would not create the edge `UtilityCompany.supplierId`. The gate proves the
     result.
   - Needs: a declared deferred edge, written in a second pass and admitted by name in the gate.
2. **financial-manager is parked, and its invoices route is HELD.**
   - pass-b has 4 undeclared differences, all `GET /manager/financial/invoices /data/[]/utilityCharges/(order)`. This is
     enum order (ticket 57). The route is in `scripts/held-routes.json` now, out of COVERED, because it was already
     COVERED by another lane's report.
   - 39 declared `/invoices` classes **moved**: their content changed, with the same member count. Re-pinning a
     membersSha is a reviewer's verdict, so it was not done.
   - The never-tying `tiesBy: ["type"]` was removed (contract point 4).
3. **admin-reports and reports-manager are parked on the same two routes.**
   - `rent-collection`: its rows are sorted in JS by `date` desc (rent-collection-report.service.ts:246), so rows with
     equal dates keep engine order. Their ids cannot be derived until a tie rule exists.
   - `stock-valuation /data/items`: the same shape, not yet characterised.
   - sms-by-building is mounted on both lanes. Its 5 classes on each lane carry the #32 (a) ruling, with needsReviewer
     true. It counts once a PASS report commits.
4. **Contract point 6 stays open as its own follow-up ticket.** This is the embedded-id rewrite's named-column guard
   against ADR-056 amendment 3's verbatim-record list. The coordinator ruled it **out of scope for this PR** on
   PR #48's review (2 Dec 2026). It was not built here.

## Review fixes (PR #48)

- **Held:** `/api/v1/manager/financial/invoices` (ticket 57). This is what moves COVERED from 410 to the figure above.
- **core-admin:** a second from-nothing retake (pass-b, exit 0). `compare-two-reports.mjs` finds pass-a and pass-b
  identical (exit 0). The +5 stands.
- **core-manager:** the load-order proof is committed as `core-manager/load-order.txt` (29 models, 90 edges, PASS).
- **m1c:**
  - `prove-m1c-unmoved.sh` now pins `{readRoutes: 6, uncompared: 0, comparisons: 66, differences: 0}`.
  - `expected-differences.json`'s note states why it declares no class.
  - The prover itself was **not run** in this round: it boots M1c's own databases on M1c's own ports. The pins are
    **restated from pass-b's committed report, not yet re-proved on those databases** — run it once when they are
    next up (PR #48 verification, note 3).
- **RETIRED notes and dead causes:**
  - A RETIRED note was added to `difference-reasons-{admin-reports,reports-manager,hrm-branches,pos}.json`.
  - Causes that now match no remaining class were pruned (measured: a cause no class names): 2, 9, 3 and 2 of them.
  - financial-manager has no reasons file (its reasons are inline per class), so its note is on
    `expected-differences-financial-manager.json`.
  - `expected-differences-admin-reports.json`'s note now describes the one remaining declared route.
- **pos money reason:** rewritten in terms of pos's own routes. They return Account only as `paidIntoAccount {id,name}`,
  and the ledger balance is computed, not read.
- **F3:** the wording was corrected in BROKEN-81-CAUSES.md.
- **assert-money-verdicts:** the driver now records the command as `08-money-verdicts-command.txt`. For pos pass-c
  and accounting pass-a it was written after the run, and re-running it reproduces the committed output byte for byte.
- **Scratch PostgreSQL databases:** dropped from sukaan-pg (`pg-databases-dropped.txt`).
- **Parking code:** `park-routes-port66.ts` and lane-mounts' `routerParking` had no callers, so they were deleted. A boot
  proves lane-mounts still compiles and mounts: `admin-reports/boot-after-parking-deleted`. That boot ran on the
  working tree at `7307ac1f`, before the deletion was committed in `ce3e145a`; the only code change in that commit is
  the deletion itself (PR #48 verification, note 2).
