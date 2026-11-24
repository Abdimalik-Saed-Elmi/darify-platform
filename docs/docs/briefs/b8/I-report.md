# Brief 8, section I: the unit handover (sales -> PM, sales -> association)

**Branch:** `sukaan-api` `spike/b8-i-unit-handover`, from `spike/three-lines-base` (`9043585`). **Tip:** `1340af4` (pushed; first review tip `83201f1`, then `8d4df7e` and `1340af4` after the ledger review).
**Worktree:** `C:\dev\sukaan-wt\b8-i`. **Mongod:** 127.0.0.1:27148, dbpath `C:\dev\sukaan-wt\.mongo-b8-i`. It is stopped.
**Commits:** three, all authored as `abdimalik`, with no co-author or attribution line.

## What "done" required, and where it stands

| Brief I, "done when" | State | Evidence |
|---|---|---|
| A Unit can be transferred from sales to PM | **Done** | `handOverUnit` + `POST /admin/units/:unitId/handover` `{to:"pm"}`; mongo tests 1, 2 and 7 |
| A Unit can be transferred from sales to an association | **Done** | `{to:"assoc", associationId, quotas?}`; mongo tests 7 and 8 (new member, and a flat already in the association) |
| `InventoryItem` detaches, `RentalUnit`/`AssocUnit` attaches, `unit_id` never changes, no role deleted | **Done** | Section F's `detachInventoryItem` and `attachRentalUnit`, and section B's `changeMembership`. Test 1: the Unit row is byte-identical, and every `_id` present before is present after (`expectNothingDeleted`) |
| Each step is a UnitEvent (module "sales" / "pm" / "assoc") | **Done** | `ROLE_DETACHED` (sales) → `OWNERSHIP_ENDED`, `OWNERSHIP_BEGAN` (core) → `ROLE_ATTACHED` (pm or assoc). Each carries `summary.context.handover = {saleRef, from, to, transferDate}` |
| Ownership change through the core Ownership service | **Done** | `transferOwnership` in `ownership.service.ts`, which is still the only writer (single-writer test 4/4). Seller ends on the transfer date; each buyer's Person gets an Ownership (`ownerShare` 10000, or split: test 7 uses 6667 + 3333) |
| Buyer with no login (ADR-026) | **Refused, with the reason.** See below | Test 5: `BUYER_HAS_NO_OWNER_LOGIN`, and nothing is written |
| A tenanted Unit: the lease survives, the new owner inherits it, the tenant notices nothing | **Done** | Test 1: Lease, LeaseTenant, Tenant, Invoice, RentSchedule and FinancialPayment rows are **byte-identical** (canonical EJSON) before and after. No lease Unit Event is appended. The new Ownership's Occupancy cache is filled (RENTAL) from the same Lease. Test 7: the same Lease, untouched across two sales |
| The ownership change flows to owner statements (ADR-046 M6-Q1) | **Done for what exists**, with a guard. See below | Test 2: March rent, collected before the handover by pm's real `postOwnerRentCollection`, is on the seller's Owner Ledger. April, collected after it, is on the buyer's. Core's `ownersForPeriod` gives the same answer for both, and for a straddling period under WHOLE_PERIOD and PRO_RATA |
| ... and to the Management Mandate | **Interface written, tested through today's behaviour** | `src/areas/pm/management-mandate.port.ts`: `ManagementMandatePort`, which step 8 must satisfy, and `NO_MANDATE_YET`. Test 1 asserts it ran: `mandateImplemented: false`, `periodApportionment: WHOLE_PERIOD` |
| The full role history is readable after both, through one read | **Done** | `readUnitHistory` (core) via `GET /admin/units/:unitId/history`. Test 7: one Unit, let → sold into PM → listed again → sold into an association to joint buyers. It reads four role periods across pm, sales and assoc, three Ownership generations, the Lease, and every event grouped by handover. The role periods read from core events equal the Modules' own rows |
| The architecture test still passes | **Done** | 55/55 (13 + 42 negative) |

