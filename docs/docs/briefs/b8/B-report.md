# Brief 8, section B: the role table and the owners register

**Branch:** `spike/b8-b-assoc-register` (sukaan-api), from `spike/three-lines-base` @ `9043585`. **Tip:** `__TIP__` (pushed).
**Worktree:** `C:\dev\sukaan-wt\b8-b`. **Mongod:** 127.0.0.1:27141, dbpath `C:\dev\sukaan-wt\.mongo-b8-b` (stopped at the end).
**Contract:** BRIEF-8-contracts.md §1–§4 and Amendment 1 (A1–A9), applied before the first commit.

## Done when

| Brief 8 B "done when" | Status | Proof |
|---|---|---|
| An Association with its units, owners and quotas can be **created, read, amended and listed through the API** | **Done** | `POST/GET/PATCH /api/v1/admin/associations[/:id]`, `POST /:id/membership`, `GET /:id/period-owners`. `src/controller/admin/association/association-api.test.ts` drives the real router, module gate, validation, controller and service (5 tests). |
| Quotas **provably sum to 10000** | **Done** | Enforced in the one writer (`changeMembership`) before writing, then re-proved from the stored rows after writing. Tests: one Unit, 4 uneven Units, 40 Units, thirds 3334+3333+3333 accepted, 3333×3 = 9999 refused, 9999 / 10001 / 0 / fractional / duplicate refused, every day across re-quotes, attaches and detaches; and on a real mongod a refused schedule rolls back the whole transaction. |
| **Architecture test passes with `assoc` in the register reading only core and platform** | **Done** | `npx vitest run src/architecture`: __ARCH__. New on-disk test proves every model and import of every assoc-mapped file is assoc, core or platform (stricter than ADR-041(c), which also allows books, stock, hr); 11 new negative tests. |
| The hard part: a Unit whose ownership changes mid-period, under `WHOLE_PERIOD` and `PRO_RATA` | **Done** | Pure core function `ownersForPeriod` (exact integer weights, no division) + `periodOwnersForAssociation` for section C. Tests on the pure function (20), the in-memory service (4 on the sale) and a real mongod (sale via the core Ownership service). |

## What was built

- **`Association`** (`assoc_associations`): id, companyId, propertyId?, name, `periodApportionment` (`PeriodApportionment`: WHOLE_PERIOD | PRO_RATA, default WHOLE_PERIOD), `moneyAccountId?` (books money Account, contract §3 / A7), isDeleted, timestamps.
- **`AssocUnit`** (`assoc_units`), the role table on core `Unit`: companyId, associationId, unitId, effectiveFrom, effectiveTo?, attachedById?, detachedById?. Attach = new row; detach = effectiveTo set once; re-attach = a new row. Never deleted; the Unit is never written.
- **`ParticipationQuota`** (`assoc_quotas`): companyId, associationId, unitId, `basisPoints Int`, `version`, effectiveFrom, effectiveTo?. Every membership or quota change writes a **new schedule version** covering exactly the Units attached that day, summing to exactly 10000; the previous version's rows get effectiveTo once and are otherwise never touched. Changes only move forward.
- **Owners** are core Persons reached through core `Ownership` (`personId`, `ownerShare`). There is no owner table; assoc writes neither Ownership nor Person.
- All cross-area references are plain `String @db.ObjectId` scalars with no `@relation` (A3): no mirror list added, `mirror-snapshot.json` untouched. Unit is read with an explicit select of physical fields only (`id, unitNumber, floorNumber, buildingId, propertyId`).

### The interface for section C (and step 8)

`src/areas/core/ownership-period.ts` (core, pure):

```ts
ownersForPeriod(ownerships: OwnershipSpanForPeriod[], period: { start: Date; end: Date /* both inclusive */ }, mode: "WHOLE_PERIOD" | "PRO_RATA")
  -> { mode, daysInPeriod, denominator /* = days x 10000 */, owners: { personId, weight, days, ownershipIds }[], unassignedWeight, issues: { kind: "UNOWNED" | "SHARES_NOT_WHOLE" | "NO_PERSON", fromDay, toDay, shareSum, ownershipIds }[] }
```

