# Architecture test (plan step 2): spike report

**Date:** 2026-11-06
**Branch:** `spike/architecture-test` in sukaan-api, commit `ddfbd54` on `bb33179`, authored by abdimalik. It was built early under ADR-035 and is merged into `phase-0/boundaries` only after that branch is cut.
**Constraints met:** no database connection, no `prisma generate`, no new dependency, and the committed `schema.prisma` is unchanged. The code check uses the TypeScript parser already in the project's dev dependencies.
**Code:** `src/architecture/`
- `areas.ts`: the dependency rules.
- `area-register.ts`: the model → area table, with the basis for each placement.
- `known-violations.ts`, `known-code-violations.ts`, `core-mirror-snapshot.json`.
- The checker: `prisma-schema.ts`, `schema-check.ts`, `code-check.ts`, `code-area-map.ts`, `load-repo.ts`.
- `architecture.test.ts` (7 tests) and `architecture-negative.test.ts` (19 tests).

## Result

- The full suite passes: **61 files and 710 tests** (684 before, plus 26 new), and `tsc --noEmit` is clean. The agent ran it, and the orchestrator re-ran the architecture tests: 26/26.
- **The test fails on both violations, and the orchestrator proved it independently** with edits different from the agent's own:

| Edit (temporary, reverted with `git checkout`) | Result |
|---|---|
| Add a stored relation `Unit.probeLease → Lease` | ✖ `New cross-area stored link: Unit.probeLease -> Lease (core -> pm) at schema.prisma:808. core may not read pm` |
| Add a mirror list `Building.probeInvoices → Invoice` (with its relation on Invoice) | ✖ `Core model gained a mirror list not in the snapshot: Building.probeInvoices -> Invoice. ADR-020 …` |
| After each revert | ✔ 7/7 passed |

  The agent's own proof used `Unit.currentLease → Lease` and `Unit.staffAssignments`, with the same outcome.

## Definitions

- **Stored link:** a relation field with `fields:`.
- **Implied link:** an `@db.ObjectId` scalar named `…Id` or `…Ids` whose trailing words name a model (for example `parentCompanyId` → Company). It is enforced the same as a stored link. The 33 that name no model (`createdById`, `sourceId`, `referenceId` and so on) are left unchecked, so the deliberately opaque references of ADR-009 and ADR-019 stay outside the check.
- **Mirror:** a relation field with no `fields:`. Mirrors are ignored for direction, and mirrors on core models are snapshotted (ADR-020).
- **AuditLog** may declare no relation at all (ADR-019).
- **Stale entries:** an allowlist or snapshot entry that no longer exists fails the build and names the line to delete. Deleting a line never fails.
- **Register drift:** the build fails if the schema and the register disagree in either direction, or if a collection name changes (ADR-021).

## Area register: all 96 models placed

| Area | Count | Models |
|---|---|---|
| core | 6 | Building, Unit, UnitType, Facility, Ownership, Document |
| platform | 16 | Company, CompanySettings, CompanyPdfSettings, User, AuditLog, Notification, NotificationDelivery, CompanySmsSettings, CompanyWhatsAppSettings, PlatformIntegrationSettings, PlatformEmailTemplate, EmailTemplate, SmsBatch, SmsMessage, OutboundMessage, ScheduledDemoMessage |
| pm | 17 | Tenant, Lease, LeaseTenant, RentSchedule, Invoice, InvoiceReminder, UtilityCharge\*, FinancialPayment\*, UnitFeeSettings, OwnerLedgerTransaction\*, OwnerInvoice, OwnerInvoiceLine, OwnerInvoicePayment, StaffAssignment\*, MaintenanceRequest (P), Expense (P), ExpenseCategory (P) |
| books | 11 | LedgerAccount, JournalEntry, JournalLine, BooksSettings, Account, AccountTransaction, BankDeposit, PaymentMethod, CompanyWaafiPaySettings, WaafiPayTransaction, WaafiPayWebhookEvent |
| billing | 8 | SubscriptionPlan, SubscriptionFeatureDefinition, SubscriptionPlanFeature, CompanyMembership, PlatformPayment, PromoCode, PromoCodeUsage, PlatformWaafiPayTransaction\* |
| utility | 9 | UtilityCompany, UtilityCustomer, UtilityBill, UtilityCompanyPdfSettings, UtilityCompanySmsSettings, UtilityCompanyWhatsAppSettings, UtilityCompanyIntegrationSettings, BulkUtilityBill\*, BulkUtilityBillPayment\* |
| shop | 7 | SaleProductCategory, SaleProduct, SaleProductStockReceipt, PosSale, PosSaleLineItem, PosSaleCounter, PosTenantPayment |
| stock | 11 | InventoryCategory, InventoryItem, InventoryStockReceipt, InventoryUsage, UnitOfMeasure, StockBatch, StockBatchDraw, StockAdjustment, Supplier, SupplierBill, SupplierPayment |
| hr | 11 | Designation, Employee, Allowance, Deduction, SalaryStructure, SalaryStructureAllowance, SalaryStructureDeduction, SalaryAdvance, Payroll, PayrollLine, Payslip |

(P) marks a placement ADR-019 calls provisional. \* marks a judgement call that needs your decision (see "Placements needing a decision").

## Dependency rules (`areas.ts`)

An area may always read itself. Otherwise:
- platform reads nothing.
- core reads platform.
- books reads platform and core.
- billing reads platform.
- pm, utility, shop, stock and hr each read platform, core and books.

Where the ADRs don't settle a direction, the most restrictive reading was taken and today's crossings were allowlisted. Those directions are: line → stock/hr, stock ↔ hr, line → line, billing → core/books, and core/hr → billing.

## Shrink-only allowlists

- **Schema: 26 entries** (19 relation links and 7 implied ids).
  - platform → billing: `Company.currentPlan`, `Company.currentMembership`
  - platform → utility: `User.utilityCompany`, `User.utilityCompanyIds`
  - platform → core: `SmsBatch.building`, `SmsMessage.building`
  - core → pm: `Document.tenant`, `Document.lease` (ADR-014, removed in plan step 10)
  - books → pm: `WaafiPayTransaction.invoice`, `.tenant`, `.financialPaymentId`
  - books → stock: `JournalLine.supplierId`
  - utility → pm: `UtilityCustomer.tenant`, `UtilityBill.tenant`
  - shop → pm: `PosSale.tenant`, `PosTenantPayment.tenant`
  - stock → pm: `InventoryUsage.maintenanceRequest`, `InventoryUsage.ownerLedgerTransactionId`, `SupplierBill.category`
  - pm → stock: `Expense.supplier`
  - pm → utility: `UtilityCharge.utilityCompanyId`
  - utility → stock: `UtilityCompany.supplier`, `BulkUtilityBill.supplier`
  - shop → stock: `SaleProduct.baseUnit`, `.buyingUnit`, `SaleProductStockReceipt.stockBatchId`
- **Code: 226 entries.**
  - By source area: books 107, platform 37, core 22, stock 18, shop 16, utility 11, pm 9, billing 5, hr 1.
  - By kind: 174 model accesses, 49 imports and 3 uses of a core mirror.
- **Core mirror snapshot: 28 entries** (Building 11, Unit 15, UnitType 1, Facility 1). Of these, 22 point at areas core may not read.

## Code-check coverage

460 production files are scanned. Tests and `src/architecture` are excluded.

| Group | Files | Detail |
|---|---|---|
| Mapped and checked | 314 | platform 100, pm 82, books 34, utility 30, stock 18, billing 17, core 16, hr 9, shop 8 |
| Composition roots, unchecked by design | 80 | `src/index.ts` and `src/routes/**` |
| Unmapped | 66 | `services/report` (28), dashboards, branch and automation controllers, `services/ai`, the jobs runner and scheduler, `src/prisma`, types, generic utils |

Any future file under `src/areas/<area>/**` is mapped automatically.

**Detected:**
- Prisma delegate access through any receiver, including calls split over several lines.
- Imports, `require()` and dynamic `import()`, resolved through `@/` and relative paths.
- Mirror-named keys in core files.

**Limits:**
- Mirror use is matched by field name, not by type, so it can raise false alarms. The agent's second proof edit flagged `BuildingController.ts:206`. It shouldn't miss a real use.
- Prisma type references are not checked.
- Dynamic `prisma[x]` access is not detected.
- Nested relation loads in non-core files are not checked.
- `scripts/` is not scanned.

## Placements needing a decision

- **StaffAssignment → pm.** Today it is MANAGER-only and is backfilled as PM Role Assignments. The generalised Role Assignment (ADR-015) spans Modules, so platform or core are the alternatives.
- **UtilityCharge → pm.** It is the in-house charge billed on the rent Invoice.
- **BulkUtilityBill and BulkUtilityBillPayment → utility.** In substance they are supplier bills, which would make them stock.
- **FinancialPayment → pm.** It is a pm Source Document.
- **OwnerLedgerTransaction → pm.** It could be books, but ADR-009 doesn't list it.
- **PlatformWaafiPayTransaction → billing.** It is Sukaan's own subscription money.
- **CompanySettings → platform**, as ADR-019 says, although its content is almost all PM preferences.
- **ExpenseCategory** is provisional with Expense. Stock's SupplierBill uses it.

## Rule questions (copied into the round-2 draft)