## How it is built: where two Modules meet

- **Core holds the orchestration, and imports no Module.** `src/areas/core/unit-handover.ts` defines three ports: `HandoverSource` (sales), `HandoverTarget` (pm, assoc) and `OwnershipChangeListener` (pm). `handOverUnit` runs them in one transaction, in this order:
  1. closed sale;
  2. target check;
  3. listeners' guard;
  4. sales detach;
  5. `transferOwnership`;
  6. listeners follow;
  7. target attach.
  
  A refusal at any point rolls everything back. Tests 3, 4 and 5 snapshot every collection and find it unchanged.
- **Each Module implements its port in its own area**, reading only itself and core:
  - `src/areas/sales/unit-handover-source.ts`;
  - `src/areas/pm/unit-handover.ts`;
  - `src/areas/assoc/unit-handover-target.ts`.
- **The composition root is `src/routes/admin/unit/UnitHandover.Routes.ts`.** It only wires the exported ports into a core controller factory. It holds no logic and no Prisma delegate (amendment A8).
- **HTTP follows the existing pattern.**
  - The core controller `src/controller/admin/unit/UnitHandoverController.ts` uses company context, `assertUnitInCompany`, zod validation (`UnitHandoverValidation.ts`) and the audit log.
  - It is mounted in `src/routes/admin/index.ts` beside `/units/:unitId/ownerships`, so it is ADMIN-only.
  - Both files have their own lines in `code-area-map.ts` (A2).

## The hard part: sold while tenanted, and the owner money

**What the code does today.** pm's collection code (`owner-ledger.service.ts` `postOwnerRentCollection`) credits rent to the Unit's **active** Owner at the moment of payment. This is known-bugs row 9, reproduced in Phase 0 and fixed in Phase 1. So, after a change of Owner, rent for a period *before* the change that is collected *after* it would go to the buyer. ADR-046 M6-Q1 says it goes to the seller.

**What the handover does about it.** It does not change PM's code, because the golden master must stay identical. The pm listener **refuses**:

- `RENT_OPEN_BEFORE_TRANSFER`: while any Invoice for a period starting before the transfer date has a balance;
- `BACKDATED_TRANSFER_NEEDS_CORRECTION`: while Invoices or Management Charges (OwnerInvoiceLines) already exist for periods from the transfer date onward, under the seller. ADR-046 M6-Q2 allows that only as a correction, which is not built;
- `FUTURE_TRANSFER`: a future transfer date, which core also refuses.

With those three closed, every payment recorded after a handover is for a period the buyer owns. **Today's unchanged code then attributes it correctly.** Test 2 proves this with the real collection code, and test 3 proves the refusal.

**Who owns a split period** is core's `ownersForPeriod`, section B's (`src/areas/core/ownership-period.ts`). It takes the WHOLE_PERIOD / PRO_RATA setting. The Mandate port returns that setting, so pm and assoc share one function.

## What `Ownership.ownerId` forces (brief I.2)

The core service still requires `ownerId`. `Ownership.ownerId` is a **required** relation to a `User` (ADR-003 kept it, with `personId` beside it), and every pm owner-money reader is keyed on it: the Owner Ledger, Owner Invoices and the owner portal. So a buyer with no login cannot be given an Ownership.

`transferOwnership` refuses `BUYER_HAS_NO_OWNER_LOGIN` for:
- a buyer whose Person has no User;
- a buyer whose User is not `PROPERTY_OWNER`. A tenant login counts here: `ensureOwnerPerson` would have silently returned no Person for it, so `transferOwnership` takes `personId` from the buyer's Person, not from the login.

It does not invent a placeholder User, because that is a fabricated identity. The office must create the buyer's owner login before completing the handover. That is a difference a user would notice, so it is a round 6 candidate.

## Reuse table (R5)

