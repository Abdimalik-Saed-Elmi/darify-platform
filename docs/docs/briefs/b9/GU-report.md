# Brief 9, section GU (guards): report

**Section agent GU.** Branches `spike/b9-gu-guards` (from `spike/three-lines-integration` @ `9fad621`, worktree `C:\dev\sukaan-wt\b9-gu`) and `spike/b9-gu-kernel` (from `spike/b8-j-kernel-proof` @ `345758a`, worktree `C:\dev\sukaan-wt\b9-gu-kernel`). Ports 27173 and 27178.

## Unmapped files: the threshold, written before the count

**Written at 11:01 EAT, before any mapped run and before counting a single crossing.**

*Disclosed at the time:* I had read the contract review's file count (65 "not yet mapped" production files on `9fad621`, naming `src/prisma/**`, `src/services/jobs/**`, `src/services/ai/**`, `src/config/uniqueness-cutoff.ts` and the 27 files of `src/services/report/**`). I have not counted, grepped or estimated the crossings those files carry. I know the current code allowlist has 207 entries over about 390 mapped files.

**Which files are mapped and which are exempt (decided before counting):**
- **Exempt, as composition roots:** `src/index.ts` and `src/routes/**` (as today), plus `src/prisma/**` (seed, purge and backfill scripts, run by hand, that touch every area by purpose). Exempt files are covered by the hop rule instead: no checked file may import one.
- **Mapped:** everything else under `src/**` that is unmapped today, including `src/services/report/**`, `src/types/**`, the unmapped utils, jobs, `src/services/ai/**` and `src/config/**`.

**The threshold.**
1. **More than 20 new code-allowlist entries in total is erosion, not measurement.** The reason: 20 is about 10% of today's 207 entries, and it is roughly what the newly mapped files would carry at the mapped tree's own rate (207 / ~390 ≈ 0.53 a file, times the ~40 files left after the exemption). More than that means the files are more cross-cutting than the tree, and pinning them to one area is forcing a home on them rather than measuring one.
2. **A per-file stop, independent of the total:** a single file that needs more than 4 entries is a cross-area aggregator. It is not forced into an area; it stays on the explicit unmapped list.
3. **A kind stop, independent of the number (as section A of Brief 8 did):** any entry that is Module -> Module (pm, assoc, sales reading each other) stops that file's mapping. No Module -> Module crossing is allowlisted, and ADR-041(c) forbids them; listing one would be exactly the loosening the non-weakening rule exists to stop.

If (1) trips, the mapping is not committed: the rule "an unmapped file fails" is committed with today's unmapped files listed explicitly, shrink-only.

**The count (11:21 EAT): 37 new code-allowlist entries over 16 files. The threshold (20) trips.** Two files also trip the per-file stop (`src/services/jobs/registry.ts` 8, `src/services/report/platform-report.service.ts` 7). No entry is Module -> Module, so the kind stop does not fire. **By my own rule the mapping is not committed on `spike/b9-gu-guards`.** The entries and what they mean are in "Unmapped files: the result" below.

*A correction to my own threshold text, made after the count. It does not move the threshold.* "~40 files left after the exemption" was wrong: it was 60 (65 less the 5 in `src/prisma/**`). At the tree's own rate, 60 files predict about 32 entries, so 37 is above even the corrected expectation. The threshold stays at 20, as written.

## Branches, tips and gates

| Branch | Commit | What | Architecture | tsc | Golden master (vs `three-base/golden-master-out/base-steps`) |
|---|---|---|---|---|---|
| `spike/b9-gu-guards` | `6336853` | F-1: occupancy guard | 90/90 | clean | 31/31 identical, own mongod 27173, 11:15-11:20 |
| `spike/b9-gu-guards` | `efc3d41` | F-2: composition-root rules, A8 | 97/97 | clean | 31/31 identical, own mongod 27173, 11:25-11:32 |
| `spike/b9-gu-guards` | **`b246a02`** (tip) | an unmapped file fails; 60 listed, shrink-only | **102/102** | clean | 31/31 identical, own mongod 27173, 13:06-13:12 |
| `spike/b9-gu-kernel` | **`23c0f2f`** | J-1, J-2, J-3 (a proof; **not integrated**) | 76/76 | clean | 31/31 identical, own mongod 27178, ended 13:16 |

