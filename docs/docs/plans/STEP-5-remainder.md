# Step 5 remainder: readers still on the old Tenant identity fields

**Date:** 2026-11-06 (brief 6, assignment C, item 6)
**Measured on:** `sukaan-api` `spike/p0-boundaries-rehearsal`, with steps 3 to 7 replayed. Readers are unchanged since `330aaf2`, so the list is the same on `spike/p0-step5-person`.
**Decision:** this is a list, not the finished repointing. The total is about **43 engineer-hours**, against the brief's limit of about 1.5 hours for finishing it tonight.

## The number

| | Files | Estimate |
|---|---|---|
| **Readers that can be repointed now** (pm, unmapped report services, core, books, utility, shop, stock) | **37** | **38.5 h** |
| Shared foundation, built once before the first file: the Person read helper, the Tenant identity rebuild in the ADR-018 shim, the search helper, and a scramble proof in the harness hook | — | **4.5 h** |
| **Repointable total** | **37 files** | **43 h** (about 5.5 engineer-days) |
| Platform-area **readers**: blocked until Q4-14 is decided (the measurement is tonight) | 6 | 5 h once unblocked |
| Platform-area (and one unmapped) **writers** of user identity: blocked, no port built | 3 | 6 h once unblocked |

**Step 5 remainder: 37 files, about 43 hours.** Another 9 files (6 platform readers and 3 writers, about 11 hours) wait on Q4-14.

The step 5 write-up said "about 36 files that read `displayName` alone". The precise count is 37 repointable reader files across all eleven ADR-026 fields, plus the 6 platform readers.

## How it was counted

- **Fields.** The ADR-026 "moves to Person" set as it exists on `Tenant`: `displayName` (→ `Person.name`), `title`, `gender`, `contactEmail` (→ `email`), `contactPhone` (→ `phone`), `idType`, `nationalId`, `passportNumber`, `nationality`, `dateOfBirth`, `photoUrl`.
- **Search.** `src/` and `scripts/`, non-test `.ts`, for:
  - those field names;
  - the shared select `tenantWithUserSelect`;
  - whole-row Tenant reads (`include: { tenant: true }`, `prisma.tenant.find*` without `select`, `tenantProfiles`).

  Each hit was read by hand.
- **A file counts as a reader** when it reads a Tenant identity value. That means a `select` of the field, a `where` or `orderBy` on it, or a whole Tenant row whose identity fields are used or returned.
- **Not counted:**
  - **Pure writers.** Step 5's `src/areas/pm/person-links.ts` already keeps Person current after every pm write. This excludes `TenantDocumentController.ts` (photo upload) and the Tenant create/update writes in `lease.service.ts` and `TenantController.ts` (TenantController's *reads* are counted).
  - **Hits on other models:** `Employee.dateOfBirth` (EmployeeController, HrmValidation), the complaint `passportNumber` (ComplaintValidation), a ticket passenger's `contactEmail` (SystemFeePaymentController).
  - **Input schemas** (TenantValidation).
  - **The seed and the harness** (`demo-company.ts`, `scripts/golden-master/scenario.ts`).
  - **Tenant reads that use only the id** (`auto-invoice.service.ts`, `manager-scope.ts`, `sms-building-resolve.service.ts`, `AdminReportController.ts`).
- **Frozen path (ADR-018).**
  - **yes:** the value reaches an existing HTTP response, either as JSON or as the data a PDF is drawn from.
  - **GM:** the golden master sees it. These outputs carry Tenant identity today: `bulk-preview`, `invoice-details`, `invoice-list`, `manual-invoice`, `invoices-after`, `payments`, `transcript`, `waafipay`, `units-and-owner-units`.
  - **outbound:** the value decides who a message goes to, or what it says. It changes no response, but it is still behaviour, and it must not move.