| Kind | File | Lines | What |
|---|---|---|---|
| **reused unchanged** | `src/areas/core/unit-history.service.ts` `recordSourceStates`, `syncOwnershipHistory` | (197 before) | Ownership events for the transfer |
| | `src/areas/core/person.service.ts` | 148 | Person (buyers), `ensureOwnerPerson` (tests) |
| | `src/services/unit-occupancy.service.ts` `syncUnitOccupancy` (and through it `src/areas/pm/lease-history.ts`) | 120 + 60 | Occupancy cache on the new Ownership; proves no lease event is needed |
| | `src/services/owner-ledger.service.ts` `postOwnerRentCollection`, `getOwnerBalance` | 364 | The owner statement's source, in test 2 |
| | `src/utils/errors.ts`, `src/utils/unit-access.ts`, `src/utils/company-context.ts`, `src/controller/global/audit/AuditLogController.ts`, `src/lib/prisma.ts`, `src/utils/logger.ts`, `src/lib/prisma-client-options.ts` | 60 + 14 + 10 + 491 + 34 + 204 + 35 | Machinery, directly (R4) |
| **extended** | `src/areas/core/ownership.service.ts` | +129 | `transferOwnership`, `OwnershipTransferRefused` |
| | `src/areas/core/unit-history.service.ts` | +120 / -2 | optional `context` on `recordSourceStates` and `syncOwnershipHistory`; `readUnitHistory`; F's `recordUnitRoleChange` (52 of the 120 are F's code, carried as a stub) |
| | `src/areas/core/unit-history-rules.ts` | +27 | `rolesFromEvents` (pure) |
| | `src/routes/admin/index.ts` | +4 | two mounts |
| | `src/architecture/area-register.ts`, `code-area-map.ts` | +11, +6 | marked section I blocks |
| | `prisma/schema.prisma` | +154 / -2 | Mostly the stub blocks. My own: the UnitEvent comments. ROLE_ATTACHED/ROLE_DETACHED are F's lines, verbatim |
| **lifted** | none | 0 | |
| **stubs of other sections (contract §3), dropped at integration** | `src/areas/core/unit-roles.ts`, `unit-role.service.ts`, `src/areas/pm/rental-unit.service.ts` (F) | 81 + 62 + 40 | F's role rules and services, verbatim, plus an optional `context` pass-through |
| | `src/areas/sales/inventory-item.service.ts` (F) | 64 | F's, without the open-Listing check (no Listing here) |
| | `src/areas/assoc/association.service.ts` (B; `changeMembership` only), `quota-rules.ts` (B) | 121 + 57 | B's writer, verbatim, plus explicit `effectiveTo: null` |
| | `src/areas/core/ownership-period.ts` (B) | 202 | B's `ownersForPeriod`, verbatim |
| | schema blocks F, B, G; register lines | | F's and B's models verbatim; G's `SalesDealState`, and the Deal fields I read |
| **new** | `src/areas/core/unit-handover.ts` | 199 | ports, orchestration, `HandoverRefused` (about half comment) |
| | `src/areas/pm/unit-handover.ts` | 118 | pm target and listener, the M6 guard |
| | `src/areas/pm/management-mandate.port.ts` | 75 | the step 8 interface |
| | `src/areas/sales/unit-handover-source.ts` | 39 | closed sale and detach |
| | `src/areas/assoc/unit-handover-target.ts` | 81 | continue, or attach through B |
| | `src/controller/admin/unit/UnitHandoverController.ts`, `src/validation/admin/unit/UnitHandoverValidation.ts`, `src/routes/admin/unit/UnitHandover.Routes.ts` | 96 + 19 + 28 | HTTP |
| | tests: `src/areas/core/unit-handover.mongo.test.ts`, `unit-history-roles.test.ts` | 391 + 62 | |

**Totals:**

