# Spike: Phase 0 steps 3 and 4 (Property, Address)

**Date:** 2026-11-06
**Under:** ADR-048 (spike branches, nothing merged), gated by the golden-master harness.
**Repo:** `sukaan-api`. Worktree `C:\dev\sukaan-wt\steps34`. Own mongod on 127.0.0.1:27119, dbpath `C:\dev\sukaan-wt\.mongo-steps34`. It was stopped at the end.
**Status:** both steps are committed, gated and pushed. Nothing is merged.

## 0. Base, and a change of base during the work

The branches **start from `spike/golden-master-harness-r4`** (`a5f87bf` = `676528b` + the r4 harness commit), not `676528b`.

Why: the first step 3 gate run on `676528b` differed in 3 of 28 files (`invoices-after.json`, `payments.json`, `waafipay.json`). Only the WaafiPay reference changed (`INV-${invoiceId.slice(-8)}-...`, `waafi-invoice-payment.service.ts:62`), plus the webhook signature computed over it. The hook's Property inserts had moved the harness's global id counter, and R1 masks only whole ids, not a fragment inside a string. I wrote my own harness fix first (commit `bcba782`, pushed for a short time). The orchestrator then asked for the shared fix instead: `a5f87bf`, from the steps 5–7 agent. So I **rebuilt both branches on r4, dropped my harness fix, saved the seed again with r4, and gated again**. **The force-push was refused by the permission system**, so the rebuilt work is on **new branches**: `spike/p0-step3-property-r4` (`d4660f3`) and `spike/p0-step4-address-r4` (`5f4fd17`). The originally pushed `spike/p0-step3-property` (`b795bf7`) and `spike/p0-step4-address` (`410ff9d`) still carry my superseded harness fix (`bcba782`). **They are obsolete and should be deleted** by someone who is allowed to. Their outputs are still on disk under `golden-master-out/s34-*` as evidence, but they are no longer the gate.

Seed and baseline for every gate below:
```bash
export GM_MONGO_PORT=27119 GM_MONGO_DBPATH='C:\dev\sukaan-wt\.mongo-steps34'
# at a5f87bf (r4, base schema):
npm run -s golden-master:run -- --save-seed golden-master-out/s34r4-seed --out golden-master-out/s34r4-base
```
`s34r4-base` is identical to `s34-base` (taken at `676528b`): 28/28.

## 1. Commits

| Branch | Commit | What |
|---|---|---|
| `spike/p0-step3-property-r4` | `a923c2c` | Shared Prisma client options for the app and the harness (touches `scripts/golden-master/run.ts`; see §4) |
| | `fbff519` | Harness-only: `scenario.ts` types allow a null Building (type-only, `!`) |
| | `d4660f3` | **Step 3** |
| `spike/p0-step4-address-r4` (stacked on `d4660f3`) | ``5f4fd17`` | **Step 4** |

Revert from the top down, one commit at a time. Steps 3 and 4 each need their down script run **after** their code is reverted (§2.3, §3.3).

## 2. Step 3: Property (core), one per Building; `Unit.propertyId`; `Unit.buildingId` optional

### 2.1 Schema
- **New model `Property`**, core. Collection `core_properties` (new collections take the prefix, ADR-021). Fields: `name`, `isDeleted`, `companyId`, `createdAt`, `updatedAt`.
  - `name` is the Building's name when the Property was created. It isn't kept in step with the Building.
  - `isDeleted` carries the Building's flag (ADR-030).
- **`Building.propertyId`** and **`Unit.propertyId`**: optional, indexed `@db.ObjectId`. They have **no declared relation**, so no model gains a mirror list (ADR-020, mirror snapshot).
- **`Unit.buildingId` / `Unit.building` become optional** (ADR-028). This raised 60 type errors in 24 files. They are fixed with non-null assertions (`!`) and two type casts, nothing else.
  - **Proof:** I compiled those 24 files before and after with tsc and compared them file by file. 24 were compared and 0 differ, so the emitted JavaScript is byte-identical.
  - Each `!` marks a place that assumes a Unit has a Building. That is the list Phase 3 (Plots) must revisit: `git show d4660f3 -- src/controller/admin/financial src/services src/utils src/controller/admin/owner`.
- **`FROZEN_RESPONSE_OMIT`** (`src/lib/prisma-client-options.ts`) is the named ADR-018 shim, part 1. It is a Prisma global `omit` that hides `building.propertyId` and `unit.propertyId` (and from step 4, `building.addressId`) from every result unless a query asks for them. It is needed because many handlers return whole Unit/Building records, so a new scalar would otherwise appear in frozen responses.

