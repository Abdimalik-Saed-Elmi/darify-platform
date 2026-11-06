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

## Revised count (brief 6, after independent review)

**Date:** 2026-11-07, 00:13–00:19 EAT. **Measured on:** `sukaan-api` `spike/p0-boundaries-rehearsal` at `628cf7d` (the step 7 down fix; no reader changed since `1f32eac`).
**Why:** the independent review (`SPIKE-steps-5-7.md`, "Independent review of the rehearsal (brief 6)", §4) found 39 reader files, not 37. It also found that the 43 h above covers readers only. It leaves out the writers, step 5's copy code, the demo seed and owner identity on User, so it is a floor. This section adds all of them, gives one total, and calibrates the method against the one repointing actually done (step 4's Address readers). **The sections above are left as they were.**

### The number

| | Files | Hours |
|---|---|---|
| **Step 5 finished, repointable now** (readers, pm writers, copy code, seed, owner identity, foundation, baseline re-capture) | **50** (48–52) | **67–88 h** |
| Platform readers and writers, blocked on Q4-14 (default now the port, R5-B-6) | 8 distinct | 11–15 h |
| **Step 5 finished, everything** | **58 files (56–60)** | **78–102 h, about 10 to 13 engineer-days** |

The low end uses the per-file rates above. The high end scales every per-file item by the step 4 yardstick (×1.35, derived in §7). Fixed costs (the foundation, the baseline re-capture) are not scaled. **The earlier "37 files, 43 h" was readers only. It sits inside the readers line below and is not a total.**

### 1. Readers: 39 files (37–40), 40–54 h

The doc's 37 files, plus the two the review found:

| # | File | Reads | Frozen path | Est. |
|---|---|---|---|---|
| 38 | `src/areas/pm/lease-history.ts:28` | `tenant.displayName`, written into every lease Unit Event's `summary.names` (step 7 code, `b48b525`). So "readers are unchanged since `330aaf2`" was wrong for this branch | no response; it is the Unit History snapshot, which is permanent once written | 1 h |
| 39 | `src/controller/admin/unit/UnitCompanyController.ts:67` | `tenantWithUserSelect` inside the unit's lease tenants. A select constant can't rebuild anything, so this response needs its own rebuild call, as each `BUILDING_ADDRESS_ID_SELECT` site has | yes, GM (`units-and-owner-units`) | 0.5 h |

