# Brief 8: architecture review of section J (kernel split proof) and section F (sales listing)

**Reviewer:** the architecture reviewer (independent: I wrote neither branch, and none of my edits below appear in J's or F's reports or negative tests). **Date:** 2026-11-07, 08:50–09:35 EAT.
**Trees:** my own worktrees: `C:/dev/sukaan-wt/archrev-j` (detached at `345758a`) and `C:/dev/sukaan-wt/archrev-f` (detached at **`de35112`**, F's tip with the effectiveTo fix). Each had its own `npm ci` and `prisma generate`. Neither has a junction.
**Method:** I made each edit by hand and ran `npx vitest run src/architecture --reporter=json`. Messages are copied from `failureMessages` and quoted for the main test only. Schema edits also fail the negative tests that read the real schema. After each edit I ran `git checkout -- .` and `git clean -fdq -- src prisma`, and `git status --porcelain` came back empty. **Both trees are clean on their tips. Nothing was committed or pushed.**
**Mongod:** mine, 127.0.0.1:27151, dbpath `C:/dev/sukaan-wt/.mongo-b8-archrev`. It ran under golden-master slot 2, which I took at 09:18:03. **The mongod is stopped (the harness printed "mongod stopped"), and the slot is released.**

## Verdicts at a glance

| Item | Verdict |
|---|---|
| J (a) `b082dbd` = `454dada` apart from the disclosed resolution | **CONFIRMED** (one imprecision in the wording, J-5) |
| J (b) architecture 65/65, `tsc` clean | **CONFIRMED** |
| J (c) both failure modes re-fail on my own fresh edits | **CONFIRMED** |
| J (d) adversarial edits the kernel rules should catch | **5 of 7 caught, 2 NOT CAUGHT** (findings J-2, J-3) |
| J (e) the tenancy key can't be abused | **CONFIRMED for the key itself. WRONG for the companion opaque-model rule** added in the same commit (J-1) |
| J (f) "29 of 33 legal, 9 named residual entries" | **CONFIRMED** (my own count) |
| J (g) golden master 31/31 identical to `base-steps` | **CONFIRMED** (my own run) |
| F: sales cannot read pm, and pm cannot read sales (schema and code) | **CONFIRMED** for checked files. **WRONG** through `src/routes/**` (F-2) |
| F: composition-root occupancy route carries no delegate and no ids | **CONFIRMED** by reading. A8 is **not enforced** (F-2) |
| F: `occupancy-boundary.ts` guard works | **WRONG**: defeated 4 ways (F-1) |
| F: every new file mapped (A2) | **CONFIRMED** |
| F: no new mirror lists (A3) | **CONFIRMED** |
| F: `effectiveTo` null defect fixed, with a mongo-backed test | **CONFIRMED**: the test passes with the fix and fails without it |
| F golden master and full suite on `de35112` | **NOT VERIFIED** (no time) |

## Findings, most severe first

### F-1 (high). The ADR-005 occupancy guard is defeated by ordinary code
`src/architecture/occupancy-boundary.ts:48` and `:52` flag a cache field only when it appears as a key **in an object literal written inline** in the call's arguments. I put these in a new `src/areas/sales/archrev-probe.ts`:

| # | Code (sales) | Result |
|---|---|---|
| control | `prisma.unit.findFirst({ select: { id: true, status: true } })` | ✖ `src/areas/sales/archrev-probe.ts:7 (sales) reads the Occupancy cache through the unit delegate. Occupancy is a pm-only fact (ADR-005) …` |
| g1 | `const sel = { id: true, status: true } as const; prisma.unit.findFirst({ select: sel })` | **NOT CAUGHT** |
| g2 | `prisma.unit.findFirst({ select: { ["status"]: true } })` (a computed key; `keyName` at `:22` returns undefined) | **NOT CAUGHT** |
| g3 | `(await prisma.unit.findFirst({ where: { id } }))?.status`: no `select`, so the whole row, `status` included, comes back | **NOT CAUGHT** |
| g6 | `prisma.building.findMany({ include: { units: true } })`: `units: true` is not an object literal, so `:52` skips it | **NOT CAUGHT** |

- **Failure scenario.** A sales developer writes `db.unit.findFirst({ where: { id: unitId, companyId } })` to check that a Unit exists, which is the most common shape in the codebase. Later they read `.status` to show "Occupied" on the listing. The build stays green, and sales is asking core whether a Unit is occupied, which ADR-005 forbids.
- g3 is also contract A3's rule ("read Unit only with an explicit select of physical fields"). The guard doesn't enforce A3: a Unit read with **no** select passes.
- **What would hold:** in sales and assoc, require every `unit`/`ownership` delegate read to carry an inline `select` with no spreads or identifiers, and fail an `include` of `unit`/`units`/`ownership`/`ownerships` with `true`.

### F-2 (high). `src/routes/**` being unchecked is a hole, not just the place where modules meet
`code-area-map.ts:179` reads `CODE_UNCHECKED_GLOBS = ["src/index.ts", "src/routes/**"]`.
- **Laundering.**
  - I added a new `src/routes/admin/sales/archrev-hop.ts` containing `export { readTenancyEncumbrance as archRevReader } from "@/areas/pm/tenancy-encumbrance"`, and a sales file imported it. **NOT CAUGHT.**
  - In the same run, the direct relative import `../pm/tenancy-encumbrance` from sales was caught: ✖ `src/areas/sales/archrev-probe.ts:2 (sales) imports src/areas/pm/tenancy-encumbrance.ts (pm). sales may not read pm.`
  - So any Module can reach any other Module through a one-line re-export file under `src/routes/`.
- **A8 is unenforced.** No test fails if a Prisma delegate is put in `src/routes/**`. F's positive test (`architecture-negative.test.ts:473-478`) asserts only that the real routes file is unmapped and passes.
- **`Sales.Routes.ts` itself is clean, by reading.**
  - Line 17 is the only composition: `makeSalesController({ readEncumbrance: (unit) => readTenancyEncumbrance(unit) })`. It names no delegate and imports no `prisma`.
  - What goes in is the `{ companyId, unitId }` the reader needs. What comes out is `{ subjectToTenancy, tenancyEndsOn }` (`src/areas/pm/tenancy-encumbrance.ts:25-32`).
  - `unit-two-roles.test.ts:88` checks that no lease id, tenant id or `rentAmount` reaches the response.
  - So the route is lawful today. Nothing keeps it so.
- **What would hold:**
  - a check that no file outside `src/routes/**` and `src/index.ts` imports a file inside them;
  - A8 as a test: no delegate pattern in `src/routes/**`.

  Both are cheap. They belong in P1-T1, or earlier if `assoc` or `sales` code merges first.

### J-1 (high). The kernel proof adds a blanket opaque-model skip: AuditLog may now link to any area
`src/architecture/schema-check.ts:198`, `if (opaqueModels.has(model.name)) continue;`, is new in `345758a`. `git show 9043585:src/architecture/schema-check.ts | grep -c opaqueModels` gives `0`.
- **Edit.** I added `AuditLog.archRevLeaseId String? @db.ObjectId`, which is kernel -> pm. **NOT CAUGHT.** The same run did report my two other schema edits (section (e)), so the check was running.
- **This is a loosened rule.** On the base, AuditLog was platform, and this field would have failed as platform -> pm. ADR-041's non-weakening rule allows a revision to remove an entry only because an accepted rule permits the crossing. No accepted rule permits this one.
- **What the skip was needed for:** one field, `AuditLog.userId -> User` (kernel -> platform), once AuditLog moved to kernel. `companyId` is already covered by the tenancy key.
  - The design discloses the skip (§4: "The proof also treats its id-named scalars (`userId`, `companyId`) as opaque").
  - But the code exempts **every** current and future id-named field on the model, and no negative test pins it.
- **Failure scenario.** Someone adds `AuditLog.leaseId` or `AuditLog.listingId` (`@db.ObjectId`) to filter the audit screen. Kernel now depends on pm or sales in the schema, "kernel -> nothing" is false, and the build is green.
- **Fix.** Either:
  - add one `opaque-references.ts` entry for `AuditLog.userId`, with its rationale, and delete line 198; or
  - restrict the skip to `userId` and pin it with a negative test.

### J-2 (medium). Core can still reach platform through an unmapped hop outside the machinery folders
- **Edit.** I added a new `src/types/archrev-hop.ts` containing `export * from "@/utils/company-settings"` (platform), and `src/areas/core/person.service.ts` imported `@/types/archrev-hop`. **NOT CAUGHT.** `src/types/**` maps to no area, and the code check skips unmapped files.
- J's new assertion covers only three folders: `MACHINERY_FOLDERS = ["src/lib/**", "src/utils/**", "src/kernel/**"]` at `code-area-map.ts:233`. J says so. The port branch's laundering check (platform reaching core through unmapped files) isn't on this base.
- So "core reads only kernel" holds for direct imports and for hops through those three folders, and only those. The same hop through `src/kernel/` was caught (d2a).
- **Failure scenario.** A core service needs company settings and imports them through a convenience re-export in `src/types/` or `src/validation/`. Core depends on platform again, and the build is green.
- **Fix.** Either:
  - a general check: an import chain from a mapped file through unmapped files to a file the source area may not read fails;
  - or extend the assertion to every folder, which the design's §2.4 already proposes.

### J-3 (medium). A generic kernel helper lets one Module read another's models unseen
- **Edit.** I appended `export const archRevCount = (db: any, model: string) => db[model].count({})` to `src/utils/validators.ts` (kernel), and called it from a sales file as `archRevCount(prisma, "lease")`. **NOT CAUGHT.**
- **Control.** The same helper written as `db.lease.count({})` in `src/utils/money.ts` was caught: ✖ `src/utils/money.ts:35 (kernel) uses the Lease model (pm). kernel may not read pm.`
- The blind spot (element access on the client) predates the split. What the split changes is that every area may read kernel, so one dynamic kernel helper becomes a channel open to every area.
- **Fix.** A kernel-only rule: no element access on a Prisma client in a kernel file.

### J-4 (low). The "no unmapped file under src/lib" assertion is empty for src/lib
- `code-area-map.ts:168` maps `src/lib/**` to platform as a folder rule, so a new `src/lib/x.ts` is never unmapped.
- **Edit.** I added `src/lib/archrev-hop.ts`, re-exporting pm. It was mapped to platform and caught as platform -> pm: ✖ `src/lib/archrev-hop.ts:1 (platform) imports src/services/lease.service.ts (pm). platform may not read pm.`
- That is the safe direction, so nothing leaks. But a new machinery file in `src/lib` silently becomes platform rather than kernel.

### J-5 (low). Wording and process
- **The (a) wording.** "This is the only line of 454dada's own file that changed" understates it slightly. All of the following changed, and all of it is the disclosed `extraBuildingSelect` resolution or the disclosed conflicts. Nothing undisclosed was found.
  - `company-core-lists.ts`: the signature, the `select` line and the docstring;
  - `ReportsController.ts`: the caller line;
  - `CompanyController.ts`: one merged comment.
- **The 9 residue entries are additions.** P1-L acceptance 2 allows them only when "the ADR names them by key". The design names them (§5.2), but the split's ADR doesn't exist yet. They must not land before it.
- **P1-L step 1 is not done:** the re-count with include-following (P1-T1). J says so. It is recorded here so that it isn't lost.

### Pre-existing, not J's (for the record)
- The implied-link regex `/Ids?$/` (`schema-check.ts:192`) misses id fields with other spellings. Both of these passed on J, and would have on the base:
  - `Person.billingCompanyID String? @db.ObjectId`: **NOT CAUGHT**;
  - `Address.companyId2 String? @db.ObjectId`: **NOT CAUGHT**.

## Review 1, item by item (J, `spike/b8-j-kernel-proof` @ `345758a`)

### (a) `b082dbd` versus `454dada`: CONFIRMED
**Method:** `git range-diff 454dada^..454dada b082dbd^..b082dbd`, then a per-file diff of the added and removed lines.
- `mirror-snapshot.json` and `MembershipController.ts`: identical patches.
- `schema.prisma`: the same 6 `company Company @relation` drops and the same 6 Company back-lists. The only differences are context lines:
  - Building and Unit carry the `propertyId`/`addressId` fields from steps 3 and 4;
  - `Unit.buildingId` is optional.
- `company-core-lists.ts`: one functional change, with its docstring. `companyListsForCompaniesReport(ids, extraBuildingSelect: { addressId?: true } = {})` spreads the extra select into the Building select.
- `ReportsController.ts`: the caller passes `BUILDING_ADDRESS_ID_SELECT`, and the base's address rebuild is kept.
- `CompanyController.ts`: one comment is rewritten to merge in the base's step-13 note.
- **Nothing else differs.** The 8-site characterisation test, `src/controller/global/company-core-lists.characterisation.test.ts`, passes **7/7** on my tree.

### (b) Architecture test and tsc: CONFIRMED
- `npx vitest run src/architecture --reporter=json`: **65/65 passed, 0 failed.**
- `npx tsc --noEmit`: exit 0, no output.

### (c) Both failure modes, with my own edits: CONFIRMED

**c1. Facility regains its Company relation** (39/65). The relation has a new field name and a new relation name: `tenantCompany Company @relation("ArchRevFacilityTenant", fields: [companyId], references: [id], onDelete: NoAction, onUpdate: NoAction)`, plus `Company.archRevFacilities Facility[]`.
- ✖ `New cross-area stored link: Facility.tenantCompany -> Company (core -> platform) at schema.prisma:956. core may not read platform (src/architecture/areas.ts). Remove the link, or record a decision and allowlist it.`
- ✖ `Platform model gained a mirror list not in the snapshot: Company.archRevFacilities -> Facility. ADR-020, ADR-041(i): a new platform mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.`

**c2. A new core mirror, on a model pair J didn't use** (42/65). `Payroll.archRevApproverPersonId` and `archRevApproverPerson Person? @relation("ArchRevPayrollApprover", ...)` (hr -> core, which is allowed), plus `Person.archRevApprovedPayrolls Payroll[]`.
- ✖ `Core model gained a mirror list not in the snapshot: Person.archRevApprovedPayrolls -> Payroll. ADR-020: a new core mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.`

### (d) Adversarial edits
All seven edits were applied together in one run: 63/65.

| # | Edit | Result |
|---|---|---|
| d1 | kernel `src/lib/sanitize.ts` gains `export * from "../areas/core/unit-history.service"` (a re-export, by a relative path) | ✖ `src/lib/sanitize.ts:242 (kernel) imports src/areas/core/unit-history.service.ts (core). kernel may not read core.` |
| d2a | core -> platform through a re-export in the new kernel folder: `src/kernel/archrev-settings.ts` re-exports `@/utils/company-settings`, imported by `unit-history.service.ts` | ✖ `src/kernel/archrev-settings.ts:1 (kernel) imports src/utils/company-settings.ts (platform). kernel may not read platform.` |
| d2b | the same, through a hop at `src/types/archrev-hop.ts`, imported by `person.service.ts` | **NOT CAUGHT** (J-2) |
| d3a | sales reads pm through a kernel util: `src/utils/money.ts` gains `db.lease.count({})`, called from a new `src/areas/sales/archrev-probe.ts` | ✖ `src/utils/money.ts:35 (kernel) uses the Lease model (pm). kernel may not read pm.` |
| d3b | the same, through `db[model].count({})` in `src/utils/validators.ts` | **NOT CAUGHT** (J-3) |
| d4a | a new unmapped `src/utils/archrev-hop.ts` re-exporting pm's `lease.service`, imported by sales | ✖ `src/utils/archrev-hop.ts is in a machinery folder but maps to no area, so the code check skips it. Map it in code-area-map.ts (kernel if it has no business meaning).` |
| d4b | the same file under `src/lib/` | ✖ as platform -> pm (J-4) |

### (e) The tenancy key: CONFIRMED for the key; WRONG for the companion rule (J-1)
- `schema-check.ts:196` skips only a field named exactly `companyId` whose name resolves to `Company`.
- `resolveIdFieldTarget` (`:83`) always resolves `companyId` to `Company`, so no model can redirect that name elsewhere.

My edits, in one run (40/65):

| Edit | Result |
|---|---|
| core `Facility` declares `archRevUtility UtilityCompany? @relation(fields: [companyId], ...)`: the tenancy-key field used as the scalar of a relation to a non-Company model | ✖ `New cross-area stored link: Facility.archRevUtility -> UtilityCompany (core -> utility) at schema.prisma:958. ...`. A declared relation is still checked |
| core `Ownership.companyIds String[] @db.ObjectId` | ✖ `New cross-area implied link: Ownership.companyIds -> Company (core -> platform) at schema.prisma:867. ...` |
| kernel `AuditLog.archRevLeaseId String? @db.ObjectId` | **NOT CAUGHT**, because of the opaque-model skip at `:198`, not the tenancy key (J-1) |
| core `Person.billingCompanyID`, `Address.companyId2` | **NOT CAUGHT**: the pre-existing regex gap |

**The residual risk of the key itself:** a core `companyId` that actually holds something else, such as an Association id, can't be detected. That is equally true of every name-based check, before the rule and after it.

### (f) "29 of 33 legal, 9 named residual entries": CONFIRMED

**My count of the code dependencies.**
- **Method.** A scratch test, deleted afterwards, set `ALLOWED_READS.core = []` in memory and ran the real `checkCode` over the real tree. I counted core-file violations by target area.
- **Kernel targets, now legal: 29.** `prisma.ts` 9, `utils/logger.ts` 6, `audit-log-writer.ts` 6, `company-context.ts` 6 and `digitalocean-spaces.ts` 2.
- **Platform targets, the residue: 6.** `model:User` 5 and `model:Company` 1.
- **Total: 35 in 11 files.** That is round 5's 33 plus the 2 newer User reads.
- The 6 platform keys are exactly K-C1 to K-C6 in `known-code-violations.ts`.

**The list changes,** from `git diff b082dbd 345758a`:
- schema: +3 (`Ownership.owner`, `Document.uploadedBy` and `Person.userId`, all `-> User`), and −2 (`SmsBatch.building`, `SmsMessage.building`);
- code: +6 and −6, the 6 removed being the pre-port platform -> core reads.

So there are **9 residue entries: 3 schema and 6 code.** Like J's, this count doesn't follow `include` (P1-T1).

### (g) Golden master: CONFIRMED
- **Setup.** In `archrev-j`, with `t2-seed` copied from three-base, I ran `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts npm run golden-master:run -- --from-seed golden-master-out/t2-seed --out golden-master-out/archrev-cand`. It ran against my mongod on 27151, from 09:18 to 09:23, and exited 0.
- **The log says:**
  - `restored seed .../t2-seed (taken at code 676528b); candidate code 345758a`;
  - `running GM_BEFORE_EXERCISE scripts/phase0-through-step7.ts`;
  - `leak check: no stored Date or ObjectId timestamp falls in the real run window`.
- **The compare against `C:/dev/sukaan-wt/three-base/golden-master-out/base-steps`:** `31/31 files identical.`, exit 0. The manifest line reads `1807cdad...5770 identical`.

## Review 2, item by item (F, `spike/b8-f-sales-listing` @ `de35112`)

**Baseline.**
- `npx vitest run src/architecture`: **68/68.**
- `tsc --noEmit`: exit 0.
- `npx vitest run src/areas src/routes/admin/sales src/middlewares/module-switch.test.ts src/architecture`: **164 passed, 3 skipped.** The 3 skipped are the mongo test, which skips without its URL.

**Sales cannot read pm, and pm cannot read sales: CONFIRMED for checked files.** My edits, in one run (40/68):
- ✖ `New cross-area implied link: Listing.archRevLeaseId -> Lease (sales -> pm) at schema.prisma:3864.`
- ✖ `New cross-area implied link: RentalUnit.archRevListingId -> Listing (pm -> sales) at schema.prisma:3817.`
- ✖ `src/areas/sales/archrev-probe.ts:4 (sales) uses the Lease model (pm).`
- ✖ `src/areas/sales/archrev-probe.ts:2 (sales) imports src/areas/pm/tenancy-encumbrance.ts (pm).` (a relative path)
- ✖ `src/areas/pm/archrev-probe.ts:1 (pm) imports src/areas/sales/listing-rules.ts (sales).`
- **Not caught through `src/routes/**`** (F-2).

**The composition-root route: CONFIRMED by reading, but unenforced** (F-2).

**The occupancy guard: WRONG** (F-1).

**A2, every new file mapped: CONFIRMED.**
- New production files sit under `src/areas/{core,pm,sales}/**`, which the area globs map.
- `src/middlewares/module-switch.ts` has an explicit platform line (`code-area-map.ts:101`). The existing `src/middlewares/**` platform glob already covers it, so the line is redundant but harmless.
- `src/routes/admin/sales/Sales.Routes.ts` is the composition root, unchecked by design.
- `occupancy-boundary.ts` is test tooling.
- No new name matches another area's glob.

**A3, no new mirror lists: CONFIRMED.**
- F's schema block has no `@relation` and no list field. Every reference is a plain `@db.ObjectId`.
- `mirror-snapshot.json` is untouched.

**The `effectiveTo` defect: CONFIRMED fixed, and the mongo-backed test tells the two apart.**
- **The fix.** `inventory-item.service.ts:40` matches `OR: [{ effectiveTo: null }, { effectiveTo: { isSet: false } }]`. Every role-table create writes `effectiveTo: null`, and listing creates write explicit nulls.
- **With the fix:** `TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27151/?replicaSet=rs0&directConnection=true npx vitest run src/areas/sales/role-tables.mongo.test.ts` gives **3/3 pass.**
- **Without it** (the three service files reverted to `bb120a0`, then restored): **3/3 fail.** The messages are `expected { ...(6) } to have property "effectiveTo" with value null` and `expected undefined to be '6aeec33d...'`; the second means the legacy row is not found.
- **No other site.** I found no other `field: null` query on F's new tables. `activePeriod` and `isActiveAt` use `== null` in memory, which matches a missing field too.

**NOT VERIFIED:**
- F's golden master on `de35112` (F reports 31/31; I did not re-run it);
- F's full suite;
- whether R6-F-1's reading of ADR-005 is right. That is a round 6 question, not one the architecture test can answer.

## Non-weakening verdict (J)
- **The list diffs are as J reports:** schema 19 -> 20, code 207 -> 207, mirror snapshot 152 -> 146, opaque 1 -> 1.
- **Every removal is justified by the new rule.** Platform -> core is now legal, and the 6 Company mirrors are gone.
- **The 9 additions are named by key in the design.** They still need the split's ADR to name them.
- **One rule is loosened that no accepted rule permits:** the opaque-model skip (J-1). **I do not pass `345758a` on the non-weakening rule until that skip is narrowed to `AuditLog.userId`.**
- Apart from that, both of ADR-041's failure modes are re-proved by someone other than the author (c1, c2).