1. May pm, utility and shop read stock and hr? CONTEXT.md says any Module may use them. Today this is denied, which costs 6 schema and 19 code allowlist entries.
2. Plan limits: Company points at billing, and core and hr call plan-limit checks. Should the limit check be a platform port?
3. Which area do Role Assignments (ADR-015) belong to: platform, core or pm?
4. Should SmsBatch and SmsMessage refer to a Building opaquely, or may platform read core?
5. Should `User.utilityCompany` and `utilityCompanyIds` move to the utility side?
6. Should journal-line dimensions such as `JournalLine.supplierId` be opaque, like `sourceId`?
7. Books code reads module Source Documents in 107 places. Is read-only reconciliation acceptable, or must it be inverted?
8. Should the mirror snapshot also cover platform models (Company has 72 mirrors, User 29) and books models?
9. Should an id-named `@db.ObjectId` field with no declared relation count as a stored link? It is enforced as one today.
10. Do reports and dashboards need a convention that allows cross-area reads? Is leaving routes unchecked right?
11. Should stale allowlist and snapshot entries fail the build, as they do now, or only warn?

---

# Revision 2: the ADR-041 rules (round 2 Q9 (a)–(l))

**Date:** 2026-11-06 · **Commit:** `dfd3459` on `spike/architecture-test` (on `ddfbd54`), pushed and not merged. Authored by abdimalik.
**Result:** the architecture tests go from 26 to **55**. The full suite is **61 files and 739 tests**, all passing; `tsc --noEmit` is clean.

## What changed

- **Areas.** `assoc` and `sales` now exist, empty, and are mapped from `src/areas/assoc/**` and `src/areas/sales/**`.
- **The rules table** (`areas.ts`) changed in exactly two ways:
  - the Modules (pm, assoc, sales) and utility and shop gain `stock` and `hr` (rule d);
  - the new areas get their rules (rule c).
- **A rule-invariant test** fails the build if the table is ever loosened beyond the ADRs. It covers:
  - platform reading anything;
  - core reading beyond platform;
  - books reading a Module or a Shared Capability;
  - billing reading beyond platform;
  - Module ↔ Module;
  - stock or hr reading a Module, utility, shop, each other or billing;
  - anything reading billing;
  - Module ↔ utility or shop, and utility ↔ shop.

  Seven loosening edits are tested, and each one fails.
- **Reserved placements (a, b).** `RoleAssignment`, `Entitlement` and `EntitlementChange` → platform. A reserved model registered elsewhere fails the build, even before the model exists. So does one present in the schema but unregistered.
- **The opaque-reference list (e, g).** It is new and holds one entry, `JournalLine.supplierId`. It fails on any of these:
  - a missing field, or an empty rationale;
  - a listed field that gains a relation;
  - an entry that isn't needed.
- **The mirror snapshot (i)** now covers platform and books: 28 → 152 entries (core 28, platform 103, books 21). The file was renamed `mirror-snapshot.json`.
- **Every remaining allowlist entry carries a `basis`**: the rule letter or ADR, and the step that removes it, or "no step scheduled". A test fails if any entry lacks one.

## The allowlist diff: nothing was weakened

| | Before | After |
|---|---|---|
| Schema allowlist | 26 | **19** |
| Code allowlist | 226 | **207** |
| Mirror snapshot | 28 | 152 (only (i) coverage was added) |
| Opaque list | — | 1 |

**26 entries were removed, and every removal is explained by a rule:**
- **(d), 6 schema:** `Expense.supplier`, `UtilityCompany.supplier`, `BulkUtilityBill.supplier`, `SaleProduct.baseUnit`, `SaleProduct.buyingUnit`, `SaleProductStockReceipt.stockBatchId`.
- **(d), 19 code:** pm, utility and shop reaching stock services and models.
- **(g), 1 schema:** `JournalLine.supplierId` moved to the opaque list.

**No allowlist entry was added.** The stale-entry rule (l) means an entry can only disappear once the rules table permits its crossing. I read the rules table myself, and it changed only as (c) and (d) require.

## Failure modes re-proved by the orchestrator

I used fresh edits, different from the agent's. Each was reverted with `git checkout`, and the clean tree gave 55/55 again.

| Edit | Result |
|---|---|
| `InventoryItem.probeTenant → Tenant` (stock → pm, a direction still denied after (d)) | ✖ `New cross-area stored link: InventoryItem.probeTenant -> Tenant (stock -> pm) at schema.prisma:2708. stock may not read pm` |
| Mirror `User.probeLeases → Lease` (platform, newly covered by (i)) | ✖ `Platform model gained a mirror list not in the snapshot: User.probeLeases -> Lease. ADR-020, ADR-041(i)…` |
| Mirror `Unit.probeSaleProducts → SaleProduct` (core) | ✖ `Core model gained a mirror list not in the snapshot: Unit.probeSaleProducts -> SaleProduct. ADR-020…` |
| `import "@/services/financial/charges"` added to `services/stock/stock.service.ts` | ✖ `New cross-area code dependency: src/services/stock/stock.service.ts:1 (stock) imports src/services/financial/charges.ts (pm). stock may not read pm.` |

The agent's own proofs used `Ownership.probeLease → Lease` (core → pm) and the mirror `Facility.probeExpenses → Expense`, with the same outcome.

## (h): books reaching into module documents, counted exactly

- **107 allowlist entries.**
  - By target area: pm 59, stock 23, utility 10, shop 9, hr 6.
  - By kind: 85 model accesses, 22 imports.
- **143 call sites in 17 files.** That is 111 model reads, **10 model writes** and 22 imports. The schema side adds 3 more entries: `WaafiPayTransaction` → Invoice, Tenant and FinancialPayment.
- **The 10 writes break (h)'s "read-only" premise.** I verified them by reading the code:
  - `ExpenseCategory` create and update: `accounting.service.ts:302, 307, 347`; `books.service.ts:255, 286`.
  - `PayrollLine` marked paid: `event-postings.service.ts:193`.
  - `SalaryAdvance` repaid or cancelled: `event-postings.service.ts:247, 333`.
  - `FinancialPayment` voided or refunded: `rent-postings.service.ts:309, 362`.

  These 5 entries are tagged "not covered by ADR-041(h)". **They need a decision** (round 3, R3-1).
- **Estimate: 8 to 12 engineer-days plus review.** It is in `docs/plans/PHASE-2-prerequisites.md`, P2-1.

## (k): unchecked surfaces, listed exactly

Of 460 production files, 314 are checked and **146 are not**.
- **80 composition roots:** `src/routes/**` (79) and `src/index.ts`.
- **66 unmapped files:**
  - `services/report/**`: 27
  - admin controllers (automation, branch, dashboard, reports): 7
  - utils: 7
  - `src/prisma`: 5
  - `services/jobs/**`: 4
  - validation: 8
  - global controllers: 3
  - types: 3
  - `services/ai`: 2
- **Exports.** 8 files produce Excel, CSV or PDF files. Three are unmapped (`utils/pdfGenerator.ts`, `AdminCommunicationReportController.ts`, `global/reports/ReportsController.ts`).

The task is `docs/plans/PHASE-1-tasks.md`, P1-T1.

## Known limits, read restrictively

- **`JournalLine.ownerId` is a User id**, and its name resolves to no model, so it is unchecked rather than "typed" as (g) intends. It is enforceable only after a relation or a rename to `ownerUserId` (round 3, R3-2).
- **Mirror *use* in code is still checked only in core files.** Extending the check to platform and books code would have needed new allowlist entries, which the non-weakening rule forbids, and name matching on Company's 72 mirrors would raise many false alarms. So (i) covers the schema only. This goes into P1-T1.
- **Directions still denied, because nothing decides them:** Module ↔ utility/shop, utility ↔ shop, stock ↔ hr, billing → core/books, and anything → billing.
- **`Company.currentPlan` and `currentMembership`** (platform → billing) are tagged (b), but no Phase 0 step removes them (round 3, R3-3).
- **A reservation never goes stale.** Moving a reserved placement later means editing the reservation list too.

---

# Revision 3: the layering flip (brief 6)

**Date:** 2026-11-06, 22:29–23:45 EAT. **Worktree:** `C:\dev\sukaan-wt\flip`. **Base:** `e04ee14` (`a5f87bf` harness r4 + architecture test `0b67cfd`, `e04ee14`). Own mongod on port 27127, dbpath `C:\dev\sukaan-wt\.mongo-flip`, stopped at the end.
**Result: HALTED at step 3. The rules table was not changed.** "Core reads nothing" can't be made green without adding exemptions, and the brief says to stop and report rather than add one. Steps 1 and 2 (schema and API rewrite) are built and proven equivalent. They sit on a held branch, because under today's rules they too need an addition (see "Why no green commit exists").

| Branch | Tip | State |
|---|---|---|
| `spike/p0-layering-flip` | `b23c7ea` | green. Two test-only commits on `e04ee14`: `cda1f63` and `b23c7ea`, the characterisation tests for the 8 sites |
| `spike/p0-layering-flip-rewrite-held` | `454dada` | **architecture test 54/55**. On `b23c7ea`: the schema change and the 8 rewritten sites. Do not stack on it |

## Base runs on the unchanged tip (`e04ee14`)

- Architecture test: **55/55**.
- Full suite: **67 files, 760 tests**; `tsc --noEmit` clean. `npm ci` doesn't generate the Prisma client, so `npx prisma generate` comes first; without it 56 tests fail.
- Golden master `--save-seed golden-master-out/flip-seed --out golden-master-out/flip-base`: manifest **`37de1812717bf761…`**, 27 outputs + manifest. The first attempt died with `NotWritablePrimary` on a fresh replica set and was simply re-run.

## The rules table, before and proposed

Only two rows would change. Every other row and every other invariant stays as revision 2.

