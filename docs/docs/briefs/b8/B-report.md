# Brief 8, section B: the role table and the owners register

**Branch:** `spike/b8-b-assoc-register` (sukaan-api; the name the brief's instructions gave B, not `spike/b8-assoc-register`), from `spike/three-lines-base` @ `9043585`. **Tip:** `688b4b0` (pushed).
**Worktree:** `C:\dev\sukaan-wt\b8-b`. **Mongod:** 127.0.0.1:27141, dbpath `C:\dev\sukaan-wt\.mongo-b8-b`, stopped whenever not in use and at the end.
**Contract:** BRIEF-8-contracts.md §1–§4, Amendment 1 (A1–A9), and the orchestrator's 08:0x items (GM slots, no stash, the `effectiveTo` defect, reuse F's switch and role rules). All applied in the commit.

## Done when

| Brief 8 B "done when" | Status | Proof |
|---|---|---|
| An Association with its units, owners and quotas can be **created, read, amended and listed through the API** | **Done** | `POST/GET/PATCH /api/v1/admin/associations[/:id]`, `POST /:id/membership` (attach, detach, new quota schedule), `GET /:id/period-owners`. `association-api.test.ts` drives the real router, F's module switch, validation, controller and service (5 tests). |
| Quotas **provably sum to 10000** | **Done** | Enforced in the one writer (`changeMembership`) before writing, then re-proved from the stored rows after writing. Tests: one Unit, 4 uneven Units, 40 Units, thirds 3334+3333+3333 accepted, 3333×3 = 9999 refused, 9999 / 10001 / 0 / fractional / duplicate refused, the sum on every day across re-quotes, attaches and detaches; on a real mongod a refused schedule rolls back the whole transaction, and rows stored with no `effectiveTo` field still close. |
| **Architecture test passes with `assoc` in the register reading only core and platform** | **Done** | `npx vitest run src/architecture`: **69/69** (base 55 + 14: 11 negative, 3 on-disk). The on-disk test proves every model and import of every assoc-mapped file is assoc, core or platform (stricter than ADR-041(c), which also allows books, stock, hr). |
| The hard part: a Unit whose ownership changes mid-period, `WHOLE_PERIOD` / `PRO_RATA` | **Done** | Pure core `ownersForPeriod` (exact integer weights, no division) + `periodOwnersForAssociation` for C. 20 pure tests, 4 service tests on a sale, 1 real-mongod test with the sale made by the core Ownership service. |

**Not built (out of B's scope or deliberately deferred):** no delete endpoint (brief asks create/read/amend/list); no Unit-level per-Company module switch (F's switch is global, see below); no voting weights or governance (deferred by the brief).

## What was built

- **`Association`** (`assoc_associations`): id, companyId, propertyId?, name, `periodApportionment` (`PeriodApportionment` enum: WHOLE_PERIOD | PRO_RATA, default WHOLE_PERIOD), `moneyAccountId?` (A7), isDeleted, timestamps.
- **`AssocUnit`** (`assoc_units`), the role table on core `Unit`: companyId, associationId, unitId, effectiveFrom, effectiveTo?, attachedById?, detachedById?. **Attach and detach go through section F's core role service** (`attachUnitRole` / `detachUnitRole`, kind `ASSOC_UNIT`): one open period per Unit across every Association, no overlap with a closed period, never deleted, and a `ROLE_ATTACHED` / `ROLE_DETACHED` Unit Event (module `assoc`) in the same transaction. Re-attach is a new row.
- **`ParticipationQuota`** (`assoc_quotas`): companyId, associationId, unitId, `basisPoints Int`, `version`, effectiveFrom, effectiveTo?. Every membership or quota change writes a **new schedule version** covering exactly the Units attached that day and summing to exactly 10000; the previous version's rows get effectiveTo once and are never otherwise touched. Changes only move forward.
- **Owners** are core Persons through core `Ownership` (`personId`, `ownerShare`). No owner table; assoc writes neither Ownership nor Person.
- All references outside assoc are plain `String @db.ObjectId` with no `@relation` (A3); `mirror-snapshot.json` untouched. Unit is read with an explicit select of physical fields only (`id, unitNumber, floorNumber, buildingId, propertyId`).
- **Open rows on MongoDB:** every create writes `effectiveTo: null` explicitly, and every open-row query uses the codebase convention `OR: [{ effectiveTo: null }, { effectiveTo: { isSet: false } }]` (books.service.ts).