- **Pushed:** all of it, with `git push -u origin <branch>`, naming the branch each time.
- **Not done:** no force-push, no deletion, no merge, no `git stash`.
- **Worktrees:**
  - `C:\dev\sukaan-wt\b9-gu`;
  - `C:\dev\sukaan-wt\b9-gu-kernel`;
  - a probe, `C:\dev\sukaan-wt\b9-gu-probe`, detached and clean, used only for the parent-tree demonstrations.
- **The other sections check against `b246a02`.** Its architecture test has **102** tests, not the base's 82: the guard tests live in their own files.

## Incident: one golden-master run hit another section's mongod (reported, not worked around)

**What happened.**
- My golden-master script was at `...\scratchpad\gm.sh`. **That scratchpad folder is shared with other agents.**
- While I was stopped (about 11:30 to 12:57), another section's script with the same name overwrote it: port 27170, dbpath `.mongo-b9-b1`, database `gm_b9b1`. Those are **B1's**.
- At 12:59 I ran it for commit 3 without re-reading it.

**The effect.**
- The run used **B1's already-running mongod** on 27170. The log shows `database mongodb://127.0.0.1:27170/gm_b9b1` and `database dropped and indexes pushed`.
- **It dropped and re-pushed B1's `gm_b9b1` database**, between about 13:01 and 13:07. **Any B1 run using `gm_b9b1` in that window is spoiled and should be re-run.**
- It did not stop B1's mongod. I have not touched that mongod since, because it may be in use.

