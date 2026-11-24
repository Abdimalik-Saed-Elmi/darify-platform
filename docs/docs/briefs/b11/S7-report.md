# Brief 11, section 7: Phase 0 step 9, the rental fields leave `Unit`

**Agent:** section 7 (Fable). **Branch:** `spike/b11-s7-step9` from `9043585` (`spike/three-lines-base`). **Worktree:** `C:\dev\sukaan-wt\b11-s7`. **Harness:** port 27187, dbpath `C:\dev\sukaan-wt\.mongo-b11-s7`, scripts only in `C:\dev\sukaan-wt\.b11-s7-scripts\` (refuse any other port).
**Date:** 2026-11-08/09 (two API-limit stops; resumed each time from the clean worktree).

## 1. What was built

`RentalProfile` (collection `pm_rental_profiles`, area **pm**): one row per Unit, keyed on a plain `unitId` (`@unique`, **no `@relation`**), carrying the seven ADR-005 fields: `monthlyRent`, `dailyRent`, `weeklyRent`, `biAnnualRent`, `annualRent`, `status` (the Occupancy cache) and `serviceChargeOverride`. It is **not** Brief 8 F's `RentalUnit`; that table is untouched. `UnitFeeSettings` and `UnitType.serviceChargeRate` (section 8's) are untouched. **No Unit field is dropped** (step 13).

- `src/areas/pm/rental-profile/rental-profile.service.ts`: the single reader/writer of the seven values, and **ADR-018 shim part 3**: the seven Unit columns stay as a **read-only mirror**, written only through this module, so the frozen raw-record responses (`include: { unit: true }` and the like, **60 files**) keep their shape without being touched. Step 13 drops the mirror once those 60 passthroughs go through a shim.
- `src/areas/core/unit-rental-compat.ts`: the core side of the shim, the ONE place core touches pm (see §4).
- `src/areas/pm/rental-profile/rental-profile-backfill.ts` + `scripts/phase0-step9-rental-profile-{up,down}.ts`: one profile per Unit, soft-deleted included (ADR-030, counts live/deleted), idempotent, checked (exactly one profile per Unit, no orphan, profile equals mirror). Down repairs the mirror from the profile by raw update (`updatedAt` untouched), then deletes.
- `scripts/phase0-through-step9.ts`: steps 3–7 then 9. **Does not import step 8.**
- `scripts/phase0-step9-cached-counts.ts`: every cached count against its real count (ADR-040 H10), read-only.

## 2. The cached-count lists (ADR-040 H10), before and after the move

Run on a fresh restore of `t2-seed` (the demo seed), then again after `phase0-through-step9` ran on it (`.b11-s7-scripts/out/c1-counts-{before,after}.{txt,json}`). Each line: stored cache, how the real value is computed, rows, rows that disagree.

| Cache | Real value | Before (rows / disagree) | After (rows / disagree) |
|---|---|---|---|
| `Building.totalUnits` | count of live Units of the Building | 3 / **1** | 3 / **1** |
| `Building.floors` | distinct `floorNumber` among live Units | 3 / 0 | 3 / 0 |
| `Unit.status` | `unitStatusCache(deriveOccupancy(active Lease))` | 42 / 0 | 42 / 0 |
| `RentalProfile.status` | same | 0 / 0 (no rows yet) | 42 / 0 |
| `Ownership.occupancyType` (active, live) | `ownershipOccupancyCache(deriveOccupancy(active Lease))` | 40 / 0 | 40 / 0 |
| `Invoice.paidAmount` | sum of its live `FinancialPayment.amount` | 92 / 0 | 92 / 0 |
| `Invoice.balance` | `totalAmount` − that sum | 92 / 0 | 92 / 0 |
| `OwnerInvoice.paidAmount` | sum of its uncancelled `OwnerInvoicePayment.amount` | 18 / 0 | 18 / 0 |
| `OwnerInvoice.balance` | `totalAmount` − that sum | 18 / 0 | 18 / 0 |
| `OwnerInvoice.unitCount` | count of its `OwnerInvoiceLine`s | 18 / 0 | 18 / 0 |
| `Account.balance` | `balanceAfter` of the latest `AccountTransaction` | 4 / 0 | 4 / 0 |
| `SmsBatch.recipientCount` | count of its `SmsMessage`s | 0 / 0 | 0 / 0 |
| `DocumentNumberCounter.lastNumber` | highest number issued in that kind and period | 0 / 0 (the seed predates Tier 2 M2/M3; counters appear during the run) | 0 / 0 |
| `PosSaleCounter.lastNumber` | highest numeric `PosSale.saleNumber` | 1 / 0 | 1 / 0 |
| `RentSchedule.paidAmount` | stored only (allocation is per Invoice; no independent real count) | 384 rows, 87 with `paidAmount > 0` | same |

**The one disagreement, before and after: `Waberi Heights` stores `totalUnits: 12`; its real live-Unit count is 14.** Not corrected (ADR-040 H10, ADR-049 D14); the golden master preserves it. See §7 for the brief's "42".

Both lists are identical before and after: the move changed no cache, and `RentalProfile.status` was copied from `Unit.status`, which agreed with the derived Occupancy on every one of the 42 Units.

## 3. The field groups and their commits

| # | Commit | Group | What moved |
|---|---|---|---|
| 1 | `cc8341d` | foundation | model, register entry, service, backfill up/down, hook, cached-count check. No reader or writer repointed. |
| 2 | `834ce40` | **rents** | Writers: `BuildingUnitController` create / bulk create / update (Unit write + profile write in one transaction, all seven fields split off the Unit data), `BuildingController` auto-generated Units. Readers: `UnitAssignmentController` (3 `monthlyRent` reads), `occupancy-vacancy` report (asking-rent fallback). `utility-unit.service` left on the mirror (see RUN-DECISIONS). |
| 3 | `d4bd2ad` | **Management Charge rate** (`Unit.serviceChargeOverride` only; `UnitType.serviceChargeRate` is section 8's) | `service-charge-rate.service.ts` (`serviceChargeRateUnitSelect` no longer selects the Unit column; `withServiceChargeOverride()` attaches it from the profile), `owner-invoice.service.ts` (money path), `OwnerProfileController` (owner summary, owner units list, `PUT .../service-charge` writer). |
| 4 | `b1ba62f` | **occupancy** (`Unit.status`) | `unit-occupancy.service.ts` (`syncUnitOccupancy` compares and writes the profile's `status`; its writer also writes the mirror; `resyncRetiredUnitStatuses` reads the profile), `unit-access.ts` (core no longer selects the cache), three carried-along `status: true` selects removed in `UnitAssignmentController`. Also in this commit: the schema block and the allowlist entry relocated to avoid add/add conflicts with sections 8 and 5 (see §5). |
| 5 | `f59539a` | **seed** (separate commit by the harness rule: no seed change in a product-code commit) | `src/prisma/demo-company.ts` creates each seeded Unit's profile. Proof: a fresh seed on this code with the step 9 hook logs `profiles to create 0 live, already present 42` and the check passes (that run then stops on the harness's existing-collection guard for step 5's Persons, which is a fresh-seed property unrelated to step 9). |
| 6 | `2866520` | register entry relocation | No behaviour: the `RentalProfile` register entry moves next to `Lease`, where neither section 5 nor 8 edits (section 8 rewrites the `UnitFeeSettings` entry it sat beside). |

Each group reverts on its own, in stack order (6, 5, 4, 3, 2 each depend only on 1). Five commits were planned; the sixth exists only because section 8's register edit landed where the entry first sat.

## 4. Gates on every commit

| Commit | Golden master vs `base-steps` (hook `phase0-through-step9`, copy of `t2-seed`, port 27187) | tsc | Architecture test | Other |
|---|---|---|---|---|
| 1 `cc8341d` | **31/31 identical** (`out/c1-foundation`) | clean | 55/55 | phase0 + harness typechecks clean |
| 2 `834ce40` | **31/31 identical** (`out/c2-rents`) | clean | 55/55, **+1 allowlist entry** (below) | |
| 3 `d4bd2ad` | **31/31 identical** (`out/c3-management-charge`) | clean | 55/55 | service-charge-rate + owner-invoice suites pass |
| 4 `b1ba62f` | **31/31 identical** (`out/c4-occupancy`) | clean | 55/55 | full vitest: 89 files passed, 2 skipped (the mongo suites without their URL), 984 tests passed, 24 skipped |
| 5 `f59539a` | **31/31 identical** (`out/c5-seed`) | clean | 55/55 | fresh-seed check (`out/c5-fresh.log`): 42 profiles already present, check passed |
| 6 `2866520` | **31/31 identical** (`out/c6-register`) | clean | 55/55 | |

**Mongo suites, live, per suite** (mongod 27187, `TIER2_INDEX_TEST_URL` set; run after commit 1, code of these suites untouched since):
- `src/lib/partial-unique-indexes.mongo.test.ts`: 22 passed, 0 skipped
- `src/lib/counter-floor-survey.mongo.test.ts`: 4 passed, 0 skipped
- `src/services/financial/gateway-overpayment-survey.mongo.test.ts`: 3 passed, 0 skipped
- `TITLE_TEST_URL` and `ASSOC_MONGO_TEST_URL`: **no suite on `9043585` reads them** (they belong to Brief 8/9 code on `4c4008d`); nothing excluded, nothing to run.

**The architecture allowlist.** The contract says lists only shrink. Step 9 cannot meet that literally: frozen core responses must keep carrying values that now live in pm, so some core code has to touch pm. A threshold was written **before** the first architecture run on repointed code (`C:\dev\sukaan-wt\.b11-s7-scripts\THRESHOLD-arch-allowlist.md`): at most **1** new code entry, `src/areas/core/unit-rental-compat.ts -> import:src/areas/pm/rental-profile/rental-profile.service.ts`; 0 schema entries; 0 utility → pm entries. **Result: exactly 1 added, 0 removed.** The entries whose basis says "candidate for step 9 repointing" (core controllers importing `utils/occupancy.ts` / `unit-occupancy.service.ts`, `model:Lease`) remain: the frozen responses still carry a derived `occupancy`, computed from Leases by those helpers; they are not removed by this step. **The orchestrator must ratify the +1 or reject the branch; it is not hidden.**

## 5. The overlap check (check-without-merge, `git merge-tree --write-tree`)

**Final, on the tip `2866520` against the tips as they stood at 19:55: `spike/b11-s5-kernel` `244dd72` and `spike/b11-s8-step8` `f2bc481`: both merge-trees are clean, no conflicts.** Files edited by both s5 and s7: `prisma/schema.prisma`, `area-register.ts`, `known-code-violations.ts`, `BuildingController.ts`, `BuildingUnitController.ts` (all auto-merge). By both s8 and s7: `prisma/schema.prisma`, `area-register.ts`, `OwnerProfileController.ts`, `UnitAssignmentController.ts`, `owner-invoice.service.ts` (all auto-merge). The orchestrator still owns the semantic merge of the shared controllers.

History: preview after commit 2: s5 conflicted only in `known-code-violations.ts` (both added entries at the top of the array); s8 conflicted only in `prisma/schema.prisma` (both appended at the end of the file). Commit 4 moved the step 9 schema block next to `enum OccupancyType` and the allowlist entry to the end of the array; commit 6 moved the register entry next to `Lease`. After that, clean.

## 6. Money paths touched (for the ledger reviewer)

1. **Owner Invoice drafts** (`owner-invoice.service.ts` `loadDraftLines` → `toDraftLine` → `resolveServiceChargeRate`): the Management Charge rate per Unit now takes the override from `RentalProfile.serviceChargeOverride`, else the Unit Type rate, else none. Same precedence, same amounts; golden master 31/31 (the scenario sets overrides 55 and 0 through `PUT .../service-charge` before generating Owner Invoices).
2. **`PUT /owners/:ownerId/units/:unitId/service-charge`** (`OwnerProfileController.setOwnerUnitServiceCharge`): writes the profile and the mirror in one transaction; the audit row's `oldData` reads the profile. Response byte-identical (S05, S06 in `00-setup/actions.json`).
3. **Owner summary / owner units** (`OwnerProfileController`): `monthlyServiceCharge`, `unitsWithoutRate`, `serviceCharge.{amount,source,override,unitTypeRate}` from the profile.
4. **Rents** feed no invoice on this base: tenant Invoices take `Lease.rentAmount` (`PaymentController` line 1245 reads the Lease, not the Unit); `Unit.monthlyRent` is an asking rent shown on Unit screens and the vacancy report's fallback. No posting, allocation or statement reads a Unit rent.
5. Not touched: `UnitFeeSettings` (the Service Fee), `UnitType.serviceChargeRate`, every books posting.

## 7. Things in the brief that are wrong, or that it did not say

1. **"`Waberi Heights` holds `totalUnits: 12` against a real count of 42."** 42 is the demo Company's total live Units across its three Buildings. Waberi Heights has **14** live Units (12 seeded + 305 and 306 added "last" by the seed, which is exactly why the cache drifted: the seed set `totalUnits` before adding them). Hodan Towers and Bakara Plaza agree with their caches. The drift is real; the number in the brief is not.
2. **"One RentalProfile per non-deleted Unit."** ADR-030 (ADR-049 U12) says soft-deleted rows are included in backfills, counted separately. The backfill includes them (a restored Unit must find its rents). On the seed there are 0 deleted Units, so the lists are the same either way.
3. **The contract's "lists only shrink" and step 9 are mutually inconsistent** (see §4). One entry, pre-registered, is the minimum; a design with zero would need a composition root the harness does not drive.
4. **"About 40 files."** Files that *use* a rental value: 13 touched here. Files that *pass a Unit record through* a frozen response: 60. The plan's count sits between them and does not say which it meant. The 60 are the step-13 precondition, listed in the commit-1 message and §1.
5. **ADR-005 also moves `Ownership.occupancyType` to pm.** The amendment gave section 7 only `Unit.status`. `Ownership.occupancyType` stays where it is (written by the core Ownership service's `writeOwnershipOccupancyCache`, called from pm's `syncUnitOccupancy`); it is checked in §2 and not moved. Someone has to own it.
6. **The mongo-suite rule names three variables; this base has one.** Reported as such, not as "skipped".

## RUN-DECISIONS

- **R-S7-1 (the mirror).** The seven Unit columns stay populated as an ADR-018 mirror written only by the pm service; readers that use a value read the profile; the 60 raw-record passthroughs keep showing the mirror. Smaller than hiding the columns with `FROZEN_RESPONSE_OMIT` and shimming 60 files, and it cannot silently drop keys from a response the golden master does not cover. Step 13 needs the 60 shimmed first.
- **R-S7-2 (one allowlist entry).** Threshold written first; exactly one added; reported for ratification.
- **R-S7-3 (utility stays on the mirror).** `utility-unit.service.ts` reads `Unit.monthlyRent` (the mirror) rather than importing pm: utility → pm is an undecided direction (ADR-011), and the value is identical. Repoint or drop at step 13.
- **R-S7-4 (soft-deleted Units backfilled).** ADR-030 over the brief's "non-deleted".
- **R-S7-5 (`Ownership.occupancyType` not moved).** Outside the amendment's ownership list; left, checked, reported (§7.5).
- **R-S7-6 (no new unit tests for the service).** The backfill and writer are exercised by the golden master (42 profiles created, check passed, S05/S06 write path) and the full vitest stays green; a FakePrisma suite for `pm_rental_profiles` was the larger option under the memory limit.
- **R-S7-7 (relocations).** The schema block and allowlist entry were moved inside the occupancy commit (4); the register entry needed its own commit (6) because the seed commit may carry no product code. Each had its golden-master run.
- **R-S7-8 (a stash exists in the shared `.git`).** `git stash list` shows one entry; section 7 never ran `git stash` and did not touch it.

## Agent-hours

Fable only, no subagents. About 4 agent-hours of wall time across three sessions (two stopped by API limits), of which roughly 1.2 hours were harness runs (seven golden-master runs at 2–4 minutes each, the cached-count run, three mongo suites, typechecks, one full vitest).

---

**Eight lines.**
1. `RentalProfile` (`pm_rental_profiles`, pm, plain `unitId`, no relation) holds the five rents, `Unit.status` and `serviceChargeOverride`; the Unit columns remain as an ADR-018 mirror written only by the pm service; nothing dropped.
2. Six commits on `spike/b11-s7-step9` (`cc8341d`..`2866520`, pushed): foundation, rents, Management Charge rate, occupancy, seed, and a no-behaviour register-entry move; each reverts on its own.
3. Golden master 31/31 identical to `base-steps` on every commit with `phase0-through-step9` (steps 3–7 then 9; no step 8).
4. tsc clean; architecture test 55/55 with exactly one pre-registered added allowlist entry (core shim → pm service), which the orchestrator must ratify.
5. Mongo suites live on 27187: 22 + 4 + 3 passed, 0 skipped; the other two URL variables have no suite on this base. Full vitest 984 passed.
6. Cached counts before and after are identical: one disagreement, `Waberi Heights` `totalUnits` 12 against 14 live Units, not 42 as the brief says; every money cache (Invoice, OwnerInvoice, Account) agrees.
7. Money paths: Owner Invoice draft rates and the service-charge setter now read/write the profile; tenant Invoices never read a Unit rent.
8. Overlap: merge-tree of the tip against `spike/b11-s5-kernel` `244dd72` and `spike/b11-s8-step8` `f2bc481` is clean on both, after placing the schema block, allowlist entry and register entry where neither section edits.


---

## Reopened after ledger review (`LEDGER-REVIEW-S7.md`, 2026-11-10)

Four defects, each fixed on `spike/b11-s7-step9` in new commits after `2866520`, each with a test that fails on `2866520` and passes after. The red run on the unfixed tree is kept at `.b11-s7-scripts/out/ledger-fixes-red-on-2866520.txt` (8 failed, 6 passed of 14); the green run at `out/ledger-fixes-green.txt` (14 passed).

| Defect | Fix | Test that fails on `2866520` |
|---|---|---|
| **D1** (money): a Unit with no profile was charged the Unit Type rate (77 became 20) | `rentalValuesFor` / `readRentalProfile` / `attachRentalFields` throw `RentalProfileMissingError` naming the Unit(s); `withServiceChargeOverride` therefore fails closed; `loadDraftLines` (Owner Invoice drafts) turns it into `OwnerInvoiceError(409, RENTAL_PROFILE_MISSING)`: **the draft refuses the Unit**. The one-profile-per-Unit check is a gate twice: the golden-master hook throws on it every run, and `unit-creators.test.ts` statically requires every Unit creator in `src/` and `scripts/` to create a profile (no exemptions). | `rental-profile.service.test.ts` "never read as defaults" (2 tests) and "exactly one profile per Unit is a checked invariant" |
| **D2**: the writer created a missing profile from defaults | `ensureRentalProfile(db, unitId)`: a missing profile is created from the Unit's own mirror columns (the backfill's copy rule); `writeRentalFields` and `syncUnitOccupancy` use it. The source of truth never invents values. | `rental-profile.service.test.ts` "copies the Unit's own columns, then applies the patch"; `unit-occupancy.self-heal.test.ts` "gets one copied from its own columns" |
| **D3**: a non-transactional sync could leave the mirror stale for good | Both: `writeRentalFields` opens a transaction itself when given a client that can (`$transaction`), and joins the caller's when given one; and `syncUnitOccupancy` compares the derived status with the profile **and** the mirror, writing when either differs, so a stale mirror heals on the next sync. (The sync reads `Unit.status` only for that mirror maintenance; the decision stays the derived Occupancy, and the comment says so.) | `unit-occupancy.self-heal.test.ts` "profile already OCCUPIED, mirror stale at AVAILABLE: the mirror is rewritten" |
| **D4**: auto-generated Units got their profiles outside any transaction | `autoGenerateBuildingUnits`: `createMany`, the read-back and every `createRentalProfileForNewUnit` run in one `prisma.$transaction`. | `unit-creators.test.ts` "D4: ... inside one transaction, never on the global client" |

Consequence worth knowing: every reader of a rental value now fails closed, not only the money path (owner summary, owner units, unit assignments, the vacancy report). A Unit without a profile is a backfill omission and is now loud everywhere, which is the point; the gate above is what keeps it from happening.

Commits: `861efb3` (D4, with the static gate test) first, then `a990ba7` (D1+D2+D3) together, because they are one function (`writeRentalFields`) and one error path. Gates were run on the tip; the intermediate commit differs from the tip only in files the tip's gates cover.

**Gates on the reopened tip:** golden master vs `base-steps`, hook `phase0-through-step9`: **31/31 identical** (`out/c7-ledger-fixes`, slot taken, port checked); tsc clean; architecture test 55/55 (no allowlist change); full vitest 92 files passed, 2 skipped (mongo files without URL), 998 tests passed, 24 skipped; mongo suites live on 27187: partial-unique-indexes 22 passed, counter-floor-survey 4, gateway-overpayment-survey 3, 0 skipped. Port 27187 is now checked by exact `--dbpath` match (`.b11-s7-scripts/check-port.sh`) before every run.

**Six lines.**
1. D1: a Unit without a RentalProfile is never read as defaults; the Owner Invoice draft refuses it (409 `RENTAL_PROFILE_MISSING`), and one-profile-per-Unit is a gate in the hook and in a static test over every Unit creator.
2. D2: a missing profile is created from the Unit's own columns, never from defaults, by the writer and by the occupancy sync.
3. D3: the writer is transactional whenever its client allows, and the sync heals a stale mirror by comparing both copies.
4. D4: auto-generated Units and their profiles are created in one transaction.
5. Red on `2866520` (8 of 14 new tests fail), green after; full vitest 998 passed; tsc clean; architecture 55/55.
6. Golden master 31/31 identical on the reopened tip `a990ba7` with the step 9 hook; mongo suites 29/29 live on 27187; pushed.
