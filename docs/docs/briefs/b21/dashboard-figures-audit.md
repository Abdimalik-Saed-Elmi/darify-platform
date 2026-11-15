# Admin dashboard: figures audit (the record before removal)

Read-only audit. Nothing was run, built or served; no file other than this one was written.

- Page audited: `app/dashboard/admin/page.tsx` plus `_components/AdminDashboardView.tsx`, `DashboardHero.tsx`, `DashboardStatCard.tsx`, `DashboardMoneyCard.tsx`, `DashboardBuildings.tsx`, `DashboardCharts.tsx`, and `components/utility/UtilityUsageSection.tsx` (the view imports it).
- Worktree `C:\dev\sukaan-wt\b13-land-web`, branch `spike/b21-ui`, working tree as it stands (it has uncommitted edits in `app/globals.css` and `app/sidebar/_components/*`; I read the sidebar as it is in the working tree).
- API read from `C:\dev\sukaan-wt\b15-int`.

## 0. How the page gets its numbers (three reads, plus buildings)

| Read | Endpoint | Used for |
|---|---|---|
| A | `GET /api/v1/admin/dashboard[?buildingId]` (`DashboardController.getAdminPropertyDashboard`) | counts, unit occupancy, buildingsOverview, unresolvedMaintenance. Takes **no period**: the unit/tenant/maintenance figures ignore the Period tabs. |
| B | `GET /api/v1/admin/reports/dashboard-financials?periodMode&month/year/dateFrom/dateTo&buildingId` (`getDashboardFinancials`) | every money figure, the 12-month series, the utility usage tiles |
| C | `GET /api/v1/admin/expenses?take=100[&branchId]` | the Recent Expenses rows only (and a fallback total that is never reached, see row 27) |
| D | `GET /api/v1/admin/buildings` | building filter options and building card address/photo/floors/active flag |

## 1. Top-to-bottom inventory (37 rows)

Pile key: **DUP** = his Duplicate pile (remove), **RST** = Restyle (keep, rebuild as cards), **REL** = Relocate (fold into money row), **DROP** = Drop, **NOT IN HIS FOUR ROWS** = stop, keep, list.

