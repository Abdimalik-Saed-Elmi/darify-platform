# Brief 12 integration report

Line `phase-0/boundaries` (sukaan-api), from `78dfb56` (main + rehearsal + Tier 2 + Tier 1). Worktree `C:\dev\sukaan-wt\b12-int` (a forced branch checkout: the branch was also checked out in `b11-s4`; nothing was committed there). Written 2026-11-10 by the Brief 12 integrator (Fable). Binding rules: BRIEF-12.md §B, BRIEF-11-contracts.md §3 and §5; prior art for conflicts: `b8/INTEGRATION-report.md`, `b9/INTEGRATION-report.md`.

**Mongod:** 127.0.0.1:27192 only, dbpath `C:\dev\sukaan-wt\.mongo-b12-int`; `check-port.sh` requires an EXACT `--dbpath ... --port 27192` match on whatever listens on 27192 before every run (it was free or ours every time). **Scripts:** `C:\dev\sukaan-wt\.b12-int-scripts\` only (`common.sh` refuses any port but 27192; `check-port.sh`, `mongo-up.sh`, `gm-run.sh`, `mongo-tests.sh`, `nul-scan.sh`). **Golden master:** `gm-run.sh <name> <hook>` takes a slot (`.gm-slot-1`/`-2`, released by a trap), copies `three-base/golden-master-out/t2-seed` fresh, runs the hook, compares with `three-base/golden-master-out/base-steps`, stops the mongod. Outputs and logs in `C:\dev\sukaan-wt\b12-int\golden-master-out\` (gitignored): `l<N>-*.log`, `.compare.txt`, `l<N>-tsc.txt`, `l<N>-arch*.txt`. **Combined hook:** `scripts/phase0-through-step9-with-8.ts` (new, committed at landing 3): steps 3–7 (`phase0-through-step7.ts`), then step 8 (`phase0-step8-mandate-up`), then step 9 (`phase0-step9-rental-profile-up`). Used from landing 3 on; landing 1 used the step 7 hook (neither step on the tree yet), landing 2 the step 8 hook.

`npm ci` completed (exit 0) in the worktree; `npx prisma generate` after every landing. The all-NUL scan (byte-level, tracked files + git config/HEAD + scripts) ran before every push: clean each time. Nothing force-pushed, stashed, deleted or removed; no commit to main; every commit as abdimalik with no co-author line.

## 1. The landings

Order as instructed (the orchestrator's two mid-run messages applied: step 8 confirmed at `8cd581e`, so it landed before step 9; P2-1 slices 1–4 ledger-accepted, so `-4` landed after step 9 and before the modules).

| # | Commit | What | Conflicts and resolution | tsc | Architecture | Golden master vs `base-steps` |
|---|---|---|---|---|---|---|
| 1 | `91d435b` | kernel split `origin/spike/b11-s5-kernel` @ `d924d3b` | none (41 files) | clean | 84/84 | **31/31 identical** (step 7 hook; `l1-kernel`, slot 1 04:57–04:59) |
| 2 | `cf3f13d` | step 8 `origin/spike/b11-s8-step8` @ `8cd581e` (confirmed 6/6 by the orchestrator; tip moved from the brief's `f2bc481`) | none (27 files) | clean | 84/84 | **31/31 identical** (step 8 hook; `l2-step8`, slot 1 to 05:03; hook: 42 Mandates created on 42 live Units, 38 fee rows attached, Unit History unchanged) |
| 3 | `ca78644` + `85bee19` | step 9 `origin/spike/b11-s7-step9` @ `a990ba7`, then one commit: the N1 fix and the combined hook | none (25 files) | clean (+ `golden-master:typecheck`) | 84/84 | **31/31 identical** (combined hook; `l3-step9-combined`, slot 1 to 05:08; hook: 42 Mandates, then 42 RentalProfiles, every profile equal to its Unit's mirror columns) |
| 4 | `bb38231` | P2-1 slices 1–4 `origin/spike/b11-s6-p21-4` @ `1f8f34e` | `scripts/golden-master/scenario.ts`: the kernel's K-C6 composition and slice 1's `registerBooksModulePorts()` are adjacent insertions at one anchor; both kept, kernel's first | clean (+ gm typecheck) | 84/84 | **31/31 identical** (combined hook; `l4-slice4`, slot 1 to 05:12) |

Manifest sha256 on every run: `1807cdad82e4df41…` (the same as S4's `base-steps` runs). Each run: exit 0, 30 outputs + manifest, leak check clean, refused outbound calls 0.

**Landing 3's N1 fix** (`src/areas/pm/rental-profile/unit-creators.test.ts`, ledger review S7 N1): the walk over `src/` and `scripts/` runs once in `beforeAll` and every file is read once into a map; the `describe` and the hook carry an explicit 60 s timeout. Alone: 4/4 in 1.0 s.

**Extra suites per landing** (not required by the brief; run after each golden master to catch a cross-section break early): landing 3, `src/areas` + owner-ledger + books + owner-invoice + owner controllers: 31 files, 331 passed, 13 skipped (the mongo files without a URL; run live at the tip); landing 4, `src/services` + `src/routes` + accounting controller: 73 files, 789 passed, 3 skipped (same reason).

### Landing 5: the per-company switch, which carries the Brief 8 integration — `bf67597` (+ `790c6a2`)

`spike/b9-sw-module-switch` @ `a6b5f86` sits on `9fad621` (the Brief 8 integration), so this landing brought the assoc, sales and handover modules of Brief 8 (B–I, with their review fixes) onto the line under the owner's override of ADR-041(h), together with the switch. Neither `a6b5f86` nor `73a37f6` is an ancestor of the other; both are ancestors of `4c4008d`, which is an ancestor of `cc70ca4`. Six conflicts:

| File | Resolution |
|---|---|
| `prisma/schema.prisma` (two hunks) | HEAD's side empty in both: Brief 8's model blocks (RentalUnit, SalesInventoryItem, Listing; Association onward) are pure additions beside step 8/9's models. Both kept. One closing brace per model; no duplicate model; `PeriodApportionment` merged as identical (step 8 took b9's byte for byte). `prisma validate` valid. |
| `src/architecture/code-area-map.ts` | Brief 8 C/D/E's five lifted utils (`apportion`, `calendar-period`, `due-date`, `statement-lines`, `payment-application`) kept in the platform list, b8's choice. The six lines the kernel split moved into the kernel list (`logger`, `errors`, `errorHandler`, `money`, `business-timezone`, `mongo-filters`) were not re-added to platform. The three `module-switch` platform lines are as at `4c4008d` (b9 left them). |
| `src/architecture/architecture.test.ts` | Union of both sides' imports. |
| `src/architecture/architecture-negative.test.ts` | The kernel's describe block and Brief 8 F's blocks both kept; the kernel's block closed before F's begin (the shared tail closes only the last). The kernel's "a new unmapped machinery file" probe was `src/utils/apportion.ts`, which Brief 8 C made a real, mapped file: renamed to `src/utils/probe-unmapped.ts` (no such file). |
| `src/areas/core/ownership.service.ts`, `src/services/owner-ledger.service.ts` | Both sides' imports kept. |

**Where Brief 8's code met the kernel rules.** Brief 8/9 were written and reviewed when `ALLOWED_READS.core` was `["platform"]` (ADR-019, "core reads only platform"); the kernel split narrowed core to `["kernel"]`. Three consequences, each handled the way the kernel itself handled the same class:
- `UnitHandoverController.ts` imported `createAuditLog` from `controller/global/audit/AuditLogController` (platform): repointed to `@/lib/audit-log-writer` (kernel), exactly as the kernel repointed every other core file.
- Brief 8 B's on-disk test ("assoc reads only core and platform") enumerates areas; it gained `kernel`, as the b8 integration had added `books`.
- **One new core → platform model read**: `src/areas/core/ownership.service.ts -> model:User`, the handover's owner-login check (`BUYER_HAS_NO_OWNER_LOGIN`; Brief 8 I, kept by Brief 9 B1). The kernel recorded its own five instances of this class as residue K-C1..K-C5. **Threshold written before counting: exactly one new core → platform model entry from the Brief 8/9 code, and zero import entries.** The architecture test reported exactly one. Recorded in `known-code-violations.ts` as **K-C7** (K-C6 is closed), removed with K-S1 (when `Ownership.owner -> User` is reversed and `ownerId` becomes an opaque login id, the login check moves to platform with it, as K-C4). The kernel's residue pin test (`brief11-s5-kernel.test.ts`, "names exactly ...") names K-C7 explicitly with the reason in a comment; it was not loosened. **For the orchestrator / architecture reviewer:** the ADR that records the split should list K-C7 beside K-C1..K-C5 (RUN-DECISION RD-3 below).

Gates on `bf67597`: tsc clean; `golden-master:typecheck` clean; architecture **115/115** (575 files, 425 mapped: GU's and F's and B's tests now on the line beside the kernel's and SW's); golden master **31/31 identical** with the combined hook (`l5-sw-b8`, slot 1, 05:16–05:19). The switch and the modules move nothing in the 31 pinned outputs.

**Follow-up `790c6a2`, SW's PM-route characterisation.** `src/routes/admin/pm-routes-characterisation.test.ts` drives all 430 PM admin routes through the real router and pins each answer to a recording made at `9fad621`, a tree with neither the kernel, step 8, step 9 nor the ports. On the merged tree 7 routes differed, in three classes: (i) two assignment answers gained `monthlyRent: null` (step 9's `attachRentalFields` emits the rent fields explicitly; real Prisma answered that key as null at 9fad621 too, only the fake row lacked it); (ii) the fee-settings PUT's ids and timestamps shifted by one (step 8's `ensureOpenMandate` opened a Mandate for a Unit that had none); (iii) 500s on three owner routes (step 9 D1: a Unit without a RentalProfile is refused, never defaulted; the fixture predates RentalProfile) and on the books health check (P2-1 slice 1's ports were unregistered in the test's own express app, the case the orchestrator flagged). Resolution, following each section's own pattern rather than re-pinning blindly: the seed gains one RentalProfile and one open Mandate (with the in-memory counters given back, as the test already does for Entitlement rows), and the test registers `registerBooksModulePorts()` as `src/index.ts` does. Re-recorded by the file itself (`SW_CHAR_OUT`) and diffed key by key against the 9fad621 recording: **428 of 430 routes byte-identical; the two assignment routes differ only by the added `monthlyRent: null` key.** The new recording is `__fixtures__/pm-routes-at-b12-integration.json`; the 9fad621 file stays beside it. 2/2 (both the no-Entitlement sweep and the with-Entitlement sweep). Suites on this tree (`src/areas`, controllers, routes, middlewares, utils): 60 files, 474 passed, 67 skipped (mongo files without a URL), 0 failed after the fix. tsc clean; pushed `bb38231..790c6a2`.

### Landing 6: the private ACL — `42be20c`

`spike/b9-ac-private-acl` @ `73a37f6`. Two conflicts, resolved as b9's `131f152`: `src/architecture/code-area-map.ts` and `src/lib/prisma-client-options.ts`, SW's and AC's marked blocks kept side by side; one `document` omit key (11 model keys in `FROZEN_RESPONSE_OMIT`, no duplicate). Schema valid, tsc clean, architecture **115/115** (576 files, 426 mapped).

Golden master on `42be20c`: **31/31 identical** with the combined hook (`l6-ac`, slot 1, to 05:29). **Follow-up `387c4c4`:** AC's `TitleController.private-acl.test.ts` called `U.getCompanyUnitById`, which the kernel's K-C6 made a factory (S5's own lesson: a changed export shape must be followed in every caller); the test now composes `makeGetCompanyUnitById({ companyCurrency: activeCompanyCurrency })` as the route and the harness do. 4/4; suites on the tree (areas, controllers, routes, middlewares, lib): 58 files, 429 passed, 88 skipped (mongo files without a URL), 0 failed after the fix. tsc clean; pushed `790c6a2..387c4c4`.

### Landing 7: the Brief 8/9 integration tip — `f6e1a16` (+ `3d6a7d0`)

`spike/b9-integration` @ `4c4008d`: GU's guards, B1's handover money, AS's association money, SA's sales with the owner's N-1 ruling, and the b9 integration steps. One conflict, `src/lib/prisma-client-options.ts`, the one b9's `faaf96e` had already decided: HEAD's `journalLine: { bookRef: true }` and AS's in-place `journalLine: { bookRef: true, fundRef: true }` would have been two keys (a duplicate key silently replaces the first); AS's is the ONE key. 11 model keys, no duplicate; no duplicate model in the schema or the register; `prisma validate` valid; tsc and `golden-master:typecheck` clean.

**Stale-entry resolution on the merged tip (`3d6a7d0`; BRIEF-11-contracts §5, "Integration, added").** GU's shrink-only unmapped list (`known-unmapped.ts`) recorded six `src/utils` files as unmapped at `9fad621`; the kernel split mapped them (kernel: `cache-bust-url`, `date-buckets`, `generateUniqueId`, `pdf-attachment`, `softDelete`, `validators`), so GU's test reported exactly those six as stale and nothing as newly unmapped. The six entries were deleted (60 → 54; the list only shrinks). GU's two pins followed: the count, and the "gone" probe, which had used `softDelete.ts`, now uses `src/config/uniqueness-cutoff.ts` (still on the list). Architecture **135/135** (8 files, 582 files, 432 mapped; GU's unmapped and b9's tests now run on the line).

Golden master on `3d6a7d0`: **31/31 identical** (`l7-b9`, slot 1, to 05:35). Suites on the tree (areas, controllers, routes, middlewares, lib, services): 144 files, 1,372 passed, 108 skipped, **1 failed**: AS's `association-book-guards.test.ts` ("a Books Start Date move ... reverses Company entries only"), the catch-up refusing with "no provider registered for BULK_UTILITY_BILL, ... STOCK, SHOP. Register the module ports": the test predates P2-1 slice 1 and never called `registerBooksModulePorts()`. **Follow-up `9b74ccd`:** the test registers the ports at the top, as slice 1's eight books tests do; 15/15. This is the case the orchestrator flagged ("their books callers may need the same registration; follow the slice's pattern"). No production caller needed it: on `4c4008d` the modules' only books-subledger import is `daysLate` / `receivableAgeBucket` (pure helpers) in `levy-arrears.service.ts`. Pushed `387c4c4..9b74ccd`.

### Landing 8: the round 7 branch, `526c885`

`spike/b11-r7` @ `cc70ca4` (R7-SA-8, SA-4, SA-7, AS-6, AS-1, B1-1(c), with its ledger review D1 to D6). **No conflicts** (23 files, ort). 11 omit keys, no duplicate model, schema valid, tsc and `golden-master:typecheck` clean, architecture **135/135** (583 files, 433 mapped), golden master **31/31 identical** (`l8-r7-tip`, slot 1, to 05:40). Pushed `9b74ccd..526c885`.

**Follow-up `fcf7f55`** (found by the final tip's live run, section 2.2): B1's `unit-handover.mongo.test.ts` ran D7's catch-up and N4's supplier-utility re-post without the ports registered ("no provider registered ...", "no utility subledger registered"); it now calls `registerBooksModulePorts()` at the top (slice 1's pattern). 29/29 live. Pushed with the tip.

**Ancestry, as the brief asks to state:** `a6b5f86` (SW) and `73a37f6` (AC) are not ancestors of each other; both are ancestors of `4c4008d`; `4c4008d` is an ancestor of `cc70ca4`; none of them was an ancestor of the line before its landing, so nothing was skipped. The P2-1 slices `-1` to `-3` are ancestors of `-4`, which is why `-4` landed alone.

## 2. Final tip: `fcf7f55` on `origin/phase-0/boundaries`

The first-parent line from `78dfb56`: `91d435b` (kernel), `cf3f13d` (step 8), `ca78644` (step 9), `85bee19` (N1 + combined hook), `bb38231` (P2-1 slices 1 to 4), `bf67597` (SW + Brief 8), `790c6a2` (PM-route characterisation), `42be20c` (AC), `387c4c4` (AC test composes K-C6), `f6e1a16` (Brief 9 integration), `3d6a7d0` (stale entries), `9b74ccd` (AS test registers ports), `526c885` (r7), `fcf7f55` (B1 live suite registers ports).

### 2.1 Golden master: **31/31 identical** on `fcf7f55` (`tip-fcf7f55`, slot 1 taken and released 05:47:02; run exit 0, compare exit 0, 31 files in base and 31 in the candidate)

Hook `scripts/phase0-through-step9-with-8.ts` (steps 3 to 7, 8, 9), a fresh copy of `three-base/golden-master-out/t2-seed`, mongod 127.0.0.1:27192 with the exact-dbpath check, compared with `three-base/golden-master-out/base-steps`. Every one of the nine runs this pass (landings 1 to 8 and the tip) was 31/31 identical with manifest `1807cdad82e4df41...`, leak check clean, refused outbound calls 0. **No golden-master movement occurred at any landing; nothing had to be explained.**

### 2.2 Every database suite live on 27192: 16/16 files, 139/139 passed, 0 failed, 0 skipped

`mongo-tests.sh tip-fcf7f55`: every `*.mongo.test.ts` that reads any of the three gates (all 16 on the tip read one; no `*.mongo.test.ts` reads none), with `TIER2_INDEX_TEST_URL` and `TITLE_TEST_URL` = `mongodb://127.0.0.1:27192/?replicaSet=rs0&directConnection=true` and `ASSOC_MONGO_TEST_URL` = `mongodb://127.0.0.1:27192/b12_int_assoc_test?...` (a `<x>_test` db). Verbose log `golden-master-out/tip-fcf7f55.mongo.txt`; counts per suite from the verbose reporter:

| Suite | Passed | Failed | Skipped |
|---|---|---|---|
| `src/areas/assoc/assoc-statements-fund.mongo.test.ts` | 11 | 0 | 0 |
| `src/areas/assoc/association.mongo.test.ts` (ASSOC_MONGO_TEST_URL) | 4 | 0 | 0 |
| `src/areas/assoc/levy-payments.mongo.test.ts` | 2 | 0 | 0 |
| `src/areas/assoc/levy-run-cancel-race.mongo.test.ts` (r7) | 2 | 0 | 0 |
| `src/areas/assoc/levy-run.mongo.test.ts` | 7 | 0 | 0 |
| `src/areas/core/unit-handover.mongo.test.ts` | 29 | 0 | 0 |
| `src/areas/platform/access/hidden-traces.mongo.test.ts` | 2 | 0 | 0 |
| `src/areas/pm/mandate/mandate.mongo.test.ts` (step 8) | 13 | 0 | 0 |
| `src/areas/sales/deal.service.mongo.test.ts` | 4 | 0 | 0 |
| `src/areas/sales/double-sale.mongo.test.ts` (TITLE_TEST_URL) | 24 | 0 | 0 |
| `src/areas/sales/role-tables.mongo.test.ts` | 3 | 0 | 0 |
| `src/controller/global/company/company-delete.mongo.test.ts` (kernel) | 7 | 0 | 0 |
| `src/controller/global/user/user-delete.mongo.test.ts` (kernel) | 2 | 0 | 0 |
| `src/lib/counter-floor-survey.mongo.test.ts` | 4 | 0 | 0 |
| `src/lib/partial-unique-indexes.mongo.test.ts` | 22 | 0 | 0 |
| `src/services/financial/gateway-overpayment-survey.mongo.test.ts` | 3 | 0 | 0 |
| **Total** | **139** | **0** | **0** |

