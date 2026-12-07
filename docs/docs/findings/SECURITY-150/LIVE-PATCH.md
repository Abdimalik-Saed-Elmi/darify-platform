# LIVE PATCH - SECURITY #150: the owner-occupier lease door, manager users 500 on MongoDB, POS reads unscoped

These are the follow-ups to #26 that the independent review of the live patch (sukaan-api PR #2, merged
0821ee0) found. Issue: darify-platform #150. **The live system has its own PR: sukaan-api PR #3**
(branch `live-patch/security-150`, head `c4f461f`). The diff there is the same as here, file for file.
It was made on 0821ee0 and applied to this repository's `apps/api/` without conflict. Merging sukaan-api
PR #3 deploys it to production, so that merge is the owner's.

The rules are those of #26:

- every check sits after the existence check and before any write;
- the refusal bodies are the existing ones;
- ADMIN is unaffected, because he has no manager scope;
- a manager inside his scope is unchanged;
- there is no schema change, no data change and no new dependency.

## 1. The owner-occupier lease (the third door) - highest

**The door.** After #26, `LeaseController.createLeaseForUnit` and `updateLease` checked only the lease's
own `tenants[]`. An owner-occupier lease names no tenant. It sets `occupantType: "OWNER"` (or the older
`occupancyType: "OWNER_OCCUPIED"`) and an `ownerId`. `ensureTenantProfileForOwner`
(`services/ownership-creation.service.ts`) then makes PRIMARY any existing Tenant whose `contactEmail`
equals the owner's email. A manager can create PROPERTY_OWNER users, so:

| step | request (manager of Dayax only) | before | after |
|---|---|---|---|
| 1 | `GET /manager/tenants/:faarax/documents` (Faarax: Waberi Heights) | 403 | 403 |
| 2 | `POST /manager/units/:vacantDayaxUnit/leases` `{occupantType:"OWNER", ownerId:<owner with Faarax's email>}` | **201** | **403**, nothing written |
| 3 | `GET /manager/tenants/:faarax/documents` | **200** | 403 |

The same door was open on `PUT /manager/leases/:leaseId` with `occupantType: "OWNER"`.

**The fix.** Each part sits in its own file:

- `services/ownership-creation.service.ts`: the owner lookup and the email lookup of
  `ensureTenantProfileForOwner` become two private helpers. A new read-only
  `findReusableTenantProfileForOwner(ownerId, companyId, db)` returns the EXISTING Tenant the write would
  reuse. It returns `null` when the write would create a fresh profile or the owner is unknown.
  `ensureTenantProfileForOwner` calls the same helpers, so the check and the write cannot disagree.