- A Person's fraction of the Unit's share is `weight / denominator`, both integers; `sum(weights) + unassignedWeight === denominator` always. C passes `owners.map(o => ({ key: o.personId, weight: o.weight }))` to its `apportionLargestRemainder`.
- `src/areas/assoc/association.service.ts` `periodOwnersForAssociation(db, companyId, associationId, period)` returns, per Unit in force on the period's first day, `{ unitId, quotaBasisPoints, result }` with the Association's setting applied. Also exposed at `GET /admin/associations/:id/period-owners?periodStart=&periodEnd=`.
- The day rule is pm's (`ownershipHeldOn` in `owner-invoice-rules.ts`): UTC `YYYY-MM-DD` day key, an Ownership ending on a day belongs to the next Owner, inactive-without-end covers nothing. `ownership-day-rule-agrees.test.ts` checks core and pm agree on 1,680 combinations, so WHOLE_PERIOD means the same thing in both Modules.
- Why core and not assoc: ADR-046 wants one answer for assoc and for step 8's Mandate (pm). pm may not read assoc, so the only place both can read is core.

### The module switch (layer 1)

There is **no Entitlement store or per-company module switch in the code** (step 12; checked every branch). So, smallest lawful option, ADR-043's shape: `src/utils/module-use.ts` (platform, mapped) holds the one derived Current Use function (`currentUseOf`, ADR-043's six statuses → full / read_only / none) and a pluggable `EntitlementSource`. The Phase 0 source: pm is active for every Company (ADR-027); assoc and sales are off unless platform staff list the Company in `MODULE_ENTITLEMENT_OVERRIDES` (deployment config: platform staff only, ADR-027). `src/middlewares/module-access.ts` `requireModule("assoc")` refuses `none` (403 `MODULE_NOT_ENTITLED`) and writes under `read_only` (403 `MODULE_READ_ONLY`). Step 12 replaces only the source. Layers 2–4 are the existing `authenticate`, `requireWritableCompany`, `authorize(ADMIN)` on `/admin`, and Company-scoped queries.

## Reuse table (R5)

| Kind | File | Lines | How |
|---|---|---|---|
| Reused unchanged | `src/areas/core/ownership.service.ts` | 96 | `openOwnership` writes every Ownership in the tests; `OWNER_SHARE_WHOLE` |
| Reused unchanged | `src/areas/core/person.service.ts` | 148 | Owners' Persons (via `ensureOwnerPerson` from openOwnership); read for names |
| Reused unchanged | `src/areas/core/unit-history.service.ts` + `unit-history-rules.ts` | 197 + 239 | Unit Events for ownership changes, via openOwnership |
| Reused unchanged | `src/lib/prisma.ts` | 34 | the client (R4: directly) |
| Reused unchanged | `src/utils/errors.ts` | 60 | NotFound / Validation / Conflict, mapped to 404/400/409 |
| Reused unchanged | `src/utils/company-context.ts` | 10 | `getCompanyIdOrRespond` |
| Reused unchanged | `src/utils/logger.ts` | 204 | controller errors |
| Reused unchanged | `src/middlewares/auth.ts`, `company-access.ts` | 298 + 29 | authenticate, authorize(ADMIN), requireWritableCompany (inherited from the `/admin` mount) |
| Reused unchanged | `src/test-support/fake-prisma.ts`; architecture `checkCode`, `analyseSource`, `checkSchema`; golden-master harness | 735 + 446 | tests |
| Extended | `src/lib/audit-logger.ts` | +1 (383) | `EntityType.ASSOCIATION`; the controller audits through `AuditLogger` (A4) |
| Extended | `src/routes/admin/index.ts` | +4 | mounts `/associations` |
| Extended | `prisma/schema.prisma` | +81 | section B block: 1 enum, 3 models |
| Extended | `src/architecture/area-register.ts`, `code-area-map.ts` | +7, +6 | marked section B blocks (A9) |
| Extended | `src/architecture/architecture.test.ts`, `architecture-negative.test.ts` | +53, +95 | assoc reads-only-core-and-platform test; 11 negative tests |
| Lifted | none | 0 | No lift is B's in §2. pm's `ownershipHeldOn` was **not** moved: see the next line. |
| New (core) | `src/areas/core/ownership-period.ts` | 202 (≈90 code) | the period/owner function. It restates pm's 6-line day rule for many concurrent owners rather than lifting it, because R3 gives B no lift; the agreement test pins the two together. Round 6 / step 8 should make pm call core's. |
| New (assoc) | `src/areas/assoc/association.service.ts` | 316 | the one writer; reads |
| New (assoc) | `src/areas/assoc/quota-rules.ts` | 57 | pure sum rule |
| New (assoc) | `src/controller/admin/association/AssociationController.ts` | 132 | six handlers |
| New (assoc) | `src/validation/admin/association/AssociationValidation.ts` | 45 | zod |
| New (root) | `src/routes/admin/association/Association.Routes.ts` | 24 | router |
| New (platform) | `src/utils/module-use.ts`, `src/middlewares/module-access.ts` | 69 + 37 | layer-1 gate (none existed) |
| New tests | `ownership-period.test.ts` 202, `ownership-day-rule-agrees.test.ts` 43, `association.service.test.ts` 270, `association.mongo.test.ts` 85, `assoc-single-writer.test.ts` 78, `association-api.test.ts` 139, `module-use.test.ts` 74 | 891 | |

