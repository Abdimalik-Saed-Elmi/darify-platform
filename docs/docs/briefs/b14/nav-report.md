# Brief 14 nav: the company administrator's sidebar restructure and the Utility to Service rename

Builder on Opus (the owner approved this; Fable was out of usage). The owner's instruction was the spec. For this change it overrides Appendix B A.1's rule that `adminRoutes` stays byte-identical.

## Branches
- **Web:** sukaan-web `spike/b14-nav`, cut from phase-0/screens @ 46af7e6, pushed.
  - `59d92dc`: the sidebar in the owner's shape (`app/sidebar/_components/SidebarRoutes.tsx` only).
  - `2c7ab9b`: the Utility to Service rename on screens, PDFs and templates (60 files).
- **API:** sukaan-api `spike/b14-svc`, cut from phase-0/boundaries @ 3d455f8, pushed.
  - `09b157f`: display texts only (19 files).
- **Demo API (not pushed, on no branch):** `C:\dev\sukaan-wt\b14-nav-demo-api`, which is `spike/b14-svc` plus a local merge of `origin/spike/b13-guide-seed-2` (e8461ac). Its `node_modules` is a junction to `b14-svc-api\node_modules`.

## Gates
| Gate | Result |
|---|---|
| web `tsc --noEmit` | 0 errors |
| `next build` | green |
| API `tsc --noEmit` | 0 lines |
| API full vitest | 163 files passed, 15 skipped; 1729 tests passed, 112 skipped |
| Golden master | **31/31 identical** (port 27246, hook `phase0-through-step9-with-8.ts`) |
| guard | FAIL, as expected. 3 allowed and 58 violations, listed below for the allowlist |
| harness:compare (re-seeded today, 27246/4246/3246) | 124 identical, 12 unfillable both times, 213 different. The 213 are classified below. |
| live mongo suites | not run. No logic changed; only strings. |
| ledger review | not needed. No money code changed; the books' strings were left alone on purpose. |

**harness:compare, classified** (script `C:\dev\sukaan-wt\.b14-nav-scripts\residual.js`). It removes the sidebar `<nav>` from both sides, then applies the declared rename to the baseline's visible text:
- **155 pages differ by the sidebar alone.** These are admin pages.
- **39 pages differ by the sidebar plus the declared Utility to Service rename.** These are admin pages, plus manager and tenant pages that reuse the renamed components (manager utility-charges, invoices, payments, rent-collection; tenant utility-bills).
- **19 pages differ for reasons not from this branch.** All of them come from the API line (3d455f8) or the guide seed, and match what c-report and hweb-report expected:
  - Fresh-seed ids: `leases/[id]`, `owners/[id]` ×4, `platform/user/[view]`.
  - Pages that answered 500 or failed at baseline and now render: `reports/occupancy`, `occupancy-vacancy`, `building-performance`, `meter-readings`, `owners/[id]@plot-owner`, `plotOwner/index`, manager `notifications` and `sms-logs`.
  - The default due date on `owner-invoices/generate` (admin and manager).
  - The seed's buyer name on `real-estate/deals`.
  - SkyProperty becomes Sukaan in `platform/settings/email-templates` (R9-35).
  - `ledger-accounts/[id]`: its only difference besides the sidebar is the books' own account text, which stays "Utility Charges"/"utility". That is correct: it is API data and was not renamed.

