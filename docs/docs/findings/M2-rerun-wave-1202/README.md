# Ticket 60: the re-run wave on the merged tree, 2 December 2026, with a running coverage tally

Merged tree: `origin/main` `8f8a8b50` (tickets 53, 54, 55, 57, 59 and 61 landed). Branch `rerun/repaired-wave`. Every lane below was taken **from nothing**: a new mongod on a dbpath that did not exist, a new PostgreSQL database dropped and created, two loads compared byte for byte, two harness sides each stating its live identity, and two comparator runs. **Verdicts come from exit codes, and on every run the report's `verdict` field agrees with the exit code.** Each lane used only this ticket's own resources: mongod 27441-27451, harness 4841-4852, PostgreSQL `rrw_*`, dbpaths `C:/dev/m2-rrw-*`. No other lane's directory, database or port was touched.

## Per lane

| lane | retired by hand: before first contact (ticket-54 handoff, NOT named by the judge) / after first contact (named by the judge's `classesStale`) | added | runs (exit) | final | routes entering COVERED |
|---|---|---|---|---|---|
| m2-inventory (`../M2-inventory-rerun-1202`) | 0 / **24** (16 isSet 500 on items and items/:itemId, 8 legacyId) | 68 resolve-id rules | first contact 1 → re-run **0** | PASS ×2, 18/18 status-clean, 0 5xx | +4: admin/manager `inventory/items`, `inventory/items/:itemId` (A2) |
| m2-associations (`../M2-associations-rerun-1202`) | **16** (ticket 54) / **5** legacyId | 17 resolve-id rules, 1 declared class (`bookRef` = `assoc:<id>`) | 1 → **0** | PASS ×2, 16/16, 0 5xx; money tables both arms | +4: statement, owners/:personId/statement, reconciliations, reconciliations/unresolved (B) |
| m2-global-platform (`../M2-global-platform-rerun-1202`) | **4** (ticket 54) / 0 | 5 resolve-id rules, 1 declared class (EntitlementChange id: outside fixtureModels per ADR-043) | 1 → 1 → **0** | PASS ×2, 25/25, 0 5xx; money tables | +1: `global/entitlements/companies/:companyId` (was UNREACHED) |
| m2-settings (`../M2-settings-rerun-1202`) | 0 (main holds 0 classes after #39) | none | 1 (volatility-probe flake, `heapTotal` did not vary) → **0** | PASS ×2, 15/15 identical | +1: **hold removed**, `global/settings/email-templates` |
| lane 48, owner-tenant-financials (`../M2-owner-tenant-financials-rerun-1202`) | 0 (0 classes after #39) | none | **0** on first contact | PASS ×2, 11/11, 0 differences; money tables | +1: **hold removed**, `tenant/invoices/:invoiceId` |
| m2-tenancy-people (`../M2-tenancy-people-rerun-1202`) | 0 (main's declarations after #38 are not stale) | none | **0** on first contact | PASS ×2, 19 status-clean + 5 owner-ruled (#25a) | 0 (re-proves the standing ones) |

**Who named the retired records.** The judge's `classesStale` named **29** of them: inventory 24 and associations 5, each listed in that lane's `first-contact/classes-stale-retired.txt`. The other **20** were retired **before** first contact on the ticket-54 handoff (PR #42): associations' 16 statement/reconciliation records and global-platform's 4 entitlements records. No judge ever named those 20 as stale. Retiring them early is harmless: a removed class only makes the judge stricter, and the re-runs measured every one of those routes at 200/200 with each remaining difference declared or normalised. But the judge did not name them.

**Holds removed from `scripts/held-routes.json`** (the #39 protocol: a hold dies with the measured clean re-run, in the same PR): `/api/v1/global/settings/email-templates` and `/api/v1/tenant/invoices/:invoiceId`. 7 holds before, 5 after.

**No new tie class was declared anywhere.** The two ticket-58 classes already declared on main stayed unchanged across every rebuild: global-platform's `property-owner/dashboard /data/ownerships/(order)` and tenancy's `staffAssignmentListSelect`-fed manager-users class. No second defect was found behind a fixed one in any lane re-run here, so nothing was appended to BROKEN-81-CAUSES.md.

## The running coverage tally (`node scripts/coverage-across-refs.mjs`, from the worktree root; outputs in `coverage/`)

| after | branch tip | COVERED | change | refs |
|---|---|---|---|---|
| before the wave | (origin/main `8f8a8b50`) | **359** | | every ref; 7 holds |
| inventory | `d0b23ce0` | **363** | +4 | every ref |
| associations | `e74b12ef` | **367** | +4 | every ref |
| global-platform | `5675b277` | 375 | +8 | every ref. **But `origin/port/tied-order-determinism` (PR #43, `60e6b248`) appeared on origin between measurements**, so this +8 is not all this wave's (see the control below) |
| global-platform + settings + lane 48 | `fcab5530` | **370** | +3 from 367 (1 route, 2 holds) | every ref **except** `origin/port/tied-order-determinism` (`cov-without.sh`: a throwaway repo borrowing the objects, the real script, the branch's held/ruled files) |
| **final** | `9b96001c` | **377** with every ref (including #43's `60e6b248`); **370** without #43's ref | | |
| control | (this branch and #43 both excluded, this branch's held-routes.json) | 361 | | = 359 + the 2 holds removed |
| **merged tree, post-#43** | `207d994d` (origin/main `1acffdb4` merged in, which contains #43's merge `0d9e20a8`) | **377** | | every ref; 5 holds (`coverage/6-merged-tree-post-43-207d994d.txt`) |

**Attribution:** this wave adds **+11** to COVERED (359 → 370). That is +9 routes newly status-clean in a committed PASS report (4 inventory, 4 associations, 1 global-platform) and +2 holds removed. A further +7 at 377 comes from PR #43's branch reports, not from this wave. They count in the union for as long as that ref exists, and they land with #43.

## What remains, honestly out

- **The lanes this ticket names that do not exist on main** (now ticket 66, `eb87d6f6`). `accounting`, `financial-admin`, `financial-manager`, `admin-reports`, `reports-manager`, `hrm-branches`, `core-admin` and `pos` live only on their own Nov-26 branches. `lane-mounts.ts` on main mounts none of them (`LANES` holds 14 entries: m1c, m2-core-manager, m2-settings, m2-associations, m2-associations-seed, m2-inventory, m2-leases, m2-tenancy-people, m2-utility-billing, m2-owner-tenant-financials, m2-global-platform, m2-messaging-webhooks, m2-maintenance-suppliers, m2-auth-audit). PR #42 says the same of accounting. Re-running them "on the merged tree" means first porting each lane's harness (lane definition, mounts, rules, declarations, retake driver) onto main. That is a harness port, not a re-run, so it was not done under a no-code-change ticket. Routes still unreached for that reason: **C1** (28: accounting settings/system-start/reports, expenses, admin and manager reports, branches and building report), **C2** except the 5 utility routes (11), **B** `admin/accounting/reports/expenses` (the `:299` fix) and the 5 admin `financial/owner-invoices*` routes, **A1** (3), **A3** (6) and **A2**'s 4 POS product routes.
- **No lane on main carries** `admin/buildings/:buildingId/businesses` or `admin/units/:unitId/reservations/links` (cause-B leftovers). They stay unreached.
- **core-manager:** not run by this wave, and **no longer stuck**. PR #43 (ticket 58) merged at 11:32Z (`0d9e20a8`). Its own core-manager re-run deleted the 9 stale location and units-of-measure classes, so **the 5 C2 utility routes and `manager/buildings/:buildingId/location` are COVERED on main now**, through #43's committed reports. Do not hand them to ticket 66 as stuck.
- **m1c** (`admin/buildings/:buildingId/location`): not run. Main has no from-nothing driver for m1c (its proof script reads the shared `sukaan_ab_mongo` / `sukaan_pg_ab`). Its 5 location classes are **EXPECTED** to be stale since ticket 54, which made `BuildingController` provider-aware (PR #42's harness probe saw 200 ×4). That is an expectation, **not measured** by any m1c comparator run. The classes stay in `ab-comparator/expected-differences.json` until m1c is next run.
- **A known stale comment, for ticket 66's porter:** `apps/api/scripts/ab-comparator/lane-m2-global-platform.ts:40-41` still says global/entitlements is "declared whole at /data and UNREACHED (ticket 54)". After this wave the route is reached and compared. This PR does not touch that file.
- **One risk, for the record:** these re-runs measured the pre-#43 code (no staff-assignment `orderBy` yet). #43's change only adds a deterministic order, and the classes it feeds stayed pinned here, so the risk is low. The merged tree has not been re-run by this wave.
- **auth-audit** was skipped (re-run by #43). **Lane 51's supplier statement** waits on #43's amendment, a code change. Lane 51 was not in this wave.