**Totals.** Reused unchanged (production): **1,315 lines** in 11 files. Extended: **+99 production lines** (schema 81, audit enum 1, route mount 4, register and map 13) and +148 test lines. Lifted: **0**. New production: **882 lines**, of which 576 are the Association domain (service, rules, controller, validation, router), 202 the core period function and 106 the platform module gate that did not exist. New tests: 891.

## Golden master and architecture

- **Baseline:** the orchestrator's `base-steps` (9043585, `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts --from-seed t2-seed`), copied into the worktree; seed `t2-seed` copied too.
- **Candidate 1** (mid-work tree): **31/31 identical**, exit 0.
- **Candidate 2** (the committed tree): __GM2__.
- **Architecture test:** __ARCH__.
- **`tsc --noEmit`:** clean.
- **Full vitest:** __FULL__.

## Tests

- Pure period function (`src/areas/core/ownership-period.test.ts`, 20): one owner; sale mid-period under both settings (WHOLE_PERIOD: seller owes all of March, buyer all of April; PRO_RATA: 10/31 and 21/31); sale on the first and last day; two changes in one period; time-of-day does not move the day; joint owners 3334/3333/3333 exact; 3333×3 refused as SHARES_NOT_WHOLE; half sold mid-period; UNOWNED, overlapping rows, NO_PERSON, soft-deleted and inactive rows, null ownerShare, bad input, a one-day period. Every case asserts `assigned + unassigned = denominator`.
- pm agreement (`ownership-day-rule-agrees.test.ts`, 1 over 1,680 combinations).
- Service (`association.service.test.ts`, 18): the sum cases above; re-quote writes version 2 and leaves version 1's basis points and start untouched; forward-only; attach/detach/re-attach history readable on every day; quota-coverage refusals; one Association at a time (including a back-dated second one); Company and Property scoping; owners shown as core Persons across a sale; the mid-period sale under both settings and switching the setting with no migration; list/amend.
- Real mongod (`association.mongo.test.ts`, 3, `ASSOC_MONGO_TEST_URL`, own `_test` DB): refused schedule leaves nothing in a real transaction; thirds, re-quote and a refused later change; mid-period sale through the core Ownership service under both settings.
- Single writer (`assoc-single-writer.test.ts`, 3): nothing else writes AssocUnit or ParticipationQuota; the service never deletes, and its only quota update is the close.
- API (`association-api.test.ts`, 5) and module gate (`module-use.test.ts`, 12).

## Found and fixed on the way (recorded because it affects other sections)

- **Prisma on MongoDB: `where: { effectiveTo: null }` does not match a field that was never written.** The in-memory client hid it; the real-mongod test caught it ("Unit not attached" on real data). Every create now writes `effectiveTo: null` explicitly. **Every section with an effective-dated role table (F's SalesInventoryItem and RentalUnit, I's handover) will hit the same trap** if it queries open rows with `effectiveTo: null`.
- "One Association at a time" first checked only open rows, so a Unit could join a second Association back-dated into the first's period. It now refuses any overlap.
- Amendment 1 forced: the audit call moved from `AuditLogController.createAuditLog` to `src/lib/audit-logger.ts` (A4); the register and map lines were wrapped in marked blocks (A9). A2 and A3 were already met.