(b9's tip had 12 suites / 114; the kernel added two, step 8 one, r7 one.) The first live run on `526c885` had 2 failures, both in `unit-handover.mongo` (the unregistered ports, fixed in `fcf7f55`); the table is the complete re-run on `fcf7f55`.

### 2.3 Full vitest: **exit 0; 152 files passed, 15 skipped (167); 1,639 tests passed, 111 skipped (1,750); 0 failed** (90 s; `tip-vitest-full.txt`)

`npx vitest run` on `fcf7f55` with `TIER2_INDEX_TEST_URL`, `TITLE_TEST_URL`, `ASSOC_MONGO_TEST_URL` and `DATABASE_URL` all unset. The 15 skipped files are exactly 15 of the 16 mongo-backed suites run live in 2.2 (`partial-unique-indexes.mongo` is the 16th: it runs 5 of its 22 without a database and is counted as passed here; its other 17 are among the 111 skipped tests, which are otherwise the 94 file-level skips of those 15 files). No test is skipped for any other reason. For comparison, `4c4008d` gave 1,484 passed / 86 skipped and the line at `78dfb56` 1,011 / 24.

### 2.4 tsc and the architecture test on `fcf7f55`

`npx tsc --noEmit`: exit 0, 0 lines (`tip-tsc.txt`). `npx vitest run src/architecture`: **8 files, 135/135 passed**; coverage `files: 583, mapped: 433` (assoc 22, core 37, platform 103, pm 98, sales 17, books 43, hr 11, stock 20, shop 10, utility 31, billing 17, kernel 24), unmapped 150 (composition roots 96, not yet mapped 54 = GU's list). Nothing was added to any allowlist this pass except K-C7 (section 1, landing 5), a core entry; the books allowlist is as slice 4 left it.

## 3. RUN-DECISIONS

- **RD-1. Order.** Step 8 landed before step 9 because the orchestrator's confirmation (`8cd581e`, 6/6; S8-13 ruled R8-2: keep the 409) arrived before step 9 was merged, which the brief allows ("both in order if the message has already come"). P2-1 `-4` (slices 1 to 4) replaced `-2` at the same point after the second message. Neither changed any resolution.
- **RD-2. Combined hook** is a new file `scripts/phase0-through-step9-with-8.ts` rather than an edit of either section's hook: each section's evidence was taken with its own hook, and the sum is readable in one place.
- **RD-3. K-C7.** The one new core to platform model read that the Brief 8/9 code shows under the kernel rules (`ownership.service.ts -> model:User`, the handover's owner-login check) is recorded as kernel residue K-C7 with K-S1's removal condition, threshold written before counting (one), and named in the kernel's pin test. The alternatives were to loosen the pin (no), to move the login check to platform now (a design change the integrator should not make at the merge), or to hold the modules (overridden by the owner). **The ADR that records the kernel split should list K-C7 beside K-C1 to K-C5**; that is the orchestrator's edit in the docs repo. The crossing was legal when written (ADR-019 then let core read platform) and is not a behaviour regression.
- **RD-4. Brief 8's lifted utils stay in platform** (`apportion`, `calendar-period`, `due-date`, `statement-lines`, `payment-application`), b8's choice. The kernel maps generic helpers as kernel; whether these five should move is an architecture-review question, not a merge decision. No core production file imports them (only `core/ownership-shares.test.ts` does).
- **RD-5. SW's PM-route characterisation re-pinned** on the integrated tree, after the key-by-key diff showed 428/430 identical and the two differences to be step 9's explicit `monthlyRent: null` key. The 9fad621 recording is kept beside the new one.
- **RD-6. Ports registration in three tests** (`association-book-guards`, `unit-handover.mongo`, `pm-routes-characterisation`) follows slice 1's pattern exactly; no production caller needed it.
- **RD-7. `prisma validate` without `DATABASE_URL`** reports P1012 (env var missing), not a schema error; it was run with a dummy URL, and `prisma generate` ran after every landing.

## 4. Round 8 candidates

None from the merges themselves. K-C7 (RD-3) is an ADR bookkeeping item for the orchestrator, not a question: it adds nothing the kernel design did not already name as a class.

## 5. What could not be done, and what to know

- Nothing in section B was left undone. The three mid-run message changes (step 8 confirmed; slices 3 and 4 accepted; their placement) were all applied.
- The `.gm-slot-1` directory was held by another agent at 04:49 when I started and was free from my first run on; I never touched a slot I had not taken.
- The first golden-master attempt on the fresh dbpath failed before the harness ran ("not primary": the replica set had not elected yet); `gm-run.sh` now brings the set to PRIMARY first (`mongo-up.sh up`). No run result was affected.
- The demo (`spike/b11-demo`, section D) seeds through `demo-company.ts`, which registers the ports itself; when the demo is re-pointed at this tip, its own walkthrough scripts should be checked for the same registration if they call the catch-up or the health check directly.
- `b11-s4` still has `phase-0/boundaries` checked out at `78dfb56` (I used a forced second checkout); anyone working there should `git checkout --detach` or pull before committing.

---

**In eight lines**

1. `phase-0/boundaries` at **`fcf7f55`**, pushed after every landing: kernel `d924d3b`, step 8 `8cd581e`, step 9 `a990ba7` (+N1 fix, combined hook), P2-1 slices 1-4 `1f8f34e`, SW `a6b5f86` (carrying the Brief 8 integration), AC `73a37f6`, the Brief 9 integration `4c4008d`, r7 `cc70ca4`; nothing skipped, nothing already an ancestor.
2. Conflicts: scenario.ts (both blocks); the SW landing's six files (schema additions kept, b8's utils in platform, kernel block closed before F's, probe renamed, both imports); AC's two (side by side, one `document` key); 4c4008d's one `journalLine` key (AS's `{ bookRef, fundRef }`), each as b8/b9 decided.
3. Where Brief 8/9 met the kernel rules: one audit import repointed to `lib/audit-log-writer`; B's on-disk test gains `kernel`; ONE new core -> platform read (`ownership.service.ts -> model:User`, the handover's owner-login check), threshold written first (one), recorded as residue **K-C7** with K-S1's removal and named in the kernel's pin test; the ADR should list it (RD-3).
4. Four tests needed the line's invariants, each fixed by its own section's pattern: SW's PM-route characterisation (RentalProfile, open Mandate, ports; re-pinned after a key-by-key diff showed 428/430 identical and only `monthlyRent: null` added), AC's test composing K-C6's factory, and `registerBooksModulePorts()` in AS's book-guards test and B1's live handover suite; GU's six stale unmapped entries removed (60 -> 54).
5. Golden master **31/31 identical at all nine runs** (every landing and the tip; manifest `1807cdad...`), with the new combined hook `scripts/phase0-through-step9-with-8.ts` from landing 3 on; no movement anywhere.
6. Every database suite live on 27192 (exact dbpath; all three variables set): **16/16 files, 139/139 passed, 0 failed, 0 skipped**, counted per suite in 2.2.
7. Full vitest on the tip **1,639 passed, 0 failed, 111 skipped** (= the mongo suites without a URL, run live); tsc clean; architecture **135/135** (583 files, 433 mapped).
8. Scripts in `C:\dev\sukaan-wt\.b12-int-scripts\`, outputs in `b12-int\golden-master-out\`; no force-push, stash, deletion, worktree removal or commit to main; every commit as abdimalik; NUL scan clean before each push; no slot held and 27192 free at the end.

## Addendum (Brief 13, 2026-11-10): RD-5 verified on a real database

The owner asked for RD-5's explanation to be proven, not just stated (`docs/briefs/b13/MONTHLYRENT-verification.md`).
- **The method:** the two routes, `GET /admin/unit-assignments` and `GET /admin/units/:unitId/assignment`, were called on the seeded demo database before step 9 (`cf3f13d`) and after it (`5ec0066` = `fcf7f55` + demo scripts). There were 47 calls covering 66 records, signed in as the company admin.
- **The result:** all 47 responses are **byte-identical** across the two trees.
- **The correction:** the explanation given above was wrong in its detail. Real Prisma did **not** answer `monthlyRent` as null before step 9. It answered real values: 58 of 66 records are numeric, and the 8 nulls are the four plots, null on both trees. The `monthlyRent: null` difference exists only in the test's in-memory fake, which lacked the key.
- **The verdict:** there is no response change, and the characterisation claim stands at **430/430** on real data.
- **The caveat:** this is one seed, read as one role. After step 9 the value comes from the RentalProfile rather than the Unit row, so the two must stay in agreement. That is step 9's single-writer guarantee, not a response-shape question.