- **Why the estimates are not small.** Person is linked by a plain `personId` scalar with no declared relation (step 5, ADR-020). So a nested `tenant: { select: { displayName } }` cannot become `tenant: { person: { select: { name } } }`.
  - Every read site needs a second, batched Person lookup, and the old keys rebuilt on the way out. That is the step 4 Address pattern (`building-address-compat.ts`).
  - A `where` that searches on a name, email or phone needs a Person query first, then `personId: { in }`.
  - Estimates include each file's unit tests. The golden-master runs are counted in the foundation.

## Shared foundation (4.5 h, before any file)

| Piece | Estimate |
|---|---|
| Core read: `personsByIds(db, ids)` in `src/areas/core/person.service.ts`, batched and company-scoped | 0.5 h |
| ADR-018 rebuild: `rebuildTenantIdentity(rows)` overwrites only the legacy keys a Tenant-shaped object already has, from its Person, as `building-address-compat.ts` does for Address. Its placement is the R5-C-2 question | 1.5 h |
| Search: Person ids matching a text on name, email, phone or ID numbers, then `personId: { in }` on Tenant | 1 h |
| A harness-hook scramble proof, like step 4's `GM_STEP4_SCRAMBLE_OLD`: scrambling the old Tenant fields after the backfill leaves the golden master identical | 1 h |
| Golden-master gate runs per group commit (about 10 min each under tonight's load) | 0.5 h |

## A. Repointable now: 37 files

### A1. pm controllers (10 files, 15 h)

| # | File | Reads | Frozen path | Est. |
|---|---|---|---|---|
| 1 | `src/controller/admin/tenant/TenantController.ts` | all 11 fields. List and detail return whole Tenant rows. The search covers `displayName`, `contactEmail`, `contactPhone`, `nationalId` and `passportNumber`. `photoUrl` goes through `pickSafePhotoUrl` | yes | 4 h |
| 2 | `src/controller/admin/financial/InvoiceController.ts` | `displayName`, `contactEmail`, `contactPhone` (`invoiceInclude`); a search on `tenant.displayName` | yes, GM | 2 h |
| 3 | `src/controller/admin/financial/PaymentController.ts` | `displayName`, `contactEmail`, `contactPhone` (select and the tenant summary response); a search on `displayName` | yes, GM | 2 h |
| 4 | `src/controller/admin/financial/UtilityChargeController.ts` | `displayName` (3 selects, name map) | yes | 1 h |
| 5 | `src/controller/admin/owner/OwnerProfileController.ts` | `displayName`, `contactEmail`, `contactPhone` (name and phone fallbacks), `tenantWithUserSelect` | yes, GM | 1 h |
| 6 | `src/controller/admin/owner/UnitAssignmentController.ts` | `displayName`, `contactEmail`, `contactPhone` (primary tenant, twice; select at :646), `tenantWithUserSelect` | yes, GM | 1.5 h |
| 7 | `src/controller/admin/lease/LeaseController.ts` | `displayName`, `contactEmail`, `contactPhone` through `tenantWithUserSelect` (4 sites) | yes | 1.5 h |
| 8 | `src/controller/admin/lease/LeaseTenantController.ts` | the same, through `tenantWithUserSelect` (3 sites) | yes | 1 h |
| 9 | `src/controller/tenant/TenantInvoiceController.ts` | `displayName`, `contactPhone` (tenant portal) | yes | 1 h |
| 10 | `src/controller/tenant/TenantPortalController.ts` | `displayName`, `contactEmail`, `contactPhone` (own profile) | yes | 1 h |

`src/controller/admin/unit/UnitCompanyController.ts` (core) uses `tenantWithUserSelect` once. It is covered by #18's helper change and the shim, and isn't counted separately.

### A2. pm services and utils (8 files, 7.5 h)

| # | File | Reads | Frozen path | Est. |
|---|---|---|---|---|
| 11 | `src/services/financial/bulk-invoice-generate.service.ts` | `displayName`, `contactPhone` (preview rows) | yes, GM | 1 h |
| 12 | `src/services/financial/invoice-reminder.service.ts` | `displayName`, `contactEmail`, `contactPhone` (template variables, recipient, preview) | yes (preview), outbound | 1.5 h |
| 13 | `src/services/financial/payment-receipt.service.ts` | `displayName`, `contactEmail`, `contactPhone` (the same shape as #12) | yes (preview), outbound | 1.5 h |
| 14 | `src/services/financial/payment-split.service.ts` | `displayName` (fallback after `user.name`) | yes | 0.5 h |
| 15 | `src/services/financial/waafi-invoice-payment.service.ts` | `displayName` | yes, GM (`waafipay`) | 0.5 h |
| 16 | `src/services/reminders/invoice-reminder-dispatch.ts` | `contactEmail`, `contactPhone` (recipient) | outbound | 0.5 h |
| 17 | `src/utils/tenant-identity-files.ts` | `photoUrl` (file index behind `pickSafePhotoUrl`) | yes (photo URL in Tenant responses) | 0.5 h |
| 18 | `src/utils/tenant-payload.ts` | `displayName`, `contactEmail`, `contactPhone` (`tenantWithUserSelect`, used by #5–#8 and UnitCompanyController) | yes, GM | 0.5 h |

### A3. Report services, unmapped in the code area map (logically pm) (6 files, 4 h)

| # | File | Reads | Frozen path | Est. |
|---|---|---|---|---|
| 19 | `src/services/report/collected-income.service.ts` | `displayName` | yes | 0.5 h |
| 20 | `src/services/report/occupancy-vacancy.service.ts` | `displayName` | yes | 0.5 h |
| 21 | `src/services/report/overdue.service.ts` | `displayName` (2 selects, fallbacks after `user.name`) | yes | 1 h |
| 22 | `src/services/report/rent-collection-report.service.ts` | `displayName` (2 selects) | yes | 0.5 h |
| 23 | `src/services/report/tenant-history.service.ts` | `displayName`, `contactEmail`, `contactPhone` | yes | 1 h |
| 24 | `src/services/report/tenant-statement.service.ts` | `displayName` | yes | 0.5 h |

### A4. core (1 file, 1 h)

| # | File | Reads | Frozen path | Est. |
|---|---|---|---|---|
| 25 | `src/services/ownership-creation.service.ts` | `contactEmail` in a `where`: it finds the owner-occupier profile by the Owner's email | no (lookup). It decides whether a profile is reused, so it is behaviour | 1 h |

### A5. Other areas that may read core (12 files, 11 h)

| # | File | Area | Reads | Frozen path | Est. |
|---|---|---|---|---|---|
| 26 | `src/services/books/accounting.service.ts` | books | `displayName`, `contactPhone` (names and details in two lists) | yes | 1 h |
| 27 | `src/services/books/books-subledgers.service.ts` | books | `displayName`, `contactPhone` | yes | 0.5 h |
| 28 | `src/services/books/opening-balances.service.ts` | books | `displayName` (a generic name lookup over whole rows, Tenant included) | yes | 0.5 h |
| 29 | `src/services/utility/utility-bill-reminder.service.ts` | utility | `displayName`, `contactPhone`, `contactEmail` (variables, recipient, preview) | yes (preview), outbound | 1.5 h |
| 30 | `src/services/utility/utility-customer-rules.ts` | utility | `displayName` (customer name) | yes | 0.5 h |
| 31 | `src/services/utility/utility-unit.service.ts` | utility | `displayName`, `contactPhone`, `contactEmail` (3 selects) | yes | 1.5 h |
| 32 | `src/services/utility/utility-unit-statement-reminder.service.ts` | utility | `displayName`, `contactPhone`, `contactEmail` | yes (preview), outbound | 1.5 h |
| 33 | `src/controller/utility/UtilityCustomerController.ts` | utility | `displayName`, `contactPhone` | yes | 0.5 h |
| 34 | `src/controller/admin/pos/PosController.ts` | shop | `displayName`, `contactEmail`, `contactPhone` (2 selects); a search on all three | yes | 1.5 h |
| 35 | `src/services/shop/shop-account.service.ts` | shop | `displayName`, `contactEmail`, `contactPhone` (select, and a search on all three) | yes | 1 h |
| 36 | `src/services/shop/shop-account-rules.ts` | shop | `displayName` (sort order of accounts) | yes (row order) | 0.5 h |
| 37 | `src/services/supplier/supplier-bill.service.ts` | stock | `displayName` (whole Tenant row, name lookup) | yes | 0.5 h |

**Subtotals:** A1 15 h + A2 7.5 h + A3 4 h + A4 1 h + A5 11 h = **38.5 h** over **37 files**. With the 4.5 h foundation, that makes **43 h**.

## B. Platform-area readers: blocked by Q4-14 (6 files, about 5 h once unblocked)

Platform reads nothing today (ADR-019), so a platform file cannot read core's Person. These files read pm's `Tenant` today on the shrink-only allowlist. They stay on the old fields until Q4-14 is decided: either the layering flips, or one named port is built. **No port was built tonight.**

| # | File | Reads | Frozen path | Est. once unblocked |
|---|---|---|---|---|
| B1 | `src/controller/admin/user/CompanyUsers.Controller.ts` | `displayName`, `contactEmail`, `contactPhone` (`tenantProfiles` on every company-user response; `assertTenantLinkable`) | yes | 1.5 h |
| B2 | `src/controller/admin/message/OutboundMessageController.ts` | `contactEmail`, `contactPhone` (recipient) | outbound | 0.5 h |
| B3 | `src/services/messaging/automated-message.service.ts` | `contactEmail`, `contactPhone` (recipient) | outbound | 0.5 h |
| B4 | `src/services/communication/communication-alerts.service.ts` | `contactPhone` in a `where` (the "tenant has no phone" alert) | yes (alert list) | 1 h |
| B5 | `src/services/sms/sms-recipient-resolve.service.ts` | `contactPhone` (2 sites) | outbound | 1 h |
| B6 | `src/utils/sms-recipient-phone.ts` | `contactPhone` | outbound | 0.5 h |

## C. Writers of user identity that can't maintain Person now (3 files, about 6 h once unblocked)

These are listed separately, as the brief asks. **No port was built.** An owner created here gets a Person lazily, when an Ownership is opened (core `ensureOwnerPerson`, step 6). A tenant login linked here doesn't update `Person.userId` until the next pm write to that profile (the step 5 write-up).

| # | File | Area | Writes that Person misses | Est. once unblocked |
|---|---|---|---|---|
| C1 | `src/controller/admin/user/CompanyUsers.Controller.ts` | platform | creates `PROPERTY_OWNER` and `TENANT` logins (:456); updates `name` and `phone` (:738; email is never synced, ADR-026); soft-deletes a login (:1039); **links and unlinks a login to a tenant profile** (`linkUserToTenant` :208–:240, so `Person.userId` goes stale) | 3 h |
| C2 | `src/controller/global/user/UserController.ts` | platform | updates any user's `name` and `phone` (:243); **hard-deletes** a user (:325); changes a role, including to or from `PROPERTY_OWNER` (:439) | 2 h |
| C3 | `src/controller/admin/branch/BranchUsers.Controller.ts` | **unmapped** (no area in `code-area-map.ts`, so the architecture test doesn't check it) | creates `PROPERTY_OWNER` logins (:173), updates `name` and `phone` (:312), soft-deletes (:415) | 1 h |

**Not counted as Person writers:**
- the utility company user screens (`UTILITY_ADMIN` logins);
- `EmployeeController` (staff logins; staff get no Person in Phase 0, Q4-13);
- `CompanyController.create` (the Company's first `ADMIN`);
- auth and password reset (`lastLogin`, `password`).

None of them writes an identity that Person holds.

## What finishing needs, in order

1. The foundation (4.5 h).
2. A1 and A2 in commits grouped by route family. Each commit gets a golden-master run with the scramble proof, so it is proven that the covered readers no longer read the old fields.
3. A3 to A5.
4. Q4-14 decides B and C.
5. Only then can step 13 drop the Tenant identity fields.

Under ADR-018, every frozen response keeps its keys: the rebuild overwrites values and never adds or removes a key.