### The interface for section C (and step 8)

`src/areas/core/ownership-period.ts` (core, pure):

```ts
ownersForPeriod(ownerships: OwnershipSpanForPeriod[], period: { start: Date; end: Date /* both inclusive */ }, mode: "WHOLE_PERIOD" | "PRO_RATA")
  -> { mode, daysInPeriod, denominator /* = days x 10000 */, owners: { personId, weight, days, ownershipIds }[], unassignedWeight,
       issues: { kind: "UNOWNED" | "SHARES_NOT_WHOLE" | "NO_PERSON", fromDay, toDay, shareSum, ownershipIds }[] }
```

- A Person's fraction of the Unit's share is `weight / denominator`, both integers; `sum(weights) + unassignedWeight === denominator` always. C passes `owners.map(o => ({ key: o.personId, weight: o.weight }))` to `apportionLargestRemainder`.
- `src/areas/assoc/association.service.ts` `periodOwnersForAssociation(db, companyId, associationId, period)` returns, per Unit in force on the period's first day, `{ unitId, quotaBasisPoints, result }` with the Association's setting applied. Also `GET /admin/associations/:id/period-owners?periodStart=&periodEnd=`.
- The day rule is pm's (`ownershipHeldOn`, `owner-invoice-rules.ts`): UTC `YYYY-MM-DD` day key, an Ownership ending on a day belongs to the next Owner, inactive-without-end covers nothing. `ownership-day-rule-agrees.test.ts` checks core and pm agree on 1,680 combinations, so WHOLE_PERIOD means the same thing in both Modules.
- Why core: ADR-046 wants one answer for assoc and step 8's Mandate (pm). pm may not read assoc; both may read core.

### Layer 1, the module switch

No module switch or Entitlement store exists (step 12). I first wrote an ADR-043-shaped gate; when F's landed I **deleted mine and took F's** (`src/middlewares/module-switch.ts`, `requireModule("assoc")`, `ENABLED_MODULES`), copied byte-identical so integration merges it once. Layers 2–4 are the existing `authenticate`, `requireWritableCompany`, `authorize(ADMIN)` on `/admin`, and Company-scoped queries.

## Reuse table (R5)

| Kind | File | Lines | How |
|---|---|---|---|
| Reused unchanged | `src/areas/core/ownership.service.ts` | 96 | `openOwnership` writes every Ownership in the tests; `OWNER_SHARE_WHOLE` |
| Reused unchanged | `src/areas/core/person.service.ts` | 148 | owners' Persons (via `ensureOwnerPerson`); read for names |
| Reused unchanged | `src/areas/core/unit-history.service.ts` (base part) + `unit-history-rules.ts` | 197 + 239 | Ownership Unit Events via openOwnership |
| Reused unchanged | `src/lib/prisma.ts`, `src/lib/prisma-client-options.ts` | 34 + ~35 | the client and its options (R4) |
| Reused unchanged | `src/utils/errors.ts`, `company-context.ts`, `logger.ts` | 60 + 10 + 204 | |
| Reused unchanged | `src/middlewares/auth.ts`, `company-access.ts` | 298 + 29 | inherited from the `/admin` mount |
| Reused from F (byte-identical copy) | `src/middlewares/module-switch.ts` | 36 | the assoc gate |
| Reused from F (byte-identical copy) | `src/areas/core/unit-roles.ts`, `unit-role.service.ts`, `recordUnitRoleChange` in `unit-history.service.ts`, the 2 `UnitEventType` values | 81 + 62 + 53 + 7 | AssocUnit attach/detach and its Unit Events |
| Reused unchanged (tests) | `src/test-support/fake-prisma.ts`; architecture `checkCode`, `analyseSource`, `checkSchema`; the golden-master harness | 735 + 446 | |
| Extended | `src/lib/audit-logger.ts` | +1 | `EntityType.ASSOCIATION`; the controller audits through `AuditLogger` (A4) |
| Extended | `src/routes/admin/index.ts` | +4 | mounts `/associations` |
| Extended | `prisma/schema.prisma` | +81 | section B block: 1 enum, 3 models |
| Extended | `src/architecture/area-register.ts`, `code-area-map.ts` | +7, +3 | marked section B blocks (A9) |
| Extended (tests) | `architecture.test.ts`, `architecture-negative.test.ts` | +53, +94 | |
| Lifted | none | 0 | No lift is B's in §2. pm's `ownershipHeldOn` stays where it is; see the core line below. |
| New (core) | `src/areas/core/ownership-period.ts` | 202 (≈90 code) | the period/owner function. It restates pm's 6-line day rule for many concurrent owners rather than lifting it (R3 gives B no lift); an agreement test pins the two. Step 8 should make pm call core's. |
| New (assoc) | `association.service.ts` 331, `quota-rules.ts` 57, `AssociationController.ts` 132, `AssociationValidation.ts` 45 | 565 | |
| New (root) | `src/routes/admin/association/Association.Routes.ts` | 24 | |
| New tests | `ownership-period.test.ts` 202, `ownership-day-rule-agrees.test.ts` 43, `association.service.test.ts` 277, `association.mongo.test.ts` 111, `assoc-single-writer.test.ts` 80, `association-api.test.ts` 136 | 849 | |