### 2.2 Backfill: `src/areas/core/property/property-backfill.ts`
- `scripts/p0-step3-property-up.ts`: supports `--dry-run` / `DRY_RUN=1`, and its default export is the `GM_BEFORE_EXERCISE` hook.
  - It is idempotent: Buildings that already have a Property and Units that already have a `propertyId` are skipped.
  - Each Property is created and linked to its Building in one transaction.
  - Linking writes the record's own `updatedAt` back, so the backfill doesn't count as an edit.
  - Deleted rows are included, and counts are reported live and deleted separately.
  - It ends with `checkPropertyLinks` and **fails (exit 1, or throws in the hook) unless all of these hold**:
    - every Building has an existing Property;
    - every Unit has its Building's Property;
    - **no Unit has a null or missing Building**;
    - each Property's deleted flag matches its Building's;
    - no Property is orphaned.
- `scripts/p0-step3-property-down.ts` (`--dry-run`): unsets both links, keeping `updatedAt`, and deletes every Property.
- `scripts/p0-step3-property-roundtrip.ts` (hook): snapshots the raw `Building` and `Unit` documents, then runs up, then down. It asserts the documents are **byte-identical** to the snapshot and that no Property is left, then runs up again.

**Counts on the demo seed:**

| | Live | Deleted |
|---|---|---|
| Buildings | 3 | 0 |
| Properties created | 3 | 0 |
| Units linked | 42 | 0 |

Every check count was zero. **The seed has no soft-deleted Building or Unit**, so the deleted path is proven only by vitest, not on mongod.

**The CLI scripts against the harness DB after a run**, in this order: up `--dry-run` (0 to create), down `--dry-run`, down, up `--dry-run` (3 / 42), then up with the check passing. Log: `golden-master-out/s34-step3-cli.log`. That run was on the pre-r4 commit, and the script code is unchanged since.

### 2.3 Write path: new records are linked now
I chose to link new records in the write path now. The alternative was to leave them for a re-run of the backfill. I chose the write path so that "every Unit has a Property" stays true continuously. The change is additive and invisible in responses.
- `createBuilding` creates the Property in the same transaction as the Building. Auto-generated Units get its `propertyId`.
- `createUnit` and bulk create call `ensureBuildingProperty`, an idempotent lazy ensure that keeps `updatedAt`, and then set the Unit's `propertyId`.
- `deleteBuilding` copies the Building's deleted flag to its Property.
- **Unproven end to end:**
  - No scenario step creates a Building or a Unit, and there are no controller tests, so the golden master doesn't exercise these writer changes. The service functions have vitest coverage; the controller wiring has none.
  - The demo seed (`src/prisma/demo-company.ts`) isn't changed (R2.1). A freshly seeded demo has no Properties until the backfill runs.

### 2.4 Gate (r4)

| Hook (`--from-seed s34r4-seed`, compared against `s34r4-base`) | Result |
|---|---|
| `GM_BEFORE_EXERCISE=scripts/p0-step3-property-up.ts` | **28/28 identical, exit 0** |
| `GM_BEFORE_EXERCISE=scripts/p0-step3-property-roundtrip.ts` | **28/28 identical, exit 0**; round trip byte-identical |

`a923c2c` with no hook: 28/28 identical.

Compare: `npm run -s golden-master:compare -- golden-master-out/s34r4-base golden-master-out/s34r4-step3-up`. Output files: `golden-master-out/s34r4-step3-{up,roundtrip}.compare.txt`.

Other checks: typecheck, `golden-master:typecheck` and the type check of the scripts are all clean. vitest: 66 files, 717 tests (12 new).

### 2.5 Architecture test (spike/architecture-test `dfd3459`)
I ran it in the throwaway worktree `C:\dev\sukaan-wt\tmp-arch34`:
- detached at `d4660f3`, with `git merge --no-commit --no-ff`;
- `node_modules` was a junction to the steps34 `node_modules`. The test parses text and needs no regenerated client.

| Run | Result |
|---|---|
| Without a register entry | 20 of 55 fail (Property is not in the register) |
| With one entry | **55/55 pass** |

The entry:
```ts
e("Property", "core", "ADR-006; CONTEXT.md; mandate core list", { collection: "core_properties", note: "Phase 0 step 3: one per Building (1:1)." }),
```
No allowlist, mirror-snapshot or opaque-reference change is needed. Afterwards I ran `merge --abort`, removed the junction with `rmdir` and removed the worktree.

## 3. Step 4: Address is a core record; readers repointed

