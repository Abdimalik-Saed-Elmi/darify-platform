# Brief 11, ledger review of section 7 (Phase 0 step 9, `RentalProfile`)

**Reviewer:** ledger reviewer (Opus), no subagents. **Reviewed:** `spike/b11-s7-step9` @ `2866520` (from `9043585`), read-only.
**Worktree:** `C:\dev\sukaan-wt\b11-ledger-s7` (detached). **Harness:** mongod 27195, dbpath `C:\dev\sukaan-wt\.mongo-b11-ledger-s7`, checked by exact dbpath match before use and stopped afterwards. Golden-master slot 1 was taken for the run and released.
**Scripts and evidence:** `C:\dev\sukaan-wt\.b11-ledger-scripts\s7\` (`gm.sh`, `check-port.sh`, `probe.ts`, `out\gm-step9.compare.txt`, `out\probe.txt`).

## Verdicts

| # | Question | Verdict |
|---|---|---|
| 1 | Owner Invoice draft rate | **ACCEPT WITH CONDITIONS** (D1) |
| 2 | Service-charge PUT, profile and mirror | **ACCEPT WITH CONDITIONS** (D2) |
| 3 | Occupancy sync, stale status | **ACCEPT** (D3 is not about money and does not block) |
| 4 | Golden master with the step-9 hook | **ACCEPT**: 31/31 identical |

## 1. Owner Invoice draft rate

**Code.** `resolveServiceChargeRate` is unchanged: override if it is a finite number >= 0, else the catalog Unit Type rate (only when `unitTypeId` is set), else `NONE`. Step 9 changes only where the override comes from. `serviceChargeRateUnitSelect` no longer selects `Unit.serviceChargeOverride`, and `loadDraftLines` passes the Units through `withServiceChargeOverride`, which reads `RentalProfile.serviceChargeOverride` in one query. The `isDeleted: false` filter on the Unit query is unchanged.

**Probes** (the app's own `draftOwnerInvoice`, run on the post-golden-master database, Unit `…000051`, Unit Type rate 20):

| Case | Result |
|---|---|
| P0: old resolution (Unit column) against new (profile), all 42 Units | 0 differ; all 7 profile fields equal the mirror on 42/42 |
| P1: override 55.55 | `55.55 OVERRIDE` |
| P1b: override 0 | `0 OVERRIDE` (0 still wins over the Unit Type rate, as before) |
| P2: no override | `20 UNIT_TYPE` |
| P3: soft-deleted Unit with an override on its profile | line ABSENT, then `42 OVERRIDE` after restore |
| P4: **Unit with no profile**, mirror override 77 | `20 UNIT_TYPE`. **The base code would charge 77** |

The precedence is preserved. The amount is byte-identical whenever the Unit has a profile, which is true of every Unit after the backfill, and the golden master confirms it.

**D1. A missing profile silently changes the Management Charge (fail-open).** `rentalValuesFor` turns "no profile" into `RENTAL_PROFILE_DEFAULTS` (override `null`), so `withServiceChargeOverride` drops a live override and charges the Unit Type rate, or none, without any signal (P4). On this branch the case cannot be reached with a non-null override, because the only writer of an override upserts the profile and the backfill covers every Unit. It can be reached through: (a) any Unit creator on another branch merged at integration (s5, s8, or later) that does not call `createRentalProfileForNewUnit`; (b) code deployed before the backfill has run; (c) D4. **Condition:** the money read must fail closed. `withServiceChargeOverride` (or the draft path) must throw, or mark the line "no rate, enter manually", when a live Unit has no profile, instead of defaulting. Also, the backfill's "exactly one profile per Unit" check must run as an integration gate after every merge that touches Unit creation.

## 2. `PUT /owners/:ownerId/units/:unitId/service-charge`

**Code.** Inside one `prisma.$transaction`: `findUniqueOrThrow` on the Unit, then `writeRentalFields`, which upserts the profile and then updates the mirror `unit.update` with the same `values` object. So both documents receive the same value in the same transaction.

**Partial failure (P5).** I injected a failure into the mirror write after the profile upsert, inside the PUT's transaction. The transaction threw and rolled back, leaving profile and mirror both at the prior value (10/10). The draft then read 10 from the profile. **The money paths read the profile, always.** The mirror only feeds frozen raw-record responses. For the override field, profile and mirror cannot disagree through this endpoint. Two concurrent PUTs write-conflict on the same profile document, and one aborts. It does not interleave.

**D2. When the writer creates a profile, it uses defaults rather than the Unit's values.** If the Unit has no profile, `writeRentalFields` creates one from `RENTAL_PROFILE_DEFAULTS` plus the patch. P4b: the mirror had `monthlyRent 900, status OCCUPIED`, and the PUT created a profile with `monthlyRent null, status AVAILABLE`, so the override agrees (10/10) but the other six fields now disagree. `syncUnitOccupancy` has the same create-on-upsert. None of the six feeds a posting today (S7 report section 6.4, confirmed: no decision path reads `Unit.status`). Still, the "profile equals mirror" invariant breaks silently, and the profile then holds the wrong asking rent for good. **Condition:** the create branch must seed from the Unit's current mirror columns (the backfill's own copy rule), or refuse, so that the source of truth never invents values. This shares a root with D1: "no profile" must not be treated as "defaults".

Minor (not counted): `before` for the audit row's `oldData` is read outside the transaction, so under a concurrent PUT the audit row can show a stale old value. That is an audit-only effect and does not touch money.

## 3. The occupancy sync

**No payment, invoice, allocation, statement or posting path reads the Occupancy cache.** I grepped for `UnitStatus.*`, `status: "OCCUPIED"|…` and `unit.status`. The only reads are `resyncRetiredUnitStatuses` (now from the profile) and the step-9 cached-count script. Every money and screen path derives Occupancy from the active Lease (`deriveOccupancy` / `unitStatusCache(deriveOccupancy(...))`), and the GU-4 occupancy guard fails any code that reads the cache. A stale profile `status` therefore cannot reach a payment or invoice path. `syncUnitOccupancy` compares against the profile and corrects it on the next Lease change, so a stale profile status heals.

**D3. A non-transactional sync can leave the mirror stale for good.** `syncUnitOccupancy` is called with the global client (not a transaction) from `UnitAssignmentController:815`, `OwnershipController:211` and `lease.service` where `db` is the client. If the mirror write fails after the profile write, the profile is correct and the mirror is old. Every later sync compares only the profile, sees no change and never repairs the mirror. P6 showed this: after a failed sync and then a healthy re-sync, profile `OCCUPIED`, mirror `AVAILABLE`. Before step 9 there was one write, so the two could not split. This does not affect money: the mirror only shows in frozen raw Unit records. **Fix (not a gate):** compare and write when either the profile or the mirror differs, or wrap the two writes in a transaction when the caller passes the client.

## 4. Golden master

Hook `scripts/phase0-through-step9.ts`, on a fresh copy of `three-base\golden-master-out\t2-seed`, compared against `three-base\golden-master-out\base-steps`: **run exit 0, compare exit 0, 31/31 files identical.** The step-9 log shows 42 profiles created (0 deleted Units), and "every Unit has exactly one RentalProfile, and every profile equals its Unit's mirror columns". The `AMOUNT_MISMATCH` error in the log is the scenario's own WaafiPay refusal, which `05-alarms/posting-failures.json` pins, and that file is identical.

## Defects

1. **D1 (money, medium; must fix before integration).** `withServiceChargeOverride` / `rentalValuesFor` treat a missing profile as "no override". A Unit with no profile is charged the Unit Type rate or none, silently (P4: 77 became 20). It must fail closed, and the one-profile-per-Unit check must gate every merge that touches Unit creation.
2. **D2 (invariant, low to medium; must fix before integration).** `writeRentalFields` (and therefore the PUT and `syncUnitOccupancy`) creates a missing profile from defaults rather than the Unit's mirror values, so profile and mirror then disagree on rents and status (P4b).
3. **D3 (not about money, low).** `syncUnitOccupancy` on the global client writes the profile and mirror without a transaction, and compares only the profile, so a failed mirror write is never repaired (P6).
4. **D4 (low, feeds D1 and D2).** `BuildingController.autoGenerateBuildingUnits` runs `createMany`, then one `createRentalProfileForNewUnit` per Unit, on the global client outside any transaction, after the Building's own transaction has committed. A failure mid-loop leaves Units with no profile. That is the one route on this branch to the D1 and D2 state.

None of these breaks a non-negotiable as the branch stands. No ledger line, Fund, Book, posting or stored historical amount is touched, and no rate field drives a schedule. D1 is a latent break of "defensible figures" at integration, which is why it is a condition and not a note.

## Addendum (2026-11-10): re-check of the fixes at `a990ba7`

**Scope:** commits `861efb3` (D4) and `a990ba7` (D1 to D3), read and probed in `C:\dev\sukaan-wt\b11-ledger-s7`, detached at `a990ba7`, with `prisma generate` re-run. No golden master this time; section 7 reports 31/31. mongod ran on 27195 with the exact dbpath match (pid 5364, `C:\dev\sukaan-wt\.mongo-b11-ledger-s7`), on the post-run database from my first round. The schema is unchanged between the two commits. mongod is stopped. Evidence: `C:\dev\sukaan-wt\.b11-ledger-scripts\s7\probe2.ts`, `out\probe2.txt`, `out\probe3.txt`.

| Defect | Fix | Evidence | Status |
|---|---|---|---|
| D1 | `rentalValuesFor` / `readRentalProfile` / `attachRentalFields` throw `RentalProfileMissingError`. `loadDraftLines` turns that into `OwnerInvoiceError` 409 `RENTAL_PROFILE_MISSING`. The static gate `unit-creators.test.ts` checks that every Unit creator also creates the profile. | P4: no profile and mirror override 77 → **refused**, 409 `RENTAL_PROFILE_MISSING`, naming the Unit. It no longer charges 20. P0 to P3 are unchanged: old and new rates differ on 0 of 42 Units; 55.55, 0, 20 `UNIT_TYPE`, and the soft-deleted Unit absent. | **CONFIRMED** |
| D2 | `ensureRentalProfile` creates a missing profile from the Unit's own mirror columns, and `writeRentalFields` uses it. | P4b: the profile created by the PUT's writer is `monthlyRent 900, status OCCUPIED, override 10`, equal to the mirror. Before the fix it was 900 against null and OCCUPIED against AVAILABLE. | **CONFIRMED** |
| D3 | `writeRentalFields` opens its own transaction when given a client and joins the caller's when given a `tx`. `syncUnitOccupancy` writes when either the profile or the mirror differs from the derived value. | P6v2: mirror forced stale while the profile was right → one sync left both `OCCUPIED`. One profile/mirror mismatch left in my database by the first round's fault injection was also cleared by the new sync, leaving 0. P7: the writer inside an outer transaction that then throws leaves both at the prior value (10/10, not 33), so it joins the transaction and does not open a nested one. | **CONFIRMED** |
| D4 | `autoGenerateBuildingUnits` runs `tx.unit.createMany`, `findMany` and the per-Unit profiles in one `prisma.$transaction`. | Diff read. The gate's D4 test pins `tx.unit.createMany` and `createRentalProfileForNewUnit(tx`. The Building's own transaction is still separate, so a failure leaves a Building with no Units, never Units with no profile. | **CONFIRMED** |

Targeted vitest (`src/areas/pm/rental-profile`, the self-heal suite, `src/architecture`, owner-invoice, service-charge-rate): 97 of 98 passed. The one failure is the next item.

**New**

5. **N1 (low, not money): the D1/D4 static gate can flake on a timeout.** `unit-creators.test.ts` "finds the known creators" walks and reads all of `src` and `scripts` synchronously, and reads every file again for each test. It failed at **6665 ms** against vitest's 5 s default in the parallel run, and passed in about 1.1 s alone. A gate that sometimes fails gets ignored. **Fix:** read the file list once in `beforeAll` and give the suite an explicit timeout.

Observation (not a defect): failing closed also applies to the screens that are not about money (owner summary, owner units, assignment screens, the vacancy report). A Unit with no profile now produces an error there instead of null rents. That is the intended trade, and the backfill gate makes the state unreachable on this branch.