**Guard. Every path on the orchestrator's allowlist for this change:**
- `app/sidebar/_components/SidebarRoutes.tsx`: the restructure itself. `adminRoutes` was rewritten; the other roles' arrays are untouched.
- The other 57 web files: display-text-only rename, Utility to Service. No identifier, href, query key, enum value or API path changed. The ruled exception is one `console.error` string, which I reverted. In the guard's order:
  - `app/dashboard/_components/settings/{UtilityIntegrationDefaultsBar.tsx, integration-api.ts}`
  - `admin/_components/AdminDashboardView.tsx`
  - `admin/accounting/_components/{SplitProblemsAlert,TenantReceivablePanel}.tsx` and `accounting-api.ts` (reference-type labels)
  - `admin/accounting/profit-and-loss/page.tsx`
  - `admin/expense/_components/CategoriesTab.tsx`
  - `admin/financial/expense-categories/_components/List.tsx`
  - `admin/financial/invoices/_components/{CreateInvoiceForm,EditInvoiceForm,InvoiceStatCards,PartialPaymentGuide}.tsx`
  - `admin/financial/invoices/auto-generate/_components/AutoGenerateInvoices.tsx`
  - `admin/financial/payments/_components/List.tsx`
  - `admin/financial/payments/bulk-record/_components/BulkRecordPayment.tsx`
  - `admin/financial/utility-charges/_components/{PlacementHelp,RecordReadingsSheet,UtilityChargesList}.tsx`
  - `admin/reports/_components/reportDefinitions.ts`
  - `admin/reports/meter-readings/page.tsx`
  - `admin/reports/rent-collection/_components/{RentCollectionColumns,RentCollectionFilters}.tsx`
  - `admin/reports/utility-profit/page.tsx`
  - `admin/suppliers/[id]/page.tsx`
  - `admin/suppliers/_components/SupplierDialogs.tsx`
  - `admin/units/_components/UnitFormWizard.tsx` (two hints; already r91-allowed)
  - `admin/utilities/[id]/page.tsx`
  - `admin/utilities/_components/{BuyingRatesSection,Column,List,UtilityCompanyDetailView,UtilityCompanyForm,types}.tsx` and `users/List.tsx`
  - `admin/utilities/bulk-bills/_components/{BulkBillDetailDialog,BulkBillsPage,NewBulkBillDialog}.tsx`
  - `app/dashboard/tenant/_components/TenantDashboardView.tsx`
  - `tenant/utility-bills/[billId]/page.tsx` and `tenant/utility-bills/_components/List.tsx`
  - the 13 provider-portal files under `app/dashboard/utility/**`
  - `components/pdf-html/{BillPdfTemplate,DownloadUnitUtilityStatementPdfButton,UnitUtilityStatementPdfTemplate}.tsx`
  - `components/utility/UtilityUsageSection.tsx`
  - `lib/billing-period.ts`
  - `IntegrationSetupCards.tsx`, which is already on the accepted list.

## Before and after item counts (admin, all lines on, in-house service flag on)
Counts are navigable entries. The after column is read from the live DOM (`shots\sidebars.json`).

| Before | Entries | After | Entries |
|---|---|---|---|
| Overview | 1 | Overview | 1 |
| Management (8 sub-groups: Property 5, Tenants 3, Financial 11, Accounting 7, HRM 8, Operations 3, Utilities 2+1, Reports 11+1) | 52 | Property Management (Register 5, Letting 4, Rent & charges 3, Owners 2) | 14 |
| Association (Associations 1, Levies 4, Statements 2) | 7 | Association Management (Register 1, Levies 4, Statements 2) | 7 |
| Real Estate | 4 | Real Estate | 4 |
| Inventory & Sales (Inventory 5, Sales 6) | 11 | Money & Books (Cash 3, Books 3, Statements 3, Costs 3) | 12 |
| Module Access | 1 | Reports (Property 6, Money 2, Services 1, Shop 1) | 10 |
| System (Admin 3, Settings 3) | 6 | Services | 2 |
| | | Shop & Stock (Sales 4, Stock 3) | 7 |
| | | Staff | 8 |
| | | Communication | 2 |
| | | System (Users, Module Access, Audit Logs, Automation, Settings 3) | 7 |
| **Total** | **82** | **Total** | **74** |

**The 8 removed entries:**
- Create actions: New Utility Company, Add new inventory, New product, Add stock.
- Duplicates: Profit & Loss under Reports, Stock valuation under Inventory.
- Not in the owner's shape: All Reports (still reached from the Dashboard's "Reports" tile and the report breadcrumbs) and Expenses by Category (`accounting/expenses`; still reached from the Accounting tabs and the reports hub).
- No page, URL or link was removed. The removed entries pointed at pages that remain. The only other links to those pages are the reports hub cards and the `reports/profit-and-loss` redirect, and both still work.

**Flag-dependent entries:** Bulk Bills and the Reports "Services" group (Service Profit) appear only when the company runs an in-house provider, exactly as before.