**Borderline (they decide the 37–40 range):**
- `src/utils/tenant-access.ts:7` (+1, 0.5 h). It returns the whole Tenant row, and `getTenantById` spreads it into its response. It counts only if the rebuild is placed here rather than in TenantController (#1).
- `src/services/shop/shop-account-rules.ts` (#36) and `src/services/utility/utility-customer-rules.ts` (#30) (−2, −1 h). They are pure functions over Tenant-shaped objects. Under this doc's own design (rebuild the old keys at the read), they need no edit.

**Readers at the per-file rates: 38.5 h + 1.5 h = 40 h.** The step 4 yardstick (§7) gives 54 h.

### 2. Writers of the old Tenant fields (pm): 2 new files, 6 h

ADR-026 says to repoint readers **and writers**. Today every pm write still writes the old Tenant fields, and `person-links.ts` copies them to Person afterwards. Finished means the writer writes Person (through core) and no longer writes the identity on Tenant. It is done after the readers, because the old fields go stale from the first repointed writer.

| File | Writes | Counted above as a reader? | Est. |
|---|---|---|---|
| `src/controller/admin/tenant/TenantController.ts` | create (:526), bulk create (:659), update (:796), link a login (:945, `userId` only, but it drives `Person.userId`), soft-delete (:1058, the flag to Person, ADR-030) | yes (#1); the writes are extra work | 4 h |
| `src/controller/admin/tenant/TenantDocumentController.ts:151` | `photoUrl` on upload | no: **new file** | 0.5 h |
| `src/services/ownership-creation.service.ts:120` | the owner-occupier profile create (`displayName`, `contactEmail`, `contactPhone` from the owner User) | yes (#25, its lookup at :110); the create is extra | 1 h |
| `src/services/lease.service.ts` (:239, :414) | calls `ensureTenantProfileForOwner`; no field of its own, but its owner-occupier tests change with the writer | no: **new file, borderline** (0 or +1) | 0.5 h |

Not writers of identity: `CompanyUsers.Controller.ts` :212–:240 (platform; C1 above), `shop-account.service.ts:130` (`updatedAt` only).

### 3. Step 5's own copy code: 2 files, 2.5 h

`src/areas/pm/person-links.ts` (142 lines, 17 identity-field references) and the copy helpers in `src/areas/core/person.service.ts` keep Person equal to Tenant after every pm write. When the writers in §2 write Person directly, the Tenant → Person copy is retired: 1.5 h and 1 h. The `userId` link logic (ADR-024) stays. The backfill code (`person-backfill-rules.ts`, `scripts/phase0-step5-person-up.ts`) stays too, because it is the migration.

### 4. The demo seed and the scenario: 1 file, 4 h, and a new golden-master baseline

- **`src/prisma/demo-company.ts:551`** writes Tenants directly with `displayName`, `gender`, `contactPhone`, `idType`, `nationalId`, `nationality` and `contactEmail`, and owner and tenant Users with `phone`. When the fields move, the seed writes the Person as live code would (Person, then Tenant with `personId`), with the same values. That is 1.5 h, plus 0.5 h for `demo-company.test.ts`.
- **`scripts/golden-master/scenario.ts:181`** needs **no change**. `tenantBody` is an HTTP request body to the Tenant create endpoint, and that input shape is frozen (ADR-018). The scenario keeps posting the old keys, and the controller maps them to Person.
- **How the baseline change is handled.** Every step gate runs `--from-seed reh-seed`, and that seed was saved with the base commit's seed code. So a seed-code change doesn't show in those runs at all. It shows only when a baseline is re-captured with `--save-seed`. The handling follows the §0 precedent (`a5f87bf`, a harness-only commit):
  1. **A harness-only commit**, on its own, before the writer commits, holding only the seed change. No API code changes in it.
  2. **Re-capture the baseline** on that commit: `golden-master:run -- --save-seed golden-master-out/<new>-seed --out golden-master-out/<new>-base`, plus a plain run from the new seed.
  3. **Compare the new base with the old** `reh-base`. The expected result is 28/28 identical, because the outputs are drawn from the same values. If ids or stamps move (for example, whether new Person rows take ids from the side range, §0), the commit carries a reviewed delta (ADR-048) listing the files and lines. The ledger agent reviews it.
  4. **Every later commit gates against the new base and seed.** The old `reh-base` is kept, because the earlier gates were proven against it.

  That is 2 h: two runs at 7–10 minutes each, the compare, and the write-up for review.

### 5. Owner identity on User: 7 new files, about 8 h

ADR-026 moves `phone` to Person ("Stays on User: email and name, for sign-in"). For an owner, the phone lives on `User.phone` (the User model has no other moved field). Step 5 copies it to the owner's Person (`OwnerController.ts:345`), but every owner-phone reader still reads `User.phone`. **`User.phone` itself can't be dropped in Phase 0**, because staff and tenant logins keep it (staff get no Person, Q4-13). So the work is to repoint the owner-context reads and writes, not to drop a field.

Method: a search for `owner….phone` and for `phone: true` within four lines of `owner`, in non-test `src/**`. It is coarser than §1: each hit was opened, but not classified site by site.

| File | Reads or writes | Est. |
|---|---|---|
| `src/controller/admin/owner/OwnerController.ts` | owner list and detail select `phone` (:36, :172, :259, :355); **writes** on create (:250) and update (:347) | 1.5 h |
| `src/controller/admin/owner/OwnerFinanceController.ts` | owner `phone` in its select | 0.5 h |
| `src/controller/admin/unit/OwnershipController.ts` | owner `phone` in the unit's ownership list | 0.5 h |
| `src/controller/property-owner/PropertyOwnerController.ts` | the owner's own profile (owner portal) | 1 h |
| `src/services/owner-invoice/owner-invoice.service.ts` | owner `phone` on invoices | 1 h |
| `src/services/owner-invoice/owner-invoice-messaging.service.ts` | recipient (outbound) | 1.5 h |
| `src/services/jobs/owner-invoice-overdue.job.ts` | recipient (outbound) | 1 h |
| Already counted, with an extra owner-phone site in each: `OwnerProfileController.ts` (#5), `UnitAssignmentController.ts` (#6), `accounting.service.ts` (#26), `ownership-creation.service.ts` (#25) | owner `phone` next to the tenant fields | 1 h |
| `sms-recipient-resolve.service.ts` (B5) | the owner phone, inside the blocked platform work | in B |

**Not counted, and open:** owner **names**. ADR-026 moves "name" to Person but keeps `User.name` "for sign-in". Every owner name a response shows is `User.name` today, and so is `unit-history.service.ts:172`, which writes it into Ownership Unit Events. This count assumes owner names stay on `User.name` in Phase 0. If they must come from `Person.name`, that is roughly the same 7 to 12 files again, about +8 h, and it needs a decision first.

### 6. Foundation and the blocked platform work

- **Foundation: 6.5 h** (fixed, not scaled). The 4.5 h above, plus:
  - a core Person write (`updatePerson`, company-scoped), so pm writers don't write Person rows themselves: 1 h;
  - `personForOwnerUser(db, userId)` for §5: 0.5 h;
  - extending the scramble proof to writers (scramble the old fields, run the scenario, outputs unchanged): 0.5 h.
- **Platform (B and C above): 8 distinct files, 11 h** at the doc's rates (15 h scaled). The table above says "9 files", but `CompanyUsers.Controller.ts` is both B1 and C1. They still wait on Q4-14, whose shipping default is now the port (R5-B-6).

### 7. Calibration against step 4's Address repointing

**The yardstick:** `git show --stat 9ff3a87` on this branch.

| | Step 4 (done) | Step 5 readers (to do) |
|---|---|---|
| Reader files repointed | 8 (BuildingController, UnitAssignment, UnitCompany, Reports, Manager, PropertyOwner, TenantPortal, utility-unit; CompanyController's +3 is the reverted, marked reader) | 39 |
| Lines changed in those files | 95 added, 5 removed: **about 100** | — |
| Rebuild call sites | 16 `rebuildBuildingAddressFields(` calls, plus 17 select and 7 omit edits | — |
| Old-field mention lines before the change | 32 (`location`, `streetAddress`, `city`, `postalCode`, `country`, `state`, at `1242356`) | **244** (the 8 Tenant-only fields plus `tenantWithUserSelect`) |
| Shim | 46 lines (`building-address-compat.ts`) | in the foundation |
| Search filters repointed | 0 (the Building list's city/address filter was deferred) | about 6 files have identity searches |
| Outbound recipients | 0 | 7 files |

**Step 4 has no recorded engineer-hours.** It was built by an agent in about 17 minutes between the step 3 and step 4 commits, and that says nothing about an engineer's pace. So the yardstick is **size**, and hours come from this doc's own rates applied to step 4:
- Re-estimated the way §A does it, step 4's 8 files come to **7 h**: BuildingController's 6 sites 2.5 h, Manager 1 h, PropertyOwner 1 h, five single-site files at 0.5 h each. For about 100 changed lines with their tests, that is **about 14 changed lines an hour**. The doc's rates assume this pace.
- **Step 5 readers by size per file:** 39 × 12.5 lines = about 490 lines, which is **35 h**. That is below the doc's 40 h, so the per-file rates aren't optimistic per file.
- **Step 5 readers by size per field mention:** 244 × 3.1 lines = about 760 lines, which is **54 h**. Step 5's mentions sit nested two levels down (Tenant under Lease or Invoice), and searches and recipients need a Person query first. Step 4 had none of these. So the per-mention projection is the better upper bound, even though step 4's ratio is inflated by whole-row readers that had no mentions.
- **Factor: 54 / 40 = 1.35.** It is applied to every per-file line item for the high end.

| Item | Low (doc rates) | High (×1.35) |
|---|---|---|
| Readers (§1) | 40 | 54 |
| pm writers (§2) | 6 | 8.1 |
| Copy code (§3) | 2.5 | 3.4 |
| Seed code (§4) | 2 | 2.7 |
| Owner identity (§5) | 8 | 10.8 |
| Foundation (§6), fixed | 6.5 | 6.5 |
| Baseline re-capture (§4), fixed | 2 | 2 |
| **Repointable now** | **67** | **87.5** |
| Platform, blocked (§6) | 11 | 14.9 |
| **Everything** | **78** | **102.4** |

**Step 5 finished: 58 files (56–60), about 78–102 engineer-hours (10 to 13 days).** Of that, 50 files and 67–88 h can start now.

The order is the doc's, with the writers after the readers:
1. the foundation;
2. readers A1 → A5;
3. the seed's harness-only commit, with its re-captured baseline;
4. the writers and the copy-code retirement;
5. owner identity;
6. B and C, after Q4-14.

Only then can step 13 drop the fields.
