# Brief 9, section SW: the per-Company module switch

**Branch:** `spike/b9-sw-module-switch` on sukaan-api, from `spike/three-lines-integration` @ `9fad621`. Worktree `C:\dev\sukaan-wt\b9-sw`, port 27174, scripts and logs only in `C:\dev\sukaan-wt\.sw-scripts\`.

**Two sessions.** The first built the store, the four layers, the gate, the proof and the characterisation, and stopped at the API limit at about 13:53 with everything written, tsc clean, and nothing committed. The second (this one) resumed at about 14:05, took the tree as it stood, fixed two load-only test problems, added the map line, ran every gate, and committed. Nothing the first session wrote was discarded.

## 1. What was built

The contract (§2 SW and §4 amendment 1) asks for: capability keys; four layers each with its own refusal code; the Entitlement store as the source of truth, read on every request, separate from billing, with an append-only change log; a company-admin API that writes **user module access (layer 2) only**; `requireModule`'s shape kept; the proof; the handover gated; the PM characterisation.

### 1.1 The Entitlement store (ADR-043 in full; ADR-041(b))

`prisma/schema.prisma`, in the `// ----- brief 9 SW -----` block, three platform models (plain ObjectId scalars, no `@relation`, `platform_` collections):

| Model | Collection | Holds |
|---|---|---|
| `Entitlement` | `platform_entitlements` | one per Company per capability: `source` (`plan`, `add_on`, `trial`, `manual_override`, `grandfathered`), `status` (the six: `trial`, `active`, `past_due`, `read_only`, `suspended`, `archived`), `startsOn`, `endsOn?`, `trialEndsOn?`; unique on `(companyId, capability)` |
| `EntitlementChange` | `platform_entitlement_changes` | append-only: entitlement, before/after status and source, **actor** (`actorUserId`), **reason** (required), optional `paymentRef`, `at` |
| `UserModuleAccess` | `platform_user_module_access` | layer 2: `(userId, capability) -> granted`, who changed it and why |

Registered in `area-register.ts` (SW block) in `platform`, the area `RESERVED_PLACEMENTS` reserved for them.

- **Current Use is derived, never stored:** `src/areas/platform/entitlements/current-use.ts`, one pure function `currentUse(entitlement, at)`, the only one, called by every check (the gate, the service checks, the hidden-trace filters, the two admin views). ADR-043's table: `trial` full (read_only once `trialEndsOn` passes), `active` full, `past_due` full with `warning: "PAST_DUE"`, `read_only` read_only, `suspended` none, `archived` none; before `startsOn` none; on or after `endsOn` a full use lapses to read_only; **no row is none**. An unknown status fails closed.
- **Phase 0 writes only `active` and `read_only`** (`PHASE_0_WRITABLE_STATUSES`); `setEntitlement` refuses the other four. The four are defined, readable, and fixtures set them (the proof uses `suspended` and `archived`).
- **The one writer:** `src/areas/platform/entitlements/entitlement.service.ts` `setEntitlement`. Platform staff only (`GLOBAL_ADMIN`, refused in the service as well as by the route), capability key only (`assoc` or `sales`; `pm` refused: ADR-027), reason required, and the Entitlement and its `EntitlementChange` are written **in one `$transaction`** (tested: when the change row cannot be written the Entitlement is not changed). No cache: `companyCurrentUse` reads the row on every call.
- **Separate from billing:** nothing in `src/areas/platform/entitlements/**` reads a plan, a membership or a payment; billing will later call `setEntitlement` with a `paymentRef`.
- **The architecture rule** (contract §4: "no update/upsert/delete on EntitlementChange", in an SW block): `src/architecture/entitlement-change-append-only.test.ts`, its own file so GU's checker is untouched. It scans every `.ts` under `src` and `scripts`, tests included, for `entitlementChange.(update|updateMany|upsert|delete|deleteMany)` in dotted, `?.`, `!.` and computed-key forms, and for the raw collection name `platform_entitlement_changes` outside the area register; and it proves it is not vacuous (the writer does `create`) and that each forbidden form fails.

