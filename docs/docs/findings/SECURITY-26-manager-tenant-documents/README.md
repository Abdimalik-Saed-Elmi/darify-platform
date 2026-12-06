# SECURITY #26 - a building manager could reach tenants outside his buildings

Issue #26. Owner's ruling, 6 December 2026: **fix it now**, as a deliberate, recorded behaviour change
(the migration normally preserves behaviour; this is a security exception), and give the owner an
exact patch for the live system (`LIVE-PATCH.md` in this folder).

## The census (taken on origin/main db37b02c, before any fix)

**Where a manager scope exists.** `req.managerScope` is set in exactly one place,
`requireManagerScope` (`apps/api/src/utils/manager-scope.ts`), mounted router-wide by
`apps/api/src/routes/manager/Manager.Routes.ts` (`/api/v1/manager`). No other mount sets it
(`grep -rn "managerScope\s*=" apps/api/src` -> one hit). Two admin routers also admit the MANAGER role
(`Inventory.Routes.ts`, `Product.Routes.ts`) without a scope; neither takes a tenant.

**Method.** `census.mjs` (this folder) walks `Manager.Routes.ts` and every router it mounts, recursively,
resolving each route to the controller function that answers it, and reads that function's body:

- does it name a tenant (`tenantId` from the path, query or body, or a tenant-owned row)?
- does it apply any manager-scope check (`denyIfManager*`, `manager*Where`/`*Filter`/`*Scope`,
  `managerScope`, `BUILDING_ACCESS_DENIED`, ...)?

A route that names a tenant and shows no check is FLAGGED. Every flag was then read by hand.
`census-table-origin-main.md` is the full output on origin/main (228 routes, 23 flagged);
`census-table-after-fix.md` is the same on this branch (228 routes, 13 flagged - 10 of the fixed
handlers no longer flag; every one of the 13 left is dispositioned below). The eleventh,
`updateCompanyUser`, never flagged - it names `managerScope` for building assignments - and was found
by reading `createCompanyUser`'s twin: the census is a net, the hand reading is the census.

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

## Flagged, but NOT in this class - follow-ups, not fixed here

| route under /api/v1/manager | why it flagged | disposition |
|---|---|---|
| GET /leases/:leaseId/lease-tenants, POST same (body tenantId), PUT/DELETE /lease-tenants/:leaseTenantId | LeaseTenantController has no manager check at all (0 mentions of manager/building) | **FOLLOW-UP A**: lease-keyed - needs `denyIfManagerBuildingDenied` on the lease's unit's building (the LeaseController siblings' check), and a ruling on whether a manager may add an out-of-building tenant to his own lease |
| POST /financial/invoices/:invoiceId/pay-waafi | invoice read by id + companyId only | **FOLLOW-UP B**: invoice-keyed money action with no building check (a manager can start a WaafiPay charge on any invoice of the Company) |
| GET /pos/sales (optional ?tenantId), GET /pos/ledger | POS lists have no manager scope at all | **FOLLOW-UP C**: the POS module's lists are Company-wide for a manager (lane-m2-pos.ts already notes "no POS handler reads req.user.buildingIds"); a product question - is a shop scoped to buildings? |
| DELETE /owners/:ownerId | owner-keyed, no scope | **FOLLOW-UP D**: owner-keyed write, not tenant-keyed |
| POST /tenants, POST /tenants/import | create a NEW tenant; no existing tenant is named | not a leak of an existing tenant; no follow-up proposed |
| GET /owners/:ownerId/units | scope applied inside `activeOwnershipWhere` -> `managerBuildingIdFilter` | false positive |
| GET /financial/invoices | scope applied by `applyManagerBuildingId` | false positive |
| GET /pos/catalog | the word "tenant" is in a neighbouring comment | false positive |

Also seen while reading, outside the census's net: `tenant-history`'s optional `buildingId` is checked
only for the Company, not against the manager's buildings (FOLLOW-UP E, a building-keyed check, the
13-of-23 `managerReportScope` finding already recorded in lane-m2-reports-manager.ts).
