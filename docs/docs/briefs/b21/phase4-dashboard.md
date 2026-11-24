# Phase 4: admin dashboard composition

Worktree `C:\dev\sukaan-wt\b13-land-web`, branch `spike/b21-ui`. `npx tsc --noEmit`: clean (0 lines). Not run: build, dev server, ESLint (it crashes on its own config in this tree, a circular-JSON error in the `react` plugin, unrelated to this work; unused imports were checked by hand).

## Commits (each droppable except where noted)

| Piece | sha |
|---|---|
| Hero | 7610d60 |
| Control bar | be8e852 |
| Stat cards | d182737 |
| Money cards | 7feb146 |
| Building cards | 38bbd40 |
| Charts (also carries a guard so the building section shows only where `buildingsOverview` is supplied) | 33a5bba |

Order on the page: hero, control bar, four stat cards, three money cards, building cards, the two charts, then everything that was already there and the mockup does not mention (second finance row, utility usage, dark summary strip, the two tables).

## Endpoints confirmed

- **`GET /api/v1/admin/reports/dashboard-financials` -> `incomeLast12Months: {month: "YYYY-MM", total}[]`.** Verified in `Backend/src/services/report/dashboard-financials.service.ts` and `monthly-income.service.ts`. It is total collected income per billing month (all payments, every portion: rent, deposit, utilities), not rent. Length depends on the period: all time = last 12 months; a single month = 6 months back; year/custom = the range (capped at 60). There is no billed figure and no per-portion series.
- **`GET /api/v1/admin/dashboard` -> `buildingsOverview`.** `{id, name, unitCount, maintenanceCount, occupiedCount, occupancyRate}[]`, sorted by maintenance count then name, capped at 15, scoped by the building filter. Confirmed in `DashboardController.ts:320-339`. The page's `PropertyDashboardData` type did not declare it; I added the field to the type (no new request).
- **`GET /api/v1/admin/buildings`** (already fetched by the page for the Building filter, typed only as id/name). Returns every scalar building column: `streetAddress`, `address`, `city`, `location`, `floors`, `imageUrl`, `isActive`. It does NOT include `documents`. Widened the page's type to `BuildingProfile`; no new request.
- **`GET /api/v1/admin/reports/rent-collection`** (shape only, not fetched). Row level, one row per invoice, with billed (`charges`, `rentAmount`) and collected (`collected`, `collectedRent`) and a `month`. So billed and collected per month is derivable, but only by fetching the whole row-level report on the dashboard and summing client-side. I did not do that (a new heavy fetch on the dashboard, with its own period parameters; see question 1).

## Figures left out, and why

- **Rent collected and Security deposit sparklines.** `incomeLast12Months` is total income, not the rent or deposit portion. No series exists for either, so no sparkline. Only Total collected draws one.
- **The "up 100% vs last month" pill.** The card's figure is for the selected period (all time by default) while the only available comparison is last month against the month before; pairing them would mislead. Footer carries the existing context line instead.
- **Billed (left chart).** See above. Title is "Income collected", no legend, no word "billed". The mockup's "Rent collected" title is not used because the series is total income, not rent.
- **"This period" figure on the building card.** The dashboard payload has no per-building money. Cards show Units and Occupied only.
- **Photo count in the chip.** The buildings list carries `imageUrl` but not the gallery documents, so a true count does not exist on this read. The chip says `Photo` (camera) when a cover photograph exists and `No photo yet` (struck-through camera) when not, rather than claiming "1 photo" when the gallery may hold more.
- **"all leases active" (Tenants context).** Not provable from `counts`; kept the existing "active tenants".
- **Rented / Owner-occupied split** of the old pie. The spec's donut has three slices; the split is gone from the chart.

## Where the single occupancy value lives

`occupancyRate` in `app/dashboard/admin/page.tsx` (the line `const occupancyRate = totalUnits > 0 ? (occupiedUnits / totalUnits) * 100 : 0;`). It is passed as one prop to `AdminDashboardView`, which gives it to the Occupied stat card (the "25% occupancy" text AND the ring) and to `UnitsDonut` (the centre figure). Changing that one line changes all three. Value unchanged tonight (4 of 16 = 25%).
Note: the donut's arcs are drawn from counts (occupied / vacant / residual), so if the owner rules "4 of 4", the centre will read 100% while the green arc stays at 4 of 16. The arcs would then need the same decision; that is for the ruling, not tonight.

## Donut

Three slices from props the page already passes: occupied (`unitsByStatus.OCCUPIED`, green), vacant (`AVAILABLE`, gold), and "not in property management" = `max(totalUnits - occupied - vacant, 0)` (grey). That third number is a residual, not a read: the payload has no count for unmanaged units. The footnote ("The grey units are owned but not managed...") is shown only when that residual is above zero, since otherwise it would be false.

## Components