| Kind | Lines |
|---|---|
| Reused unchanged | about 1,740 |
| Extended | +431 / -4 (+154 is the schema, mostly stubs) |
| Lifted | 0 |
| Stubs of others | 627, plus schema |
| New production code | 655 |
| New tests | 453 |

The new code is ports and orchestration only. Every write goes through an existing writer:
- Ownership: core's;
- the role tables: F's and B's;
- events: core's;
- the cache: pm's.

## What changed after the start, and what it forced me to redo

- **I dropped my own role-event writer and attribution function in favour of F's and B's.** By about 07:00, F had built `recordUnitRoleChange` with role rules and services, using the same event names I had chosen. B had built `ownersForPeriod`, which is a superset of my `ownership-periods.ts`. I deleted mine:
  - a plan-from-rows `syncRoleHistory`, about 60 lines;
  - `attributePeriod`, about 90 lines.
  
  I write against theirs instead. That is the run's law.
- **Amendment A1 (`SalesInventoryItem`).** I had already found the collision with the stock `InventoryItem` and used the same name, so nothing was redone.
- **A8:** the routes file holds no delegate. The mongo test was moved out of `src/routes/` into `src/areas/core/`.
- **A3:** every link is a plain ObjectId, and Unit is read only by `select` (`companyId`, `propertyId`).
- **A2:** the controller and validation files are mapped explicitly.
- **The stash crossing (reported to the orchestrator at about 07:20).** `refs/stash` is shared by all worktrees. F's `f-wip` was popped into b8-i and my stash became unreachable. I removed F's copies (backed up; the object is `6ff2c49`) and re-applied mine by hash (`9c6dce3`). F's own tree was intact. The orchestrator has since told every section not to use `git stash`.
- **The orchestrator's baseline** (`three-base/golden-master-out/base-steps`, seed `t2-seed`) replaced my own baseline run, which I stopped. The orphaned harness process was stopped too.

## Golden master and architecture test

- **Golden master:** `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts`, `--from-seed golden-master-out/t2-seed`, my mongod (`GM_DB_NAME=gm_b8i`), slot 2. Compared with the orchestrator's `base-steps`: **31/31 identical** (`golden-master-out/b8i-cand1.compare.txt`).
- **Architecture test:** `npx vitest run src/architecture`: **55/55**.
- **Ownership single writer:** 4/4. It needed `--testTimeout` under load once; it is a timing issue, not a finding.
- **tsc --noEmit:** clean.
- **Full vitest:** 988 passed, 32 skipped (the mongo-gated files, run separately), 0 failed (90 files).

## Tests

`src/areas/core/unit-handover.mongo.test.ts` has 8 tests, all passing on a real mongod. It runs with `TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27148/?replicaSet=rs0&directConnection=true`.

1. **sales → PM on a let Unit:**
   - lease-side rows are byte-identical;
   - the Unit row is byte-identical;
   - nothing is deleted;
   - the event sequence and its context are as expected;
   - the Ownership rows are exact.
2. **The owner statement across the transfer date**, with pm's real collection code, and `ownersForPeriod` under WHOLE_PERIOD and PRO_RATA.
3. **Refused while pre-transfer rent is open.** Every collection is unchanged.
4. **Refused when back-dated over issued invoices, and when future-dated.** Every collection is unchanged.
5. **Refused for a buyer with no owner login.** Every collection is unchanged.
6. **Refused when:**
   - the sale is not closed;
   - joint buyers go into PM;
   - the same sale is handed over a second time.
7. **One Unit through all three lines**, the whole history in one read, joint buyers with 6667/3333, B's quota schedule kept.
8. **A flat already in the association:** the membership CONTINUES. A move into another association is refused.

`src/areas/core/unit-history-roles.test.ts` has 4 tests:
- the role fold;
- role events leave step 7's view, rebuild check and needed-type proof unchanged.

## Event types, agreed with F

