# Brief 8: architecture review of the base and the contract

**Reviewer:** the architecture agent (read-only). **Date:** 2026-11-07.
**Reviewed:** sukaan-api `spike/three-lines-base` @ `9043585` (worktree `C:\dev\sukaan-wt\three-base`), `BRIEF-8-contracts.md` §0–§4, `BRIEF-8.md`, `PHASE-0-questions-round-6.md` R6-0a/b/c, `src/architecture/*`, ADR-005/009/012/019/020/041/046/048, `RUN-DECISIONS.md` O-1..O-4.
**Run by me:** `npx vitest run src/architecture` (2 files, **55/55 passed**; coverage line `files: 479, mapped: 332, unmapped: 147 (composition roots: 80, not yet mapped: 67)`), `npx tsc --noEmit` (**exit 0, no output**), `git merge-tree --write-tree 628cf7d a083872` (diffed against `9043585`), and two scratch probes outside the repo. The first probe resolved paths through the real `CODE_AREA_MAP`. The second fed in-memory files to the real, pure `checkCode`. Nothing was edited, committed or left behind in the worktree (`git status` clean before and after). No mongod was started, because none of the questions needed one.

## Verdicts at a glance

| # | Question | Verdict |
|---|---|---|
| 1 | Merge sound as an area-rules matter | **CONFIRMED.** Process notes follow. |
| 2 | `DocumentNumberCounter` → books | **CONFIRMED defensible**, with two conditions |
| 3a | R6-0a | **OVERSTATED.** Contract §1.1 is **WRONG** about `report/**`. |
| 3b | R6-0b | **CONFIRMED.** One point is missing. |
| 3c | R6-0c | **CONFIRMED.** It is incomplete: ADR-041(h) / P2-1 is a fourth gate. |
| 4a | `src/utils/<new>.ts` is platform by default | **WRONG** |
| 4b | An unmapped file is silently unchecked | **CONFIRMED**, which is the R5-C-8 hole |
| 5 | Integration and module → module risks | 9 findings, ranked below |

---

## Q1. Is the merge sound? CONFIRMED

- **The merge is exactly what it claims to be.** `git merge-tree --write-tree 628cf7d a083872` gives a conflict-free tree. That tree differs from `9043585` only by `src/architecture/area-register.ts:101-102`, the two register lines.
- **The rules are the reviewed ones.** `git diff dfd3459 9043585 -- src/architecture` (the tip of `spike/architecture-test`) touches only `area-register.ts`: 6 lines, the step 3–7 models plus the two new lines. `areas.ts`, `code-area-map.ts`, `code-check.ts`, `schema-check.ts` and both allowlists are byte-identical to the ADR-041 revision.
- **55/55 and tsc are clean**, as I reproduced above. No allowlist, snapshot or opaque entry was added, so the ADR-041 non-weakening rule is not engaged.
- **The port is absent from the base, as stated:** `src/architecture/` has no `ruled-edges.ts`. So the ADR-019/ADR-041 amendments, which describe the port check, do not describe the base's test. Every section's "55/55" is the pre-port suite. That is fine for assoc and sales, but nobody should cite the port's "a second platform → core edge fails the build" guarantee against these branches.
- **Process notes. These are not area-rule failures.**
  - **ADR-048 condition 1 is departed from without being recorded as such.** `ADR-048:11` says "nothing is merged anywhere… every other spike branch", and `ADR-048:30` rejects exactly a merged base branch. Brief 8:38-40 ("one common base") arguably authorises it, because two unrelated lines can't share a base without a merge. But RUN-DECISIONS' own rule sends "anything contradicting an accepted ADR" to round 6, and O-1 sits in RUN-DECISIONS instead.
  - **The base's golden master was never captured centrally.** The commit message lists only the architecture test and tsc. Steps 3–7 were proven GM-unchanged on harness-era code, and Tier 2's deltas on its own line. The combination has no recorded reference. §4 has ten sections each capture "the base golden master" on their own mongod, so a non-reproducible base would show up as ten unrelated "regressions".
  - **The Tier 2 record now disagrees with the register.** `docs/findings/TIER-2-deltas.md:228` still says `DocumentNumberCounter` is "area **pm**".