| # | Section | Label as the user reads it | Value source | Pile |
|---|---|---|---|---|
| 1 | Hero | Live clock `HH:MM:SS` | browser clock (`now`, ticks each second) | NOT IN HIS FOUR ROWS |
| 2 | Hero | Date (long on desktop, short on mobile; one value, two renderings) | browser clock | NOT IN HIS FOUR ROWS |
| (h) | Hero | Company name, logo, "Welcome back, {first name}" | `useCompanyBranding`, session | not a figure, NOT IN HIS FOUR ROWS |
| (c) | Control bar | Period tabs (All time / Month / Year / Custom), Month or Year or Start/End date inputs, Building picker, Apply, Reset, six quick-action links (Add Tenant, Record Payment, New Lease, Add Unit, Maintenance, Reports) | local filter state; buildings from D | controls, not figures; NOT IN HIS FOUR ROWS |
| 3 | Stat card 1 | **Total units** | A `counts.units` | NOT IN HIS FOUR ROWS |
| 4 | Stat card 1 context | "across N buildings" | A `counts.buildings` | NOT IN HIS FOUR ROWS |
| 5 | Stat card 2 | **Occupied** | A `unitsByStatus.OCCUPIED` | NOT IN HIS FOUR ROWS |
| 6 | Stat card 2 context | "N% occupancy" | computed in page.tsx: `unitsByStatus.OCCUPIED / counts.units` (prop `occupancyRate`) | NOT IN HIS FOUR ROWS |
| 7 | Stat card 2 ring | ring with "N%" | same prop `occupancyRate` | NOT IN HIS FOUR ROWS |
| 8 | Stat card 3 | **Vacant** (+ "available for rent") | A `unitsByStatus.AVAILABLE` | NOT IN HIS FOUR ROWS |
| 9 | Stat card 4 | **Tenants** (+ "active tenants") | A `counts.tenants` | NOT IN HIS FOUR ROWS (see section 4, item 12) |
| 10 | Money card 1 | **Total collected** ("All income in {period}") | B `rentCollectedMTD` (prop `totalIncome`) | NOT IN HIS FOUR ROWS (this is "the money row" he keeps) |
| 11 | Money card 1 | 12-bar sparkline under Total collected | B `incomeLast12Months[].total` | NOT IN HIS FOUR ROWS |
| 12 | Money card 2 | **Rent collected** ("Rent portion") | B `rentPortionCollected` (falls back to `rentCollectedMTD` if absent) | NOT IN HIS FOUR ROWS (kept money row) |
| 13 | Money card 3 | **Security deposit** ("Deposit portion") | B `depositPortionCollected` | NOT IN HIS FOUR ROWS (kept money row) |
| 14 | Buildings header | "Buildings", "N shown" | length of A `buildingsOverview` (API caps it at 15) | NOT IN HIS FOUR ROWS |
| 15 | Each building card | **Units** | A `buildingsOverview[].unitCount` | NOT IN HIS FOUR ROWS |
| 16 | Each building card | **Occupied** "x / y" | A `buildingsOverview[].occupiedCount` / `.unitCount` | NOT IN HIS FOUR ROWS |
| 17 | Each building card | address line and "N floors" | D `streetAddress/address`, `city`, `location`, `floors` | NOT IN HIS FOUR ROWS |
| 18 | Each building card | Active / Inactive chip, Photo / "No photo yet" chip | D `isActive`, `imageUrl` | NOT IN HIS FOUR ROWS |
| 19 | Chart left | **Income collected**, monthly bars (up to 12, or up to 60 on long ranges), tooltip per bar | B `incomeLast12Months[]` (prop `incomeChartData`) | NOT IN HIS FOUR ROWS |
| 20 | Chart right | **Where the units stand**, centre "N% Occupied" | prop `occupancyRate` (same as rows 6, 7) | NOT IN HIS FOUR ROWS |
| 21 | Chart right | slice "Occupied" count | A `unitsByStatus.OCCUPIED` (same as row 5) | NOT IN HIS FOUR ROWS |
| 22 | Chart right | slice "Vacant, available to let" count | A `unitsByStatus.AVAILABLE` (same as row 8) | NOT IN HIS FOUR ROWS |
| 23 | Chart right | slice "Not in property management" count | residual: `counts.units - OCCUPIED - AVAILABLE` (no API field) | NOT IN HIS FOUR ROWS |
| 24 | Chart right | subtitle "All N units" | A `counts.units` (same as row 3) | NOT IN HIS FOUR ROWS |
| 25 | Finance row card (shown only if utility money > 0) | **Services Collected** (+ "Water x · Electricity y · Waste z") | B `waterPortionCollected + electricityPortionCollected + wastePortionCollected` | NOT IN HIS FOUR ROWS |
| 26 | Finance row card | **Outstanding** ("Unpaid in {period}") | B `outstanding` (prop `pendingRent`) | **REL** |
| 27 | Finance row card | **Total Expenses** ("Expenses in {period}") | B `expensesInPeriod` (prop `totalExpenses`; the page code falls back to summing C, but B always sends a number, so the fallback is not reached when B succeeds) | **DROP** |
| 28 | Finance row card | **Net Income** ("{period}: income minus expenses") + Profitable / Review needed badge | computed in page.tsx: B `rentCollectedMTD` minus B `expensesInPeriod` | **REL** (badge: see section 4, item 10) |
| 29 | Usage section (shown only if B `utilityUsage` is non-empty, which the API sends only with no building filter) | **Electricity** tile: quantity (KW), Billed, Collected, Outstanding, "% collected" bar | B `utilityUsage[]` (type ELECTRICITY: `quantity`, `billed`, `collected`, `outstanding`) | NOT IN HIS FOUR ROWS |
| 30 | Usage section | **Water** tile, same five values (m3) | B `utilityUsage[]` type WATER | NOT IN HIS FOUR ROWS |
| 31 | Usage section | **Waste management** tile, same five values (collections) | B `utilityUsage[]` type WASTE | NOT IN HIS FOUR ROWS |
| 32 | Dark strip | **Total Collected** | `totalIncome` = B `rentCollectedMTD` | **DUP** |
| 33 | Dark strip | **Rent** | `rentCollected` = B `rentPortionCollected` | **DUP** |
| 34 | Dark strip | **Deposit** | `depositCollected` = B `depositPortionCollected` | **DUP** |
| 35 | Dark strip | **Expenses** (shown as minus) | `totalExpenses` = B `expensesInPeriod` | **DUP**, and a second copy of row 27 (section 3) |
| (s) | Dark strip | "Full Report" button to `/dashboard/admin/reports` | link, not a figure | NOT IN HIS FOUR ROWS (section 4, item 9) |
| 36 | Table left | **Pending Maintenance Requests**: up to 6 rows of Issue / Unit ("Building - Suite n") / Status; "Log new request" link | A `unresolvedMaintenance` (OPEN and IN_PROGRESS only, sliced to 6) | **RST** |
| 37 | Table right | **Recent Expenses**: up to 6 rows of Description / Date / Amount; "Add Expense" link | C `expenses[]` (`title`, `createdAt`, `amount`), filtered to the period client-side | **RST** |