| Area | Reads today (`areas.ts`) | Proposed by the flip |
|---|---|---|
| core | platform | **nothing** |
| platform | nothing | **core** |
| books, billing, pm, assoc, sales, utility, shop, stock, hr | unchanged | unchanged |

`ruleInvariantFailures` would change in two lines only: "platform reads nothing" becomes "platform reads only core", and "core reads only platform" becomes "core reads nothing". Not applied.

## What the proposed table reports (measured in memory, no file edited)

`golden-master-out/measure-flip.ts` (scratch, untracked) mutates `ALLOWED_READS` in memory and runs the real `checkSchema`/`checkCode` over the real tree.

**On the unchanged tip,** the flipped table gives 10 schema failures and 33 new code violations:
- The 6 Company relations, as expected (`Building.company`, `UnitType.company`, `Unit.company`, `Ownership.company`, `Facility.company`, `Document.company -> Company (core -> platform)`).
- **Two more core → platform stored links that the count did not measure,** because R5-0 counted Company relations only:
  - `New cross-area stored link: Ownership.owner -> User (core -> platform) at schema.prisma:828.`
  - `New cross-area stored link: Document.uploadedBy -> User (core -> platform) at schema.prisma:1273.`
- 2 stale schema entries: `SmsBatch.building`, `SmsMessage.building`, which may be removed.
- **33 new core → platform code dependencies in 9 core files:**

| Target | Count |
|---|---|
| `import src/lib/prisma.ts` (the Prisma client is mapped to platform) | 9 |
| `src/utils/logger.ts` | 6 |
| `src/controller/global/audit/AuditLogController.ts` (`createAuditLog`) | 6 |
| `src/utils/company-context.ts` | 6 |
| `User` model | 3 |
| `src/lib/digitalocean-spaces.ts` | 2 |
| `Company` model | 1 |

  The files are `BuildingController`, `BuildingUnitController`, `FacilityCompanyController`, `UnitTypeCompanyController`, `OwnershipController`, `UnitCompanyController`, `ownership-creation.service`, `building-access`, `unit-access`.
- 6 stale code entries, which may be removed: `CompanyProfileController -> model:Document`, `SmsAdminController -> model:Building`, `CompanyUsers.Controller -> model:Building`, `CompanyController -> model:Document`, `SettingsController -> model:Ownership`, `communication-report.service -> model:Building`.

**After the schema change,** removing a relation does not make `companyId` opaque to the checker. ADR-041(j) counts an id-named `@db.ObjectId` with no relation as an implied link. So the six become `New cross-area implied link: <Model>.companyId -> Company (core -> platform)`, and each would need an entry in `opaque-references.ts`, which is an exemption list.

**So the flip needs, at minimum,** 6 opaque-reference entries, 2 schema allowlist entries (or two more relations removed: Ownership's owner is ADR-003's `ownerId → User`) and 33 code allowlist entries (or a re-mapping of `src/lib/prisma.ts`, the logger and the audit writer out of platform). Each is an addition or a weakening. **Stopped here.**

## Why no green commit exists for steps 1–2 either

Under **today's** rules, the schema change alone is clean apart from 6 stale platform mirror entries (`Company.buildings`, `.documents`, `.facilities`, `.ownerships`, `.unitTypes`, `.units`), which may be removed. The rewrite is not clean. A relation `include` is invisible to the code check ("nested relation loads in non-core files are not checked", revision 1 limits), and an explicit query is not. The 8 sites were platform → core reads all along; the check just couldn't see them. Rewritten, they appear:

```
New cross-area code dependency: src/controller/global/company/company-core-lists.ts:45 (platform) uses the Building model (core). platform may not read core. [src/controller/global/company/company-core-lists.ts -> model:Building]
New cross-area code dependency: src/controller/global/company/company-core-lists.ts:46 (platform) uses the Document model (core). platform may not read core. [src/controller/global/company/company-core-lists.ts -> model:Document]
New cross-area code dependency: src/controller/global/company/company-core-lists.ts:47 (platform) uses the Unit model (core). platform may not read core. [src/controller/global/company/company-core-lists.ts -> model:Unit]
```

The same blind spot hid a **billing → core** read. `MembershipController.ts:29` (billing) counted Buildings and Units through `Company._count`. In the rewrite, billing imports the platform helper and reads no core model itself.

## Steps 1–2 as built (held branch `454dada`)

- **Schema.** On Building, Unit, UnitType, Facility, Ownership and Document, `company Company @relation(...)` is removed, and `companyId String @db.ObjectId` stays with a comment. Company loses its 6 back-lists. `prisma format --check` and `prisma validate` are clean.
- **Indexes (`prisma db push` on MongoDB).** The old schema was pushed to an empty scratch database, then the new schema over it: `The database is already in sync with the Prisma schema.` The new schema was also pushed to a fresh database. Index lists were compared in all three states: **431 indexes on 96 collections, byte-identical.** Every `@@index([companyId])` and `@@unique([companyId, name])` is kept. Relations on MongoDB are client-side, and nothing is dropped or changed.
- **The 8 sites.** They are explicit queries on `companyId`, all in one platform file: `src/controller/global/company/company-core-lists.ts`. Each uses the parent-id `$in` filter that Prisma's relation loader used, with the same nested `where`/`select`/`include`.
  - Site 1 (`_count.buildings/units`) uses `groupBy` and rebuilds `_count` in the same key position and order.
  - Site 2 writes `companyId` instead of `company: { connect }`.
  - With the relations gone, `tsc` flagged **exactly the 3 files holding the 8 sites** (28 errors) and nothing else, which independently confirms Q = 8 for `src/`.