## Q2. `DocumentNumberCounter` as books: CONFIRMED defensible

**Nothing depends on the choice:**
- The only mention of the model in `src/architecture/` is the register line (`area-register.ts:102`). No entry in `known-violations.ts`, `known-code-violations.ts`, `mirror-snapshot.json`, `opaque-references.ts` or `RESERVED_PLACEMENTS` names it.
- **Schema.** `schema.prisma:3513-3523` holds `companyId @db.ObjectId` with no `@relation`. That is an implied link to Company, which is platform. Both books → platform and pm → platform are allowed, and no mirror arises.
- **Code.** Its only delegate user is `src/services/financial/account-ledger.service.ts:108,112,139,144`, which is pm. pm → books is allowed, and pm → pm was same-area. AT-1 ran 55/55 with `pm`, and I ran 55/55 with `books`. The test does not distinguish them today.

**What books permits that pm would not:**
1. **Module code may use the delegate directly.** Probe case 8: `src/areas/assoc/a.ts` calling `prisma.documentNumberCounter.findFirst` passes. Under pm it would fail as assoc → pm.
2. **books code may use it.** Probe case 9 is the control: a books file touching `Invoice` is caught. Contract §2's own lift (C: `src/services/books/document-numbering.ts`) **requires** books, because under pm that file would be books → pm and would fail. So O-2 and §2 are consistent, and pm would have made the contract's lift impossible.

**Under ADR-009 and ADR-041:**
- ADR-009:10 lists what books owns: ledger, Books, Funds, Accounts, rails. Numbering isn't named.
- The model is module-neutral, though. `kind` and `period` are strings, and it has no module-shaped field. That fits ADR-009's "shared money machinery" and ADR-041(c)'s requirement that assoc and sales not read pm.
- ADR-041's non-weakening rule governs allowlists, not where a newly registered model is placed.
- So this is an extension, not a contradiction. A run decision is acceptable.

**Two conditions the contract should add:**
- **(a) Kinds are a shared namespace.** The key is `@@unique([companyId, kind, period])`. If D numbers levy receipts with `kind: "RECEIPT"`, it takes numbers from PM's `RCP-YYYY-` counter (`account-ledger.service.ts:13,39`). PM's receipt sequence then gets gaps the golden master won't show, because the demo seed has no levy payments. Under pm, this was blocked by accident.
  - **Rule to add:** every non-PM kind is module-prefixed (`ASSOC_LEVY`, `ASSOC_RECEIPT`, `SALES_DEPOSIT_RECEIPT`), and `RECEIPT` and `INVOICE` are PM's.
- **(b) The counter is per Company, but an Association is its own legal holder of money** (CONTEXT "Book"; ADR-009:10). A per-association sequence needs the association in `kind` or `period`, or a new field, which §3 says books will not get.
  - This is a document-numbering difference a user would notice, so it is a round 6 candidate.
  - **Smallest default:** `period = "<associationId>:<YYYY>"`.

**Interface gap.** The contract's `nextDocumentNumber(db, { companyId, kind, period, floor })` has no `format` or `isTaken` callback. Today's `takeNextNumber` (`account-ledger.service.ts:131-155`) needs both to skip numbers already held. A books implementation of `isTaken` would read `FinancialPayment`/`Invoice` and fail as books → pm. An implementation that drops it changes PM's behaviour. `receipt-number-typed.rc1.test.ts` should catch that, but D will have written against a signature it can't use.

## Q3. The three premises

### R6-0a: OVERSTATED (and contract §1.1 is WRONG on one point)

**True:**
- `src/services/financial/**` is pm (`code-area-map.ts:203`), except `cash-and-bank-*`, which is **books** (`code-area-map.ts:122`). So "all pm" is overstated, and the books file is lawful reuse that §1 doesn't list.
- `src/services/owner-invoice/**` is pm (`:204`).
- `Invoice` and `FinancialPayment` are pm (`area-register.ts:70,73`).
- assoc may not read pm (`areas.ts:54`; ADR-041(c), `ADR-041:13`). Probe case 1, assoc importing `payment-split.service.ts`, is caught.