Counts: 37 numbered rows. Of these 5 are leaving (rows 27, 32, 33, 34, 35), 2 are relocating (26, 28), 2 are restyling (36, 37), the rest (28 rows) are not in his four rows. The "headline tiles" (4 stat cards, 3 money cards, up to 4 finance cards, 4 strip tiles) number 15 when Services Collected is shown and 14 when it is not. Rows 15 to 18 repeat once per building (up to 15 buildings); rows 29 to 31 appear only when the company has utility providers and no building filter is set.

## 2. The leaving table

"Leaving" = the dark strip's four plus Total Expenses. Five figure instances, **four distinct values** (Expenses appears in both the strip and the Total Expenses card, same prop).

| Figure leaving | Endpoint and field | Where a user can still see this number |
|---|---|---|
| Strip: Total Collected (row 32) | B `GET /api/v1/admin/reports/dashboard-financials`, `rentCollectedMTD` | **Same screen, same prop.** `/dashboard/admin` money row, "Total collected" (row 10). Also, a separately computed look-alike: `/dashboard/admin/reports/rent-collection`, hero "Collected" (`kpis.totalPaid`, from `GET /api/v1/admin/reports/rent-collection`). I did not run both to confirm they agree to the cent. |
| Strip: Rent (row 33) | B `rentPortionCollected` | **Same screen, same prop.** `/dashboard/admin` money row, "Rent collected" (row 12). Also `/dashboard/admin/reports/rent-collection`, "Total Rent" (`kpis.totalRent`, labelled "Collected"; separate computation). |
| Strip: Deposit (row 34) | B `depositPortionCollected` | **Same screen, same prop.** `/dashboard/admin` money row, "Security deposit" (row 13). Also `/dashboard/admin/reports/rent-collection`, "Security Deposit" (`kpis.totalSecurityDeposit`; separate computation). |
| Strip: Expenses (row 35) | B `expensesInPeriod` (`prisma.expense.aggregate`, sum of `amount`, not cancelled, `createdAt` in period, scoped by building) | Not on the dashboard once row 27 also goes. **Reachable elsewhere:** `/dashboard/admin/reports/expenses` (sidebar: Reports, "Expenses"; also a card on the `/dashboard/admin/reports` hub), "Grand Total" (`grandTotal` from `GET /api/v1/admin/reports/expenses`). That report reads the same `expense` table with the same not-cancelled and `createdAt` filter, so it is the same number for the same range. Caveats: it opens on the last 12 months, not on the dashboard's "All time", so the user must set the range themselves; it has a building filter. Not the same number: `/dashboard/admin/accounting/profit-and-loss` "Expenses" (from the books, includes cost of Shop sales) and the register total on `/dashboard/admin/expense` (sums only the first 100 rows, no period). |
| Total Expenses card (row 27) | B `expensesInPeriod` (identical value to row 35) | Same as the row above: `/dashboard/admin/reports/expenses` "Grand Total". |

Tally of the five instances:

- Reachable elsewhere on the same number: **5 of 5** (rows 32, 33, 34 stay on this very page in the money row; rows 27 and 35 are reachable at `/dashboard/admin/reports/expenses`).
- Of the five, **3 are duplicates in place** (no loss at all) and **2 (the Expenses pair) move off the dashboard** to one place.
- Reachable **nowhere**: **0**. The honest qualifier is that the Expenses number stops being visible on the dashboard at all (his Drop), and the replacement needs the user to pick a date range.

One fact he should know before dropping Total Expenses: Net Income (row 28) is computed as collected minus `expensesInPeriod`. The field has to keep being fetched and used even though no card shows it. After the drop, the only visible trace of the expense total is the Net Income sub-line, which says "income minus expenses" without showing the expenses.

## 3. Duplicate count, verified

His claim: Total Collected, Rent and Deposit each appear twice. **Confirmed, and they are the same field, not look-alikes.**

| Figure | Money row instance | Dark strip instance | Same source? |
|---|---|---|---|
| Total collected | row 10, `formatMoney(totalIncome)` | row 32, `formatMoney(totalIncome)` | Identical. Both are the one prop `totalIncome`, set once in page.tsx from B `rentCollectedMTD`. |
| Rent | row 12, `formatMoney(rentCollected)` | row 33, `formatMoney(rentCollected)` | Identical prop `rentCollected` (B `rentPortionCollected`). |
| Deposit | row 13, `formatMoney(depositCollected)` | row 34, `formatMoney(depositCollected)` | Identical prop `depositCollected` (B `depositPortionCollected`). |

So these three are a repeated figure, not a figure from two sources. Only the label and styling differ ("Total collected" and "Total Collected"; "Rent collected" and "Rent"; "Security deposit" and "Deposit"). The loading skeleton is also per-instance but keyed on the same flag.

**A fourth duplicate he did not name:** Expenses. The strip's "Expenses" (row 35, `-formatMoney(totalExpenses)`) and the Total Expenses card (row 27, `formatMoney(totalExpenses)`) are the same prop. His four rows take both away (Duplicate and Drop), which is consistent, but it means the dark strip is not four copies of the money row: three are copies of the money row and one is a copy of the Drop card.

**Other repeats on the page, same prop each time, none of them in his four rows (so kept):**

- Occupancy percent: rows 6, 7, 20 (one prop, `occupancyRate`).
- Occupied count: rows 5 and 21. Vacant count: rows 8 and 22. Total units: rows 3 and 24.
- The Total collected sparkline (row 11) and the Income collected chart (row 19) draw the same series (`incomeChartData`).

## 4. Not in his four rows: stop, keep, list (no removal proposed)