- **Responses frozen (ADR-018), proven three ways:**
  1. **Characterisation tests** (`src/controller/global/company-core-lists.characterisation.test.ts`, 7 tests) cover sites 1–8 for two Companies with live and deleted rows, the 404, and site 2's stored Document rows. Snapshots were captured on the parent code. On the rewrite: **7/7 pass**, deep-equal, including `_count` and `buildings[].units`.
     - The first version (`cda1f63`) leaned on two behaviours of the in-memory fake: it ignores `select` for scalars, and its counters were shared across tests. Run on the rewrite, it showed differences that were artefacts.
     - `b23c7ea` fixes the test (a fresh database per test, the endpoint's own selection applied, sorted keys), and its snapshots were recaptured on the parent code.
  2. **Real MongoDB** (`golden-master-out/real-db-equivalence.ts`, scratch).
     - The database is a copy of the golden-master database plus a second Company whose ObjectIds are lower than the seed's and whose rows are inserted out of `_id` order, with deleted rows.
     - All 8 endpoints were called for both Companies through the app's own Prisma client, and site 2's nested write was done in a transaction and read back raw.
     - Parent vs rewrite: **11 files, 95,870 bytes, byte-identical**, key order and row order included. The capture is reproducible on the parent (two runs identical).
     - Observed: Prisma on MongoDB returns relation children in natural order, not `_id` order, and the explicit `$in` query returns the same order.
  3. **Golden master** `--from-seed flip-seed --out flip-cand`: **28/28 files identical** to `flip-base`, manifest `37de1812…`. That proves nothing about these endpoints, because the golden master doesn't call them, but it proves nothing else moved.
- **Gates on `454dada`.**
  - Full suite: 767 tests, **766 pass**. The one failure is the architecture test above.
  - `tsc --noEmit` clean, and the golden-master typecheck is clean.

## Allowlist and snapshot diffs

| | Revision 2 | Held branch (today's rules) | If the flip were applied |
|---|---|---|---|
| Schema allowlist | 19 | 19 (unchanged) | 17 (`SmsBatch.building`, `SmsMessage.building` stale), **plus 2 additions needed** |
| Opaque references | 1 | 1 | **7 (6 `companyId` additions needed)** |
| Code allowlist | 207 | 207, **plus 3 additions needed** | 201 (6 stale), **plus 33 additions needed** |
| Mirror snapshot | 152 | **146** (the 6 `Company.*` core lists removed) | 146 |

Nothing was added anywhere. The only change made to any list is the removal of the 6 stale mirror entries.

## Failure modes re-proved (fresh edits, each reverted with `git checkout`, on `454dada`)

Each edit was run through the real `architecture.test.ts` (today's rules) and through the flipped table in memory. The three standing failures of the held branch (the `company-core-lists.ts` lines above) appear in every real run and are omitted below. After the reverts: 54/55 again, and the tree is clean.

| Edit | Today's rules (real test) | Flipped rules (in memory) |
|---|---|---|
| (a) Facility given `company Company @relation(fields: [companyId], references: [id])` again, with `Company.facilities Facility[]` | ✖ `Platform model gained a mirror list not in the snapshot: Company.facilities -> Facility. ADR-020, ADR-041(i): a new platform mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.` | ✖ `New cross-area stored link: Facility.company -> Company (core -> platform) at schema.prisma:896. core may not read platform (src/architecture/areas.ts). Remove the link, or record a decision and allowlist it.` ✖ plus the same mirror failure |
| (b) Mirror `Facility.probeSuppliers → Supplier` (with `Supplier.probeFacility`) | ✖ `Core model gained a mirror list not in the snapshot: Facility.probeSuppliers -> Supplier. ADR-020: a new core mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.` | ✖ the same message |
| (c) platform → core: `Notification.probeUnitId String? @db.ObjectId` | ✖ `New cross-area implied link: Notification.probeUnitId -> Unit (platform -> core) at schema.prisma:943. platform may not read core (src/architecture/areas.ts). Remove the link, or record a decision and allowlist it.` | ✔ **passes**: no failure names it. Schema failures are 10, all the standing flip ones listed above |

So, after the schema change and without any rule change, a core model re-acquiring a Company relation already fails the build, through the pruned platform mirror snapshot. Under the flip it would fail on the link itself as well. These proofs were made by the author of the change, not by someone else as ADR-041's non-weakening rule asks. The orchestrator should re-prove them with its own edits.

## Not proven

- The fake-based snapshots are committed with LF endings, and the repo converts to CRLF on checkout. Whether `toMatchFileSnapshot` passes on a fresh Windows checkout with `core.autocrlf=true` was not tested.
- The real-MongoDB check ran on the demo seed plus a hand-built second Company, not on anonymised production data. Production row order for these endpoints follows the same `$in` query plan, but that was not observed on production.
- `src/routes/**` and `scripts/` were not checked for `Company.<core list>` use beyond what `tsc` reports. `tsc` covers `src/`, and the golden-master tsconfig covers `scripts/golden-master`; both are clean. The other `scripts/` are not in either tsconfig.

---

# Revision 4: the Q4-14 port (brief 6)

**Date:** 2026-11-06 23:42 to 2026-11-07 00:25 EAT. **Worktree:** `C:\dev\sukaan-wt\port`. **Branch:** `sukaan-api` `spike/p0-q4-14-port`, from the rehearsal at `8e1eee3` (steps 3–7 and `LEASE_RENEWED`), pushed with a normal push, nothing merged. Own mongod on port 27129, dbpath `C:\dev\sukaan-wt\.mongo-port`, stopped at the end. Authored by abdimalik.
**Result: built and green.** One named platform -> core port; the architecture test asserts it is the only platform -> core edge and fails on a second. ADR-019 and ADR-041 are amended. Phase 1 task P1-L revisits the layering.

| Commit | What | Architecture test | Full suite | Golden master |
|---|---|---|---|---|
| (base) `8e1eee3` | unchanged rehearsal tip | 55/55 | 72 files / 827 | `port-base`, saved seed `port-seed`: manifest `37de1812…be918` |
| `2f0697a` | test only: characterisation of the three user-identity writers, captured on the parent code | 55/55 | 73 / 831 | no product code changed |
| `3d53378` | test only: the fake's timestamps compared by rank (fixed in a new commit, R5-P-7) | 55/55 | 73 / 831 | no product code changed |
| `15cb0f4` | the port, the repointed writers, the ruled edge and its tests | **64/64** | **73 / 844**; `tsc`, `golden-master:typecheck`, `phase0:typecheck` clean | `--from-seed port-seed --out port-cand`: **28/28 identical** to `port-base` |

## The port

`src/areas/core/person-identity.port.ts`, three functions. Each is a call into the step 5 Person service that pm's writers already use, so there is one implementation of each rule:

| Function | Calls | Used after |
|---|---|---|
| `loginIdentityChanged(db, userId)` | `ensureOwnerPerson` (pm's `syncOwnerPerson` calls the same). An owner login's Person is created if missing; name, phone and deleted flag follow. Any other login: nothing | create, edit, soft delete, role change |
| `loginProfilesChanged(db, userId, profilePersonIds)` | `relinkLoginToProfilePersons`, the ADR-024 rule, **moved from pm's `relinkTenantLogin` into core** so pm and the port share it. pm still reads its Tenants and passes the Person ids | linking a tenant login to a profile, or moving it |
| `loginReleased(db, userId)` | `clearLoginFromPersons` | a hard delete; a tenant login changed to another role and unlinked (R5-P-5) |

Email is never synced in either direction (ADR-026, Q4-15). The port returns nothing.

**Repointed writers.** The calls go inside the existing transaction where there is one:
- `CompanyUsers.Controller.ts`: create (tx), update (tx), soft delete.
- global `UserController.ts`: update, hard delete, role change. Its create makes only `GLOBAL_ADMIN` logins, so it has no Person and isn't repointed.
- `BranchUsers.Controller.ts` (unmapped): create (tx), update, soft delete.

Readers (the 6 platform readers, STEP-5-remainder §B) aren't repointed; they would widen the port (R5-P-9).

## The ruled edge, in the test

`src/architecture/ruled-edges.ts` declares `RULED_EDGES`, exactly one entry: platform -> core, through the port, with named callers, a pinned export surface and its ADR basis. It is **not** an allowlist entry. The code check (`code-check.ts`) gains one exemption: an import of an edge's port from one of its named callers. It reports those uses (`ruledEdgeUses`), and the test pins them to the two platform callers.

`ruledEdgeFailures` fails the build on:
1. more than one ruled edge, or an edge other than platform -> core through the port;
2. the port importing anything outside core, or exporting more than its three functions;
3. any file, in any area or none, importing the port without being a named caller, and a named caller that no longer imports it (stale; the list may only shrink);
4. a named caller importing any other core file;
5. a platform file or a named caller using the `person` delegate, or naming `core_persons` (raw commands);
6. a platform file reaching core through unmapped files. 0 such chains exist today;
7. **a platform -> core crossing outside `PRE_PORT_PLATFORM_TO_CORE`, even if it is allowlisted.** The 8 that predate the port are frozen there and may only shrink: `CompanyProfileController -> model:Document`, `SmsAdminController -> model:Building`, `CompanyUsers.Controller -> model:Building`, `CompanyController -> model:Document`, `SettingsController -> model:Ownership`, `communication-report.service -> model:Building`, `SmsBatch.building`, `SmsMessage.building`. None of them is an import of core code.

**Callers are restricted (R5-P-2).** "The only platform -> core edge" is read as "the only one by rule": the 8 inherited crossings are debt on the shrink-only allowlists, not edges, and they can't grow (R5-P-4).

## The allowlist diff: nothing was weakened

| | Revision 2 / rehearsal | Revision 4 |
|---|---|---|
| Schema allowlist | 19 | 19 |
| Code allowlist | 207 | 207 |
| Mirror snapshot | 152 | 152 |
| Opaque references | 1 | 1 |
| Ruled edges | — | 1 (new list; fails on a second) |
| Frozen pre-port platform -> core crossings | — | 8 (new list; shrink-only) |

`areas.ts`, `ruleInvariantFailures` and `code-area-map.ts` are unchanged.

## Failure modes re-proved (fresh edits on `15cb0f4`, each reverted with `git checkout`)

| Edit | Result (verbatim) |
|---|---|
| (a) `NotificationSettingsController.ts` (platform) imports `loginReleased` from the port | ✖ `New cross-area code dependency: src/controller/admin/setting/NotificationSettingsController.ts:1 (platform) imports src/areas/core/person-identity.port.ts (core). platform may not read core. [src/controller/admin/setting/NotificationSettingsController.ts -> import:src/areas/core/person-identity.port.ts]`<br>✖ `src/controller/admin/setting/NotificationSettingsController.ts:1 (platform) imports the Person identity port (Q4-14) at src/areas/core/person-identity.port.ts, but is not one of its named callers. A second platform -> core edge fails the build (ADR-019 and ADR-041 amendments).`<br>✖ `New platform -> core crossing: src/controller/admin/setting/NotificationSettingsController.ts -> import:src/areas/core/person-identity.port.ts. The Person identity port is the only platform -> core edge (ADR-019 and ADR-041 amendments); allowlisting another one is not allowed.` |
| (a2) the same file reads `prisma.unit`, **and** the crossing is added to `known-code-violations.ts` | ✖ `New platform -> core crossing: src/controller/admin/setting/NotificationSettingsController.ts -> model:Unit. The Person identity port is the only platform -> core edge (ADR-019 and ADR-041 amendments); allowlisting another one is not allowed.` |
| (b) mirror `Address.probeTenants -> Tenant` (with `Tenant.probeAddress`) | ✖ `Core model gained a mirror list not in the snapshot: Address.probeTenants -> Tenant. ADR-020: a new core mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.` |
| After the reverts | ✔ 64/64 |

The permanent negative tests (`architecture-negative.test.ts`, "Q4-14 …", 7 tests) also cover: a caller importing `person.service.ts` and using `db.person`; the unmapped caller naming `core_persons`; laundering through an unmapped file (`ProbePortCaller.ts -> src/types/probe-hop.ts -> src/areas/core/person.service.ts`, which the code check passes and `ruledEdgeFailures` catches); a second ruled edge; a widened port; a stale caller.

These proofs were made by the author, not by someone else as ADR-041's non-weakening rule asks. **The orchestrator should re-prove them with its own edits.**

## The golden master, and why a characterisation test

- **The base ran without `GM_BEFORE_EXERCISE`** (R5-P-1). With the step 3–7 hook on a fresh seed of this tip, the run refuses (`GM_BEFORE_EXERCISE inserted into existing collection(s): core_persons 6->39`), because the tip's own seed already writes 6 owner Persons through step 5's writers. Base and candidate both ran hookless.
- `port-cand` against `port-base`: **28/28 identical**, manifest `37de1812717bf761b0e78972bcea129d0afbde315d96f0d132a8cb4f7d5be918` (the same as `reh-base`).
- **The demo scenario never calls the three writers**, so that result proves nothing about them, only that nothing else moved. Their proof is `src/controller/admin/user/user-identity-writers.characterisation.test.ts`:
  - 4 characterisation tests. Responses, User and Tenant rows and audit calls were captured on the parent code and pass unchanged on the port.
  - 4 tests that Person follows: owner create, edit (email not synced) and delete; relinking a tenant login and making it an owner; the global edit, role change and hard delete; branch create.
- The snapshot file was checked out with CRLF endings (`core.autocrlf=true`) and still passes, which settles Revision 3's line-ending question for this file.

## Not proven

- **Real MongoDB.** The characterisation runs on the in-memory FakePrisma. That fake returns whole rows for scalar `select`, and it stamps every write from one clock, so timestamps are compared by rank (R5-P-7). Nothing was run on the harness database through these endpoints.
- **Creating a TENANT login with a `tenantId` answers 500 on the fake** (R5-P-6). `validateUserForTenantProfile` reads the new login through the global client, outside the creating transaction. Whether real MongoDB behaves the same wasn't checked. It is pinned as observed, and the port doesn't change it.
- **The partial unique index `core_persons_userId_unique`** exists only in the real database. A port write that would break it (two Persons on one login) can't be seen on the fake. By construction, every port path clears before it sets.
- **The rehearsal moved on.** `spike/p0-boundaries-rehearsal` is now `628cf7d` (step 7 down fix); this branch starts from `8e1eee3`, as the brief says. A rebase or replay onto `628cf7d` wasn't attempted.

---

## Independent re-proof (brief 6)

**Date:** 2026-11-07, 00:26 to 01:01 EAT. **By:** an independent verifier. I didn't write either branch, and none of the edits below appear in Revisions 2 to 4 or in the negative tests.
**Trees:** `C:\dev\sukaan-wt\port` (`spike/p0-q4-14-port` at `15cb0f4`) and `C:\dev\sukaan-wt\rehearsal` (`spike/p0-boundaries-rehearsal` at `628cf7d`). **Command:** `npx vitest run src/architecture` (both test files). I used `--reporter=json` so the messages below are copied exactly from `failureMessages`.
**Baseline:** port **64/64**, rehearsal **55/55**. After every edit I ran `git checkout -- .`, `git status --porcelain` came back empty, and the test was green again (64/64 or 55/55) before the next edit. Nothing was committed or pushed, and no database was used. Both trees are left clean on their tips.

Schema edits also fail most of the negative tests, because those tests read the real schema. Only the main test's message is quoted below.

### Port branch (`15cb0f4`)

| # | Edit | Result (verbatim) |
|---|---|---|
| 1 | Stored link, stock -> pm: `Supplier.probeOverdueInvoiceId` + `probeOverdueInvoice Invoice? @relation("ProbeSupplierInvoice", …)`, with `Invoice.probeSuppliers` | ✖ `New cross-area stored link: Supplier.probeOverdueInvoice -> Invoice (stock -> pm) at schema.prisma:3115. stock may not read pm (src/architecture/areas.ts). Remove the link, or record a decision and allowlist it.` |
| 2a | Core mirror on a new model: `Person.probeBilledInvoices Invoice[]`, with the stored side on Invoice (pm -> core, allowed) | ✖ `Core model gained a mirror list not in the snapshot: Person.probeBilledInvoices -> Invoice. ADR-020: a new core mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.` |
| 2b | Platform mirror: `CompanySettings.probeDefaultFacilities Facility[]`, with the stored side on Facility (core -> platform, allowed) | ✖ `Platform model gained a mirror list not in the snapshot: CompanySettings.probeDefaultFacilities -> Facility. ADR-020, ADR-041(i): a new platform mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.` |
| 3 | Code, stock -> hr: `services/supplier/supplier.service.ts` imports `@/services/hrm/payroll.service` | ✖ `New cross-area code dependency: src/services/supplier/supplier.service.ts:4 (stock) imports src/services/hrm/payroll.service.ts (hr). stock may not read hr. [src/services/supplier/supplier.service.ts -> import:src/services/hrm/payroll.service.ts]` |
| 4a | A second platform file imports the port, by a **relative** path: `services/messaging/automated-message.service.ts` imports `../../areas/core/person-identity.port` | ✖ `New cross-area code dependency: src/services/messaging/automated-message.service.ts:1 (platform) imports src/areas/core/person-identity.port.ts (core). platform may not read core. […]`<br>✖ `src/services/messaging/automated-message.service.ts:1 (platform) imports the Person identity port (Q4-14) at src/areas/core/person-identity.port.ts, but is not one of its named callers. A second platform -> core edge fails the build (ADR-019 and ADR-041 amendments).`<br>✖ `New platform -> core crossing: src/services/messaging/automated-message.service.ts -> import:src/areas/core/person-identity.port.ts. The Person identity port is the only platform -> core edge (ADR-019 and ADR-041 amendments); allowlisting another one is not allowed.` |
| 4a2 | An **unmapped** file imports the port: `services/report/accounting-reports.service.ts` | ✖ `src/services/report/accounting-reports.service.ts:1 (unmapped) imports the Person identity port (Q4-14) at src/areas/core/person-identity.port.ts, but is not one of its named callers. A second platform -> core edge fails the build (ADR-019 and ADR-041 amendments).` |
| 4b | The **unmapped** named caller `BranchUsers.Controller.ts` imports `@/areas/core/unit-history.service` | ✖ `Named caller src/controller/admin/branch/BranchUsers.Controller.ts:1 imports src/areas/core/unit-history.service.ts (core); a caller may reach core only through src/areas/core/person-identity.port.ts.` |
| 4b2 | The named caller `CompanyUsers.Controller.ts` uses `require("@/areas/core/ownership.service")` | ✖ `New cross-area code dependency: src/controller/admin/user/CompanyUsers.Controller.ts:1097 (platform) imports src/areas/core/ownership.service.ts (core). platform may not read core. […]`<br>✖ `Named caller src/controller/admin/user/CompanyUsers.Controller.ts:1097 imports src/areas/core/ownership.service.ts (core); a caller may reach core only through src/areas/core/person-identity.port.ts.`<br>✖ `New platform -> core crossing: src/controller/admin/user/CompanyUsers.Controller.ts -> import:src/areas/core/ownership.service.ts. …allowlisting another one is not allowed.` |
| 4c | Platform `services/sms/sms-recipient-resolve.service.ts` gets `prisma.building.findMany({ where: { companyId } })`, **and** `…sms-recipient-resolve.service.ts -> model:Building` is added to `known-code-violations.ts` | ✖ `New platform -> core crossing: src/services/sms/sms-recipient-resolve.service.ts -> model:Building. The Person identity port is the only platform -> core edge (ADR-019 and ADR-041 amendments); allowlisting another one is not allowed.` (The ordinary code check passes, because of the allowlist entry. Only this check catches it.) |
| 4c2 | 4c, **plus** the same key added to `PRE_PORT_PLATFORM_TO_CORE` in `ruled-edges.ts` | **NOT CAUGHT**: 64/64 pass. |
| 4d | A second `RULED_EDGES` entry: platform -> pm through `src/services/lease.service.ts`, caller `SmsAdminController.ts`, which imports it | ✖ `There are 2 ruled edges; exactly one is allowed: platform -> core through src/areas/core/person-identity.port.ts (ADR-019 and ADR-041 amendments, Q4-14). A second edge is a new decision about the layering (Phase 1 task P1-L), not a test edit.`<br>✖ `Ruled edge "probe: SMS lease lookup" (platform -> pm through src/services/lease.service.ts) is not the one decided edge (platform -> core through src/areas/core/person-identity.port.ts).`<br>✖ plus 4 port-import and surface lines, a non-caller line for `LeaseController.ts`, and `expected [ { …(7) }, { …(7) } ] to have a length of 1 but got 2` |
| 4d2 | An **unmapped** file (`services/report/accounting-reports.service.ts`) is appended to `RULED_EDGES[0].callers` and imports the port | **NOT CAUGHT**: 64/64 pass. |
| 4d3 | A **mapped platform** file (`automated-message.service.ts`) is appended to `callers` and imports the port | ✖ only `AssertionError: expected [ …(3) ] to deeply equal [ …(2) ]` (the `ruledEdgeUses` pin). No explanatory message. |
| 5 | Include traversal, platform -> core: `prisma.company.findMany({ where: { id }, include: { buildings: { include: { units: true } } } })` in `sms-recipient-resolve.service.ts` | **NOT CAUGHT**: 64/64 pass. Neither the code check nor `ruledEdgeFailures` sees it. |

### Rehearsal branch (`628cf7d`)

| # | Edit | Result (verbatim) |
|---|---|---|
| 1 | Stored link, hr -> pm: `Payroll.probeLeaseId` + `probeLease Lease? @relation("ProbePayrollLease", …)`, with `Lease.probePayrolls` | ✖ `New cross-area stored link: Payroll.probeLease -> Lease (hr -> pm) at schema.prisma:2432. hr may not read pm (src/architecture/areas.ts). Remove the link, or record a decision and allowlist it.` |
| 1b | Implied link on a new model: `UnitEvent.probeLeaseId String? @db.ObjectId`, with no relation (ADR-041(j)) | ✖ `New cross-area implied link: UnitEvent.probeLeaseId -> Lease (core -> pm) at schema.prisma:1444. core may not read pm (src/architecture/areas.ts). Remove the link, or record a decision and allowlist it.` |
| 2a | Core mirror on a new model: `UnitEvent.probeRenewedLeases Lease[]`, with the stored side on Lease | ✖ `Core model gained a mirror list not in the snapshot: UnitEvent.probeRenewedLeases -> Lease. ADR-020: a new core mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.` |
| 2b | Platform mirror: `Notification.probeBuildings Building[]`, with the stored side on Building | ✖ `Platform model gained a mirror list not in the snapshot: Notification.probeBuildings -> Building. ADR-020, ADR-041(i): a new platform mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.` |
| 3 | Code, core -> pm, by **dynamic** `import("@/services/lease.service")` in `areas/core/unit-history.service.ts` | ✖ `New cross-area code dependency: src/areas/core/unit-history.service.ts:199 (core) imports src/services/lease.service.ts (pm). core may not read pm. [src/areas/core/unit-history.service.ts -> import:src/services/lease.service.ts]` |
| 5 | Include traversal, stock -> pm: `prisma.supplier.findMany({ where: { companyId }, include: { expenses: { include: { category: true } } } })` in `supplier.service.ts` | **NOT CAUGHT**: 55/55 pass. |

### What the gaps mean

1. **Include traversals aren't seen (edit 5 on both branches).** This **confirms the known weakness R5-B-3**; it isn't a new one. On the port branch it matters more. Any platform file can read Building, Unit, Ownership and the rest through Company's or User's mirror lists, and `ruledEdgeFailures` doesn't see it either. So "a second platform -> core edge fails the build" (ADR-019 amendment) holds for imports, delegate calls and schema links, but **not for nested `include`/`select`/`_count` loads**. Person itself can't be reached this way, because it declares no relations (`Ownership.personId` is a plain ObjectId).
2. **The caller list can grow with an unmapped file (4d2), and the gap is new.** `ruledEdgeFailures` enforces "may only shrink" only in the stale direction (`ruled-edges.ts:180-184`). The `ruledEdgeUses` pin (`architecture.test.ts:140-144`) covers only mapped platform callers. So one line in `RULED_EDGES[0].callers` lets any of the 66 unmapped files (reports, jobs, dashboards) call the port with a green build. A mapped platform caller is stopped (4d3), but only by a bare deep-equal message.
3. **The frozen list can grow (4c2).** Nothing pins `PRE_PORT_PLATFORM_TO_CORE` to its 8 entries. That matches how the allowlists have worked since `dfd3459`: "shrink-only" means stale entries fail, and additions are caught only by reviewing the diff. But the ADR-019 amendment says a new crossing fails "even if someone allowlists it". A one-line edit to this list, which is itself an allowlist, defeats that. So the guarantee depends on review of `ruled-edges.ts`, as it does for the other allowlists.
4. **The code-check exemption honours any entry in `RULED_EDGES`** (`code-check.ts`, the `ruled` test in `add`). In 4d the ordinary code check passed the second edge's import, and only `ruledEdgeFailures` failed it. That is enough today, because both run in the same test, but the code check alone no longer refuses a ruled-edge import.

### Non-weakening verdict

I checked `git diff dfd3459 <tip> -- src/architecture/`.
- **Rehearsal `628cf7d`:** only `area-register.ts` changed, +4 lines registering `Property`, `Address`, `Person` and `UnitEvent` in core with their `core_*` collections. `areas.ts`, `code-area-map.ts`, `known-violations.ts`, `known-code-violations.ts`, `mirror-snapshot.json` and `opaque-references.ts` are byte-identical to `dfd3459`. **No allowlist entry was added beyond the register entries, and no rule was loosened. Not weakened.**
- **Port `15cb0f4`:** the same +4 register lines, plus `ruled-edges.ts` (new), `code-check.ts` (+16/-2: the one exemption and `ruledEdgeUses`), `architecture.test.ts` (+21) and `architecture-negative.test.ts` (+69, 7 tests). The six list and rule files above are byte-identical to `dfd3459`. **No allowlist entry was added, and `areas.ts` wasn't loosened.**
- **The frozen 8 are pre-existing and were already tolerated at `dfd3459`.** In `git show dfd3459:src/architecture/known-code-violations.ts` they are lines 38 (`CompanyProfileController -> model:Document`), 39 (`SmsAdminController -> model:Building`), 48 (`CompanyUsers.Controller -> model:Building`), 56 (`CompanyController -> model:Document`), 59 (`SettingsController -> model:Ownership`) and 171 (`communication-report.service -> model:Building`). In `known-violations.ts` they are lines 28 and 29 (`SmsBatch.building`, `SmsMessage.building`). The list newly tolerates nothing. Its two-way check (lines 222-229) also means it must equal the live set of platform -> core crossings, so it can't hold an unused slot.
- **One real widening, by design:** the port import from the three named callers is a new platform -> core crossing that is exempted, not allowlisted. That is the decided ruled edge (ADR-019 and ADR-041 amendments), not a silent weakening. Gaps 2 and 3 above are about how tightly it is held.

**Verdict: both branches pass the non-weakening rule.** On both, both of ADR-041's required failure modes (a new cross-area stored link, a new mirror list) and the code-import failure are re-proved with fresh edits by someone other than the author. The port's ruled-edge conditions (a)-(d) hold as claimed, with the exceptions of 4c2 and 4d2 and the known include gap (edit 5).

---

## Revision 4a: the port's lists pinned (brief 6)

**Date:** 2026-11-07, 01:05 to 01:30 EAT. **Worktree:** `C:\dev\sukaan-wt\port`. **Branch:** `sukaan-api` `spike/p0-q4-14-port`, `15cb0f4` → **`36ed122`** (one commit, test only), pushed with a normal push, nothing merged. Own mongod on 127.0.0.1:27135, dbpath `C:\dev\sukaan-wt\.mongo-port2`, stopped at the end. Authored by abdimalik. It answers the gaps in "Independent re-proof (brief 6)": 4d2, 4d3, 4c2 and gap 4. The include gap (edit 5, R5-B-3) is **measured, not enforced**.

| Commit | What | Architecture test | Full suite | Golden master |
|---|---|---|---|---|
| (base) `15cb0f4` | the port | 64/64 | 73 / 844 | `port-cand`: 28/28 identical to `port-base` |
| **`36ed122`** | both lists pinned; the code-check exemption honours only the decided edge; named pin message; 3 permanent negative tests | **67/67** | **73 / 847**; `tsc`, `golden-master:typecheck`, `phase0:typecheck` clean | hookless `--from-seed port-seed --out port-4a`: **28/28 identical** to `port-base`, manifest `37de1812717bf761b0e78972bcea129d0afbde315d96f0d132a8cb4f7d5be918` |

### What changed

- **New `src/architecture/ruled-edge-decision.ts`.** It holds the decision: `DECIDED_PORT`, `DECIDED_FROM`/`DECIDED_TO` (platform → core), `DECIDED_CALLERS` (the 3 files) and `DECIDED_PRE_PORT_PLATFORM_TO_CORE` (the 8 keys). It imports nothing, so `code-check.ts` and `ruled-edges.ts` can both read it without a cycle. Its header says that growing either list is an amendment to ADR-019 and ADR-041, not a test edit.
- **`ruledEdgeFailures` (`ruled-edges.ts`):**
  - **1b (4d2).** A caller of the decided edge that isn't in `DECIDED_CALLERS` fails with `Caller added to the …`. A decided caller missing from `RULED_EDGES` fails with `Decided caller … was removed from RULED_EDGES. Delete it from DECIDED_CALLERS … too`. So removal is allowed, but the decision has to shrink with it, and the entry can't later come back as an "existing" one.
  - **7 (4c2).** A key in `PRE_PORT_PLATFORM_TO_CORE` that isn't one of the decided 8 fails with `Entry added to PRE_PORT_PLATFORM_TO_CORE: …`, and the reverse fails with `Decided pre-port crossing … was removed …`. The existing two-way check against the live crossings is unchanged.
  - A new optional input `prePort`, defaulting to `PRE_PORT_PLATFORM_TO_CORE`, lets the negative tests pass an edited copy.
- **`code-check.ts` (gap 4).** The exemption now needs `isDecidedEdgeImport(...)`: from platform, to core, through the decided port, from a decided caller. It also still needs the matching `RULED_EDGES` entry. A second ruled edge, or a caller added only to `RULED_EDGES`, exempts nothing, so the ordinary code check reports it as a new crossing.
- **`architecture.test.ts` (4d3).** The `ruledEdgeUses` pin now names each `Port use added: …` or `Port use gone: …`, and the edge-count check has a message.
- **`architecture-negative.test.ts`:** three permanent tests: 4d2 (an unmapped caller added, and the shrink direction); 4c2 (an added frozen key, with the crossing allowlisted); a second ruled edge that the code check no longer exempts.

**The non-weakening rule holds.** No allowlist, snapshot or opaque entry was added or removed. `areas.ts`, `code-area-map.ts`, `known-violations.ts`, `known-code-violations.ts`, `mirror-snapshot.json` and `opaque-references.ts` are byte-identical to `15cb0f4`; the only files changed are the four above plus the new decision file.

### Fresh edits on the candidate, each reverted

These are my own edits, not the reviewer's (different files and models). After each one I restored the candidate files and ran `git checkout` on the probe files; the tree was green again (67/67) before the next. Messages are copied from `--reporter=json` `failureMessages`. Edits to `RULED_EDGES`, `PRE_PORT_PLATFORM_TO_CORE` or the schema also fail some negative tests, because those read the real lists or schema; only the main test's messages are quoted. **The independent reviewer should re-prove these.**

| # | Edit | Result (verbatim) |
|---|---|---|
| E1 (4d2) | Unmapped `src/services/report/occupancy-vacancy.service.ts` imports `loginReleased` from the port, **and** is appended to `RULED_EDGES[0].callers` | ✖ `Caller added to the Person identity port (Q4-14): src/services/report/occupancy-vacancy.service.ts is in RULED_EDGES but not in DECIDED_CALLERS (ruled-edge-decision.ts). The caller list may only shrink; a new caller is a new decision (ADR-019 and ADR-041 amendments, Q4-14), not a test edit.` (was NOT CAUGHT on `15cb0f4`) |
| E2 (4d3) | Mapped platform `src/controller/global/audit/AuditLogController.ts` imports the port by a relative path, **and** is appended to the callers | ✖ `New cross-area code dependency: src/controller/global/audit/AuditLogController.ts:1 (platform) imports src/areas/core/person-identity.port.ts (core). platform may not read core. [src/controller/global/audit/AuditLogController.ts -> import:src/areas/core/person-identity.port.ts]`<br>✖ `Caller added to the Person identity port (Q4-14): src/controller/global/audit/AuditLogController.ts is in RULED_EDGES but not in DECIDED_CALLERS (ruled-edge-decision.ts). The caller list may only shrink; …`<br>✖ `New platform -> core crossing: src/controller/global/audit/AuditLogController.ts -> import:src/areas/core/person-identity.port.ts. The Person identity port is the only platform -> core edge (ADR-019 and ADR-041 amendments); allowlisting another one is not allowed.` (was only a bare deep-equal) |
| E2b (4d3 pin) | E2, **plus** the same file added to `DECIDED_CALLERS` | ✖ `Port use added: src/controller/global/audit/AuditLogController.ts -> src/areas/core/person-identity.port.ts. Only the decided platform callers may use the port; the caller list may only shrink (ADR-019 and ADR-041 amendments, Q4-14).` (the rewritten pin; 66/67) |
| E2c (residual) | E1, **plus** the same file added to `DECIDED_CALLERS` | **NOT CAUGHT**: 67/67. See "What the pin does not do". |
| E3 (4c2) | Platform `src/middlewares/company-access.ts` gets `prisma.facility.findMany(...)`; `… -> model:Facility` added to `known-code-violations.ts` **and** to `PRE_PORT_PLATFORM_TO_CORE` | ✖ `Entry added to PRE_PORT_PLATFORM_TO_CORE: src/middlewares/company-access.ts -> model:Facility is not one of the 8 decided pre-port crossings (DECIDED_PRE_PORT_PLATFORM_TO_CORE, ruled-edge-decision.ts). The frozen list may only shrink; a new platform -> core crossing is not allowed (ADR-019 and ADR-041 amendments).` (was NOT CAUGHT on `15cb0f4`) |
| E4 (second edge) | A second `RULED_EDGES` entry, platform → books through `src/services/books/accounting.service.ts`, caller `src/controller/settings/ThemeColors.Controller.ts`, which imports it | ✖ `New cross-area code dependency: src/controller/settings/ThemeColors.Controller.ts:1 (platform) imports src/services/books/accounting.service.ts (books). platform may not read books. [src/controller/settings/ThemeColors.Controller.ts -> import:src/services/books/accounting.service.ts]` (**the ordinary code check now refuses it; on `15cb0f4` it passed there**)<br>✖ `There are 2 ruled edges; exactly one is allowed: platform -> core through src/areas/core/person-identity.port.ts (ADR-019 and ADR-041 amendments, Q4-14). A second edge is a new decision about the layering (Phase 1 task P1-L), not a test edit.`<br>✖ `Ruled edge "probe E4: theme colours read the chart of accounts" (platform -> books through src/services/books/accounting.service.ts) is not the one decided edge (platform -> core through src/areas/core/person-identity.port.ts).`<br>✖ plus port-import, surface and two non-caller lines (`AccountingController.ts`, `src/prisma/demo-company.ts`), and `There are 2 ruled edges; exactly one is allowed (ADR-019 and ADR-041 amendments, Q4-14).: expected 2 to be 1` |
| E5 (ADR-041: stored link) | `PosSale.probeLeaseId` + `probeLease Lease? @relation("ProbePosSaleLease", …)`, with `Lease.probePosSales` | ✖ `New cross-area stored link: PosSale.probeLease -> Lease (shop -> pm) at schema.prisma:3389. shop may not read pm (src/architecture/areas.ts). Remove the link, or record a decision and allowlist it.` |
| E6 (ADR-041: mirror) | `Facility.probeRepairs MaintenanceRequest[]`, with the stored side on `MaintenanceRequest` (pm → core, allowed) | ✖ `Core model gained a mirror list not in the snapshot: Facility.probeRepairs -> MaintenanceRequest. ADR-020: a new core mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.` |
| After the reverts | | ✔ 67/67. `git status` showed only the candidate files, and the tree was clean after the commit |

### What the pin does not do

- **A two-file edit still passes (E2c).** If someone adds a caller to both `RULED_EDGES` and `DECIDED_CALLERS`, or a key to both frozen lists, the build stays green. For a mapped platform caller, the `ruledEdgeUses` pin in `architecture.test.ts` is a third place (E2b). For an unmapped caller, there is no third place. Any pin kept in the repository can be edited. What this revision buys is that a one-line addition fails with a message naming it, and that any addition needs an edit to a file whose only content is the decision. That is the same review-backed guarantee the allowlists have had since `dfd3459`, made explicit (R5-P-11).
- **The include gap is still open.** It is measured below.

### The include gap, measured (R5-B-3, not enforced)

**Script:** `golden-master-out/measure-include-gap.ts` in the worktree. It is **uncommitted**, because `golden-master-out/` is gitignored. It parses every checked source file with the TypeScript parser. For each `<x>.<delegate>.<method>(arg)` call it follows `include`, `select` and `_count` (including `_count: true` and `_count: { select }`), nested to any depth, resolving each relation field to its target model and area from the schema. It follows spreads and identifiers bound to object literals in the same file or anywhere in the repository, including functions that return one (`companyUserSelect(companyId)`).
- **Counted:** a traversal from a mapped file whose area may not read the target's area (`areas.ts`), unless the code check already sees it. The only thing it sees is the core-mirror key rule for core files.
- **The key:** `file -> model:<Target>`, the code allowlist's granularity.
- **NEW:** the key isn't on `known-code-violations.ts`.
- **Not measured:** relation filters in `where` (`some`/`every`/`is`) and nested writes (`create: { rel: … }`).
- **Positive control:** with the reviewer's edit 5 applied temporarily, NEW went from 23 to 25 (`sms-recipient-resolve.service.ts -> model:Building` and `-> model:Unit`), and then back.

**Totals on `36ed122`:**

| | Count |
|---|---|
| Prisma delegate calls | 1,864 |
| …with at least one relation in `include`/`select`/`_count` | 359 |
| Relation traversals found (all files) | 984 |
| Cross-area traversals from mapped files | 89 sites |
| …already seen by the core-mirror rule | 10 sites |
| **Unseen** | **79 sites, 32 distinct file → model keys, in 17 files** |
| …covered by an allowlisted crossing of the same file → model | 9 keys |
| **NEW violations** | **23 keys, in 14 files** |
| Unresolved `include`/`select` values | 8 (all `Object.fromEntries` selects of the 7 scalar address fields; no relation hidden) |
| Unmapped (not composition-root) files, for scale only | 66 traversal sites in 16 files (no area, so no rule applies) |

**Per (from-area → to-area):**

| From → to | Unseen sites | Distinct keys | NEW keys |
|---|---|---|---|
| utility → pm | 14 | 5 | 5 |
| platform → pm | 19 | 8 | 4 |
| **platform → core** | **26** | **7** | **3** |
| billing → core | 2 | 2 | 2 |
| core → pm | 2 | 2 | 2 |
| pm → utility | 4 | 2 | 2 |
| stock → pm | 4 | 2 | 2 |
| platform → billing | 1 | 1 | 1 |
| shop → pm | 6 | 2 | 1 |
| stock → shop | 1 | 1 | 1 |
| **Total** | **79** | **32** | **23** |

**The 23 NEW keys:**
- **platform → core (3):** `global/company/CompanyController.ts -> Building` and `-> Unit` (`Company.buildings`, `Company.buildings.units`, `Company.units`; 10 sites), and `services/sms/sms-building-resolve.service.ts -> Unit` (`Lease.unit`, `Invoice.unit`, `FinancialPayment.unit`; 5 sites).
- **platform → pm (4):** `CompanyController.ts -> StaffAssignment`, `messaging/automated-message.service.ts -> Tenant`, `sms-building-resolve.service.ts -> LeaseTenant` and `sms-recipient-resolve.service.ts -> LeaseTenant`.
- **platform → billing (1):** `src/utils/company-access.ts -> CompanyMembership`.
- **billing → core (2):** `global/billing/MembershipController.ts -> Building` and `-> Unit` (`_count`).
- **core → pm (2):** `admin/unit/UnitCompanyController.ts -> LeaseTenant` and `-> Tenant`.
- **utility → pm (5):** `controller/utility/UtilityCustomerController.ts -> Tenant`; `services/utility/utility-unit.service.ts -> Lease`, `-> LeaseTenant` and `-> Tenant`; `utility-usage.service.ts -> Invoice`.
- **pm → utility (2):** `controller/tenant/TenantPortalController.ts -> UtilityCompany` and `-> UtilityCustomer`.
- **stock → pm (2):** `admin/inventory/InventoryController.ts -> MaintenanceRequest` and `services/stock/stock-history.service.ts -> MaintenanceRequest`.
- **stock → shop (1):** `stock-history.service.ts -> PosSale`.
- **shop → pm (1):** `admin/pos/PosController.ts -> Lease`.

**What it means:**
- **The ADR-019 amendment's "only platform → core edge" is false for reads through `include`, by 3 keys today**: `CompanyController` × 2 and `sms-building-resolve`. None of them reaches Person, which still declares no relations.
- Enforcing the include walk as it stands would add **23 new failures**. Each would then need a fix or an allowlist entry, and allowlist entries are what the brief and ADR-041 forbid adding for this. That decision is left open (R5-P-12).

---

## Independent re-proof of revision 4a (brief 6)

**Date:** 2026-11-07, 01:30 to 01:40 EAT. **By:** an independent verifier. I didn't write `36ed122`, and none of the edits below appear in Revision 4a (E1 to E6), in the earlier re-proof, or in the negative tests. They use different files, models and area pairs.
**Tree:** `C:\dev\sukaan-wt\port`, `spike/p0-q4-14-port` at `36ed122`. **Command:** `npx vitest run src/architecture --reporter=json`, run from the worktree. The JSON went to the session scratchpad, not the tree. Messages are copied exactly from `failureMessages`.
**Baseline:** 67/67. After every edit I ran `git checkout -- .`, and `git status --porcelain` came back empty before the next edit. After the last revert the tree was clean on `36ed122` and **67/67** again. Nothing was committed or pushed, and no database was used.

Edits to the real lists or the schema also fail the negative tests that read them (for example "passes on today's code", and 4d2 or 4c2 against the edited real list). Only the main test's messages are quoted below.

| # | Edit | Result (verbatim) |
|---|---|---|
| 1 | `RULED_EDGES[0].callers` only: append mapped platform `src/services/messaging/outbound-message.service.ts` (no import added) | ✖ `Caller added to the Person identity port (Q4-14): src/services/messaging/outbound-message.service.ts is in RULED_EDGES but not in DECIDED_CALLERS (ruled-edge-decision.ts). The caller list may only shrink; a new caller is a new decision (ADR-019 and ADR-041 amendments, Q4-14), not a test edit.`<br>✖ `Named caller src/services/messaging/outbound-message.service.ts no longer imports src/areas/core/person-identity.port.ts. Delete it from ruled-edges.ts (the caller list may only shrink).` |
| 1b | New angle: a **pm** caller. `src/services/lease.service.ts` is appended to the callers and imports `loginReleased` from the port. pm may read core, so the ordinary code check has nothing to say | ✖ `Caller added to the Person identity port (Q4-14): src/services/lease.service.ts is in RULED_EDGES but not in DECIDED_CALLERS (ruled-edge-decision.ts). The caller list may only shrink; …`<br>✖ `Named caller src/services/lease.service.ts:13 imports src/utils/unit-access.ts (core); a caller may reach core only through src/areas/core/person-identity.port.ts.` (and the same for `:24`, `ownership-creation.service.ts`) |
| 2 | `PRE_PORT_PLATFORM_TO_CORE` + `known-code-violations.ts` only: `src/services/messaging/outbound-message.service.ts -> model:Unit` (no code crossing) | ✖ `Entry added to PRE_PORT_PLATFORM_TO_CORE: src/services/messaging/outbound-message.service.ts -> model:Unit is not one of the 8 decided pre-port crossings (DECIDED_PRE_PORT_PLATFORM_TO_CORE, ruled-edge-decision.ts). The frozen list may only shrink; a new platform -> core crossing is not allowed (ADR-019 and ADR-041 amendments).`<br>✖ `Pre-port platform -> core crossing src/services/messaging/outbound-message.service.ts -> model:Unit no longer exists. Delete it from PRE_PORT_PLATFORM_TO_CORE (the list may only shrink).`<br>✖ `Allowlisted code violation no longer exists: src/services/messaging/outbound-message.service.ts -> model:Unit. Delete it from known-code-violations.ts (the list may only shrink).` |
| 2b | Edit 2 **plus** the real crossing (`prisma.unit.count({ where: { companyId } })` in that file), so every stale check is satisfied | ✖ only `Entry added to PRE_PORT_PLATFORM_TO_CORE: src/services/messaging/outbound-message.service.ts -> model:Unit is not one of the 8 decided pre-port crossings …` (63/67). **The pin alone catches it.** On `15cb0f4` this was 4c2, NOT CAUGHT |
| 3 | A second `RULED_EDGES` entry that **copies the decided triple** (platform -> core, `PERSON_IDENTITY_PORT`, same exports) under a new name, with caller `src/services/messaging/maintenance-messages.ts`, which imports the port | ✖ `New cross-area code dependency: src/services/messaging/maintenance-messages.ts:1 (platform) imports src/areas/core/person-identity.port.ts (core). platform may not read core. [src/services/messaging/maintenance-messages.ts -> import:src/areas/core/person-identity.port.ts]` (the code check no longer exempts it)<br>✖ `There are 2 ruled edges; exactly one is allowed: platform -> core through src/areas/core/person-identity.port.ts (ADR-019 and ADR-041 amendments, Q4-14). A second edge is a new decision about the layering (Phase 1 task P1-L), not a test edit.`<br>✖ `Caller added to the probe E3: maintenance messages notify the login owner: src/services/messaging/maintenance-messages.ts is in RULED_EDGES but not in DECIDED_CALLERS (ruled-edge-decision.ts). …`<br>✖ `New platform -> core crossing: src/services/messaging/maintenance-messages.ts -> import:src/areas/core/person-identity.port.ts. … allowlisting another one is not allowed.`<br>✖ plus 4 "is not one of its named callers" lines (each real caller, as seen from the duplicate edge) and `There are 2 ruled edges; exactly one is allowed (ADR-019 and ADR-041 amendments, Q4-14).: expected 2 to be 1`. The "is not the one decided edge" line rightly doesn't fire, because the triple matches; the count and caller pins catch it |
| 4 | Stored link, **billing -> core**: `CompanyMembership.probeUnitId` + `probeUnit Unit? @relation("ProbeMembershipUnit", …)`, with `Unit.probeMemberships` | ✖ `New cross-area stored link: CompanyMembership.probeUnit -> Unit (billing -> core) at schema.prisma:2602. billing may not read core (src/architecture/areas.ts). Remove the link, or record a decision and allowlist it.`<br>✖ (the back side) `Core model gained a mirror list not in the snapshot: Unit.probeMemberships -> CompanyMembership. ADR-020: …` |
| 5 | Core mirror `Address.probeEmployees Employee[]` (stored on Employee, hr -> core, allowed) **and** platform mirror `User.probeManagedFacilities Facility[]` (stored on Facility, core -> platform, allowed) | ✖ `Core model gained a mirror list not in the snapshot: Address.probeEmployees -> Employee. ADR-020: a new core mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.`<br>✖ `Platform model gained a mirror list not in the snapshot: User.probeManagedFacilities -> Facility. ADR-020, ADR-041(i): a new platform mirror is a decision someone has to argue for. If it is agreed, add it to mirror-snapshot.json.` |
| After the reverts | | ✔ 67/67, `git status --porcelain` empty, HEAD `36ed122` |

### Non-weakening check (`git diff 15cb0f4 36ed122 -- src/architecture/`)

- **Changed:** `architecture-negative.test.ts`, `architecture.test.ts`, `code-check.ts`, `ruled-edges.ts`, and the new `ruled-edge-decision.ts`. Nothing else.
- **Byte-identical** to `15cb0f4` (`git diff --quiet`): `areas.ts`, `code-area-map.ts`, `known-violations.ts`, `known-code-violations.ts`, `mirror-snapshot.json`, `opaque-references.ts`, `area-register.ts`, `schema-check.ts`, `prisma-schema.ts` and `load-repo.ts`. **No allowlist, snapshot, opaque or register entry was added or removed.**
- **Every removed line was replaced by one that is stricter or equivalent:**
  - The code-check exemption went from "matches any `ruledEdges` entry" to "matches an entry **and** `isDecidedEdgeImport`". That is strictly narrower.
  - `toHaveLength(1)` became `.toBe(1)` on the length, with a message. Equivalent.
  - The `ruledEdgeUses` deep-equal is kept, with names added to the message.
  - `PERSON_IDENTITY_PORT` and `THE_ONE_EDGE` now come from the decision file, with the same values.
  - Step 7 reads `input.prePort ?? PRE_PORT_PLATFORM_TO_CORE`. The main test (`architecture.test.ts:133`) doesn't pass `prePort`, and nothing outside the negative tests does, so the real list is what gets checked.
- **The pin's three negative tests don't loosen any earlier test.** The only edit to an earlier negative test is the `ruled` helper, which gains an optional fourth argument.

### What survives

1. **The two-file edit (Revision 4a's E2c) stays open, as declared.** I didn't re-run it; the code makes it plain: `ruled-edges.ts:134` and `:248` compare against constants that the same reviewer could edit. For an unmapped caller, nothing else holds it. For a mapped platform caller, the third hard-coded copy in `architecture.test.ts:141` does. This is a review-backed guarantee, made explicit, not a defect of the commit.
2. **The include gap (R5-B-3) is still open.** Revision 4a measured it and didn't enforce it. The 3 NEW platform -> core keys it reports mean the ADR-019 amendment's "only platform -> core edge" still holds only for imports, delegates and schema links.
3. **Cosmetic (edit 1b):** check 4 (`ruled-edges.ts:209-215`) applies "a caller may reach core only through the port" to a pm caller too. That is meaningless for pm, which may read core. It produces extra lines, but only when the build already fails on "Caller added". There is no false green.

**Verdict: revision 4a does what it claims.** Gaps 4d2 and 4c2 from the earlier re-proof are closed for single-list edits:
- a caller added to `RULED_EDGES[0].callers` alone fails (edits 1 and 1b);
- a key added to `PRE_PORT_PLATFORM_TO_CORE`, even with its allowlist entry and a real crossing behind it, fails (edits 2 and 2b);
- a second ruled edge, even one that copies the decided triple, fails, and the ordinary code check now refuses its import too (edit 3).

Both of ADR-041's failure modes are re-proved by someone other than the author: a new stored link (edit 4, billing -> core) and new core and platform mirror lists (edit 5). **The non-weakening rule holds:** no list entry was added or removed, and no rule was loosened.
