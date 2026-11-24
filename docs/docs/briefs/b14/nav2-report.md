# Brief 14 nav2: the owner's second sidebar change

Builder on Opus (the owner approved; Fable was out). The owner's design from the grilling session was the spec. Navigation only.

## Branch
- **Web:** sukaan-web `spike/b14-nav2`, cut from phase-0/screens @ 7088a6b, pushed. Tip **`f7fc919`**, one commit, two files:
  - `app/sidebar/_components/SidebarDropdown.tsx`: extended (see "The component").
  - `app/sidebar/_components/SidebarRoutes.tsx`: the seven admin sections are marked as dropdown sections; `managerRoutes` rewritten in the same shape; the render draws the divider and the dropdown sections.
- No API change, no page change, no href change. The owner, tenant, platform and service-provider arrays are untouched.

## Gates
| Gate | Result |
|---|---|
| web `tsc --noEmit` | 0 errors |
| `next build` | green (6 min hold, 21:11 to 21:18) |
| guard | FAIL, as expected: 1 violation, 1 "allowed" on a rule this change outgrows (below) |
| harness:compare (re-seeded today, 27247/4247/3247) | 33 identical, 12 unfillable both times, 304 different. Every one of the 304 is classified below; nothing outside the admin and manager sidebars moved. |
| click-through (`click2.mjs`) | 43 checks, 0 failed |
| golden master, API suites | not run: no API code touched |
| ledger review | not needed: no money code |

### Guard: paths for the orchestrator's allowlist
- `app/sidebar/_components/SidebarDropdown.tsx`: **VIOLATION** (not on the list). The "extended" change below.
- `app/sidebar/_components/SidebarRoutes.tsx`: the guard passes it under the Appendix B A1 entry, whose text says "adminRoutes, managerRoutes and tenantRoutes stay byte-identical; no RouteType field". This change rewrites `managerRoutes` and adds `SectionType.dropdownIcon` (a SectionType field, not RouteType). The entry's rule text should be updated with the owner's nav2 instruction, as was done for nav.