### 1.2 The four layers, each with its own refusal code

`src/areas/platform/access/access-refusal.ts` (imports nothing) and `src/areas/platform/access/module-access.ts` (imports only platform):

| Layer | Question | Decided by | Code | HTTP | Where it is raised |
|---|---|---|---|---|---|
| 0 | Is the Module released on this deployment? (`ENABLED_MODULES`, brief 8's switch) | the operator | `MODULE_DISABLED` | 403 | the gate (same code as layer 1: the user's action is the same) |
| 1 | Has this Company bought the Module, and may it use it now? (Current Use) | Sukaan, platform staff | `MODULE_DISABLED` (use none), `MODULE_READ_ONLY` (use read_only and the request writes) | 403 | the gate; `assertCompanyMayUse` for services and jobs |
| 2 | May this user enter the Module? | the Company's administrator | `MODULE_ACCESS_NOT_GRANTED` | 403 | the gate |
| 3 | What may this role do inside it? | role | `INSUFFICIENT_PERMISSIONS` | 403 | the gate (and `authorize()` before it, with the same code) |
| 4 | Which records may they see? | the Module's own service | `RECORD_NOT_IN_SCOPE` | 404 | **exported for AS and SA:** `RecordNotInScope`, `requireInScope(record, inScope, module)`, `accessRefusalBody` |

Every refusal body has one shape: `{ success: false, error, code, layer, module }`. Layer 1 keeps `MODULE_DISABLED` so brief 8's callers see no change. Layer 4 answers like a record that does not exist (Plan p.27); platform supplies only the type and code and imports no Module. AS writes assoc's check, SA writes sales'.

Layers are asked in order and each can only narrow the one above: `checkModuleAccess(module, actor, mode)` returns the first refusal (never throws), so the route gate, a service or a job decides how to answer. A missing Company id fails closed at layer 1.

### 1.3 The gate: `requireModule`'s shape kept

`src/middlewares/module-switch.ts` (SW owns it):