**Overstated or wrong:**
1. **Contract §1.1 says `src/services/report/**` is "pm by the code map". WRONG.** No rule maps it. The probe resolves `report/outstanding.service.ts` and `report/property-owner-financials.service.ts` to UNMAPPED, and all 27 report files are among the 67 "not yet mapped". R6-0a's own wording ("unmapped, so no area check applies") is correct, and the contract contradicts it.
2. **R6-0a says "assoc code calling them would fail the architecture test". False for `report/**`.** Probe case 3: `src/areas/assoc/a.ts` importing `@/services/report/outstanding.service` passes. `checkCode` only records an import whose target resolves to an area (`code-check.ts:171-173`). It is still forbidden by rule (ADR-041(c)), because those files read `Lease`/`Invoice`. But the build will not stop it.
3. **"Every caller of PM statements is pm" is overstated.** Report services are imported by:
   - core files: `controller/admin/unit/UnitCompanyController.ts:29` (`outstanding.service`) and `controller/admin/building/BuildingController.ts:24`;
   - a books file: `controller/admin/accounting/AccountingController.ts:27-28`;
   - unmapped files: `controller/admin/report/AdminReportController.ts:31-32` (tenant and account statements) and `controller/global/*`.

   These are invisible core → pm-shaped reads, tolerated by ADR-041(k) ("reports stay unchecked", P1-T1).
4. **The owner statement is not in `report/**`.** The golden master's owner statement is `ownerCtl.getOwnerLedger` (`scripts/golden-master/scenario.ts:788-806`). That is `src/controller/admin/owner/**` and `src/services/owner-ledger*.ts`, both pm (`code-area-map.ts:148,210`). Contract §1 doesn't list `owner-ledger*`, and the E lift row doesn't name its source.
5. **Arrears ageing is not in `report/**` either.** The buckets live in **books**: `src/services/books/books-subledgers.service.ts:253-299` (`current`/`d1_30`/`d31_60`/`d60plus`). The function around them reads `db.invoice` and `db.financialPayment`, a books → pm read allowlisted under ADR-041(h). D's "lift" is therefore out of a books file, not a pm one. The bigger risk is that **assoc calling `tenantReceivableByTenant` passes the test** (assoc → books is allowed) while it reads pm Invoices transitively.
6. **The WaafiPay rails are not lawfully reusable as listed.**
   - `WaafiPayTransaction` is books, but it has **required** `invoiceId → Invoice` and `tenantId → Tenant` (`schema.prisma:2830-2833`). These are allowlisted books → pm links (`known-violations.ts:36-38`).
   - The webhook (books) dispatches to `waafi-invoice-payment.service.ts` (pm, `known-code-violations.ts:61`).
   - A levy or a sale deposit can't use the rails without a pm Invoice and Tenant. Making those links opaque and adding a dispatch port is itemised P2-1 work (`PHASE-2-prerequisites.md:12-13`).

### R6-0b: CONFIRMED

- No `RentalUnit`, `Mandate` or `PeriodApportionment` exists in `prisma/schema.prisma`, and no source file mentions a mandate or rental unit outside `area-register.ts` comments.
- The rental fields are still on `Unit` (`schema.prisma:814` `monthlyRent`, `:826` `serviceChargeOverride`; `area-register.ts:37` note).

**Missing point.** ADR-046 (`ADR-046:11`) has "Phase 2 associations apportion by days… by setting `pro_rata`" on **the Mandate**. Once the Mandate exists, assoc reading it is assoc → pm, which ADR-041(c) forbids. So `Association.periodApportionment` is not a stopgap until step 8. It is the only legal home for assoc's setting. R6-0b should say that ADR-046's wording needs the same correction.

**The enum is also invisible coupling.** If step 8's Mandate reuses the assoc-declared `PeriodApportionment` enum, pm depends on a type declared in assoc's schema block. Enums are not area-checked, so nothing would notice.

### R6-0c: CONFIRMED, and incomplete