**Totals.** Reused unchanged (production): **1,350 lines** in 12 files, plus **239 lines reused from section F** (switch, role rules, role events). Extended: **+96 production lines** (schema 81, audit 1, mount 4, register and map 10). Lifted: **0**. New production: **791 lines**: 589 Association domain and HTTP (service, rules, controller, validation, router) and 202 the core period function. New tests: 849. My own module gate (106 lines) was deleted in favour of F's.

## Golden master and architecture

- **Baseline:** the orchestrator's `base-steps` (9043585, `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts --from-seed t2-seed`) and seed `t2-seed`, copied into the worktree.
- **Candidate 1** (mid-work, own gate): 31/31 identical. **Candidate 2** (before F's reuse): 31/31 identical.
- **Candidate 3** failed inside the harness (a 20 s Prisma transaction expired under load; no compare). **Candidate 4, the committed tree `688b4b0`**, GM slot 1, 09:11–09:18: **31/31 files identical**, compare exit 0, leak check clean.
- **Architecture test:** 69/69. **`tsc --noEmit`:** clean.
- **Full vitest** (earlier tree, under load): 1056 passed, 4 failed, all timeouts on the saturated machine (2 pm tests at 5 s, my mongo test). Each re-run alone: passes. The final section run: 198 + 13 passed (the 13 re-run with one worker after load timeouts).

## Tests

- Pure period function (20): one owner; sale mid-period under both settings (WHOLE_PERIOD: seller owes all of March, buyer all of April; PRO_RATA: 10/31 and 21/31); sale on the first and last day; two changes in one period; time of day does not move the day; joint owners 3334/3333/3333 exact; 3333×3 refused as SHARES_NOT_WHOLE; half sold mid-period; UNOWNED, overlapping rows, NO_PERSON, soft-deleted and inactive rows, null ownerShare, bad input, a one-day period. Every case asserts `assigned + unassigned = denominator`.
- pm agreement (1 test over 1,680 combinations).
- Service on the in-memory client (18): the sum cases; re-quote writes version 2 and leaves version 1's basis points and start untouched; forward-only; attach/detach/re-attach history readable on every day, with the ROLE_ATTACHED/ROLE_DETACHED events; coverage refusals; one Association at a time, including a back-dated second one; Company and Property scoping; owners as core Persons across a sale; the mid-period sale under both settings, and switching the setting with no migration; list and amend.
- Real mongod (4, `ASSOC_MONGO_TEST_URL`, own `_test` DB): refused schedule leaves nothing; **rows with the `effectiveTo` field never written are still open, close, and the sum stays 10000** (the defect's test); thirds, re-quote, refused later change; mid-period sale through the core Ownership service under both settings, and a back-dated overlap refused.
- Single writer (3): nothing else writes AssocUnit or ParticipationQuota; the service never deletes; its only quota update is the close, its only role update sets effectiveTo and who.
- API (5): create, read, amend, change membership, list, period owners; 3333×3 refused with 400 and nothing written; validation; Company scope; the module switch (403 MODULE_DISABLED, nothing written).

## What I had to redo, and why

- **Amendment 1:** the audit call moved from `AuditLogController.createAuditLog` to `src/lib/audit-logger.ts` (A4); register and map lines put in marked blocks (A9). A2, A3, A7 were already met.
- **Orchestrator item 4:** my own module gate (`src/utils/module-use.ts`, `src/middlewares/module-access.ts`, 106 lines + 74 test lines) was deleted for F's `module-switch.ts`; my hand-written AssocUnit attach/detach and overlap check were replaced by F's `attachUnitRole` / `detachUnitRole`.
- **Orchestrator item 3 (the `effectiveTo` defect):** my real-mongod test had already caught the never-written field and I had added the explicit `effectiveTo: null`; I then added the `isSet` OR filter on every open-row query and a dedicated real-mongod test that strips the field and proves the schedule still closes.
- A real bug I found myself: "one Association at a time" first checked only open rows, so a Unit could join a second Association back-dated into the first's period. F's core rule now covers it; tested.

## RUN-DECISIONS

- B: `PeriodApportionment` and `ownersForPeriod` live in core, not assoc, so step 8's Mandate (pm) can use the same enum and function.
- B: the period convention is pm's: both days inclusive, UTC day key, an Ownership ending on a day belongs to the next Owner.
- B: a null `ownerShare` (not yet backfilled) counts as 10000, the value step 6 backfills.
- B: overlapping Ownerships whose shares do not sum to 10000 are reported (`SHARES_NOT_WHOLE`), not resolved by pm's "latest wins".
- B: a quota is a whole number of basis points from 1 to 10000 (no zero quotas).
- B: a membership or quota change always writes a complete new schedule version; old rows are closed once via effectiveTo, never otherwise edited.
- B: changes only move forward; a same-day replacement is allowed and leaves a zero-length closed schedule in history.
- B: a Unit is in at most one Association at a time (F's core role rule, applied across Associations); if the Association has a Property, its Units must be on it.
- B: effective dates are stored as the UTC midnight of the day given.
- B: the module gate is F's `requireModule("assoc")` (`ENABLED_MODULES`), not a per-Company switch.
- B: no delete endpoint.

## Round 6 candidates

1. **Money: a Unit with no Owner on the period's first day under WHOLE_PERIOD** (a first sale mid-period, or a new build). *Options:* (a) nobody owes that period, reported UNOWNED; (b) the first Owner in the period owes the whole period; (c) PRO_RATA for that period. *Default:* (a): the function charges nobody and reports it; C should hold or refuse that Unit's levy rather than drop it. *If wrong:* (b) is a few lines in the WHOLE_PERIOD branch; levies already issued would need correction documents.
2. **Money: a quota schedule change in the middle of a levy period.** *Options:* (a) the schedule in force on the period's first day governs the whole period; (b) pro-rate quotas by day. *Default:* (a), in `periodOwnersForAssociation`, matching WHOLE_PERIOD; a Unit that joins mid-period pays from the next period. *If wrong:* (b) needs C's levy run to split the budget by schedule segments first; my function is called per segment unchanged.
3. **User-visible: the assoc switch is global (`ENABLED_MODULES`), not per Company** (F's choice, reused). Turning assoc on for one client turns it on for all. *Default:* F's. *If wrong:* `isModuleEnabled` already receives `companyId`; a per-Company list is a change inside that one function.

## What in the brief is wrong

- **"Reuse ... entitlements and per-company module switches"**: there are none in the code (step 12). F built the smallest switch; B reuses it.
- **"assoc in the register reading only core and platform"** is stricter than ADR-041(c) and the contract: §3 makes B add `moneyAccountId`, an assoc → books implied link the rule allows. The test proves assoc **code** reads only core and platform; the schema has that one books link.
- **"Follow the `period_apportionment` field on the Mandate"**: the Mandate does not exist (contract §1.2). Put on Association, same enum, function in core so the Mandate can share it.
- **Contract §3 named F's model `InventoryItem`**, which already exists in stock (A1 renamed it).
- **For every section with an effective-dated table:** Prisma on MongoDB does not match a never-written field with `effectiveTo: null`. Use the `isSet` OR filter.

## Files

All under `C:\dev\sukaan-wt\b8-b`: `prisma/schema.prisma` (section B block at the end; F's two UnitEvent enum values copied), `src/areas/core/ownership-period.ts`, `src/areas/assoc/association.service.ts`, `src/areas/assoc/quota-rules.ts`, `src/controller/admin/association/AssociationController.ts`, `src/validation/admin/association/AssociationValidation.ts`, `src/routes/admin/association/Association.Routes.ts`, the F copies (`src/middlewares/module-switch.ts`, `src/areas/core/unit-roles.ts`, `unit-role.service.ts`, `unit-history.service.ts`), and the tests above. GM outputs in `golden-master-out/b8b-c1`…`b8b-c3` (git-ignored).
