# Harness compare: spike/b16-web-int @ f7f8819 (2026-11-13)

Verdict: the documented `harness:compare` ran to the end (exit 1). Of 337 comparable pages, 14 are hash-identical. 322 differ, plus one status change. **Not every Property Management page is identical apart from the declared changes.** The baseline predates landed Brief 14 and 15 work (the Service rename and the sidebar restructure), and it holds several error states from an older API. Details below.

## What ran

- API: sukaan-api detached worktree `C:\dev\sukaan-wt\b16-cmp-api` at **fac1d3e** (= origin/phase-0/boundaries), plus ONLY `scripts/demo/*` checked out from `origin/spike/b15-demo-seed` (a521d40, based on fac1d3e). fac1d3e has no `scripts/demo` and so no seeder, and the earlier reports seed through it. `src/` is untouched. node_modules is a junction to b15-int's. The worktree, junction and slot are removed.
- `b15-int` was not used. The orchestrator's switch to int5 does not affect this run. The API served fac1d3e source.
- Scripts: `C:\dev\sukaan-wt\.b16-cmp-scripts\`, copied from `.b13-int-scripts` with ports changed. Ports: mongod 27255 (fresh dbpath `.mongo-b16-cmp`), API 4255, web 3255. The pass-through rate limiter hook is the same as before.
- Commands, in order:
  1. `bash reset.sh` (fresh DB, seeded 2026-11-13, ts-node `reset-b13.ts`, exit 0)
  2. `node web-b13.mjs build` (next build in `C:\dev\sukaan-wt\b13-land-web`, NEXT_PUBLIC_API_URL=http://localhost:4255, exit 0)
  3. `bash start-api.sh` and `node web-b13.mjs start` (next start -p 3255), both detached
  4. In `b13-land-web`: `HARNESS_WEB_URL=http://localhost:3255 HARNESS_API_URL=http://localhost:4255 node harness/dom-snapshot.mjs compare --parallel 2` (exit 1). Log: `.b16-cmp-scripts/compare.log`. Diffs: `b13-land-web/harness/.compare/diffs/`. Baseline NOT touched or re-captured.
- Stopped everything. Ports 3255, 4255 and 27255 are closed (only TIME_WAIT sockets remain). The run slot was freed. The web worktree is clean.

## Raw harness result

`baseline 9e99c1a7671d (captured 2026-11-11 03:03) vs current f7f8819f6943`:
- identical 14
- masked-only 0
- unfillable both times 12
- status changed 1: `manager/notifications/send-sms` ok -> redirected (declared change 4)
- DIFFERENT 322
- missing 0
- crash-at-baseline now rendering 0
- failed to load: none (no crash, 404 or capture error in the current run)

## Why 322 differ: the sidebar

The Brief 14 sidebar restructure and Service rename were landed after this baseline was captured. This changes the sidebar on every admin and manager page (see "Sidebar changes" below). I did NOT change the comparison. As a supplementary analysis only, I stripped the `<nav class="w-full py-2">` blocks from baseline and current pages and compared the rest. Script: `.b16-cmp-scripts/strip.mjs`. Result: **254 pages identical apart from the sidebar, 83 still differ.** Sidebar-only pages include `admin/buildings/[id]` and `manager/buildings/[id]` (the new Businesses section is `data-module` masked, so the harness cannot see it) and the whole associations family except the detail page.

### The 83 remaining differences, classified

**A. Declared changes (matched):**
1. "Total Apartments" -> "Total Units": `admin/index`, `manager/index`, `manager/leases/archive`, `manager/financial/payments/record`. That is 1 admin and 3 manager pages, as declared. No other page changed this label. `admin/reports/occupancy-vacancy` still shows "Total Apartments", but its baseline was an error state.
2. Wizard has a 7th step, "Businesses" ("Step 1 of 7", "Which businesses it is in"): `admin/buildings/new`, `admin/buildings/[id]/edit`, `manager/buildings/[id]/edit`. The manager edit page is also affected, which the declaration did not name explicitly.
3. `admin/associations/[id]`: a new building row ("Waberi Heights · 12 units", 100.0%) in the ownership table. The other new sections are not visible here (masked data-module or unchanged).
4. `manager/notifications/send-sms` now redirects to `/dashboard/building_manager/notifications`. `manager/notifications` changed, but the baseline held "Route not found" and the current page renders the SMS cards. It still contains one "Send SMS" string. `admin/notifications` differs only in chart geometry, with no text change.