- `services/lease.service.ts`: a new `findOwnerOccupierTenantProfile({companyId, unitId, input, current?})`.
  It resolves the occupant with `resolveLeaseOccupant` exactly as `runCreateLeaseTransaction` does
  (`current` omitted) and as `applyLeaseOccupancyUpdate` does (`current` = the lease's occupant). The
  Unit's active Ownership's owner wins over the body's `ownerId`, as in the write. It then calls
  `findReusableTenantProfileForOwner`.
- `controller/admin/lease/LeaseController.ts`: a new `denyIfManagerOwnerOccupierProfileDenied`. If the
  request has a manager scope and the reused Tenant is not visible to him, it returns
  `denyIfManagerTenantDenied`'s own refusal:
  `403 {"success":false,"error":"Tenant is not in your assigned buildings","code":"BUILDING_ACCESS_DENIED"}`.
  - In `createLeaseForUnit` it sits right after the #26 `denyIfManagerLeaseTenantsDenied` line.
  - In `updateLease` it sits after the same line and only runs when `hasLeaseOccupancyInput(body)`.
  - Both places are before `runCreateLeaseTransaction` / `withCashAndBankTransaction`.

**Not refused:**

- an owner whose email matches no Tenant (a fresh profile has no lease, so it is in scope);
- an owner whose email is an in-scope tenant's;
- an unknown owner, which still gets the lease's own 400, identical for manager and admin;
- a TENANT lease;
- ADMIN.

## 2. `managerVisibleUsersWhere` answered 500 on MongoDB

In `utils/manager-scope.ts`, the tenant arm (`tenantProfiles.some.OR` over `leaseTenants`) and the owner arm
(`OR` over `ownerships`) both had `some` before `none`. This is the same Prisma MongoDB $lookup-alias fault
as #26 part 2: one `$lookup` per arm into the same alias, the later one wins, and the `some` arm reads a
field the `none` lookup does not carry. GET /manager/users and /manager/users/:userId therefore answered
500 for any tenant user with a lease and any owner with an ownership. The fix moves `none` first in both
inner ORs. Visibility is unchanged; MongoDB now answers.

Measured on a throwaway mongod (127.0.0.1:27647, own dbpath), using
`src/utils/manager-visible-users-arms.mongo.test.ts`:

- with the fix, 8/8 pass;
- with the old file, the 5 visibility tests throw;
- the probes show that the old tenant order and the old owner order EACH fail on their own, and that
  fixing either one alone still fails.

## 3. POS reads unscoped for managers

| route | before | after |
|---|---|---|
| `GET /manager/pos/sales` | every sale in the Company | only sales made at a Unit in his Buildings (`unit.buildingId in` his ids; a search cannot widen it) |
| `GET /manager/pos/sales/:saleId` | any sale | 404 for a missing sale, as before; then **403** `{"success":false,"error":"Building not in your assignments","code":"BUILDING_ACCESS_DENIED"}` for a sale at a Unit outside his Buildings |
| `GET /manager/pos/ledger` | every Tenant's Shop Account | only the Tenants he may see (`managerTenantVisibleWhere`, the rule of every tenant route, so the list agrees with `GET /pos/ledger/:tenantId`) |

**403, not 404.** The existing manager-scope convention in this codebase is a 403 after the existence
check: `getLease`, and the lease-tenant and lease-document routes of #26. A sale belongs to its Unit's
Building, as a lease does, so it gets LeaseController's body.

**Wiring.** The POS handlers are shop code, which may not import pm (the architecture gate).

- The sales reads read the `managerScope` that `requireManagerScope` left on the request. Stock's
  `InventoryController` already does this.
- The ledger list is narrowed by ids that a new ROUTE GUARD on the manager mount works out once:
  `requireManagerVisibleTenantIds`, registered as `router.get("/pos/ledger", ...)` before
  `router.use("/pos", posRoutes)`. It leaves them on `req.managerVisibleTenantIds`.
- `listShopAccounts` takes a new `onlyTenantIds` option.
- A manager request that reaches `listPosLedgers` without the ids is refused with the handler's 500. It is
  never answered the whole Company, so the check does not live in the route alone.

## The tests

Each was written to fail on the base and pass after: darify `origin/main` 3a87d69c, live `main` 0821ee0.

| file | tests | unpatched | patched |
|---|---|---|---|
| `src/controller/manager/manager-owner-lease-scope.i150.test.ts` | 10 | 5 fail (bypass: `expected [ 403, 201, 200 ] to deeply equal [ 403, 403, 403 ]`); the 5 "not refused" pass | 10 pass |
| `src/controller/manager/manager-pos-reads-scope.i150.test.ts` | 5 | 5 fail | 5 pass |
| `src/utils/manager-visible-users-arms.mongo.test.ts` | 8 (needs `TIER2_INDEX_TEST_URL`, 127.0.0.1 only) | 5 fail | 8 pass |

The JSON reports are next to this file. The suite results are in the PR bodies.

## The A/B comparator

These lanes were not re-recorded here. Each lane copies its source from `mongodb://127.0.0.1:27017`
(`sukaan_b23_test`), which this change was not permitted to connect to.

- **m2-tenancy-people**: item 2 makes MongoDB answer `/manager/users` and `/manager/users/:userId`. The 8
  classes still declared for them in `scripts/m2/expected-differences-tenancy-people.json` (ruling #25(a),
  500-vs-PostgreSQL) are expected to claim nothing on the next retake. Like #26's 14 classes, they should
  come out with resolve-id rules that mirror the admin forms.
- **m2-pos**: the manager forms of `/pos/sales`, `/pos/sales/:saleId` and `/pos/ledger` now narrow on BOTH
  sides (same code). The comparison should still agree, but the lane's manager resolve-id rules may match
  fewer rows.

Both lanes need a retake by someone permitted to use that fixture.

## Item 4 (note only, not changed)

- Rows 10-11 (`createCompanyUser` / `updateCompanyUser` with `linkTenantId`) still answer
  `assertTenantLinkable`'s 400 before the 403. That 400 reveals that an out-of-scope tenant has a login.
- CI should set `TIER2_INDEX_TEST_URL` so that both mongo arm tests run
  (`manager-scope-arms.mongo.test.ts`, `manager-visible-users-arms.mongo.test.ts`).
- Seen while reading: `CompanyUsers.Controller.ts`'s `companyUserWhere` spreads `NOT_UTILITY_COMPANY_USER`
  (an `OR`) and then `managerVisibleUsersWhere` (also an `OR`). For a manager, the second `OR` replaces the
  first, so the utility-portal exclusion is dropped. The role filter limits the effect. This change does not
  alter it.