- `PHASE-0-answers-round-5.md:79-84` says: "The layering gets fixed before the two new modules are written, not after… scheduled before any `assoc` or `sales` code." `THREE-LINE-COMPLETION-PATH.md:91-101` puts the kernel split in the gate.
- The brief (Brief 8:263-276, and its closing note on the owner's correction) is the later instruction. (a) is a fair default.

**A fourth premise is not filed.** ADR-041(h) (`ADR-041:18`) says: "No `assoc` code merges until [P2-1] is done". `PHASE-2-prerequisites.md:10` says P2-1 "Blocks: the first `assoc` code merge". The brief's integration pass onto `spike/three-lines-integration` merges assoc code before P2-1. P2-1 is also the reason the rails in R6-0a item 6 can't be reused. It qualifies for round 6 on the same ground as R6-0c (an accepted ADR).

## Q4. Does "lift, don't copy" stay inside the rules?

- **"`src/utils/<name>.ts` (platform, beside `money.ts`)" is WRONG as a default.**
  - The platform rule lists files one by one (`code-area-map.ts:171-189`, with `money.ts` at :183). There is no `src/utils/**` folder rule anywhere in the map.
  - `globToRegExp` (`:270-282`) anchors with `^…$`, so a literal path matches only itself.
  - The probe resolves all four contracted lift files, `src/utils/apportion.ts`, `payment-application.ts`, `ageing.ts` and `statement-lines.ts`, to **UNMAPPED**. Seven existing utils are unmapped too (`date-buckets`, `softDelete`, `validators`, `generateUniqueId`, `pdf-attachment`, `pdfGenerator`, `cache-bust-url`).
  - R1 does say "Map the new file in `code-area-map.ts`", but nothing enforces it.
  - There is also a trap: a name that happens to match an existing glob takes that glob's area silently. `src/utils/tenant-*.ts` → pm, `sms-*` and `company-*` → platform, `plan-limit*` → billing. For example, `tenant-ageing.ts` would resolve to pm.
- **An unmapped file is silently unchecked: CONFIRMED.**
  - `checkCode` skips it (`code-check.ts:148-151`). An import into it is ignored (`:172-173`).
  - The only assertion about unmapped files is `mapped > unmapped` (`architecture.test.ts:333`), which a few new files will never trip.
  - Probe case 2: `src/areas/assoc/a.ts` → `src/utils/apportion.ts` (unmapped) → `src/services/financial/payment-split.service.ts` (pm) **passes**. A lift that forgets its map line is the R5-C-8 hole exactly ("an unmapped file is invisible", `PHASE-0-answers-round-5.md:107-109`), and it becomes a laundering path for assoc → pm.
- **The same hole covers the contract's HTTP layer.** §3 says "HTTP goes through controllers and routes, following the existing pattern". Following that pattern means `src/controller/admin/assoc/**`, `src/controller/admin/sales/**` and `src/validation/admin/<x>/**`, all of which resolve UNMAPPED. Probe case 4: an unmapped `src/controller/admin/assoc/AssociationController.ts` importing pm code passes.
- **R4 is too wide.** It says to reach the machinery directly from the lib and utils folders, "as PM does".
  - `src/utils/` also holds pm files (`occupancy.ts`, `tenant-*.ts`, `manager-scope.ts`, `staff-assignment.ts`, `property-owner-scope.ts`; `:156-161`), core files (`:165-169`), billing (`plan-limit*`), utility (`:190`) and unmapped files.
  - Importing a pm util is caught (probe case 11), so the build fails rather than leaking. But R4 should name the permitted files.
  - `src/lib/` is not all neutral machinery. `src/lib/counter-floor-survey.ts:125-136` (platform) reads `FinancialPayment`, `Invoice` and `DocumentNumberCounter` through raw `db.collection(...)`, which the check can't see. Probe case 10: a raw read from `src/lib` passes. `TIER-2-deltas.md:2079` calls this file one that "makes no crossing", which is true only as far as the check sees.
- **The books half of R1 does stay inside the rules.** The books folder is books by folder rule (`:221`), the probe resolves `document-numbering.ts` and `association-accounts.ts` to books, and books → pm is caught (probe case 9).

## Q5. Findings for integration and module → module reads, most severe first

1. **CRITICAL: `InventoryItem` already exists. It is a stock model.**
   - Evidence: `schema.prisma:2900`, `area-register.ts:141`, used by `src/services/stock/stock.service.ts` and others. Contract §3 (`BRIEF-8-contracts.md:68`) gives section F `InventoryItem` (`sales_inventory_items`).
   - **Failure:** F's `model InventoryItem` makes the schema invalid (a duplicate model). G's and I's STUB blocks of it collide in their own branches on the first `prisma generate`. If F renames its model quietly, `Listing.inventoryItemId` still resolves by suffix to **stock's** `InventoryItem` (`schema-check.ts:82-92`). sales → stock is allowed, so the test stays green while measuring the wrong link.
   - **Fix now:** `SalesInventoryItem` / `sales_inventory_items`, with field `salesInventoryItemId`. That field resolves correctly, because the full-word candidate is tried first.
2. **HIGH: the contract's own locations are unmapped.** See Q4: lift utils, controllers, validation. All of them are invisible to the test, which gives assoc → unmapped → pm laundering (probe cases 2 and 4).
   - **Fix now, in the base, before sections branch:** map the four contracted util lift paths and the assoc and sales controller and validation folders, or require controllers under the area folders. Rules matching no file fail nothing (no stale-rule check exists), so pre-mapping is safe. Mapping more files is the measurement direction of the non-weakening rule.
3. **HIGH: reads the check can't see, which the slice invites.**
   - **Prisma `include` from module files is not checked.** The mirror check runs only for core files (`code-check.ts:175`). Probe case 7: a sales file with `prisma.unit.findMany({ include: { leases: true } })` **passes**, which is sales reading pm Leases through `Unit.leases` (`mirror-snapshot.json:114`).
   - **A raw `.collection("Invoice")` read is not checked** (probe case 6).
   - **Occupancy is still on core.** `Unit.status`, the Occupancy cache, and the rent fields are still on the core `Unit` (`area-register.ts:37` note). A plain `prisma.unit.findMany()` from sales returns occupancy. ADR-005 (`ADR-005:22`) says "No module other than pm may ask core whether a Unit is occupied".
   - **So Brief 8 F's "occupancy comes through core or platform" (`BRIEF-8.md:196-197`) contradicts ADR-005.** Reading tenancy Unit Events instead contradicts ADR-012's visibility rule (`ADR-012:17`: sales sees no tenancy events). That is a round 6 candidate. Default: sales stores nothing about occupancy. "Rented and for sale" is shown only where both modules meet (the composition root), and assoc and sales `select` physical Unit fields explicitly.
4. **HIGH: ten branches edit the same lines.**
   - "Add your models to the end of schema.prisma" (`contracts:52`): ten insertions at the same end-of-file point conflict textually at integration.
   - `area-register.ts`, `code-area-map.ts` (C, D and E all add platform util lines) and the `JOURNAL_SOURCE` constant in `posting-plans.ts` (`posting-plans.ts:38`; C, D and G will want source types) have the same problem.
   - **STUB models** are duplicate model names and duplicate register entries ("Register lists X more than once", `schema-check.ts:110`) wherever both the owner and a stub land.
   - **Stub files** at an owner's exported path (for example `association-accounts.ts` stubbed by C or D) are add/add conflicts.
   - **Fix now:** put one empty, marked anchor block per section in the base, in the schema, the register and the code map. Stub models go in the stubbing section's own block, under a stub-only name or not registered at all. Stub code never sits at the owner's path. New journal source types are defined in the module's own file; `JOURNAL_SOURCE` already accepts any string (`posting-plans.ts:104`).
5. **MEDIUM-HIGH: mirror lists.**
   - If any section model declares an `@relation` to `Unit`, `Person`, `Property` or `Company`, Prisma forces a back-relation list on that core or platform model. That fails the snapshot (`schema-check.ts:226-233`).
   - "Fixing" it by adding to `mirror-snapshot.json` is the growth ADR-020 (`ADR-020:12`) and ADR-041's non-weakening rule (`ADR-041:24`) forbid. It is also a ten-way JSON conflict.
   - **Contract rule to add:** references outside your own area are plain `String @db.ObjectId` scalars with **no @relation**. Implied links to core, platform and books are allowed for assoc and sales, so they pass.
6. **MEDIUM: the association's money is in the Company's Book.**
   - §3 makes the fund "a LedgerAccount, not a new JournalLine field. No books model changes". The schema has no `Book` model (only `BooksSettings`), so association money becomes accounts inside the Company's single Book.
   - ADR-009:10 says "Books (the Company's own, plus one per Association)", and CONTEXT "Book" says each Book's trial balance closes on its own.
   - This involves money and contradicts an accepted ADR, so it is a round 6 candidate. The ledger reviewer should rule on it. The area concern is narrower: `ensureAssociationAccounts` (books) must take ids only and never read `Association`, or it becomes books → assoc. A field such as `LedgerAccount.associationId` would resolve to `Association` and fail as an implied books → assoc link.
7. **MEDIUM: assoc can reach pm through books today.** `books-subledgers.service.ts` and `accounting.service.ts` read pm models under ADR-041(h) (`known-code-violations.ts:19,65-82`). An assoc caller of those functions passes the test, because transitive reads are not followed. **Contract rule to add:** assoc and sales may call only the books functions the contract names: posting plans, the posting entry point, the C/E/G lifts, and Accounts. They may not call subledger or reconciliation readers.
8. **LOW-MEDIUM: section I in the composition root.** The routes folder is unchecked (`code-area-map.ts:267`; ADR-041(k)). An orchestration written there can touch every module's delegates invisibly. **Contract rule to add:** the composition root only calls each module's exported function (sales detach, pm attach, assoc attach, core Ownership/UnitEvent), with no Prisma delegate in the routes folder.
9. **LOW: brief B against the contract.** Brief B's "done when" ("assoc… reading only core and platform", `BRIEF-8.md:127-128`) is narrower than the rules (`areas.ts:54`: platform, core, books, stock, hr) and than the contract's own books postings. The contract should say which reading B is held to.

## Recommended changes to the contract

1. Rename F's `InventoryItem` to `SalesInventoryItem` (`sales_inventory_items`), with the reference field `salesInventoryItemId`, and update G and I.
2. One base commit, before sections branch:
   - map the four util lift paths to platform (the books lifts are already covered by the books folder rule) and the assoc and sales controller and validation folders;
   - add per-section anchor blocks in the schema, the register and the code map;
   - capture and publish the base golden-master reference once.
3. §1.1: correct the report folder to "unmapped, and unchecked by ADR-041(k)". Name `owner-ledger*.ts` (pm) as the owner statement's source and `books-subledgers.service.ts` (books) as the ageing source. Mark `cash-and-bank-*` as books. Take `WaafiPayTransaction` and the webhook off the "lawfully reusable" list until P2-1.
4. R1: delete "(platform, beside money.ts)" as a default. Say that every new file outside the area folders and the books folder needs its own map line, that the name must not match an existing glob, and that an unmapped new file is a review failure.
5. R4: replace the two folders with the named platform files (the lib prisma client, logger, audit writer and Spaces client; `src/utils/money.ts`, `errors.ts`, `logger.ts`, `pdf-settings.ts`, `company-context.ts`), and forbid raw `db.collection(...)` in module code.
6. §3:
   - references outside your own area are plain `@db.ObjectId` with no relation, and `mirror-snapshot.json` is never edited;
   - Unit is read with an explicit physical-field select (no `status`, no rent fields, no include of any mirror);
   - stubs never sit at the owner's path or under the owner's model name.
7. §2 numbering: extend the interface with `format` and `isTaken` callbacks; reserve RECEIPT and INVOICE for PM; module-prefix every other kind; decide per-association sequences (round 6 candidate, default period = associationId plus year).
8. Section I: the composition root only calls module-exported functions, and no delegate appears in the routes folder.
9. File in round 6:
   - **R6-0d:** ADR-041(h) / P2-1 blocks the first assoc merge.
   - The F occupancy instruction against ADR-005 and ADR-012.
   - Association money in the Company's Book against ADR-009.
   - O-1's departure from ADR-048 condition 1, if it is not to be recorded as authorised by the brief.
   - Correct `TIER-2-deltas.md:228` (counter area) when the orchestrator next files.