## Locked lines (verified on screen)
- **What I did:** on the module-access screen as ahmed, I unticked his Real Estate access and saved ("Module access updated"), then reloaded.
- **What it shows:** Real Estate stays in place between Association Management and Money & Books. Its four entries carry the Lock icon, which System Start already uses.
- **What a locked entry opens:** Listings shows "Error loading listings: Ask your administrator for access to the Real Estate module." That is the API's own layer-2 refusal (`GET /admin/sales/listings`: 403, MODULE_ACCESS_NOT_GRANTED). The data is not reachable, as ADR-008 with R7-SW-2 requires.
- Access was restored afterwards.
- **Not demonstrated on screen:** the "not sold" case (company Current Use none, layer-1 "This needs the … module"). The seed has both lines on. The platform's Company Modules switch moves a line to read_only (wind-down), not none, so it shows unlocked without write actions. The code path is the same: `moduleUseFor === "none"` makes the line locked.
- **Round-10 candidate:** the catalogue still has no locked pattern (R9-18). I built the nearest following version: the existing icon on the existing `SidebarItem`/`SidebarDropdown`, no new component, and no "Locked" text. The owner's approval of this look should be recorded as the amendment to ADR-008's Brief 13 note.
- While module access is still loading, neither line is drawn (no false "locked" flash).

## The word "utility": counts
The method is an AST scan of display strings (JSX text, display attributes, string literals that are not ids, paths, enum values, imports, comparisons or object keys). It uses `C:\dev\sukaan-wt\.b14-nav-scripts\utility-scan.js`. API logs, imports, architecture and tests are excluded.

| | Before | After |
|---|---|---|
| Web (app, components, lib, hooks) | 197 | 4 |
| API | 147 | 63 |

**Web, left (4):**
- The account name Utility Purchases, in two places: the Bulk Bill dialog's "posts Utility Purchases and Owed to Suppliers" and accounting/expenses "utility purchases". It is the books' Ledger Account name.
- The manager sidebar's "Utility Charges" and the tenant sidebar's "Utility Bills". They are reported, not changed, as instructed.

**API, left (63). Every one is held back for a stated reason:**
- **STOPPED: pinned by the PM route characterisation fixtures** (`src/routes/admin/__fixtures__/pm-routes-at-*.json`; a frozen-response pin, the same class as the golden master). The four sentences are left everywhere they occur:
  - "Utility company not found" (19 sites)
  - "Bulk Utility Bill not found" (3)
  - "Utility charge not found" (2)
  - "Choose the Utility Provider" (1)

  Changing them needs the owner's or orchestrator's decision to re-pin the fixtures.
- **In the golden master or the books** (money code; Opus review if ever changed):
  - account names: Utility Purchases, Utility Income, Uncollected Supplier Utility, Owed to Utility Providers
  - the chart-of-accounts descriptions
  - the opening-balance and health-check texts
  - the journal memos and Cash & Bank descriptions ("Bulk Utility Bill payment: …" is in the golden master)
  - the catch-up port labels and the supplier re-post texts
- **Stored records, not labels:**
  - invoice notes ("Utility charges", "Bulk-generated invoice (utilities / deposit)")
  - audit-log descriptions (6)
  - the supplier bill category
- **Messages that name a request field:** `utilitiesMonth`, `utilitiesPeriodStart/End`.

**Changed in the API (84 strings, all display):**
- refusal, success and validation messages
- the SMS, WhatsApp and email reminder texts and subjects (bill reminder, bill send, unit statement reminder)
- the provider PDF company-name fallback
- the "Own service (our company)" wording, matched to the web checkbox
- the in-house refusal now points to "Property Management → Rent & charges → Service Charges"

**Not swept (data, not code):** email or SMS templates a company has already saved in its database.