1. **The whole stat row (rows 3 to 9)**: Total units, Occupied (with percent and ring), Vacant, Tenants. Source A. Left alone.
2. **The money row itself (rows 10, 12, 13) and its sparkline (row 11)**. He keeps the row; the sparkline is part of it. Source B.
3. **The building cards (rows 14 to 18)**: per-building Units, Occupied x/y, floors, Active/Inactive, photo chip. Source A `buildingsOverview` and D. Capped at 15 buildings by the API. `buildingsOverview[].maintenanceCount` and `occupancyRate` are fetched and used for sorting but not shown.
4. **Both charts (rows 19 to 24)**: Income collected bars and the units donut with its three slice counts. Sources B and A.
5. **Services Collected card (row 25)**: sits in the same row as Outstanding, Total Expenses and Net Income, so it is physically beside his cards, but it is not one of the four rows. Source B water, electricity and waste portions. Conditional (hidden when all three are zero).
6. **The Usage and collections section (rows 29 to 31)**: up to three tiles with 15 values (quantity, Billed, Collected, Outstanding, percent collected, per utility). Source B `utilityUsage`. It sits between the finance row and the dark strip, so it is easy to lose in the rebuild.
7. **Hero clock and date (rows 1, 2), control bar and quick actions.**
8. **The unit and tenant figures ignore the Period tabs** (source A takes only `buildingId`). Not a change he asked for; recorded so he knows rows 3 to 9, 14 to 16 and 20 to 24 do not move when the period changes.
9. **The "Full Report" button** in the dark strip, linking to `/dashboard/admin/reports`. It is not a figure and not in his four rows, but it lives inside the section he is removing. After removal the page still links to Reports through the "Reports" quick action in the control bar.
10. **The Profitable / Review needed badge** on Net Income (row 28). It is part of the Net Income card, which he relocates, but a badge is not a "second line". He should say whether it travels.
11. **The building manager dashboard shares this view.** `app/dashboard/building_manager/page.tsx` renders the same `AdminDashboardView`, fed by `/api/v1/manager/dashboard` and `/api/v1/manager/financials` (the latter wraps the same `getDashboardFinancials`). Removing the strip and Total Expenses from `AdminDashboardView.tsx` removes them from the manager dashboard too, unless the change is made conditional. The manager page passes `recentExpenses={[]}` and no `buildingsOverview`, so it has no building cards and an empty Recent Expenses table today. His ruling names "the Sukaan admin dashboard"; he did not mention the manager one.
12. **Tenants says "active tenants" but counts every tenant when no building is chosen.** `tenantBaseWhere` in `DashboardController` filters to tenants with an active lease only when `buildingId` is set. With "All buildings" it counts every non-deleted tenant in the company. Recorded, not touched.
13. **Per-building "Units" and the "Total units" card use different scopes.** Total units is `counts.units` (the whole register); the building cards use units inside Property Management only (brief 17, `occupancyUnitBaseWhere`). The cards can add up to less than Total units. The donut's "Not in property management" slice is the difference.
14. **Two look-alike pairs from different sources** (not in his four rows, so kept, but he asked for "two sources that look alike" to be called out):
    - "Services Collected" (row 25: sum of the three utility portions of Payments attributed to the billing month) against each Usage tile's "Collected" (rows 29 to 31: for an in-house utility, payments with `paidAt` in the period, or external bill status). Different services, different date rule, same word.
    - "Outstanding" (row 26: open invoice balances by billing period) against each Usage tile's "Outstanding" (rows 29 to 31, per utility). Two things called Outstanding, with different meanings, on one page. This matters because he is about to move row 26 into the money row.
15. **Fields the API sends that the page never shows**: `recentPayments`, `maintenanceByStatus`, `maintenanceTrend`, `recentMaintenance`, `communication`, `leasesActive`, `leasesPending`, `facilities`, `propertyOwners`, `maintenanceRequests` (A); `rentExpectedMTD`, `collectionRateMTD`, `overdueCount`, `overdueAmount`, `incomeLast12Total` (B). None are on the page, so none leave.

## 5. Where the relocating and restyling figures stand (for completeness, not leaving)

- Outstanding (row 26): also `/dashboard/admin/reports/rent-collection` "Outstanding" (`kpis.totalUnpaid`) and the page `/dashboard/admin/reports/outstanding`. The latter exists but is **not listed** on the reports hub cards or in the sidebar I read; it is reachable only by URL.
- Net Income (row 28): no other screen shows this number. `/dashboard/admin/accounting/profit-and-loss` "Net profit" is read from the books and is a different measure ("Deposits and Owner rent are not income"). If Net Income were ever dropped it would be a "nowhere" case; as ruled, it stays.
- Pending Maintenance (row 36): full list at `/dashboard/admin/maintenance`.
- Recent Expenses (row 37): full list at `/dashboard/admin/expense`.

## 6. What I could not trace, and why

- **Numeric agreement between look-alike computations.** The dashboard's Collected, Rent and Deposit (B, from `collected-income.service`) and the Rent Collection report's totals (`rent-collection-report.service`, from invoices plus orphan payments) are separate pieces of code. Both use billing-month attribution and the same payment-allocation helper, so they should agree, but proving it needs live data and I ran nothing.
- **Whether `/dashboard/admin/reports/expenses` accepts a start date old enough to cover "All time".** The page defaults to the last 12 months; I did not check the range limits in `reportRangeQuerySchema`.
- **The manager endpoints in detail.** I confirmed `/api/v1/manager/financials` wraps `getDashboardFinancials` (`manager-financials.service.ts`), but did not read the manager controller or `/api/v1/manager/dashboard`, so I have not checked its response shape beyond what `building_manager/page.tsx` passes through.
- **Live values.** No server was queried, so every "value source" above is read from code, not observed on the running demo.
- **Sidebar reachability** is from the working-tree `SidebarRoutes.tsx`, which has uncommitted edits.