**B. Not declared, and caused by landed Brief 14/15 work (the baseline is older than these):**
- The Service rename (Utility -> Service) on about 45 pages. It covers accounting accounts ("Service Income", "Service Purchases"), invoices and payments labels, "Service Bills", "Service Providers", "Bulk Bills", "Service Profit", the units edit hints, the reports index, and the dashboard tiles ("Services Collected", "Service profit"). Pages: `admin/accounting*`, `admin/financial/*`, `admin/utilities*`, `admin/reports*` (utility-profit, rent-collection, profit-and-loss, index), `admin/suppliers/[id]`, `admin/units/[id]/edit` (flat and plot), `admin/index`, `manager/index`, and the matching manager pages.
- "Transfers" -> "Bank Deposits" with a "Record Deposit" button: `admin/financial/bank-deposits`, `manager/financial/bank-deposits`.
- "Your apartments"/"My unit" -> "Your units"/"My units": `owner/my-unit`, `plotOwner/my-unit`.
- `platform/settings/email-templates`: SkyProperty -> Sukaan in the template preview (a platform page).

**C. Baseline held an error state from an older API; the current page renders real content:**
- `admin/reports/occupancy`, `admin/reports/occupancy-vacancy`, `admin/reports/building-performance` (baseline "Internal Server Error")
- `admin/reports/meter-readings` (baseline "Failed to build meter reading report")
- `admin/owners/[id]@plot-owner` (baseline "Failed to fetch owner summary")
- `manager/notifications/sms-logs` (baseline "Route not found", the known flake)
- `manager/notifications` (the same baseline error; the current page shows the SMS cards)
- `plotOwner/index`: a new "Rent receivables" card renders where the baseline had none

**D. Day-bound and seed noise, not product changes:**
- Weekday "Wed" -> "Fri" (`admin/index`, `manager/index`, `admin/pos`, `manager/pos` and others).
- Dates: `admin/settings/pdf` ("Due Nov 18" -> "Nov 20"), `admin/reports/stock-valuation` ("As of Nov 12" -> "Nov 14", also manager), `platform/reports/companies` ("12 Oct" -> "14 Oct"), `platform/user/[id]` ("Nov 11" -> "Nov 13", and its ID).
- Overdue dates 2026-10-31 -> 2026-11-01 (`admin/reports/overdue`, `manager/reports/overdue`).
- Fresh-seed record ids (`admin/leases/[id]`, `manager/leases/[id]`, `admin/owners/[id]@first`, `manager/owners/[id]`).
- `admin/real-estate/deals`: the buyer name "Buyer name not available" -> "Hodan Cumar Shire" (seed difference).
- `admin/reports/maintenance-summary`: building order swapped (Waberi Heights / Bakara Plaza).
- Recharts geometry (x positions, point counts) on `admin/reports/communication/sms-delivery`, `manager/reports/communication/sms-delivery`, `admin/notifications`, `owner/index`.
- `admin/financial/owner-invoices/generate` and the manager version: a new "01 Nov 2026 – 30 Nov 2026" line, and the date field defaults to "10 Nov 2026" where the baseline showed "Pick a date". Not declared, and not explained by the seed alone. **Flag for a decision: it needs a look** (a default-date change, or a day-bound default computed from today).
- `manager/reports/meter-readings` and `admin/reports/meter-readings`: label and button class differences beyond the error state (the meter reading diff is large because the page now renders).

## Sidebar changes (exact, from the index page of each role)

- **admin**: the group header "Management" -> "Property Management".
  - Removed top-level groups: Property, Tenants, Financial, Accounting, HRM, Operations, Utilities, and the sections "Inventory & Sales" (Inventory, Sales) and "System" (Admin, Settings).
  - Added groups: Register (Properties, Units, Unit Types, Owners, Unit Assignment), Letting (Tenants, Leases, Archived Leases, Maintenance), Rent & charges (Invoices, Payments, Service Bills), Owners (Owner Invoices, Owner Payments), Money & Books, Services, Shop & Stock, Staff, Communication, System.
- **manager**: the same restructure.
  - Added groups: Register (Buildings, Units, Unit Types, Owners, Unit Assignment), Letting (All Tenants, Leases, Archived Leases, Maintenance), Rent & charges, Owners, Money & Books, Shop & Stock, Communication, System.
  - Removed: Property, Tenants, Financial, Operations, the Inventory/Sales sections, System > Users, and the Account link to settings.
- **owner, plotOwner, tenant, platform**: sidebars identical to the baseline.
- I did not check from the DOM whether the manager Send SMS item is hidden by the hweb work (collapsed groups are not rendered). The page itself redirects.

The group lists above come from top-level group labels. Collapsed groups hide their children in the DOM, so only the children of the active group are listed.

## Answer

Every Property Management page identical apart from the declared changes? **No.** After the supplementary sidebar strip, 254 of 337 are identical and 83 differ. Of those 83, the declared changes are 1 (tile label, 4 pages), 2 (wizard, 3 pages), 3 (association detail) and 4 (Send SMS redirect and notifications). The undeclared ones are the Service rename, Transfers -> Bank Deposits, the owner "units" wording and the sidebar restructure, all from landed Brief 14/15 work. There are also baseline error states that now render, and day-bound or seed noise. The one item that remains unexplained is the owner-invoices/generate default date line. The cleanest fix is a baseline re-capture on a landed integration branch, which the orchestrator must arrange, because I was told not to touch the baseline.