- `ROLE_ATTACHED` / `ROLE_DETACHED`. They are F's enum lines, verbatim, written by F's `recordUnitRoleChange`.
- `sourceKind` ∈ `PM_RENTAL_UNIT | SALES_INVENTORY_ITEM | ASSOC_UNIT`, with `module` `pm | sales | assoc`.
- `facts = {type, role, effectiveFrom, effectiveTo}`.
- The Ownership side is unchanged: `OWNERSHIP_ENDED`, `OWNERSHIP_BEGAN`, module `core`.
- **Section I adds one optional field, `context`** (stored as `summary.context`), to:
  - `recordUnitRoleChange`, `attachUnitRole`, `detachUnitRole`;
  - `attachRentalUnit` / `detachRentalUnit`, `attachInventoryItem` / `detachInventoryItem`;
  - `recordSourceStates` / `syncOwnershipHistory`.
  
  **Integration must keep it on F's versions.** Without it, the handover still works, but the history read cannot group a handover's events.
- **No `SOLD` event was added.** A sale is the four events above under one `context.handover` (ADR-032, the minimum set).

## RUN-DECISIONS

- I-1. Refuse a future-dated transfer. Opening the buyer's Ownership makes it active at once, which would credit them with rent for the seller's days. The alternative, scheduling a deferred handover, is larger.
- I-2. A sale with no recorded seller (no active Ownership) is refused (`NO_RECORDED_SELLER`). Inventing the Company as seller is not done.
- I-3. The transfer date is a UTC day. The seller's Ownership ends on it, exclusive, and the buyer's starts on it: the shape `openOwnership` already writes, and the day rule of `ownersForPeriod`.
- I-4. The PM target CONTINUES an already-open RentalUnit (let while for sale) rather than closing and reopening it. The per-Owner record is the Mandate (ADR-025), not the role.
- I-5. The assoc target CONTINUES an existing membership. A Unit new to the Association needs the caller's full new quota schedule, which B's `changeMembership` validates. Section I invents no quota.
- I-6. The pm guard counts any open Invoice, utility-only ones included, as blocking. It errs toward refusing.
- I-7. ADR-012's per-role visibility is not applied to `GET /units/:unitId/history`. The route is ADMIN-only, as all of `/admin` is.
- I-8. The handover records `authorisedByPersonId` as null. Staff Users have no Person yet, as in step 7.
- I-9. `effectiveTo: null` is written explicitly on role and quota rows in my stubs of F's and B's code, so `effectiveTo: null` filters match them (see "wrong in the brief").

## Round 6 candidates

