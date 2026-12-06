# SECURITY #26 - a building manager could reach tenants outside his buildings

Issue #26. Owner's ruling, 6 December 2026: **fix it now**, as a deliberate, recorded behaviour change
(the migration normally preserves behaviour; this is a security exception), and give the owner an
exact patch for the live system (`LIVE-PATCH.md` in this folder).

## The census

**Where a manager scope exists.** `req.managerScope` is set in exactly one place,
`requireManagerScope` (`apps/api/src/utils/manager-scope.ts`), mounted router-wide by
`apps/api/src/routes/manager/Manager.Routes.ts` (`/api/v1/manager`). No other mount sets it
(`grep -rn "managerScope\s*=" apps/api/src` -> one hit). Two admin routers also admit the MANAGER role
(`Inventory.Routes.ts`, `Product.Routes.ts`) without a scope; neither takes a tenant.

**Method (strengthened in the review round, 6 Dec 2026).** `census.mjs` (this folder) walks
`Manager.Routes.ts` and every router it mounts, recursively, resolves each route to the controller function
that answers it, and reads that function's body. For every route it lists the KEYS that name one record:

- a path parameter of the tenant (`:tenantId`), lease (`:leaseId`, `:leaseTenantId`), payment
  (`:paymentId`, `:invoiceId`, `:billId`, `:receiptId`, `:chargeId`) or sale (`:saleId`) class, and
- a `tenantId` read out of the body or the query.

Each key must be BOUND to a check:

- a `denyIfManager*(req, res, <expr>)` whose `<expr>` names the key, or names a variable loaded by a
  statement that names the key (one hop: `const lease = await assertLeaseInCompany(leaseId, ..)`), or
- one statement that names the key and also applies a manager where/scope helper, or
- a route guard on `Manager.Routes.ts` for the same verb and path.

A scope helper that is mentioned but bound to no key no longer clears the route: it is reported as
"unbound" and FLAGGED. The first census cleared a route on any mention anywhere in the handler, and flagged
only on a body regex. That is how it missed `updateCompanyUser`, which names `managerScope` for building
assignments; the strengthened census flags it on origin/main. Every flag was then read by hand.

| tree | routes | flagged | unbound keys by class |
|---|---|---|---|
| origin/main c7af2230 (`census-table-origin-main.md`) | 228 | 38 | tenant 18, lease 6, payment 12, sale 3 |
| this branch (`census-table-after-fix.md`) | 228 | 21 | tenant 6, payment 12, sale 3 |

The 17 that clear are the eleven routes of the class below and the six lease routes of the review round.
The 21 that remain are follow-ups, listed in issue #124 and in the table further down.

**The class fixed here.** A manager route whose subject is ONE tenant named by the request - `:tenantId`
in the path, a required `tenantId` query parameter, or a `tenantId` in the body that the handler writes
against - and that never asks `denyIfManagerTenantDenied` or an equivalent filter. Eleven routes,
eleven handlers, five controllers:

| # | route under /api/v1/manager | handler | was (origin/main) |
|---|---|---|---|
| 1 | GET  /tenants/:tenantId/documents | listTenantDocuments | another building's tenant's documents, 200 |
| 2 | POST /tenants/:tenantId/documents | uploadTenantDocument | file stored + Document row written for that tenant |
| 3 | GET  /financial/tenants/:tenantId/payment-context | getTenantPaymentContext | the tenant's open invoices, leases, deposit state |
| 4 | GET  /pos/tenant-units/:tenantId | getTenantUnitsForPos | the tenant's active lease units |
| 5 | GET  /pos/ledger/:tenantId | getPosTenantLedger | the tenant's shop sales, payments, balance |
| 6 | POST /pos/ledger/:tenantId/payments | recordPosTenantPayment | a shop payment recorded against the tenant |
| 7 | POST /pos/sales (body tenantId) | createPosSale | a shop sale charged to the tenant |
| 8 | GET  /reports/tenant-history?tenantId= | adminReportTenantHistory | the tenant's history report |
| 9 | GET  /reports/tenant-statement?tenantId= | adminReportTenantStatement | the tenant's statement |
| 10 | POST /users (role TENANT, body tenantId) | createCompanyUser | a portal login created for the tenant |
| 11 | PUT  /users/:userId (body tenantId) | updateCompanyUser | a portal login re-linked to the tenant |

