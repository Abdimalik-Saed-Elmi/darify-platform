# Dashboard: one, not two (sections 4 and 5)

Worktree `C:\dev\sukaan-wt\b13-land-web`, branch `spike/b21-ui`. Files: `app/dashboard/admin/_components/{AdminDashboardView,DashboardMoneyCard,DashboardCharts,DashboardBuildings}.tsx`. `page.tsx` not edited. `npx tsc --noEmit`: clean. Nothing built or run.

## Section 4

| Pile | What was done | Where |
|---|---|---|
| Duplicate | Dark strip removed: Total Collected (`totalIncome` = `rentCollectedMTD`), Rent (`rentCollected`), Deposit (`depositCollected`), Expenses (`-totalExpenses`), and its "Full Report" button. Each of the three kept values is still in the money row from the identical prop. | `AdminDashboardView.tsx` |
| Drop | Total Expenses card removed. `totalExpenses` is still a prop (now optional, commented) and `page.tsx` still computes `netIncome = totalIncome - periodSpend`; only the card is gone. | same |
| Relocate | Outstanding (`pendingRent`) and Net Income (`netIncome`) are now cards on a second line of the money row, same grid and card component (`DashboardMoneyCard`). The Profitable / Review needed badge travelled in the Net Income footer (audit item 10 left it unruled; I kept it). | same |
| Restyle | Pending Maintenance and Recent Expenses rebuilt as cards (rounded-10, `--line` border, icon chip header, "View all" link, list rows, footer link). Same data, same links, same empty states. Still below the charts. | same |

Full Report: the route `/dashboard/admin/reports` survives through the "Reports" quick action in the control bar (`DEFAULT_QUICK_ACTIONS`). `links.reports` is still in the `DashboardLinks` type but nothing in the view reads it now. The building manager dashboard shares this view, so it lost the strip and Total Expenses too (audit item 11); not made conditional.

## Section 5

2. Units: the building card label "Units" is now "Managed units". Figure untouched (`buildingsOverview[].unitCount`). `DashboardBuildings.tsx`.

3. Occupancy, ruling M. Managed total = `unitsByStatus.OCCUPIED + unitsByStatus.AVAILABLE` (props `occupiedUnits` + `vacantUnits`), derived in the view as `managedUnits`; `managedOccupancyRate = occupied / managed * 100`.
   - Stat card value: `occupiedUnits` (unchanged). Context line: "{managedOccupancyRate}% of {managedUnits} managed".
   - Ring: `ringPercent={managedOccupancyRate}`.
   - Donut centre: `occupiedUnits` big, "of {sum} units" beneath, where `sum` is the total of the three slices the donut draws.
   - Donut arc: occupied slice length = `occupiedUnits / sum` of the circumference, the same `sum` as the centre and the same slice values the legend prints. The old percentage in the centre is gone and the `occupancyRate` prop was removed from `UnitsDonut`.
   - `occupancyRate` on `AdminDashboardView` is now optional and ignored (admin and manager pages still pass it). The manager page therefore gets managed occupancy too.
   - Not a new field: no payload addition. The managed total is the sum of two existing fields; I did not use `sum(buildingsOverview.unitCount)` because the API caps that list at 15 buildings.

4. Sparkline: `DashboardMoneyCard` counts months in `series` with value > 0 (the API pads to twelve with zeros). Below 3 it draws nothing and prints "one month of data" / "two months of data" (zero: "no months of data") where the chart was; figure and footer period unchanged. Constant `MIN_SPARK_MONTHS = 3`.

5. Layout:
   - Control bar: removed the xl-only flex-wrap and the `ml-auto` / left-border side-by-side arrangement. It is now two rows at every width on purpose: filters, then the six quick actions under a hairline.
   - Building cards: 3 or more keep the existing grid; exactly 2 use two columns; exactly 1 is capped at 640px wide.

## Components

Created: none (no new files, so no new `// Follows:` needed). Reused: `DashboardMoneyCard` (for Outstanding, Net Income, Services Collected), `Badge`, `ChipTone` palette. Removed as dead: `FinanceCard`, `StatNumber`, `PanelHeader` (replaced by a small in-file `ListHeader` and `LIST_CARD` constant).

## Stopped at / kept, listed

Stat row, building cards (apart from the one label), both charts, hero, control bar contents, Usage & collections section (3 tiles, 15 values) untouched. One judgement call: **Services Collected** was in the old finance row beside his cards; with that row gone it would have sat alone, so it now sits on the money row's second line (shown only above zero, figure and sub-line unchanged). Drop it back out if he reads that as touching a figure outside his four rows. Audit items 8, 12, 13, 14 (Period tabs not moving unit figures; "active tenants" overcount; look-alike "Outstanding"/"Collected" pairs) still stand, untouched. Note the Usage section's own "Outstanding" now sits a few cards below the new money-row "Outstanding".

## Commits

1. `6a0c13e` section 4. 2. `4345112` Managed units. 3. `a636e8e` occupancy. 4. `dcdf445` sparkline. 5. `62e7279` control bar, `8b29c41` building grid.