**What I did.**
- I discarded that result.
- I moved my files to `C:\dev\sukaan-wt\.gu-scripts\` and wrote `gm-gu.sh`. It refuses any port other than 27173 or 27178, uses its own dbpath and database (`gm_b9gu`), and stops its own mongod.
- I re-ran commit 3's golden master on 27173.
- Commits 1 and 2 ran on 27173 (their logs show `starting mongod on 127.0.0.1:27173`).

## C1. F's occupancy guard: all four bypasses closed (`src/architecture/occupancy-boundary.ts`)

**The rule, for sales and assoc files:**
1. A `unit`/`ownership` call takes arguments the guard can read: an inline literal, or a **same-file `const`** holding one, which is resolved and checked as if inline. A parameter, an import, an unreadable spread, or a computed key that is not a string literal, fails.
2. Every row-returning `unit`/`ownership` call carries an explicit `select` (contract A3).
3. In **any** Prisma call, a relation to Unit or Ownership in `select`/`include` must carry its own `select`.
   - The relation names come **from the schema**: every field typed `Unit`/`Ownership`, such as `Document.unit`, as well as the four defaults.
   - `_count` is exempt, because it does not load rows.
4. A cache name fails wherever it appears: a plain, quoted or literal-computed key, or an array element (`by: ["status"]`, `distinct`).
5. The delegate may not be:
   - handed around (`const d = db.unit`, `const { unit } = db`, `db["unit"]` as a value);
   - reached by `db[model]`;
   - bypassed with `findRaw`, `aggregateRaw` or `$runCommandRaw`.
6. Brief 8 F's two original scans run first, unchanged in effect, so the guard is no weaker anywhere it held before.

**Each bypass failed on the parent and passes now.**
- The new tests are in `occupancy-boundary.test.ts`, under the describe "brief 9 GU: the four F-1 bypasses of the occupancy guard are closed".
- **Run against `9fad621`'s guard, the same test file gave 6 failed and 7 passed.** The 7 that passed were the 5 old tests, the lawful-shapes test and the residual test. Every bypass test failed, because the old guard returned `[]`.
- All 13 pass on `6336853` and on the tip.

| Bypass | Test | On the parent | Now |
|---|---|---|---|
| g1 select in a variable | `F-1 g1: a select held in a variable is read as if written inline`; `F-1 g1: a select the guard cannot read (a parameter, an import, a spread of one) fails` | ✖ (returned `[]`) | ✓ `src/areas/sales/x.ts:1 (sales) names the Occupancy cache field status in a unit/ownership read` |
| g2 computed `["status"]` | `F-1 g2: a computed ["status"] key fails, and so does a computed key the guard cannot read` | ✖ | ✓ `reads the Occupancy cache through the unit delegate` |
| g3 no select, then `.status` | `F-1 g3: a Unit or Ownership read with no select (the whole row comes back) fails` | ✖ | ✓ `reads whole unit rows (no select) through the unit delegate` |
| g6 `include: { units: true }` | `F-1 g6: include { units: true } (and select, a variable, or no nested select) fails on any delegate` | ✖ | ✓ `loads whole units rows (units: true), Occupancy cache included` |
| extras | `also fails: groupBy or distinct on the cache, the delegate handed around, a dynamic delegate, a raw read` | ✖ | ✓ |

**The same on the real tree.**
- In the probe at `9fad621` I wrote the four probes into a real file, `src/areas/sales/archrev-occ.ts`. The parent's full suite stayed at **82/82**.
- On `b246a02`, with the same untracked file, the suite fails with:
  - `archrev-occ.ts:1 ... names the Occupancy cache field status` (g1);
  - `:3 ... reads the Occupancy cache through the unit delegate` (g2);
  - `:4 ... reads whole unit rows (no select)` (g3);
  - `:5 ... loads whole units rows (units: true)` (g6).
- Today's sales and assoc code passes unchanged: every read already carries an inline physical select.

**None of the four needed restructuring. One residual is pinned rather than closed**, and it is not one of the four:
- **The case:** a filter fragment *below the top level of `where`* that a function returns, such as `where: { AND: [occ()] }`.
- **Why it can't be closed:** the guard cannot read a function's return value.
- **The pin:** the test `known residual (documented, not closed)` asserts that it is **not** caught, so closing it later flips the test.
- **Why projections are safe:** a projection cannot be smuggled this way, because every projection must be readable.
- **A harmless real instance:** `levy-run.service.ts:145` `OR: openOrAfter("endDate", ...)`, which filters on Ownership dates.

## C2. Routes (F-2): what the composition root may wire, and what it may not do (`src/architecture/composition-root.ts`)

**May import and wire:** any area's exported symbols, including routes, controllers, services, middleware, ports and readers.
- This is stated, not enforced. Which symbols are "entry points" can't be decided mechanically (contract review 1h).
- `Manager.Routes.ts` importing pm's `requireManagerScope` middleware is lawful under it.

**R1: never a hop.** No checked file outside the composition roots imports one.
- It covers static imports, `export ... from`, `require` and dynamic `import()`.
- It protects `src/index.ts` and `src/prisma/**` as well as `src/routes/**`.
- Tests are not checked files, so `unit-handover.mongo.test.ts:17` and `association-api.test.ts:25` may still drive route tables.

**R2: no re-export.** A routes file re-exports no other area's code:
- no `export ... from` and no `export *` of a non-routes file;
- no `export { x }`, `export default x` or `export const y = x` (or `x.member`) of an imported binding.

Re-exporting another routes file is allowed. `Branch.Routes.ts` aliases `Building.Routes.ts`, and a test pins that.

**R3 (A8): no Prisma delegate in `src/routes/**`.** That means no delegate, no `@/lib/prisma` import, no value import of `PrismaClient`, no `$transaction` or raw command, and no `db[key]`. Enum imports pass (`import { UserRole } from "@prisma/client"`, in 12 files).

**Each rule failed on the parent and passes now.**
- In the probe at `9fad621` I added three files:
  - the review's laundering file, `src/routes/admin/sales/archrev-hop.ts` (`export { readTenancyEncumbrance as archRevReader } from "@/areas/pm/tenancy-encumbrance"`);
  - a sales file importing it;
  - `src/routes/admin/sales/archrev-delegate.ts` (`import prisma ...; prisma.lease.findMany({})`).
- **The parent's suite stayed at 82/82.**
- On `b246a02` it fails with:
  - `src/areas/sales/archrev-probe.ts:1 imports src/routes/admin/sales/archrev-hop.ts, a composition root` (R1);
  - `archrev-hop.ts:1 re-exports names from src/areas/pm/tenancy-encumbrance.ts` (R2);
  - `archrev-delegate.ts:1 imports the Prisma client` and `:2 uses the Lease model's Prisma delegate` (R3).
- **The unit tests are in `composition-root.test.ts`:**
  - `the review's one-line laundering file fails twice...`, which also asserts that the area check alone sees nothing;
  - `R1: ...` (two tests);
  - `R2: ... in each form` (5 forms) and `R2: wiring ... pass`;
  - `R3 (A8): ...`.
- Today's tree passes all three rules.

## C3. Unmapped files: the result

**Committed in `b246a02`: an unmapped checked file fails** (`known-unmapped.ts`, `unmapped-files.test.ts`).
- A checked file must map to an area, match a composition-root glob, or be one of the 60 listed files.
- The list is shrink-only. A new unmapped file fails. A listed file that is now mapped, or gone, fails as stale.
- `src/prisma/**` joined the root globs, as decided before counting.
- **It failed on the parent and passes now.** A new `src/types/archrev-hop.ts` (`export * from "@/areas/pm/tenancy-encumbrance"`), imported by a sales file, left the parent's suite at **82/82**. On the tip it fails with `src/types/archrev-hop.ts maps to no area, so the code check would skip it`.

**Held, not committed: the mapping itself.** It is saved as `C:\dev\sukaan-wt\.gu-scripts\mapping.diff`, a GU block placed last in the map so that every other section's lines win. These are the 37 entries it surfaces, each with one line of basis ("snapshot" means an existing crossing that becomes visible):

| # | Key | Areas | Basis |
|---|---|---|---|
| 1 | `controller/admin/accounting/AccountingController.ts -> import:services/report/accounting-reports.service.ts` | books -> pm | snapshot; ADR-041(h), books reading module code; goes with P2-1 |
| 2 | `AccountingController.ts -> import:services/report/stock-valuation.service.ts` | books -> stock | snapshot; books reads no Shared Capability; no step |
| 3 | `controller/admin/building/BuildingController.ts -> import:services/report/dashboard-financials.service.ts` | core -> pm | snapshot; ADR-020; step 9 candidate |
| 4-6 | `controller/admin/financial/{Account,BankDeposit,PaymentMethod}Controller.ts -> import:validation/admin/financial/FinancialValidation.ts` | books -> pm | a mapping-choice artefact: one validation file serves books controllers; goes if it maps to books |
| 7 | `controller/admin/report/AdminReportController.ts -> import:services/report/utility-profit.service.ts` | pm -> utility | snapshot; ADR-011, Module -> line not decided |
| 8 | `controller/admin/unit/UnitCompanyController.ts -> import:services/report/outstanding.service.ts` | core -> pm | snapshot; ADR-020; step 9 |
| 9-11 | `controller/global/dashboard/DashboardController.ts -> model:Building, model:Unit, import:services/platform-payment.service.ts` | platform -> core, billing | snapshot; ADR-019 (legal for core under the kernel split); billing, ADR-041(b) |
| 12 | `controller/global/report/GlobalReportController.ts -> import:validation/admin/report/ReportValidation.ts` | platform -> pm | a shared-validation artefact |
| 13-16 | `controller/global/reports/ReportsController.ts -> model:Unit, model:Ownership, model:Building, import:areas/core/address/building-address-compat.ts` | platform -> core | snapshot; legal under the kernel split (R5-B-6) |
| 17 | `controller/utility/UtilityPortalController.ts -> import:validation/admin/report/ReportValidation.ts` | utility -> pm | a shared-validation artefact |
| 18-25 | `services/jobs/registry.ts -> import:` 7 pm jobs and `membership-expiry.job.ts` | platform -> pm, billing | **per-file stop (8):** the registry is wiring and should be a root |
| 26-27 | `services/report/dashboard-financials.service.ts -> import:services/utility/utility-usage{.service,}.ts` | pm -> utility | snapshot; ADR-011 |
| 28-34 | `services/report/platform-report.service.ts -> model:FinancialPayment, Expense, Lease, Unit, RentSchedule, import:unit-occupancy.service.ts, import:utils/occupancy.ts` | platform -> pm, core | **per-file stop (7):** a cross-company aggregator |
| 35 | `services/report/stock-valuation.service.ts -> model:SaleProduct` | stock -> shop | snapshot; ADR-041(d) |
| 36-37 | `services/report/utility-profit.service.ts -> model:UtilityCharge, model:Invoice` | utility -> pm | snapshot; ADR-011 |

**What the number means.**
- **46 of the 60 files map with zero entries.**
- 27 of the 37 come from four files: the jobs registry, the platform report, the global ReportsController and FinancialValidation.
- Two of those four are wiring or aggregators rather than area code.
- The obvious next step is round 7 candidate 1: map the 46 now, and treat the registry and the platform report like roots. That would leave about 10 measured entries. **That is the orchestrator's decision, not mine,** because it changes the mapping I pre-registered.

**A further finding: 21 crossings hidden behind unmapped files.**
- The hop check (`unmapped-hops.ts`, committed on the kernel branch) follows imports from a mapped file through unmapped files. On the guards tree it finds **21** crossings that no check sees today:
  - **9 core -> pm:**
    - `BuildingController.ts` reaches `Lease`, `Invoice`, `RentSchedule`, `Expense`, `FinancialPayment`, `financial/charges.ts` and `financial/payment-allocation.service.ts` through `report/dashboard-financials.service.ts`;
    - `UnitCompanyController.ts` reaches `Lease` and `Invoice` through `report/outstanding.service.ts`.
  - **2 core -> utility.**
  - **8 from AccountingController (books -> stock, shop, pm),** through `stock-valuation` and `accounting-reports`.
  - **2 pm -> utility,** from `ManagerFinancialsController.ts`.
- These are real crossings against ADR-020 and ADR-019.
- **They are not committed on the guards branch,** because they would be 21 more entries with no threshold set before the count (round 7 candidate 2).

## C4. J-1 to J-3 on `spike/b9-gu-kernel` @ `23c0f2f` (a proof; not integrated)

### J-1: the blanket skip is removed

- `schema-check.ts:198`, `if (opaqueModels.has(model.name)) continue;`, is deleted.
- **What it covered, exactly:** every id-named `@db.ObjectId` field on `AuditLog`, present and future. Today that is two fields:
  - `userId`, kernel -> platform: the one that needs an exemption;
  - `companyId`, already passed by the tenancy key earlier in the same loop.
  - `entityId` is not an ObjectId.
- `AuditLog.userId` is now a declared opaque reference in `opaque-references.ts`, with its rationale. The existing opaque-entry checks bound it: stale, unneeded, backing a relation, or missing a rationale all fail.

The tests:
- **The review's edit `AuditLog.archRevLeaseId`.** It was **not caught on `345758a`**. Now: ✖ `New cross-area implied link: AuditLog.archRevLeaseId -> Lease (kernel -> pm)`.
- **`AuditLog.tenantId`** fails as kernel -> pm. The review's `listingId` doesn't apply: this base has no `Listing`.
- **"Exactly what the exemption covers":** with the `AuditLog.userId` line removed, the only failure is `AuditLog.userId -> User (kernel -> platform)`.
- **Two old tests had their inputs changed.** They replaced the whole opaque list, so they would now also surface `AuditLog.userId`. Their inputs now keep that line; their assertions are unchanged.

### J-2: the hop through an unmapped file

Two fixes:
- **(a) An unmapped file anywhere fails.** The 55 files unmapped on `345758a` are listed, shrink-only. The old machinery-folder assertion is kept as well.
- **(b) The hop check.** On `345758a` it measures **21 existing hops**, the same 21 as on the guards tree. They are recorded in `known-hops.ts` as a shrink-only snapshot of crossings newly brought under the check, with one line of basis each.

**Disclosed:** for (b) I set no threshold before counting. I had already seen the 21 when I decided to record them. That is acceptable only because this is an unintegrated proof branch.

The tests:
- `the review's edit d2b: a new src/types/archrev-hop.ts fails as unmapped`;
- `d2b through a file that IS listed: core reaching platform through an edited src/types file fails as a hop`. Fix (a) alone would miss this case.

### J-3: `db[model]` in kernel helpers

- `kernel-dynamic-delegate.ts`: in a kernel file, `<expr>[<key>].<prismaMethod>(` (with casts unwrapped) fails, and so does `<client>[<key>]`.
- **The review's edit:** `archRevCount` in `validators.ts` was **not caught on `345758a`**. Now: ✖ `src/utils/validators.ts:219 (kernel) reaches a Prisma delegate by key`.
- **The scope is kernel only,** as the review proposed. Widened to every area, it would surface one entry: books, `opening-balances.service.ts:82`.

### The new rules are no weaker than the old ones

- **The old negative tests:** all 65 of `345758a`'s tests pass under the new rules, two with adjusted inputs as above. The total is 76/76, and includes J's c1/c2 failure modes.
- **The reviewer's seven adversarial edits plus J-1's:** applied together as real tree edits under the new rules, which gave 36 failing tests. Then I reverted them, and `git status` came back clean.

| Edit | On `345758a` | Under the new rules |
|---|---|---|
| d1 `sanitize.ts` re-exports core | caught | ✖ `src/lib/sanitize.ts:241 (kernel) imports src/areas/core/unit-history.service.ts (core)` |
| d2a `src/kernel/` re-export of platform | caught | ✖ `src/kernel/archrev-settings.ts:1 (kernel) imports src/utils/company-settings.ts (platform)` |
| d2b `src/types/` hop | **NOT CAUGHT** | ✖ `src/types/archrev-hop.ts maps to no area` |
| d3a `db.lease.count` in `money.ts` | caught | ✖ `src/utils/money.ts:35 (kernel) uses the Lease model (pm)` |
| d3b `db[model].count` in `validators.ts` | **NOT CAUGHT** | ✖ `src/utils/validators.ts:219 (kernel) reaches a Prisma delegate by key` |
| d4a unmapped `src/utils/archrev-hop.ts` | caught | ✖ `src/utils/archrev-hop.ts maps to no area` |
| d4b the same in `src/lib/` | caught | ✖ `src/lib/archrev-hop.ts:1 (platform) imports src/services/lease.service.ts (pm)` |
| J-1 `AuditLog.archRevLeaseId` | **NOT CAUGHT** | ✖ `New cross-area implied link: AuditLog.archRevLeaseId -> Lease (kernel -> pm)` |

**The list diffs on the kernel branch:**
- schema allowlist: unchanged;
- code allowlist: unchanged;
- mirror snapshot: unchanged;
- opaque references: 1 -> 2 (`AuditLog.userId`, replacing the blanket skip);
- new shrink-only lists: 55 unmapped files and 21 hops.

**Still open from the review, and not GU's:**
- J-4;
- the `/Ids?$/` regex gap;
- P1-T1's `include`-following;
- the split's ADR naming the 9 residue entries.

## RUN-DECISIONS

- GU: `src/prisma/**` (seed, purge, backfill) joins the composition-root globs. Decided before counting. It was unchecked already; now nothing may import it.
- GU: the composition root may import any area's exported symbols, middleware included (`Manager.Routes.ts` -> `requireManagerScope`). R1 to R3 are what is enforced.
- GU: tests are not checked files. A test importing a route table does not break R1 (`unit-handover.mongo.test.ts`, `association-api.test.ts`).
- GU: the occupancy guard reads a same-file `const` select as if it were inline, rather than banning identifiers. It still fails anything it cannot read.
- GU: the mapping of the 60 unmapped files is held under the pre-registered threshold (37 > 20). The files are listed shrink-only, each with its proposed area and its entry count.
- GU: the branch folder stays held (`spike/b8-a-branch-map-held`).
- GU: the hop check is committed on the kernel proof (J-2) and held on the guards branch.
- GU: J-3 applies to kernel files only.
- GU: two old kernel tests had their inputs adjusted (assertions unchanged) to keep `AuditLog.userId`.
- GU: other sections' `code-area-map.ts` lines go in their own blocks **above** GU's block, which comes last.

## Round 7 candidates (against an ADR)

1. **R7-GU-1: the held mapping.** Commit the full mapping, which is 37 entries against ADR-041's non-weakening rule as I measured it? Or the smaller option: map the 46 zero-entry files, and give `services/jobs/registry.ts` and `services/report/platform-report.service.ts` root-like status.
2. **R7-GU-2: 21 hidden crossings.**
   - Core controllers read pm's `Lease`, `Invoice`, `RentSchedule`, `Expense` and `FinancialPayment` through unmapped report services. That is against ADR-020 and ADR-019, and today nothing sees it.
   - Books reads stock and shop through `stock-valuation` (ADR-041(d)).
   - Should the hop check land on the integration line with a 21-entry shrink-only snapshot?

## What in the brief and the contract is wrong or incomplete

1. **"Map `src/services/report/**`" sits uneasily with ADR-041(k)**, under which reports stay unchecked in Phase 0. Some of the report files are aggregators. Mapping them to one area produces entries that describe the mapping, not a dependency: entries 4-6, 12, 17 and both per-file stops.
2. **"Any file under `src/**`" really means checked production files.** The loader skips tests, `src/architecture/**` and `src/test-support/**` (`load-repo.ts:21`).
3. **J-2's fix as briefed (failing new unmapped files) misses existing unmapped files.** They are hops already, 21 of them. Only a chain check sees those.
4. **The contract assumes private script locations.** The session scratchpad is shared between agents, which caused the incident above.
5. **The baseline count changes.** The contract quotes the architecture test as 82/82. On GU's tip it is 102 (90 on the first commit), because the new guard tests have their own files. Sections checking without merging should expect 102.

## Summary (10 lines)

1. **`spike/b9-gu-guards` @ `b246a02`:** architecture 102/102, tsc clean, golden master 31/31 identical on all three commits (own mongod 27173).
2. **F-1:** all four occupancy bypasses are closed (variable select, computed `["status"]`, no select, `units: true`). 6 new tests fail on the parent's guard and pass now. None needed restructuring.
3. **One residual is pinned by a test:** a `where` fragment that a function returns. Projections can't be smuggled that way.
4. **F-2:** the composition root may wire anything. It may not be imported (R1), may not re-export any area's code (R2), and may hold no Prisma delegate (R3, A8). The review's laundering file stays 82/82 on the parent and fails here.
5. **Unmapped files now fail.** Threshold 20, written before counting. The mapping surfaced **37**, so it is held. The 60 files are listed shrink-only; 46 of them would map with zero entries.
6. **New finding:** 21 existing crossings hidden behind unmapped report services, 9 of them core -> pm. Measured, held on guards, round 7 candidate.
7. **`spike/b9-gu-kernel` @ `23c0f2f` (not integrated):** J-1's blanket skip is removed, and only `AuditLog.userId` is exempt, as a declared opaque reference.
8. **J-2** is closed by the all-folders unmapped rule plus a hop check with a 21-entry snapshot. **J-3** is closed by a kernel dynamic-delegate rule. Architecture 76/76, golden master 31/31 (own mongod 27178).
9. **No weakening:** the 65 old tests pass, and all 8 adversarial edits are caught (the reviewer's 7 plus J-1's; 3 of them were missed before).
10. **Incident:** a shared-scratchpad script sent one GU golden-master run to B1's mongod (27170) and dropped B1's `gm_b9b1` once (13:01-13:07). Discarded and re-run on 27173. B1 should re-run anything from that window.