Route 10 is the same act as the sibling `POST /tenants/:tenantId/create-user`, which has always called
`denyIfManagerTenantDenied` (TenantController.ts); `/users` was a way round it.

**The fix.** In each handler, `if (await denyIfManagerTenantDenied(req, res, tenantId)) return;`
placed exactly where the siblings place it (`getTenant`, `updateTenant`, `createTenantUser`,
`deleteTenant`, `listLeasesForTenant`): after the tenant's own existence check (so a tenant that does
not exist is still the 404 / 400 it was), before any other read and before any write. The refusal is
the siblings' body, byte for byte: `403 {"success":false,"error":"Tenant is not in your assigned buildings","code":"BUILDING_ACCESS_DENIED"}`.
An administrator has no `managerScope`, so the helper returns `false` for him and nothing changes.

**The POS exception: a route guard, not an in-handler call.** The four POS routes (rows 4-7) are shop
code (`src/controller/admin/pos/**`), and the architecture gate forbids shop importing pm
(`src/architecture/code-area-map.ts`; `utils/manager-scope.ts` is pm) - the first full-suite run with
the call inside `PosController.ts` failed `architecture.test.ts` on exactly that import, and the
allowlist is shrink-only. So `utils/manager-scope.ts` gains `requireManagerTenantVisible(pick)`, the
same check as a middleware, and `routes/manager/Manager.Routes.ts` (a composition root, unchecked by
design) registers it on those four method+paths just before `router.use("/pos", posRoutes)`. Same
placement semantics: a tenant that is not a live Tenant of the Company is passed on to the handler,
which answers its own 404 / 400 as before; a live tenant outside the manager's buildings gets the same
403 body. The admin mount does not pass through it. The A/B harness mounts routers by hand
(`scripts/postgres-boot/lane-mounts.ts`), so its m2-pos manager chain registers the same four guards.