### 3.1 Schema
- **New model `Address`**, core. Collection `core_addresses`.

  | Address field | Copied from |
  |---|---|
  | `locality` | `Building.location` ("location" is reserved by CONTEXT.md) |
  | `line` | `Building.address` |
  | `street` | `Building.streetAddress` |
  | `city`, `state`, `postalCode`, `country` | the Building fields of the same name |

  It also carries `isDeleted` (the Building's flag), `companyId` and timestamps, and has no declared relation.
- **`Building.addressId`**: optional and indexed, hidden by `FROZEN_RESPONSE_OMIT`.
- **Units have no address fields in this schema.** The caller's brief and ADR-029 say Units repeat the Building's address. Here they don't, so there is no Unit field to copy and no `Unit.addressId`. A Unit's address is its Building's Address, reached through its Building, so "one shared record for a Building and its Units" holds by construction.
- **Two Buildings with identical address fields get one Address each.** Sharing one would mean that editing one Building's address changes the other's, which is a behaviour change. See the open questions.

### 3.2 Backfill and equality check: `src/areas/core/address/address-backfill.ts`
- `scripts/p0-step4-address-up.ts` (`--dry-run`): idempotent. It creates the Address and links it in one transaction, keeps the Building's `updatedAt`, and includes deleted Buildings. A Building with no address value still gets an empty Address, so every reader can be repointed. It ends with the check below.
- **`scripts/p0-step4-address-check.ts` (read-only) is the equality check.** It covers every Building, live and deleted, and fails with exit 1 unless all of these hold:
  - the Building has its own existing Address;
  - **all 7 old fields equal the Address** (null and missing count as equal);
  - the Address has the Building's deleted flag and Company;
  - the Address is neither orphaned nor shared.

  On failure it prints per-field mismatch counts and up to 20 examples.
- `scripts/p0-step4-address-down.ts` (`--dry-run`): unsets `addressId`, keeping `updatedAt`, and deletes every Address. The old fields were never touched.
- `scripts/p0-step4-address-hook.ts` (GM hook) runs step 3 up and then step 4 up. It has three switches:
  - `GM_STEP4_ROUNDTRIP=1`: down, then a byte-identical check of the Buildings, then up.
  - `GM_STEP4_SCRAMBLE_OLD=1` and `GM_STEP4_SCRAMBLE_ADDRESS=1`: proofs only (§3.5).

**Counts on the demo seed:**

| | Live | Deleted |
|---|---|---|
| Buildings | 3 | 0 |
| Addresses created | 3 | 0 |
| Buildings with an empty address | 0 | 0 |

The check was all zero. As in step 3, there are no deleted Buildings in the seed, so vitest is the only proof for them.

### 3.3 Write path (dual write until step 13)
- `createBuilding` writes the Address from the same values as the old fields, in the Building's transaction.
- `updateBuilding` and `deleteBuilding` call **`syncBuildingAddress`**, the single writer. It makes the Address equal to the old fields and the deleted flag, and leaves an Address that is already equal untouched.
- The old fields are still written exactly as before.
- **Unproven end to end:** these writers aren't in the scenario. The service functions are covered by vitest.

### 3.4 Readers repointed
All go through the ADR-018 shim, part 2: `src/areas/core/address/building-address-compat.ts`. The shim answers from the Address, overwrites only the legacy keys the object already has, drops `addressId`, and keeps the old values of a Building that has no Address yet.

The repointed readers:
- `BuildingController`: list, detail, create (response and audit), update (response and audit), toggle, report. The `/branches` aliases re-export these.
- `UnitAssignmentController.getUnitAssignment` (in the golden master).
- `UnitCompanyController.getCompanyUnitById` (in the golden master).
- `ReportsController.getCompaniesReport`.
- `ManagerController`: dashboard and `listManagerBuildings`.
- `PropertyOwnerController`: dashboard, unit list and unit detail.
- `TenantPortalController.getTenantLease`.
- `utility-unit.service.getUnitStatementProfile`.

**Not repointed:**
- **`CompanyController.getCompanyReport`** (global, area platform). Repointing it meant platform importing core, and **the architecture test failed on exactly that**. I reverted that reader and marked it in the code. Its old fields stay equal to the Address because of the dual write and the check. **Step 13 must decide this reader** before the old fields are dropped.
- **The Building list's search filter** (`city` / `address` contains) still filters on the old columns. They are equal, but step 13 must repoint the filter, probably by looking up Address ids first.
- The audit `oldData: existing` in update still reads the old fields.

### 3.5 Gate (r4), and the proof that readers read the Address

All runs are `GM_BEFORE_EXERCISE=scripts/p0-step4-address-hook.ts --from-seed s34r4-seed`, compared against `s34r4-base`:

| Run | Result |
|---|---|
| plain | **28/28 identical, exit 0** (the gate) |
| `GM_STEP4_ROUNDTRIP=1` | **28/28 identical, exit 0**; Buildings byte-identical after step 4 up and down, no Address left |
| `GM_STEP4_SCRAMBLE_OLD=1` (every old Building address field overwritten raw after the backfill) | **28/28 identical**: the outputs no longer depend on the old fields |
| `GM_STEP4_SCRAMBLE_ADDRESS=1` (every Address overwritten raw instead) | **1 file differs**: `05-unit-and-owner-screens/units-and-owner-units.json`, and only in building `address` / `location` / `city` / `country` values (50 lines removed, 50 added, all now "SCRAMBLED") |

How to read the two scramble runs:
- Together they show that the golden master sees Building address values and that the two covered readers take them from the Address, not the old fields.
- **Only those two readers are in the scenario.** The other repointed readers are proven only by the shim's vitest, not end to end.
- These two runs are proofs, not the gate.

Outputs: `golden-master-out/s34r4-step4-{plain,rt,old,addr}.compare.txt`.

Other checks: typecheck and `golden-master:typecheck` are clean. vitest: 67 files, 729 tests (12 new).

CLI exercise against the harness DB, in this order: check, up `--dry-run`, down `--dry-run`, down, up `--dry-run`, up, check. All passed. Log: `golden-master-out/s34-step4-cli.log` (pre-r4 commit; the script code is unchanged since).

### 3.6 Architecture test
- The first run on step 4 failed 54/55 on `CompanyController.ts (platform) imports src/areas/core/address/building-address-compat.ts (core)`. I fixed it as described in §3.4.
- On the final tip: without entries, 20 of 55 fail; **with these two entries, 55/55 pass**:
```ts
e("Property", "core", "ADR-006; CONTEXT.md; mandate core list", { collection: "core_properties", note: "Phase 0 step 3: one per Building (1:1)." }),
e("Address", "core", "ADR-029; CONTEXT.md; mandate section 6", { collection: "core_addresses", note: "Phase 0 step 4: one per Building; old Building fields drop in step 13." }),
```
- New core code lives in `src/areas/core/**`, which the code map assigns to core automatically. It touches only core models.

## 4. Harness and gate changes made here (for the ledger and harness owners to review)
1. **`a923c2c`**: `run.ts` builds its client with the app's `sharedPrismaClientOptions` (transaction timeouts and the ADR-018 omit list).
   - Without it, the harness client wouldn't hide the new link fields while the app's would. The gate would then fail on a difference production doesn't have.
   - With no hook it gives 28/28 identical.
   - It also touches `src/lib/prisma.ts`. That change is a refactor with the same options as before.
2. **`fbff519`**: type-only `!` in `scenario.ts`, so `golden-master:typecheck` passes once `Unit.building` is nullable. The emitted JavaScript is unchanged.
3. **`FakePrisma`** (test-support) learns the `unset` data operator and keeps an `updatedAt` the caller supplies, as Prisma does. That second change also affects other tests, and all of them pass.

## 5. Assumptions that production data could contradict (ADR-048 condition 4: redo, don't patch)
1. **Every Unit has a `buildingId`, and it points at an existing Building.** If not, the step 3 check fails, and the 24 files with `!` would throw where a Building is missing.
2. **Units hold no address of their own.** This is true of the schema, but it rests on no raw document carrying stray address fields.
3. **One Property per Building is the right Phase 0 shape.** If production has several Buildings on one site, the 1:1 backfill gives them separate Properties, which Phase 3 would have to merge.
4. **Building address fields are free text and stored as strings or null.** The copy is exact, so non-string values in raw documents would be read by Prisma as errors. Not checked against production.
5. **Two Buildings with identical addresses are separate Addresses.** If the business expects them shared, step 4 is redone.
6. **No raw-driver or external reader shows Building documents as they are stored** (the omit list hides fields only from Prisma reads). This holds in this repo: the only raw command is `purge-company-data.ts`.
7. **Soft-deleted Buildings and Units behave like live ones in the backfill.** This is unproven on real data, because the demo has none.
8. **The scale assumption.** The backfills update one document at a time, and the Unit loop runs outside a transaction. A large collection is slow, but a re-run resumes.

## 6. Open questions
1. **ADR-029 says Units repeat the Building's address; in this schema they don't.** Should `Unit.addressId` exist now, ahead of Plots that have no Building, or with Phase 3?
2. Should Buildings with **identical addresses share one Address** (CONTEXT.md: "recorded once")? That needs copy-on-write when one Building's address is edited.
3. **`CompanyController.getCompanyReport` (platform)** returns whole Buildings with address fields, and platform may not import core. Which option at step 13: drop those fields from that response, add a platform port, or record a decision?
4. Should **Property.name** follow Building renames, or stay as the name the land got at creation?
5. Should **Property and Address carry `isDeleted`** at all, or should a deleted Building just leave its land and address live? They follow ADR-030 for now.
6. The step 3 and 4 **writer changes aren't covered by the golden master**. Should the scenario gain a "create a Building with Units, edit its address" step? That would be a harness-only commit, then a re-baseline.