- `requireModule(module)` keeps its call shape; **no route file changed** to adopt the per-Company switch. It now asks layers 0 to 3 on every request, reading the store with no cache. A request is a read when its method is GET, HEAD or OPTIONS, a write otherwise.
- `isModuleEnabled(module, companyId, env)` stays **synchronous and unchanged** (layer 0 only: it cannot read the store). Its one caller is `src/areas/assoc/levy-arrears.service.ts:126` (AS's file, not edited by SW).
- `isModuleUsable(module, companyId, mode)` is the **async sibling** (layers 0 and 1, for services and jobs with no user). **Which callers move:** `levy-arrears.service.ts:126` should move to it (its call site already awaits; one line, AS's). Until it does, the arrears reminder job checks only that the deployment released assoc, not the Company's Entitlement: a Company whose assoc is `suspended` would still have reminders sent by the job. Round 7 candidate R7-SW-c below.
- `requireModulesFrom(pick)` for a route whose Modules depend on the request (the handover).
- Every gate carries `moduleGate` (the Modules it requires, or `"from-request"`), so the proof walks the real router and reads which routes are gated, rather than trusting a hand-kept list.

### 1.4 The two APIs

| Who | Route | Middleware on the way | Does |
|---|---|---|---|
| platform staff | `GET /api/v1/global/entitlements/companies/:companyId` | `authenticate`, `authorize(GLOBAL_ADMIN)` | each switched capability: Entitlement, Current Use, change log |
| platform staff | `PUT /api/v1/global/entitlements/companies/:companyId/:capability` | same | `setEntitlement` (status, source, dates, reason, paymentRef). **The only HTTP path that writes an Entitlement.** |
| Company admin | `GET /api/v1/admin/module-access` | `authenticate`, `requireWritableCompany`, `authorize(ADMIN)` | what the Company is entitled to and can use (no change log), and each staff user's access per Module |
| Company admin | `PUT /api/v1/admin/module-access/users/:userId/:capability` | same | grant or revoke (layer 2) for one of the Company's own ADMIN or MANAGER users; a grant is refused (`MODULE_DISABLED`, 403) while the Company's Current Use is none; a revoke is always allowed; audit-logged as `USER_MODULE_ACCESS` |

There is deliberately no admin route that writes an Entitlement (R7-SW-1 default (a); the proof probes three plausible URLs and all answer 404, and the store and log stay empty).

### 1.5 The surfaces teams forget

With Current Use **none**, the Company's PM-side screens that could show a trace of the Module hide it; with **read_only** they show it (ADR-008: data stays visible, nothing written):

| Surface | File (SW block) | Check |
|---|---|---|
| Cash & Bank Account by id, update, opening balance, delete | `src/controller/admin/financial/AccountController.ts` | `cashAndBankAccountVisible` on the row's `bookRef` (read for GET, write otherwise); not visible answers the existing 404 |
| Account statement report | `src/services/report/account-statement.service.ts` | `bookRowVisible`; not visible returns null (the controller's 404) |
| Ledger Account history, update, opening | `src/services/books/accounting.service.ts` | `ledgerAccountVisible` |
| Journal Entry detail | `src/services/books/accounting.service.ts` | `journalEntryVisible` |
| Audit log list and stats | `src/controller/admin/audit/AdminAuditController.ts` | `hiddenAuditEntityTypes` (catalogue: `ASSOCIATION`; `SALES_INVENTORY_ITEM`, `SALES_LISTING`) |
| Outbound message log | `src/controller/admin/message/OutboundMessageController.ts` | `hiddenSmsRelatedEntityTypes` on `relatedType` (`ASSOC_ASSOCIATION`) |
| SMS log | `src/controller/admin/sms/SmsAdminController.ts` | the same on the new `SmsMessage.relatedEntityType` |

`src/services/books/book-access.ts` (books, reads platform only) answers from the row's `bookRef` through the catalogue's `bookRefPrefix` (`assoc:`), and reads the store **only when the row has a `bookRef`**, so every PM row answers exactly as before (the golden master holds no `bookRef` row). A Book reference no catalogue row claims fails closed.

`SmsMessage.relatedEntityType` is the one field added to an existing model: at the end of the model with a `brief 9 SW` comment, written only when the sender names one, never set on older rows, hidden in `FROZEN_RESPONSE_OMIT` (SW's own key). Because Prisma on MongoDB drops never-written rows from `NOT: [{ field: { in } }]`, the filters use `optionalFieldNotIn` (`isSet: false` or null or `notIn`), measured on a real mongod in `hidden-traces.mongo.test.ts` (run on 27174 in this session: 2/2).

The module catalogue (`src/areas/platform/entitlements/catalogue.ts`) names the traces each Module writes, and `catalogue.test.ts` scans the Module's code and fails if it writes an audit entity type or SMS related type the catalogue does not list.

### 1.6 The handover (marked SW block)

`src/routes/admin/unit/UnitHandover.Routes.ts`: `requireModulesFrom((req) => handoverModules(req.body))`. The source is always sales (`salesHandoverSource`); the target is the body's `to`; `to === "assoc"` requires `["sales", "assoc"]`, anything else `["sales"]` (pm is not switched: ADR-027). Each must pass layers 0 to 3 for a write; the first refusal answers with its own code and `module`. B1's files are not touched.

## 2. The proof: assoc off reaches no association data by any route, report or export

`src/routes/admin/module-switch-proof.test.ts`, 23 tests, drives the **real** admin router (`src/routes/admin/index.ts`) with the real `authorize`, `requireWritableCompany` and module gates; only `authenticate` is stubbed (it sets `req.user` from a header) and the in-memory client stands in for prisma. **Every client access is recorded**, so "reaches no data" is measured: a refused request touches no assoc or sales delegate at all (the delegates are read from the area register). "assoc off" means Current Use none: no Entitlement row, `suspended` and `archived` are each run.

### 2.1 The enumeration

**Routes.** Read from the router itself (`src/test-support/express-routes.ts` rebuilds each path from Express 4's compiled regexp), not from a hand-kept list. 50 switched routes, each behind exactly its own Module's gate; every route the seven switched route files define is mounted; no other admin route carries a gate.

```
assoc  GET    /associations/:associationId/owners/:personId/statement
assoc  GET    /associations/:associationId/reconciliations
assoc  POST   /associations/:associationId/reconciliations
assoc  GET    /associations
assoc  POST   /associations
assoc  GET    /associations/:associationId
assoc  PATCH  /associations/:associationId
assoc  POST   /associations/:associationId/membership
assoc  GET    /associations/:associationId/period-owners
assoc  POST   /assoc/associations/:associationId/budgets
assoc  GET    /assoc/associations/:associationId/budgets
assoc  POST   /assoc/associations/:associationId/levy-runs
assoc  GET    /assoc/associations/:associationId/levies
assoc  GET    /associations/:associationId/levy-payments
assoc  POST   /associations/:associationId/levy-payments
assoc  POST   /associations/:associationId/levy-payments/:levyPaymentId/correct
assoc  GET    /associations/:associationId/arrears
assoc  POST   /associations/:associationId/arrears/send-reminders
sales  GET    /sales/units/:unitId/inventory-items
sales  POST   /sales/units/:unitId/inventory-item
sales  POST   /sales/units/:unitId/inventory-item/detach
sales  GET    /sales/listings
sales  POST   /sales/listings
sales  GET    /sales/listings/:listingId
sales  PATCH  /sales/listings/:listingId
sales  POST   /sales/listings/:listingId/state
sales  GET    /sales/deals
sales  POST   /sales/deals
sales  GET    /sales/deals/:dealId
sales  POST   /sales/deals/:dealId/reserve
sales  POST   /sales/deals/:dealId/withdraw
sales  POST   /sales/deals/:dealId/fall-through
sales  POST   /sales/deals/:dealId/forfeit
sales  POST   /sales/deals/:dealId/start-closing
sales  POST   /sales/deals/:dealId/close
sales  POST   /sales/deals/:dealId/documents
sales  GET    /sales/title/rules
sales  GET    /sales/title/units/:unitId/chain
sales  POST   /sales/title/units/:unitId/chain
sales  GET    /sales/title/chains/:chainId
sales  PATCH  /sales/title/chains/:chainId
sales  POST   /sales/title/chains/:chainId/links
sales  POST   /sales/title/chains/:chainId/evidence
sales  GET    /sales/title/chains/:chainId/completeness
sales  GET    /sales/title/deals/:dealId/double-sale
sales  POST   /sales/title/deals/:dealId/double-sale
sales  GET    /sales/title/holds
sales  GET    /sales/title/holds/:holdId
sales  GET    /sales/title/holds/:holdId/print
sales  POST   /sales/title/holds/:holdId/resolve
```

Plus, gated from the request: `POST /units/:unitId/handover` (sales, and assoc when `to` is assoc). Not gated, by ADR-012: `GET /units/:unitId/history`.

**Reports and exports.** Two static scans of `src` (the whole tree, including `src/services/report/**`, the files GU lists as unmapped, and every export and print route):

1. the only files outside `src/areas/{assoc,sales}/**` and their controllers that import assoc or sales code are the seven switched route files and `UnitHandover.Routes.ts` (the test asserts the exact list);
2. **no report, export or other file** outside those names an assoc or sales model delegate (`.association.`, `.levy.`, `.deal.`, `.listing.`, `.titleChain.`, ... with `find|count|aggregate|groupBy|create|update|upsert|delete`): the list of hits is empty.

So there is no report or export that reads an assoc or sales model: the enumeration of such report files is **empty**, and the "surfaces" that can leak are the by-id books screens and the platform logs in §1.5, which the proof then exercises. The one print route among the switched routes (`GET /sales/title/holds/:holdId/print`) is behind the sales gate like the rest.

### 2.2 The refusal at each layer (what the proof runs)

| Layer | Test | Result |
|---|---|---|
| 1, none | for each of no row, `suspended`, `archived`: all 50 routes answer `403 MODULE_DISABLED layer 1`, touch no assoc or sales delegate, and the body never contains the seeded association's name | passes |
| 1, per Module | with sales `active` and assoc none, only the 18 assoc routes refuse | passes |
| handover | source refused (`MODULE_DISABLED`, `module: "sales"`); with sales on, `to: "assoc"` refused with `module: "assoc"`, touching no assoc model; `to: "pm"` passes the gate and reaches the handler's own 400 | passes |
| ADR-012 | `GET /units/:unitId/history` answers 200 and still shows the assoc-written event | passes |
| 0 | assoc `active` but not in `ENABLED_MODULES`: `403 MODULE_DISABLED` | passes |
| surfaces, none | assoc `suspended`: the association's bank Account by id 404, its statement 404, its Ledger Account history and Journal Entry `success: false`, the audit list, audit stats, message log and SMS log carry no association trace; PM's own rows still show | passes |
| surfaces, read_only | the same eight show the data again; renaming the association's bank Account (PM's `PUT /financial/accounts/:id`) and its Ledger Account are refused and the name is unchanged | passes |
| residual | **tripwire:** the Cash & Bank **list** still names the association's bank account until AS's R6-E-1 `bookRef` filter lands; when it merges this test inverts | passes (documents the residual) |
| 1, read_only, both Modules | every GET passes the gate; every write answers `403 MODULE_READ_ONLY` and touches no Module delegate; a handover to an assoc target in read_only is refused as a write | passes |
| 2 | with both Modules active and the admin's access revoked: all 50 routes and the handover answer `403 MODULE_ACCESS_NOT_GRANTED layer 2`, touching nothing | passes |
| 2, the API | a grant for a Module the Company is not entitled to is refused `MODULE_DISABLED`; a grant within the Entitlement is 200; the view shows `assoc full`, `sales none` and no change log; three plausible Entitlement-writing admin URLs answer 404; the store and log are untouched | passes |
| 3 | a MANAGER let into both Modules answers `403 INSUFFICIENT_PERMISSIONS` on all 50 | passes |
| 4 | another Company's association, deal, listing, chain and hold each answer 404 with none of their data; `requireInScope` throws `RecordNotInScope` (404, layer 4) with the one-shape body | passes |

The same holds for sales: every layer-1, read-only and layer-2/3 case runs over the 32 sales routes as well as the 18 assoc ones.

The gate's unit tests (`src/middlewares/module-switch.test.ts`, 10) cover the same layers at the middleware, including: another Company's Entitlement does not open this one; a global admin with no Company id fails closed; the store is read on every request (a row changed between two calls changes the answer).

## 3. Characterisation: PM routes answer unchanged

`src/routes/admin/pm-routes-characterisation.test.ts`: drives **every admin route that is not assoc's, sales', the handover or the new module-access API** (430 routes) through the real admin router for a Company with no Entitlement rows, with a fixed clock, the in-memory client with sequential ids, no network (any socket to a non-loopback host is refused) and, now, no child process; and compares each status and body with the answers recorded by this same file on the base commit (`src/routes/admin/__fixtures__/pm-routes-at-9fad621.json`, 430 entries, statuses `200: 155, 400: 156, 404: 112, 409: 1, 500: 3, 503: 3`). It runs the sweep twice: with no Entitlement rows, and again with rows in the store (assoc `suspended`, sales `active`). Both: **0 differences**. The fixture was re-recorded on the base tree in the throwaway worktree with the final test file this session: byte-identical.

## 4. Gates

| Gate | Result |
|---|---|
| tsc | clean |
| architecture test, own tree | 86/86 (base 82 + SW's 4) |
| architecture test, **check-without-merge against GU's tip `b246a02`** (`.sw-scripts/gu-check.sh`: SW's tree as a dangling throwaway commit in `b9-sw-check`, `merge --no-commit --no-ff b246a02`, 0 conflicts, `prisma generate`, `vitest run src/architecture`, `merge --abort`, throwaway reset to `9fad621` with 0 changes) | **106/106** (GU's 102 + SW's 4). GU's three rules hold on SW's files: no module file imports `src/routes/**`; the two new route files re-export nothing; no routes file names a Prisma delegate. |
| vitest, full suite, final tree | **1317 passed, 69 skipped, 1 failed**: `src/areas/core/ownership-single-writer.test.ts` on a 5 s timeout under full-suite load (a base file, B1's area, not edited by SW; alone it passes in 1.6 s). The run before SW-RD-10: 1317 passed and the proof's static scan on the same 5 s timeout, which the fix removes. |
| golden master, port 27174, slot 1 (`.sw-scripts/gm-run.sh sw-1`, 14:24 to 14:29) | **31/31 identical** to `three-base/golden-master-out/base-steps`; slot released |
| `hidden-traces.mongo.test.ts` on 27174 | 2/2 |

**Commit:** `a6b5f86` on `spike/b9-sw-module-switch`, pushed to origin (38 files; author abdimalik, no co-author line; the gates above in the message). The worktree is clean. The repo config (`user.name`, `user.email`) was intact before and after.

## 5. RUN-DECISIONS

- **SW-RD-1.** Step 12's store is built early, on this spike. PM is neither gated nor backfilled: no `grandfathered` Entitlement is written, `pm` is in the catalogue but `switched: false`, and `setEntitlement` refuses `pm`.
- **SW-RD-2.** Brief 8's `ENABLED_MODULES` stays, as **layer 0**: whether this deployment has released the Module at all. No Entitlement row can switch on a Module the operator has not released; unset keeps every new Module off, as today. It answers with layer 1's code.
- **SW-RD-3.** ADR-043's "override" is not a separate field: a platform-staff decision is an Entitlement with `source: manual_override` and its own status and dates.
- **SW-RD-4.** With no `UserModuleAccess` row, the Company's ADMIN users may enter a Module (they are the administrator who decides layer 2, and every assoc and sales route is ADMIN-only today) and every other user may not. A row decides either way, so one admin can be kept out of one Module. Grants go to ADMIN and MANAGER logins only.
- **SW-RD-5.** The Company admin's module-access API is itself ungated: it must answer while a Module is off, so the admin can see why.
- **SW-RD-6.** "Reaches no data" extends to traces in platform records and books-by-id (§1.5) when Current Use is none, and those stay visible in read_only (ADR-008). The Module's existence is not hidden: `GET /admin/module-access` lists it with `currentUse: none` (ADR-008: shown locked, not hidden).
- **SW-RD-7.** A read is GET, HEAD or OPTIONS; everything else is a write.
- **SW-RD-8.** Layer 3 reuses `authorize()`'s code `INSUFFICIENT_PERMISSIONS`, so a role refusal has one code wherever it is raised; it is still distinct from layers 1, 2 and 4.
- **SW-RD-9.** `SmsMessage.relatedEntityType` is added (the message log already had `relatedType`); hidden in `FROZEN_RESPONSE_OMIT`.
- **SW-RD-10 (this session).** The characterisation also mocks `child_process.execSync` (the WhatsApp Web connect path spawns a PowerShell to kill stale browsers; under full-suite load that alone outran the 20 s request timeout and the route answered `timeout` instead of its recorded 400). Nothing in the recorded answer depends on it; the base re-record with the mocked file is byte-identical. And the proof's two static scans get a 120 s timeout (they read every source file; the 5 s default failed once under load).
- **SW-RD-11 (this session).** One `code-area-map.ts` line, `src/test-support/express-routes.ts -> platform`, in an SW block (contract §1); the other new files are `src/areas/platform/**`, `src/services/books/**` or under the composition root.
- **SW-RD-12.** One code commit rather than several: the pieces are one feature whose tests cross them (the proof needs the surfaces, the surfaces need the store), and the gates (golden master, GU check, full suite) are per commit, so one gated commit was both faster and safer after a crash had already zeroed the repo config once.

## 6. Round 7 candidates

- **R7-SW-1 (already filed, default (a) followed):** the platform writes the Entitlement; a Company admin grants its own users. Built that way.
- **R7-SW-a. Hiding a suspended Module's traces vs "shown locked, not hidden" (ADR-008).** The proof hides the association's audit rows, SMS and message rows and its Book's rows from PM's screens when Current Use is none, because the brief's requirement is "cannot reach association data by any route". ADR-008 says a suspended Module is shown locked, not hidden; here the Module is listed as locked but its traces are not shown. User-visible; against the letter of an ADR. If wrong: drop the `none` filters in §1.5 (seven marked blocks) and keep only the gate.
- **R7-SW-b. Layer 0 (`ENABLED_MODULES`) above the store.** The spec makes the store the one source of truth; today an operator setting still sits above it. Keeping it means a deployment can hold a Module back before any Company is sold it. Remove it once the PM backfill exists and every deployment's Entitlements are real? Against the spec's wording; user-visible only to the operator.
- **R7-SW-c. The arrears reminder job checks the deployment, not the Company (AS's file).** `levy-arrears.service.ts:126` keeps the synchronous `isModuleEnabled`; so a Company whose assoc is `suspended` or `read_only` still has levy reminders sent by the job. The move to `isModuleUsable("assoc", companyId, "write")` is one line in AS's file. Money-adjacent (reminders about money, not postings); real data.
- **R7-SW-d. The four statuses Phase 0 does not write.** `trial`, `past_due`, `suspended` and `archived` are defined and derived (and `trial` lapses to read_only, `past_due` keeps full use with a warning) but only fixtures can set them. When billing lands, who may write them, and does `past_due`'s warning surface to the user?
- **R7-SW-e. PM's by-id books screens answer 404, not a module refusal, for a switched-off Module's Book rows.** A PM admin opening an association bank account's URL with assoc off sees "Cash & Bank Account not found" rather than "This needs the Association Management module". Chosen because Plan p.27 says the record simply does not appear; user-visible wording.
- **R7-SW-f. The Cash & Bank list residual (AS's R6-E-1).** Until AS's `bookRef` filter merges, `GET /financial/accounts` still names the association's bank account with assoc off (by-id reads are refused). The tripwire test documents it and must be inverted at integration.

## 7. What in the brief is wrong, or needs a word

- **Brief E: "a company admin turns each module on and off per company."** Contradicts ADR-027, ADR-041(b) and the plan; amended by contract §4 to layer 2 only, filed as R7-SW-1. Built as amended.
- **Brief E: "four permission layers each with their own refusal code."** Layer 3's code is `INSUFFICIENT_PERMISSIONS`, the one `authorize()` already answers (SW-RD-8). It is distinct from the other three layers' codes, which is what the sentence needs, but not new.
- **The handover prompt's "expecting 102."** 102 is GU's count on GU's tree. SW adds four architecture tests (the append-only rule's three and the strip check in `architecture-negative.test.ts`), so the check-without-merge answers **106**, not 102. SA, with no new architecture tests, answered 102.
- **Contract §4: "enumerating every route that touches assoc or sales models (and the unmapped report files)."** No unmapped report file touches an assoc or sales model (static scan, §2.1); the enumeration of such report files is empty, and the proof asserts that it stays empty.
- **Contract §2 SW: `requireModule`'s call shape "so existing routes change minimally."** No route file changed at all for the switch; the only route edits are the handover's gate (required by §4) and the two new mounts.
- **Contract §1: "every new file outside `src/areas/**` and `src/services/books/**` gets an explicit `code-area-map.ts` line."** Two of SW's new files are route files, which the map itself exempts as the composition root (`CODE_UNCHECKED_GLOBS`), and GU's `load-repo.ts` excludes `src/test-support/**` from the checked set, so the one line SW adds for `express-routes.ts` is for the record, not for the checker.
- **ADR-043 names "the payment event" on every change.** On a platform-staff change there is none, so `paymentRef` is optional, as ADR-043's own bullet list has it ("an optional payment reference").

## 8. Files

Platform (new): `src/areas/platform/access/{access-refusal,module-access,hidden-traces}.ts`, `src/areas/platform/access/hidden-traces.mongo.test.ts`, `src/areas/platform/entitlements/{catalogue,current-use,entitlement.service,user-module-access.service,entitlement.controller}.ts` and their tests.
Books (new): `src/services/books/book-access.ts`. Test support (new): `src/test-support/express-routes.ts`.
Routes (new): `src/routes/global/entitlementRoutes.ts`, `src/routes/admin/module-access/ModuleAccess.Routes.ts`, `src/routes/admin/module-switch-proof.test.ts`, `src/routes/admin/pm-routes-characterisation.test.ts`, `src/routes/admin/__fixtures__/pm-routes-at-9fad621.json`.
Architecture (new): `src/architecture/entitlement-change-append-only.test.ts`.
Edited, each in an SW block: `prisma/schema.prisma`, `src/architecture/{area-register,code-area-map}.ts`, `src/architecture/architecture-negative.test.ts` (the two "before the model exists" cases now run on the schema and register with SW's block stripped), `src/lib/prisma-client-options.ts`, `src/middlewares/module-switch.ts` and its test, `src/routes/admin/index.ts`, `src/routes/global/index.ts`, `src/routes/admin/unit/UnitHandover.Routes.ts`, the seven surface files in §1.5, `src/services/sms/sms-outbound.service.ts`, `src/controller/admin/association/association-api.test.ts` (seeds an Entitlement: the gate now reads one).

Scripts and logs, only in `C:\dev\sukaan-wt\.sw-scripts\`: `gm-run.sh` (refuses any port but 27174), `gu-check.sh`, the vitest, characterisation, tsc, GU-check and golden-master logs. The throwaway `b9-sw-check` is left detached at `9fad621`, clean, with its own `node_modules` (no junction); not removed (`git worktree remove` is forbidden).

## 9. Summary (10 lines)

1. The Entitlement store is built per ADR-043: source, six statuses, derived Current Use (one function), append-only EntitlementChange in the same transaction with actor and reason, platform's service the only writer, read on every request, separate from billing.
2. Four layers, each with its own refusal code, asked in order at the gate; layer 4's `RecordNotInScope` / `requireInScope` exported for AS and SA.
3. `requireModule` keeps its shape (no route file changed for it); `isModuleEnabled` stays synchronous; `isModuleUsable` is the async sibling; the one caller to move is AS's `levy-arrears.service.ts:126`.
4. Platform staff write Entitlements (`/global/entitlements`); a Company admin grants its own users (`/admin/module-access`), layer 2 only, within the Entitlement (R7-SW-1 (a)).
5. The proof drives the real router: 50 switched routes enumerated from the router, every layer's refusal, no assoc or sales delegate touched on refusal; no report or export file touches an assoc or sales model.
6. read_only allows reads and refuses writes, for assoc and sales; Unit History is exempt; the handover is gated on source and target in a marked SW block.
7. The surfaces teams forget (books by id, the account statement, audit log, message and SMS logs) hide a switched-off Module's traces and show them again in read_only.
8. 430 PM routes answer byte-identically to the base, with and without Entitlement rows in the store.
9. Gates: tsc clean; architecture 86/86 own tree and 106/106 against GU's `b246a02` (clean merge); mongo filter test 2/2; vitest and golden master as in the commit message.
10. Six round 7 candidates (traces vs ADR-008, layer 0, the arrears job, the four unwritten statuses, 404 wording, the Cash & Bank list residual) and the brief's errors are in §6 and §7.