**Test.** `apps/api/src/controller/manager/manager-tenant-scope.i26.test.ts`, in the style of
`manager-pm-scope.b17.test.ts` (FakePrisma with the schema, through the real handlers; the POS
requests go through the guards read out of `Manager.Routes.ts`'s own router, so an unmounted guard
fails). Red on origin/main: `test-red-origin-main.json` (21 failed, 8 passed - every refusal, every
"writes nothing" and every POS case fails; the 8 that pass are "still answered" and "a tenant that does
not exist is still 404"). Green on the branch: `test-green-branch.json` (29/29).

**One divergence, recorded.** On `POST /manager/pos/sales` the route guard runs BEFORE the handler's own
validation. A manager who names a live tenant outside his buildings and omits `unitId` now gets the 403,
where before he got the handler's 400 for the missing unit. A tenant inside his buildings, or a tenant
that does not exist, still reaches the handler and gets the 400 / 404 he got before.

## Review round (6 Dec 2026): the bypass, closed

An independent review found a way round all eleven checks. `addLeaseTenant` asked nothing of the
manager's buildings. Hassan could add Faarax, a tenant of a building he does not manage, as a co-tenant on
a lease in his OWN building. From then on `managerTenantVisibleWhere` sees Faarax through that lease, and
every check above passes. The lease-tenant and lease-document routes are the same class, keyed by lease:

| route under /api/v1/manager | handler | check added |
|---|---|---|
| GET  /leases/:leaseId/lease-tenants | listLeaseTenantsForLease | the lease's building (`denyIfManagerBuildingDenied`) |
| POST /leases/:leaseId/lease-tenants | addLeaseTenant | the lease's building, AND the tenant being added (`denyIfManagerTenantDenied`) |
| PUT  /lease-tenants/:leaseTenantId | updateLeaseTenant | the building of the row's lease |
| DELETE /lease-tenants/:leaseTenantId | deleteLeaseTenant | the building of the row's lease |
| GET  /leases/:leaseId/documents | listLeaseDocuments | the lease's building |
| POST /leases/:leaseId/documents | uploadLeaseDocument | the lease's building (before anything is stored) |

The building refusal is LeaseController's own (`getLease` etc.):
`403 {"success":false,"error":"Building not in your assignments","code":"BUILDING_ACCESS_DENIED"}`. Each
check sits after the handler's Company 404, as the siblings' do.

**Test.** `apps/api/src/controller/manager/manager-lease-scope.i26.test.ts` (FakePrisma, through the real
handlers). On the branch before this round (d0d37996) it is red: 6 failed, 2 passed
(`test-lease-red-d0d37996.json`). Every refusal fails, including THE BYPASS case. The two that pass are
"the admin still adds" and "a lease-less tenant may still be added". With the round's changes it is green,
8/8 (`test-lease-green.json`, run together with `manager-tenant-scope.i26.test.ts`: 37/37). `manager-tenant-scope.i26.test.ts` stays 29/29.

## The MongoDB cause, measured - and the arm swap

The first version of this PR said MongoDB answers 500 to "every manager request" on the fixed routes
because of "a connector failure". The reviewer showed that the real cause is narrower, and that it can be
fixed.

**The cause.** Prisma 6.12's MongoDB connector turns each `leaseTenants` relation filter into its own
`$lookup`, and both use the SAME alias (`LeaseTenantToTenant`). The later stage overwrites the earlier.
`managerTenantVisibleWhere` was `OR[ some(lease -> unit in his buildings), none(live lease) ]`. The
`none` arm's lookup, which joins no Unit, came last and won. The `some` arm then read
`$size: "$$elem.LeaseToUnit"` on a field that was not there: "The argument to $size must be an array, but
was of type: missing". So the query FAILED for every tenant who has a lease, whether inside his buildings or
outside. A tenant with NO lease never reached that branch and answered 200. It was never "every request".

**The fix.** Put the `none` arm first. The lookup that survives is then the `some` arm's, which also joins
Lease -> Unit. The `none` arm reads only fields that lookup also carries. PostgreSQL does not care about
the order. The comment on the function says the order is load-bearing.

**Pinned on a real mongod**, because FakePrisma cannot show any of this. It evaluates `some` / `none` / `OR`
in memory and never builds a `$lookup`. The FakePrisma tests are the same under either order, so they
prove only the PostgreSQL-equivalent semantics. They say nothing about live MongoDB.
`apps/api/src/utils/manager-scope-arms.mongo.test.ts` runs when `TIER2_INDEX_TEST_URL` is set, as it is in
CI. It uses its own database.

| run | result |
|---|---|
| arms in the OLD order (some first), `test-mongo-arms-red-old-order.json` | 4 failed, 6 passed. In-scope, out-of-scope, two-building and list all THROW; the lease-less case passes |
| arms in the NEW order (none first), `test-mongo-arms-green.json` | 10/10 |

The test also probes the shapes that would bring the bug back. Each probe passes ONLY with the behaviour
measured here, so a Prisma upgrade that changes the mechanism will fail it and ask for a re-read:

| filter | on MongoDB 8.2 |
|---|---|
| `OR[some(unit), none]` (the old order) | throws |
| `OR[none, some(unit)]` (the new order) | answers, equal to the exported filter |
| `OR[some(unit), some(lease only)]` (a deeper `some` before a shallower one) | throws: the same bug with two `some`s |
| `OR[some(lease only), some(unit)]` | answers |
| `OR[some(unit in A), some(unit in B)]` (same depth) | answers |

The rule: on one relation, the arm that joins deepest must come LAST. `managerVisibleUsersWhere` has the
same shape twice: `tenantProfiles.leaseTenants` `some(unit)` then `none`, and `ownerships` `some(unit)`
then `none`. It is why `GET /manager/users` and `/users/:userId` still answer 500 on MongoDB (issue #25).
This PR does not change it. Commented on #25.

## Follow-ups, not fixed here - issue #124

All 21 routes the strengthened census still flags are listed in issue #124 (labels `ready-for-agent`,
`model:opus`). The money ones are marked for a Fable review:

| route under /api/v1/manager | key | note |
|---|---|---|
| POST /financial/payments/:paymentId/refund-waafi | payment | MONEY - Fable review |
| POST /financial/invoices/:invoiceId/pay-waafi | invoice | MONEY - Fable review |
| GET /financial/invoices/:invoiceId/waafi-status/:referenceId, POST .../waafi-cancel/:referenceId | invoice | MONEY - Fable review |
| GET /financial/payments/:paymentId/receipt-context, POST .../send-receipt | payment | MONEY - Fable review (the tenant's receipt, sent by SMS / e-mail) |
| GET /financial/invoices/:invoiceId/reminder-context, POST .../send-reminder | invoice | MONEY - Fable review |
| GET /pos/sales/:saleId, POST /pos/sales/:saleId/void, DELETE /pos/sales/:saleId | sale | void and delete are MONEY - Fable review; POS is shop code, so a route guard |
| /financial/owner-invoice-payments/:paymentId (4 routes) | payment | flagged by the census only; triage; cancel is MONEY |
| POST /financial/payments, /payments/bulk, POST/PUT /financial/invoices | body tenantId | flagged by the census only; the building and unit checks are not tied to the tenant |
| GET /financial/invoices, GET /financial/payments (`?tenantId=`) | query tenantId | narrows a list that is already building-scoped; probably a false positive |

From the first census: the POS lists are Company-wide for a manager (a product question);
`DELETE /owners/:ownerId` is owner-keyed with no scope; `tenant-history`'s optional `buildingId` is
checked against the Company only. `POST /tenants` and `/tenants/import` create a new tenant and are not a
leak.

## The A/B lanes - re-recorded after the swap

The first version of this PR declared 34 classes (cause `security-26-manager-tenant-scope-mongo-500`) and
deleted 48 resolve-id rules. All of that is REVERTED: the four expected-differences files and the three
rules files are back to origin/main, and the two helper scripts are deleted. With the arms swapped,
MongoDB answers the fixed routes exactly as PostgreSQL does, and the restored rules match ids again.

Re-measured from nothing, without any SECURITY #26 declaration:

| lane | the fixed routes, manager requests, MongoDB / PostgreSQL | declarations changed |
|---|---|---|
| m2-tenancy-people | documents 200/200 x32, 403/403 x32. ALSO `/tenants` 200/200 x12 (403/403 x2), `/tenants/:tenantId` and `/leases` each 200/200 x32, 403/403 x32 | **the 14 #25(a) classes of those three routes come out** (they claimed nothing). 26 resolve-id rules added for the three manager routes, the admin forms' pointers |
| m2-pos | tenant-units and ledger: each 200/200 x7, 403/403 x3, 404/404 x1 | none |
| m2-financial-manager | payment-context 200/200 x6, 403/403 x6 | none |
| m2-reports-manager | tenant-history 200/200 x12, 403/403 x2; tenant-statement 200/200 x8, 403/403 x2 | none |

The tenancy lane's 8 #25(a) classes on `/manager/users` and `/users/:userId` stay:
`managerVisibleUsersWhere` is a different filter (see above). The lane-plan reasons now say 403 on both
sides.

**Retaken twice from nothing.** Each lane ran on its own resources (mongod 27611 / 27621 / 27631 / 27641,
harness 4911-4942, PostgreSQL `i26_*_pg`), and each retake ran the comparator twice, plus the stability and
drift steps. `lanes/<lane>-r1` and `lanes/<lane>-r2` hold each retake's run-1 report, stability, harness
identities, drift and verdict line. **All eight: PASS.**

A retake that could not reach PostgreSQL ("Can't reach database server at localhost:5432") is a CANNOT
ANSWER, not a verdict. It was retaken from a fresh dbpath; the failed attempts' dbpaths were set aside, not
reused.

**Coverage gate:** `node scripts/coverage-across-refs.mjs` in a fresh `git clone -c core.longpaths=true --single-branch --branch fix/26-manager-tenant-documents --no-tags` at 4610909d: **COVERED 452** (`coverage-fresh-clone-4610909d.txt`). The lane reports it reads under `lanes/` are the post-swap re-records, which replaced the pre-fix ones at the same paths. The reviewer said the earlier 452 rested on that stale pre-fix evidence.

**Full suite:** `node scripts/suite-shards.js --no-mongo --no-postgres` in `apps/api` at 4610909d, after `npx prisma generate` for both schemas: `SUITE SHARDS: PASS, BUT NOT THE WHOLE SUITE - every shard green in both channels and every file present, BUT 31 declared mongo suite(s) ran nothing.` The 31st is the new `manager-scope-arms.mongo.test.ts`. It was run on its own against a local mongod (10/10) and runs in CI, where `TIER2_INDEX_TEST_URL` is set.