### harness:compare, classified (`C:\dev\sukaan-wt\.b14-nav2-scripts\classify2.js`, output `classify2.json`)
**A. Against the committed baseline** (nav's method: remove the sidebar `<nav>` from both sides, apply the declared Utility to Service rename):
- 246 pages differ by the sidebar alone; 39 by the sidebar plus the declared rename (the same 39 as nav); 19 other.
- The 19 "other" are **exactly nav's 19** (none new, none gone): fresh-seed ids, pages that failed at baseline and now render, the default due date, the deal buyer name, SkyProperty to Sukaan, the ledger account text. All from the API line or the seed, none from this branch.
- Sidebar-class pages by role: admin 179, manager 104, tenant 2. The 2 tenant pages are `tenant/index` and `tenant/utility-bills`, in nav's rename class for their page text; their sidebar is unchanged (B).

**B. Against nav's own capture of the same code** (b14-nav @ 2c7ab9b, whose app equals 7088a6b; 337 pages, none missing):
- The sidebar changed on **admin 189 and manager 110 pages, and on no page of any other role** (owner, tenant, platform, plotOwner: sidebar byte-identical).
- With the sidebar removed, **329 of 337 pages are byte-identical** to nav's run. The 8 that differ are fresh-seed ids only (leases/[id], owners/[id]@first and @plot-owner, for admin and manager; platform user/[view]) and the email-template logo URL, which carries the web port (3246 vs 3247).

## The design as built
1. Overview / Dashboard on top; the three lines unchanged and fully open: Property Management (Register, Letting, Rent & charges, Owners), Association Management (Register, Levies, Statements), Real Estate (Listings, Deals, Titles, Holds).
2. A thin divider under Real Estate (the existing `mx-4 my-3 border-b border-white/10` divider already used under the dashboard section), then seven one-line dropdowns with no heading: Money & Books, Reports, Services, Shop & Stock, Staff, Communication, System. Items and order exactly as on 7088a6b (the `adminRoutes` data is unchanged; only `dropdownIcon` was added to the seven sections).
3. Inside an open section the sub-groups are small grey labels (`<p>`, 10px, uppercase, zinc-500: the SectionDivider's own text style), not clickable. Money & Books: Cash/Books/Statements/Costs; Reports: Property/Money/Services/Shop (Services only with the in-house provider flag, as before); Shop & Stock: Sales/Stock; System: Settings. Every page is one link, one click. No nested dropdowns.
4. All seven start closed. On load and on every navigation the section holding the current page opens and the others close; the current item is highlighted and the section line takes the existing active tone. Opening another section closes the open one; clicking an open section's line closes it. A line page (for example Invoices) closes all seven.
5. **Icons.** The seven sections had no icon of their own. Each uses an icon already in the file for that area: Money & Books Landmark (Cash), Reports BarChart3 (Property), Services Zap, Shop & Stock ShoppingCart (Sales), Staff UserCog, Communication MessageSquare, System Settings.
6. **Locked lines:** unchanged code path (`withBusinessLines` / `lockedSection`). With ahmed's Real Estate revoked, Real Estate stays in place with the Lock icon on all four entries; Association Management stays unlocked; the seven sections stay below, closed. Access was restored (API 200 both ways).
7. **Module Access** still lands in System after Users when a switched module is on (`withModuleAccessRoute` unchanged); `/dashboard/admin/module-access` opens System with Module Access highlighted.

### The component (the catalogue's "extended" rule)
The sections reuse `SidebarDropdown`, the component the line sub-groups use. It could do neither "one at a time" nor labels, so it was extended with optional additions only:
- `open?` and `onOpenChange?`: when `open` is passed the parent controls it (SidebarRoutes holds the one open section). When it is not passed, the internal state and the auto-open effect are exactly as before.
- `SidebarSubItem.isLabel?`: a label row, rendered as a grey `<p>` and skipped by active matching.
- `hasActiveSubItem(...)` exported, built on the existing `matchesSubItem`.
- Every existing usage passes neither prop and no label, so its rendering is identical. Proven by B: no page of any other role changed, and the line sub-groups on admin and manager pages render as before.

## Manager
The admin's treatment, built from the manager's own entries. Property Management is the open line; everything else is a one-line dropdown under the divider.
- **Property Management:** Register (Buildings, Units, Unit Types, Owners, Unit Assignment), Letting (All Tenants, Leases, Archived Leases, Maintenance), Rent & charges (Invoices, Payments, Service Charges), Owners (Owner Invoices, Owner Payments).
- **Money & Books:** [Cash] Cash & Bank, Transfers, Payment Methods; [Costs] Expenses, Expense Categories.
- **Reports:** All Reports; [Property] Rent Collection, Occupancy & Vacancy, Tenant History, Tenant Statement, Maintenance Costs, Meter Readings; [Money] Cash & Bank Statement, Expenses; [Shop] Stock Valuation.
- **Shop & Stock:** [Sales] Terminal, All sales, All products, Shop accounts; [Stock] All inventory, Use Inventory.
- **Communication:** SMS. **System:** Users, Settings.
- **Removed (create actions):** Add new inventory, Add new stock, New product, Add stock, New User. Each list page already has its own create button, so none was added: Supplies (New item, Stock In: dialogs), Products (New product, Stock In), Users (New User). They are shared admin pages whose links go through `lib/portal-link`, which rewrites `/dashboard/admin` to `/dashboard/building_manager`, so they work for the manager.
- **Labels:** Apartments to Units; Utility Charges to Service Charges (the only "Utility" in the manager menu). No href changed.
- **Regrouping decision (mine; the owner said "the same treatment"):** the manager's old groups (Property, Tenants, Financial, Operations, Reports, Inventory, Sales, Users, Account) were mapped onto the admin's group names, with each entry under the group the admin uses for the same page. Item labels were kept except the two renames ("All Tenants", "All sales", "Use Inventory" stay). "All Reports" is kept (the admin's was removed in nav; the manager's was not asked). If the owner wanted only the old groups folded, this is a data-only change in `managerRoutes`.

## Before and after item counts (navigable entries, read from the live DOM; `shots\sidebars.json`)
**Admin** (all lines on, in-house flag on). Entries are unchanged; only the presentation changed.

| Section | Before (7088a6b) | After |
|---|---|---|
| Overview | 1 | 1 |
| Property Management (line) | 14 | 14 |
| Association Management (line) | 7 | 7 |
| Real Estate (line) | 4 | 4 |
| Money & Books | 12 (heading + 4 sub-groups) | 12 (dropdown, 4 labels) |
| Reports | 10 (heading + 4 sub-groups) | 10 (dropdown, 4 labels) |
| Services | 2 | 2 (dropdown) |
| Shop & Stock | 7 (heading + 2 sub-groups) | 7 (dropdown, 2 labels) |
| Staff | 8 | 8 (dropdown) |
| Communication | 2 | 2 (dropdown) |
| System | 7 | 7 (dropdown, 1 label) |
| **Total** | **74** | **74**, of which 25 always visible, 49 one section-click away |

**Manager**

| Before (7088a6b) | Entries | After | Entries |
|---|---|---|---|
| Overview | 1 | Overview | 1 |
| Management (Property 5, Tenants 3, Financial 10, Operations 2, Reports 10) | 30 | Property Management (Register 5, Letting 4, Rent & charges 3, Owners 2) | 14 |
| Inventory | 4 | Money & Books (Cash 3, Costs 2) | 5 |
| Sales | 6 | Reports (1 + Property 6, Money 2, Shop 1) | 10 |
| System (Users) | 2 | Shop & Stock (Sales 4, Stock 2) | 6 |
| Account (Settings) | 1 | Communication | 1 |
| | | System (Users, Settings) | 2 |
| **Total** | **44** | **Total** | **39** (the 5 create actions removed) |

Owner and tenant sidebars: byte-identical to nav's read (`sidebars.json` compared).

## Screenshots (`C:\dev\sukaan-wt\.b14-nav2-scripts\shots\`)
- `admin-dashboard-all-closed.png`: Dashboard, all seven closed.
- `admin-payrolls-staff-open.png`: Payrolls, Staff open by itself, Payrolls highlighted.
- `admin-money-books-open.png`: Money & Books opened by a click, grey labels Cash/Books/Statements/Costs, Staff closed.
- `admin-real-estate-locked.png`: Real Estate locked (four Lock icons). The line sub-groups are opened in this shot by the reader.
- `manager-sidebar.png`: the manager on the Dashboard; `manager-reports-open.png`: Rent Collection with Reports open by itself.
- `sidebars.json`: the DOM read of every section, label and entry.

## Things to know
- **Collapsed sidebar (desktop icon rail):** as with every existing sub-group, a dropdown cannot open while the rail is collapsed; its icon shows a tooltip. Before this change the Staff, Services, Communication and System plain entries were each an icon on the rail; now those pages need the rail expanded. The mobile drawer is never collapsed, so it is unaffected.
- The guard's A1 rule text for `SidebarRoutes.tsx` is stale (see Gates).

## Machine
- Hold A 21:11:17 to 21:18:04 (node_modules copy, tsc, guard, build). Hold B 21:18:25 to 21:39:04 (reset, stack, harness:compare, click-through). No reaper stop.
- Ports 27247, 4247 and 3247 closed at the end ("ports closed"). The owner's demo and other builders' ports were not touched.
- Demo API: `C:\dev\sukaan-wt\b14-nav-demo-api` (nav's, unchanged), seeded into this run's own dbpath `.b14-nav2-scripts\mongo`.

## What the brief got wrong
- "Its existing icon": the seven sections had no icons. I used icons already in the file for those areas (listed above).
- "The manager's create actions ... if a list page has no create button, add one": every list page already had one, so nothing was added.

---

## Round 2 (the owner's corrections, same night)

### Branches
- **Web** `spike/b14-nav2`: `77a0a54` (line sub-groups start open), then tip **`802f54e`** (labels).
- **API** `spike/b14-svc2` from 09b157f: tip **`ee28fae`**, 3 files, display strings only.

### What changed
1. **The lines are fully open.** Every sub-group of Property Management, Association Management and Real Estate starts open on every page (admin and manager). The user can still close one, and the lines are not part of one-at-a-time; only the seven lower dropdowns are. This is `SidebarDropdown` `defaultOpen?` (optional). Without it the state starts closed as before; with it the state starts open, and the group opens again when the rail is expanded. SidebarRoutes passes it only for sections titled with one of the three line names.
2. **Service Charges reads Service Bills** on exactly the 20 web lines nav renamed from "Utility Charges", and nowhere else:
   - admin and manager nav;
   - the list title, toast, error, empty state, empty message and remove dialog (`UtilityChargesList.tsx` 253/471/649/660/680/688);
   - the record sheet's back link and "View service bills" (`RecordReadingsSheet.tsx` 788/1544);
   - `EditInvoiceForm.tsx` 672 and `PartialPaymentGuide.tsx` 30;
   - meter-readings 213 and utility-profit 210/237/253/372;
   - the two meter hints in `UnitFormWizard.tsx` (977/997).
   The owner service charge texts (Owner Invoices, unit types, unit override, owner page, P&L "Owner Service Charges", the PDFs) are untouched.
   - **API:** the 12 strings nav made "service charge(s)" now say "service bill(s)": 10 in `UtilityChargeController.ts`, the in-house refusal's path "Rent & charges → Service Bills" in `UtilityBillController.ts:103`, and `utility-charge.service.ts:358`. The four fixture-pinned refusals are untouched, and so are Stock In and Usage.
3. **Tenant menu:** Utility Bills reads Service Bills (`SidebarRoutes.tsx:818`). This is the only tenant change.
4. **Transfers reads Bank Deposits** in the admin and manager nav and in the page's `<h1>` (`bank-deposits/_components/List.tsx:112`). The "Record Transfer" button and dialog were not asked about and are unchanged.

### Gates (round 2)
| Gate | Result |
|---|---|
| web tsc / next build | 0 errors / green |
| API tsc | 0 lines |
| API vitest | 163 files passed, 15 skipped; 1729 tests passed, 112 skipped (same as nav) |
| Golden master | **31/31 identical** (port 27247, hook phase0-through-step9-with-8) |
| harness:compare (full, re-seeded today) | 26 identical, 12 unfillable, 311 different, classified below |
| click-through (`click3.mjs`) | 20 checks, 0 failed |

**Guard paths:**
- Violations: `app/sidebar/_components/SidebarDropdown.tsx` and `app/dashboard/admin/financial/bank-deposits/_components/List.tsx`.
- "Allowed" under existing entries: `SidebarRoutes.tsx` (stale A1 text), `EditInvoiceForm.tsx`, `PartialPaymentGuide.tsx`, `RecordReadingsSheet.tsx`, `UtilityChargesList.tsx`, `reports/meter-readings/page.tsx`, `reports/utility-profit/page.tsx` and `UnitFormWizard.tsx`.

**harness, against nav's capture of 7088a6b** (`classify-e.txt`):
- The sidebar changed on admin 189, manager 110 and tenant 9 pages, and on no owner, platform or plotOwner page.
- With the sidebar removed, 21 of 337 pages differ:
  - 13 are the declared labels: bank-deposits ×2, utility-charges ×2, utility-charges/record ×2, meter-readings ×2, utility-profit, units edit ×3.
  - 7 are seed ids or the web port, as in round 1.
  - 1 is not from this branch: `admin/reports/maintenance-summary`, where two equal bars (Waberi Heights, Bakara Plaza) swap order. That is a tie in the chart's sort; no maintenance code was touched.

**Machine:** hold C 21:43–21:50, D 21:51–21:59 and E 21:59–22:18. No reaper stop, and ports 27247/4247/3247 are closed. The API worktree `C:\dev\sukaan-wt\b14-svc2-api` has a `node_modules` junction to `b14-svc-api`.

**Shots (retaken):** `admin-dashboard-all-closed.png` (lines open, seven closed), `admin-payrolls-staff-open.png`, `admin-money-books-open.png`, `admin-real-estate-locked.png`, `manager-sidebar.png` and `tenant-sidebar.png`.

### Sweep: screens that show BOTH a tenant's service bills and the owner's service charge (reported, not changed)
1. **Profit & Loss** (`app/dashboard/admin/accounting/profit-and-loss/page.tsx:162-163`), the highlights:
   - "Owner Service Charges" is the period balance of account 4200 Owner Service Charge Income (Owner Invoices issued).
   - "Service profit" is 4300 Utility Income minus Utility Purchases (`sukaan-api src/services/books/financial-statements.ts:262-263`). That is tenant service bills on Invoices less the bulk bills bought.
   - The same page's revenue rows list both accounts by their API names: "Owner Service Charge Income" (4200) and "Utility Income" (4300) (`src/services/books/chart-of-accounts.ts:80-81`).
2. **Chart of Accounts, Account Balances and the ledger-account page** list both accounts side by side:
   - 4200 "Owner Service Charge Income", connected to "Owner Invoices".
   - 4300 "Utility Income", connected to "Utility Charges on Invoices".
   - The books' names and connectedTo texts are API data in the golden master, left alone on purpose. Note that the 4300 connectedTo still says "Utility Charges".
3. No PDF, statement, owner-portal or tenant-portal screen shows both. The owner PDFs show only the owner service charge; the unit and tenant statements show only the service bills. The admin Dashboard's "Services Collected" tile shows tenant service bills only.