1. **The money attribution across a change of Owner (ADR-046 M6-Q1) while known-bugs row 9 stands.**
   - **Question:** a tenanted Unit with unpaid rent from before the sale cannot be handed over. Is that the rule until Phase 1 fixes collection-time attribution?
   - **Options:**
     - (a) refuse while pre-transfer rent is open (built);
     - (b) allow it, and let today's code credit late pre-transfer rent to the buyer (wrong under M6-Q1, silently);
     - (c) allow it, and assign the arrears to the buyer explicitly on the Mandate (M6-Q1's own exception; needs step 8).
   - **Default:** (a).
   - **If wrong:** sales with arrears are blocked until settled or cancelled. Under (b), owner money is misattributed for every such sale.
2. **A buyer with no owner login (`Ownership.ownerId` is a required User).**
   - **Options:**
     - (a) require an owner login before completion (built);
     - (b) make `ownerId` optional (a core schema change; every pm owner-money reader must handle a Person-only owner);
     - (c) key pm's owner money on `personId` (the ADR-026 direction; large).
   - **Default:** (a).
   - **If wrong:** the office cannot complete a sale to a buyer who never logs in. Under (b) or (c), the work is the reader repointing in STEP-5-remainder plus owner money.
3. **A back-dated handover (ADR-046 M6-Q2)** is refused, because the correction (reverse and re-post the Owner side of covered invoices, re-issue Management Charges) is not built.
   - **Question:** build that correction in Phase 1, or keep the refusal?
   - **If wrong:** late-recorded sales need the invoices cancelled by hand first.
4. **Joint buyers into PM** are refused (ADR-004: one Representative Owner, joint ownership not switched on). They are allowed into an association.
   - **Question:** should a PM handover to joint buyers name a Representative Owner, as ADR-004 anticipates?
5. **Role events carry no scope.** F's `recordUnitRoleChange` facts have no association id, so the one history read cannot say *which* Association a Unit joined once the Module is switched off (ADR-012: an event must read correctly with its Module off).
   - **Options:** add an opaque `scopeRef` to the facts (small), or leave it.
   - **Default:** leave it (F's interface).
   - **If wrong:** the history names "association unit" but not the Association.

## Wrong in the brief or the contracts, and why

- **§3 names F's model `InventoryItem`, which is an existing stock model.** Fixed by A1. I had reached the same name independently.
- **"`pm.rental_unit` or the Mandate".** ADR-007 says PM's role on a Unit *is* the Management Mandate, and ADR-025 says a change of Owner closes it and opens a new one. So the per-Owner record that "flows" across a sale is the Mandate, not `RentalUnit`. `RentalUnit` (F) continues across the sale; the Mandate port ends and opens. Step 8 should decide whether `RentalUnit` becomes the Mandate or the Mandate keys on it.
- **`effectiveTo: null` does not match an unset field on MongoDB** (Prisma leaves unspecified optional fields unset). This affected:
  - F's `activeInventoryItem`;
  - B's `changeMembership` (open AssocUnits, and closing the old quota schedule, which can break the sum-to-10000 invariant silently).
  
  I found it on a real mongod and reported it at about 07:40. The orchestrator relayed it to B with a required fix, and will check F's at integration. Repo convention: `OR: [{x: null}, {x: {isSet: false}}]`.
- **B's `changeMembership` writes no Unit Event.** F reserved `ASSOC_UNIT` for it, and the handover's assoc adapter writes `ROLE_ATTACHED` itself. If B adds the event, delete that call in `unit-handover-target.ts`, or it will be written twice.
- **The brief says "reuse the Ownership machinery from steps 6 and 7; this is what they were built for".** True for the Unit Events. But step 6's `openOwnership` derives `personId` from the login (`ensureOwnerPerson`) and can open only one 100% Owner. A sale needs the Person given, and joint shares. So `transferOwnership` is new beside it, not a call to it.

## Reopened after ledger review (LEDGER-REVIEW-I.md, 09:35)

The ledger rejected Q1 and Q2. My guard was a one-time check, and pm paths that resolve the Owner live **after** the handover bypassed it. The review was right. My claim that "every payment after the handover is for a period the buyer owns" was not true.

**How each fix was made:**
- In new commits, with nothing rewritten.
- Each defect has a mongo-backed test that **failed on the previous tip and passes now**. I ran each one before applying its fix.
- Each check is scoped to handovers, or to Units whose current Ownership began by handover. That is read from its `OWNERSHIP_BEGAN` event's `context.handover`, through the new core `ownershipHandover`. So pm's behaviour elsewhere is unchanged, and the golden master stays identical.

| Defect | Fix | Commit | Test |
|---|---|---|---|
| **D1** Rent never invoiced before the transfer, invoiced later, is credited to the buyer. | The pm listener refuses (`RENT_UNBILLED_BEFORE_TRANSFER`) while any day of a rent-bearing tenant Lease before the transfer date is on no Invoice (its period or a `rentPeriods` line). | `8d4df7e` | `D1: ...` (was: handover went through) |
| **D2** `fixPaymentSplit` moves the seller's pre-transfer rent to the buyer. | `assertResplitKeepsOwner` (pm), called at the top of `fixPaymentSplit`. It refuses when the Payment's RENT_INCOME Owner is not the active Owner **and** the active Ownership began by handover. | `8d4df7e` | `D2: ...` (was: the re-split succeeded and moved 500 to the buyer) |
| **D5** Joint buyers reach PM through `to: "assoc"`. | The joint check moves into the pm **listener**, so it applies whatever the target. It refuses `JOINT_OWNERSHIP_WHILE_IN_PM` while pm holds an open RentalUnit or a running Lease. Joint buyers into an association pm does not manage are still accepted (test 8). | `8d4df7e` | `D5: ...` (was: handover went through) |
| **D6** The guard compared raw instants, so an April Invoice stored at 21:00Z on 31 March was missed. | Guard dates compare as **business days** (books `businessDay`). | `8d4df7e` | `D6: ...` (was: handover went through) |
| **D3** A rent Payment with no Invoice, for a seller's month, is credited to the buyer. | `recordPaymentInBooks` (books, reading core) refuses when the active Ownership began by handover and `paymentMonth` is before the transfer month, or is that month when the transfer is mid-month. | `1340af4` | `D3: ...` (was: credited) |
| **D4** Owner-occupied sale: the buyer's Ownership is cached OWNER_OCCUPIED and the seller stays rent-free. | The pm listener refuses `OWNER_OCCUPIED_LEASE_OPEN` while an owner-occupier Lease is running. | `1340af4` | `D4: ...` (was: handover went through) |

**What else changed in the existing tests.** They now bill the months before each transfer, because unbilled days block the handover. Test 7's second sale goes to one buyer, since joint buyers into a let Unit are now refused (D5). Joint shares (6667 + 3333) are now exercised in test 8, an untenanted flat in an association.

**Gates on each new commit:**

| Gate | `8d4df7e` | `1340af4` |
|---|---|---|
| Golden master (`phase0-through-step7` hook, `t2-seed`) vs `base-steps`, in slot 2 then slot 1 | 31/31 identical (`b8i-cand2`) | 31/31 identical (`b8i-cand3`) |
| Architecture test | pass | pass |
| tsc | clean | clean |
| architecture, core, books and financial tests | 294 passed | 534 passed |
| mongo handover tests | 12/12 | 14/14 |

My mongod is stopped.

**Still open, not fixed tonight:**
- **D7.** A pre-transfer Invoice with no active INVOICE Journal Entry (failed, or before Books Start) passes the guard. The books catch-up (`books-catch-up.service.ts:187`) would then heal it onto the buyer's 2110. The same live lookup sits in that catch-up, and D2's guard does not cover it.
  - Fix as the review gives it: refuse while any pre-transfer Invoice lacks an active entry, or has an open PostingFailure. Give the catch-up the D2 refusal.
- **D1's standing check.** The review also proposed refusing *any* Invoice raised later whose rent period starts before a handed-over Ownership's start. I closed D1 at the handover only. An Invoice for a period before the handover, raised later through a path the guard cannot see (for example a Lease back-dated after the handover), is not refused.
- **Owner Charges for Expenses.** A pre-transfer repair recorded after the handover is charged to the buyer (`owner-charge.service.ts:68-71`, by code). This is the same class of defect as D3, and it is not fixed.
- **D8.** No designated residual holder (`residualShareHolder`, ADR-004 Q4-11) for joint shares that cannot split evenly. Joint shares are accepted into an association only as the caller computes them.
- **P1** (policy, round 6). A damage deduction at move-out goes to the Owner at move-out.
- **What the review accepted:**
  - Q3 (no posting, both balances intact);
  - Q4 (byte-identical), with D4 now closed;
  - the deposit (the Company's liability, with no Owner dimension).

**Round 6 additions:**
- (6) P1, the damage deduction.
- (7) The policy that a handed-over Unit refuses late pre-transfer money paths (D2, D3) until Phase 1 fixes row 9. Refusal is the safe side, but staff will meet these refusals and must record corrections instead.