## Labels I believe are wrong but did not change (the owner decides)
1. **"Service Charges" collides with the owner service charge.** Owner Invoices are "owner service charge" bills (OwnerInvoiceList, GenerateOwnerInvoices, P&L "Owner Service Charges"). Now the tenant Service Charges sit in Rent & charges and the owner service charges sit in Owners. This is the biggest risk in front of a client.
2. **Stock In and Usage open forms.** These are the old "Add new stock" (`inventory/stock-in`) and "Use Inventory" pages, kept because the shape names them. By fix 1 they are actions. The Supplies list already has Stock In and Use buttons. Removing them is two lines.
3. **Units versus the pages.** The nav says Units, but the units page still says "Apartments" and "Add apartments", along with "Apartment details", "Apartment not found", the lease form's "Apartment" fields, the termination wizard, "Total Apartments" on Occupancy, and the listing detail's "Apartment" (36 uses in the admin tree).
4. **Properties versus Buildings.** The nav says Properties, but the page title, "New Building" and the breadcrumbs say Buildings. Under ADR-006 a property is land.
5. **Transfers.** The route is `bank-deposits`, but the page says "Move money between Cash & Bank Accounts".
6. **Inventory.** The nav says Inventory, but the page title is "Supplies" and its breadcrumb is Inventory › Supplies.
7. **"Expenses" means three different pages:** Costs › Expenses (the records), Reports › Money › Expenses (the report), and the Accounting tab "Expenses" (expenses by category).
8. **Repeated names:**
   - "Owners" is both a Register entry (the legacy Owner register) and the money group name.
   - "Sales" is the group and its own first sub-item ("Sales" = `pos?tab=sales`), and Real Estate is also sales.
   - "Statements" appears in both Association Management and Money & Books.
9. **"Audit Logs" versus "Admin Audit Logs"** (page title).
10. **"Payment Methods"** is in no part of the shape. I kept it under Cash because nothing else links to it.

## Items not in the shape, or kept against it
- **Archived Leases stays as its own entry, under Letting.** The catalogue has no archived-view pattern: pattern 9 and the list pattern name none, and "archived" appears only as a badge tone. Note that the Leases list already carries its own "Archived" link and an Archived status tab, so dropping the menu entry later loses nothing.
- **Payment Methods is kept** (see 10 above).
- **The owner's count was off by one:** Stock Valuation appeared twice in the admin menu, not three times. The third was the manager's.
- Every requested item maps to an existing route. None was left out.

## The other roles (reported, not changed)
- **Manager:**
  - Create actions: "Add new inventory", "Add new stock", "New product", "Add stock", "New User".
  - Labels: "Apartments", "Utility Charges", "Archived Leases" as a separate entry, and "Transfers" (same issue as admin).
  - No Profit & Loss; Stock Valuation once.
  - The same "Management" mega-group with 30 entries.
  - The manager sees no Association or Real Estate line at all.
- **Owner:** Dashboard, My Unit, My Requests, Owner Invoices. No create actions, duplicates or "utility". "My Unit" is singular, while an owner can hold several units or a plot.
- **Tenant:** "Utility Bills" in the menu. The tenant pages it opens now say "Service bills", so the two disagree until the owner allows the menu rename. No create actions or duplicates.
- **Platform (not asked):** "New Company" and "New User" are create actions in the menu.

## Screenshots (`C:\dev\sukaan-wt\.b14-nav-scripts\shots\`)
- `admin-sidebar-all-unlocked.png`: every group opened.
- `admin-sidebar-real-estate-locked.png`
- `module-access-real-estate-off.png`
- `locked-listings-page.png`: the refusal on the page.
- `page-service-providers.png`, `page-service-charges.png`, `page-bulk-bills.png`, `page-leases.png`
- `manager-sidebar.png`, `owner-sidebar.png`, `tenant-sidebar.png`
- `sidebars.json`: the DOM read.

## Machine
- Holds: A 19:40–19:55 (gates), B 19:55–20:16 (reset and compare), C 20:18–20:20 and D 20:21–20:22 (click-through and locked check). There was no reaper stop.
- Ports 27246, 4246 and 3246 are closed. The owner's ports and `.b14-owner-demo` were never touched.
- A first click run failed on my own script (it read the hidden mobile sidebar). I fixed it and re-ran.

## What the brief got wrong
- It says a locked item opens the "This needs the … module" page. For a per-user revoke, the API answers with layer 2, "Ask your administrator for access to the Real Estate module." The layer-1 sentence appears only when the company has no entitlement, and no seeded company is in that state.
- The PM route characterisation fixtures pin four "utility" refusals. The sweep cannot finish without a re-pin decision.
- Stock In and Usage in the owner's shape conflict with fix 1.