## RUN-DECISIONS

- B: no module switch exists, so layer 1 is ADR-043's derived Current Use function with a Phase 0 source (pm active for all, ADR-027; assoc/sales via the `MODULE_ENTITLEMENT_OVERRIDES` deployment list); step 12 swaps the source only.
- B: `PeriodApportionment` and `ownersForPeriod` live in core, not assoc, so step 8's Mandate (pm) can use the same enum and function (pm may not read assoc).
- B: the period convention is pm's: both days inclusive, UTC day key, an Ownership ending on a day belongs to the next Owner.
- B: a null `ownerShare` (not yet backfilled) counts as 10000, the value step 6 backfills.
- B: overlapping Ownerships whose shares do not sum to 10000 are reported (`SHARES_NOT_WHOLE`), not resolved by pm's "latest wins".
- B: a quota is a whole number of basis points from 1 to 10000 (no zero quotas).
- B: a membership or quota change always writes a complete new schedule version; the old rows are closed with effectiveTo once (the contract's `effectiveTo?`), never otherwise edited.
- B: quota and membership changes only move forward (not before the schedule in force); a same-day replacement is allowed and leaves a zero-length closed schedule in history.
- B: a Unit is in at most one Association at a time; if the Association has a Property, its Units must be on it.
- B: effective dates are stored as the UTC midnight of the day given.
- B: no Unit Event ("Joined Association") is written: that needs a new UnitEventType and a new source kind in core's history rules, which F and I may also touch; the role table is the history for now.
- B: no delete endpoint (the brief asks for create, read, amend, list).

## Round 6 candidates

1. **Money: a Unit with no Owner on the period's first day under WHOLE_PERIOD** (a first sale mid-period, or a new-build). *Options:* (a) nobody owes that period, reported as UNOWNED; (b) the first Owner in the period owes the whole period; (c) treat as PRO_RATA for that period. *Default followed:* (a), the function reports it and charges nobody; C should refuse or hold that Unit's levy rather than drop it. *If wrong:* (b) is a few lines in `ownersForPeriod` for the WHOLE_PERIOD branch; levies already issued for such periods would need a correction document.
2. **Money: a quota schedule change in the middle of a levy period.** *Options:* (a) the schedule in force on the period's first day governs the whole period; (b) quotas pro-rated by day. *Default followed:* (a) in `periodOwnersForAssociation`, matching WHOLE_PERIOD. A Unit that joins mid-period pays from the next period. *If wrong:* (b) needs the levy run (C) to split the budget by schedule segments first; my function would take the period per segment unchanged.
3. **Contradicts the brief, user-visible later:** the brief says to reuse "entitlements and per-company module switches"; neither exists (ADR-043/step 12). The stand-in is a deployment list. *If wrong:* build the minimal ADR-043 Entitlement + EntitlementChange in platform now; only `phase0EntitlementSource` changes.

## What in the brief is wrong

- **"Reuse ... entitlements and per-company module switches"**: there are none in the code. The only per-Company switch is the whole-Company read-only lock (PM's switch-off per ADR-027). The Entitlement store is reserved for step 12.
- **"assoc in the register reading only core and platform"** is stricter than the rule and than the contract: ADR-041(c) lets assoc read books, and contract §3 makes B add `moneyAccountId`, an implied assoc → books link. The code test proves assoc **code** reads only core and platform; the schema has that one books link, which the rule allows.
- **"Follow the `period_apportionment` field on the Mandate"**: the Mandate does not exist (contract §1.2). Put on Association instead, same enum, with the function in core so the Mandate can share it.
- **Contract §3 named F's model `InventoryItem`**, which already exists in stock (A1 has since renamed it).

## Files

All under `C:\dev\sukaan-wt\b8-b`: `prisma/schema.prisma` (section B block at the end), `src/areas/core/ownership-period.ts`, `src/areas/assoc/association.service.ts`, `src/areas/assoc/quota-rules.ts`, `src/controller/admin/association/AssociationController.ts`, `src/validation/admin/association/AssociationValidation.ts`, `src/routes/admin/association/Association.Routes.ts`, `src/utils/module-use.ts`, `src/middlewares/module-access.ts`, and the tests listed above. GM outputs in `golden-master-out/b8b-c1`, `b8b-c2` (git-ignored).