Created (5 new files, all with a `// Follows:` header):
- `app/dashboard/admin/_components/DashboardHero.tsx` (hero, skyline lifted unchanged except ids)
- `DashboardStatCard.tsx` (stat card with chip and ring; also exports the chip tone classes)
- `DashboardMoneyCard.tsx` (money card with optional sparkline)
- `DashboardBuildings.tsx` (section header, building card, three artworks)
- `DashboardCharts.tsx` (`CollectedChart`, `UnitsDonut`)

Removed from `AdminDashboardView.tsx`: local `ColorStatCard`, and the imports of `PieChartComponent`, `AreaChartComponent`, `LineChart`, `PieChart` (those chart components are still used by other screens).

Reused: `Tabs`/`TabsList`/`TabsTrigger` (active state is already `bg-primary` = navy via tokens), `Button`, `Label`, `Select`, `SearchableSelect`, `MonthPicker`, `DateInput`, `Skeleton`, `FinanceCard` (kept for the second finance row), `StatNumber`, `PanelHeader`, `UtilityUsageSection`, `formatMoney`, `cn`, lucide icons, `next/image` (hero logo), `next/link`. Edited: `AdminDashboardView.tsx`, `page.tsx` (the only two existing files, as expected).
Counts: 5 created, 0 new libraries, 12+ reused.

## Behaviour preserved

Every control, handler, link and query is unchanged: Apply/Reset, period tabs, month/year/custom inputs, building select, all six quick actions, "Full Report", both tables and their links. No new request was added. New navigation: the navy arrow on each building card links to the existing `/dashboard/admin/buildings/[id]`; "View all" links to `/dashboard/admin/buildings`.

## Things to know

1. **`AdminDashboardView` is shared with `app/dashboard/building_manager/page.tsx`.** That page gets the new hero, bar, stat cards, money cards and charts too, but no building cards (it supplies no `buildingsOverview`, so the section is hidden), no "across N buildings" (shows "All units"), and its `occupancyPieData` prop is accepted and ignored. I did not edit that page. It also gets a sparkline from its own `incomeLast12Months`.
2. **Mockup illustrations as stand-ins.** In the mockup the block and villa artworks are labelled "Sample" and carry photo chips, i.e. they stand in for photographs. Shipping them that way would put a drawn building under a `Photo` chip. So: a building with a real `imageUrl` shows the photo with the `Photo` chip; a building without one shows an illustration (block, villa, or the empty grid, chosen by card position) with `No photo yet`. If the owner would rather every no-photo building show only the neutral grid-and-house empty state (the drawn block or villa on a real building may read as a claim about it), change `ART_VARIANTS` in `DashboardBuildings.tsx` to `["empty"]`.
3. A photograph that fails to load (no file store configured) flips the card to the empty state and the `No photo yet` chip together, from one boolean, so the two states cannot both show.
4. Artwork is lifted as is; the only change is that gradient and pattern ids are made unique per card with `useId`. Nothing was moved above y=36. Panel is 152px (the mockup's value; the spec text says 124px in one place and 152px in another).
5. The harness allowlist will need the five new files and two edited files listed, as in phase 1.

## Questions for the owner (nothing invented)

1. Billed per month: the rent-collection report holds billed and collected per invoice, so the left chart could show billed against collected. That means fetching that report on the dashboard and summing rows by month. Do you want it? Until then the chart is collected only.
2. Photo count: should the list read include gallery documents, so the chip can say "3 photos"? Today it can only say a cover photograph exists. A building with gallery documents but no cover image would show `No photo yet` here while its detail page shows a gallery.
3. Third figure on the building card (the mockup's "This period"): there is no per-building money in any read the dashboard holds. Open maintenance count (`maintenanceCount` is in the payload) is available if wanted.
4. Occupancy ruling (4 of 16 or 4 of 4), as above.

## Most likely to look wrong on screen (could not render)

1. **Building card chip colliding with the artwork, and the sun behind the status badge.** The Active badge (top right) and the sun in the block art (viewBox x 246, y 62) may overlap after the slice crop, which is exactly the fault the spec records. The villa sun is on the left, so it should be clear.
2. **The navy arrow on the panel boundary.** Positioned at `top-[136px]` on the card with a 34px circle; it depends on the panel being exactly 152px plus its 1px border and on the card not having `overflow: hidden`. Check it is half over each and not clipped, and that it does not cover the right-hand figure in the stat row at 1366px.
3. **Tailwind v4 arbitrary-value classes with CSS variables** (`border-[color:var(--line)]`, `bg-[var(--navy)]`, `text-[color:var(--ink-3)]`). No existing file uses this form, so if any one fails to resolve it will show as a missing border or colour rather than an error; check card borders and the navy bars and Apply button. Also the control bar wrapping at 1366px: six quick actions plus the filters may wrap to two rows, where the mockup shows one.
