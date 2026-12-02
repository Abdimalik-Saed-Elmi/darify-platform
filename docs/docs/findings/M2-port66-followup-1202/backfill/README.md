# Step 0 - the #33 backfills on the comparator source (2 December 2026)

Target: `sukaan_b23_test` on 127.0.0.1:27017 (replica set `rs0`, 146 collections before and after).
Scripts: the real pipeline's Phase 0 steps 8 and 9.
- `apps/api/scripts/phase0-step8-mandate-up.ts` (mandate sync, through `syncMandatesForUnit` and `mandate-index.ts`)
- `apps/api/scripts/phase0-step9-rental-profile-up.ts` (through `rental-profile-backfill.ts`)

Both ran with `DATABASE_URL=mongodb://127.0.0.1:27017/sukaan_b23_test?replicaSet=rs0`. `prisma db push` was
**not** run: both collections and their schema indexes already existed.

## Why step 8 was judged safe to run (the stop condition)

Step 8's code can write `UnitFeeSettings.mandateId` (mandate.service.ts:155), which is outside the
ManagementMandate/RentalProfile scope. Before any write, this was measured read-only:
- **Fee rows.** 41 rows: 0 with a null Mandate, 0 live rows off their Unit's open Mandate. Line 155 cannot fire
  for them.
- **The two Units missing an open Mandate** (`6afd5938cb73743928a01ea0`, `...ea2`). Neither has an Ownership,
  a Mandate or a fee row.
- **Dry run** (`step8-dry-run.log`, exit 0). It would create 2 Mandates, change 0, with 0 problems.

So the write set was 2 Mandate inserts plus the partial unique index `one_active_mandate_per_unit` on
`pm_management_mandates` itself. Step 9's dry run created 0 (`step9-dry-run.log`).

Before the run, the three reachable collections were exported as canonical EJSON. The after-hashes
(`collection-hashes.txt`) prove that `UnitFeeSettings` and `pm_rental_profiles` are byte-identical.
`mandates-diff.json` proves the 54 pre-existing Mandates are unchanged and names the 2 added. The run is
reversible by `phase0-step8-mandate-down.ts`.

## Before / after

| | before | after |
|---|---|---|
| Unit (live / deleted) | 48 / 0 | 48 / 0 |
| ManagementMandate rows | 54 | 56 (+2 BACKFILL_ASSUMED, open) |
| Units with an open Mandate | 46 of 48 | 48 of 48 |
| `one_active_mandate_per_unit` index | absent | CREATED |
| UnitFeeSettings (rows / on open Mandate) | 41 / 41 | 41 / 41 (attached 0, moved 0; sha256 unchanged) |
| RentalProfile | 48 (48 of 48 Units) | 48 (0 created; check: every profile equals its Unit's mirror) |
| UnitEvent | 109 | 109 |
| Unit History mismatches | 0 | 0 |

Exit codes: `step8-dry-run.exit`, `step8-up.exit`, `step9-dry-run.exit`, `step9-up.exit` (all 0).
The step 8 report is in `step8-mandates.json`.

**Finding.** The premise was that "steps 8/9 never ran on the comparator source". Measured, it was mostly
false: the fixture already carried 54 Mandates and 48 of 48 RentalProfiles. Step 9 was already complete. Step 8
lacked only 2 Units' open Mandates (two Units with no Ownership) and the partial index.
