# Pattern catalogue: what the web app actually does today

**Brief 13, section 1.** A record of what is in the code, with file and line. It is not a style guide and it does not say what is nice.
Where the web app is inconsistent this file says so and names the majority and the most recent version. Where it has never done a thing, this file says "none".

## 0. Basis, method, and what every section agent must read first

**Web app surveyed.** `C:\dev\sukaan-wt\b12-web`, branch `spike/b12-demo-web` @ `9349fe3` (= the new line `phase-0/screens`). Clean tree. 324 `page.tsx` files under `app/`. Every `WEB:` path below is relative to that folder.
**API surveyed.** `C:\dev\sukaan-wt\b12-demo`, branch `spike/b12-demo` @ `5ec0066` (= `phase-0/boundaries` @ `fcf7f55` plus demo scripts). Every `API:` path below is relative to its `src/` (the Prisma schema is `prisma/schema.prisma`).
**Recency.** The web repository has three commits: baseline `09a6374` (2026-11-06), `d7ff2dd` Brief 8 E (2026-11-07), `9349fe3` Brief 9 AS. Every file except the association statement page, `lib/association-statements.ts`, `lib/association-levy-documents.ts` and the three `Assoc*PdfTemplate` / download-button files carries the baseline date, so "most recent" cannot be read from history. Where this file says "most recent" it means one of those Brief 8/9 files.
**Counting method.** Counts are `grep -rl` (files) or `grep -rn | wc -l` (lines) over `app/`, and `components/`, `lib/`, `hooks/` where stated, on that tree. The pattern searched is named next to each number.

### The findings that change how a section is built

1. **Two design vocabularies, not one.** Registers, details, forms and the billing runs use `components/ui/*` plus hand-written Tailwind. Accounting, Reports and Cash and Bank use `components/business-kit/*` ("the one design system for ... Supplies, Shop, Bulk bills, Accounting, Reports, Cash & Bank", `WEB:components/business-kit/index.ts:2-3`). All the analogues the brief names (buildings, units, tenants, rent run, rent payments, owner invoices) are in the first vocabulary, except the tenant ageing view, which is in the second (pattern 21). A new screen takes the vocabulary of its analogue and does not mix.
2. **Two different components are both called `StatusPill`.** `WEB:components/ui/data-table-cells.tsx:275-292` takes `{label, tone: string}`. `WEB:components/business-kit/primitives.tsx:78-104` takes `{tone: PillTone, children, dot}`. A third, local one is declared in `WEB:app/dashboard/admin/financial/invoices/auto-generate/_components/AutoGenerateInvoices.tsx:145-155`. Import the one the analogue imports.
3. **`Section`, `DetailRow` and `StatTile` are copy-pasted into each detail view and are not exported.** `function Section(` is declared locally in 9 files (`grep -rln "^function Section("`): `units/_components/UnitDetailView.tsx:78`, `buildings/_components/BuildingDetailView.tsx:110`, `financial/invoices/_components/InvoiceDetailView.tsx:104`, `financial/payments/_components/PaymentDetailView.tsx:87`, `financial/owner-invoices/_components/OwnerInvoiceDetailView.tsx:76`, `utilities/_components/UtilityCompanyDetailView.tsx`, `utility/_components/BillDetailView.tsx`, `leases/_components/LeaseForm.tsx`, `accounting/balance-sheet/page.tsx`. The only exported `Section` is `WEB:components/business-kit/layout.tsx:105` (a different design). So "the page's own `Section`" means a local copy. A new detail view declares its own copy with a header comment naming the file it was copied from (a "local, following" file under decision 7), and the History section can only be added inside `UnitDetailView.tsx`.
4. **Things the web app has never had** (each is a question, not an invention): a locked-module state; a signed-URL or private-document code path; a latitude or longitude input; a vertical dated event timeline for a live record; a reconciliation screen; a basis-point to percent display; a "who carried the rounding cent" display; a persons list or picker.
5. **A real crash risk in Property Management files, found by reading, not by running.** A Unit with no Building (ADR-028; the demo seed creates Plots that way: `scripts/demo/seed-three-lines.ts:326` (API repository root, outside `src/`) sets `propertyId` and no `buildingId`) comes back from `GET /admin/units` and `GET /admin/units/:id` with `building: null` (`API:controller/admin/unit/UnitCompanyController.ts:183-185` and `:231-240` select the relation, which is null for such a unit). The web dereferences it unconditionally: `WEB:app/dashboard/admin/units/_components/floor-utils.ts:33` and `:48` (`unit.building.id`), `:60` (`a.building.name`), `UnitDetailView.tsx:223` (`unit.building.city`), `:295`, `:299`, `:385`, `:551`, `:624`, `:631-635`. The Apartments list and the unit detail page would throw for exactly the units the History section is for. See round-9 candidate R9-1.
6. **Three screens the brief asks for have no endpoint behind them.** The levy run has no preview endpoint; the owner portal has no association endpoint at all; no endpoint lists Persons. See Appendix A.

---

## 1. Page shells

### Pattern 1. List page (a register)

**What it is.** A thin `page.tsx` wrapper around a `List` component. The `List` is `space-y-6` containing, in order: a header row, an optional grid of stat cards (rendered only when not loading), an optional amber notice, then one white bordered card holding exactly one of: the skeleton, the empty state, or the `DataTable`.

**Files.**
- Wrapper: `WEB:app/dashboard/admin/buildings/page.tsx:6-12`, `tenants/page.tsx:6-12`, `units/page.tsx:6-12`. All three are `<main className="min-h-screen bg-slate-50... p-4 md:p-...">` then `<div className="mx-auto max-w-7xl">`. They differ: buildings `bg-slate-50 p-4 md:p-6 lg:p-8`, tenants `bg-slate-50/50 p-4 md:p-6 lg:p-8`, units `bg-slate-50/50 p-4 md:p-8`.
- List body: `WEB:app/dashboard/admin/buildings/_components/List.tsx:131-262`, `tenants/_components/List.tsx:107-206`, `units/_components/List.tsx:118-229`.
- Header: `<h1 className="text-xl font-semibold tracking-tight text-slate-900">` then `<p className="mt-1 max-w-xl text-sm text-slate-500">` (buildings `List.tsx:143-149`, units `:130-136`, tenants `:119-125`).
- Primary action: a `Link` styled `rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white` with a `PlusIcon`, top right (buildings `List.tsx:152-160` "New Building", tenants `:148-154` "Add New Tenant", units `:147-153` "Add apartments"). Secondary actions are outline buttons to its left (tenants: "Export to Excel", "Import Tenants", `:129-147`; units: "Bulk pattern", `:140-146`).
- Create permission is read from `usePortal().canCreateBuilding` (`buildings/_components/List.tsx:67`, `:152`; `WEB:lib/portal.ts:30,67`).
- Stat cards: `StatCard` is declared locally in buildings (`List.tsx:23-62`) and written inline in units (`:159-182`), so it is also copy-pasted. `WEB:app/dashboard/admin/financial/_components/StatCard.tsx` is a different, tone-gradient `StatCard` that 24 financial files import.
- Breadcrumbs: none on list pages.

**Screens using it.** Buildings, Apartments, Tenants (above); Leases and Users use the same `h1`.

**Inconsistency (stated, not hidden).** The `h1` class differs between lists. Across the 32 `List.tsx` / `*List.tsx` files under `app/dashboard/admin` (`find -name "List.tsx" -o -name "*List.tsx"`, first `h1 className`): `text-2xl font-bold tracking-tight text-slate-900` 8; `text-xl font-semibold tracking-tight text-slate-900` 7; `text-2xl font-bold text-slate-900` 7; `text-2xl font-semibold tracking-tight` 3; `text-2xl font-black` 3; four singletons. The plurality is `text-2xl font-bold tracking-tight` (8), but the three registers the brief names as analogues (buildings, units, tenants) are all `text-xl font-semibold tracking-tight text-slate-900`, as are leases and users. Owners and unit assignments use `text-2xl font-bold tracking-tight text-slate-900`; payments, invoices and owner invoices use `text-2xl font-semibold tracking-tight`.

**Rule.** Copy the analogue's header, not the plurality. The association list copies buildings; the listings list copies units; the owners register copies tenants. Primary action top-right, gated by a permission only where the analogue is.

### Pattern 2. Detail page

**What it is.** A `[id]/page.tsx` that does the query and the three states, and a `*DetailView` that draws the page.

**Files.**
- Page: `WEB:app/dashboard/admin/units/[id]/page.tsx:14-67`: `useQuery(["unit", id])` (`:18-29`); loading is a centred spinner with the text "Loading apartment profile..." (`:31-38`); not-found is a red icon, `h2` "Apartment not found", the error message, and an outline button "Back to apartments" (`:40-58`); success is `<main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8"><div className="mx-auto max-w-7xl">` (`:60-66`). Same shape in `buildings/[id]/page.tsx:35-68` ("Loading building profile...") and `tenants/[id]/page.tsx:33-64` ("Loading tenant profile...").
- View: `WEB:app/dashboard/admin/units/_components/UnitDetailView.tsx:244-785`: `space-y-6 pb-10`; breadcrumb `<nav className="text-sm text-slate-500">` with "Apartments / {unitNumber}" (`:245-254`); hero card with a `h-1.5` gradient strip (`:256-257`), an icon tile, a status badge above the `h1` (`:275-278`), a meta line (`:293-308`), and right-aligned actions (`:327-334`); a `grid grid-cols-2 gap-3 lg:grid-cols-4` of `StatTile`s (`:338-389`); a `grid grid-cols-1 gap-6 lg:grid-cols-3` with an `lg:col-span-2` main column and a narrow right column (`:391-733`), each box a `Section` containing a `<dl>` of `DetailRow`; a "Timeline" section of Created / Last updated rows (`:720-731`); a photo gallery (`:735-776`).
- `DetailRow` returns `null` for `null`, `""` and `"—"` (`UnitDetailView.tsx:65`), so an empty datum disappears rather than printing a dash.
- Tabbed profile variant: `WEB:app/dashboard/admin/owners/[id]/page.tsx:79-95`: the tab is kept in the URL as `?tab=` through `router.replace(..., { scroll: false })`; tabs are `Tabs`/`TabsList`/`TabsTrigger` from `components/ui/tabs`.

**Variation.** Hero gradient strip: slate (`UnitDetailView.tsx:257`, `BuildingDetailView.tsx:286`), indigo-purple-pink (`InvoiceDetailView.tsx:305`, `OwnerInvoiceDetailView.tsx:439`), emerald-teal-cyan (`PaymentDetailView.tsx:301`). Detail `h1`: `text-2xl font-bold tracking-tight` (unit `UnitDetailView.tsx:289`; building adds `md:text-3xl`, `BuildingDetailView.tsx:335`), `text-xl font-bold md:text-2xl` (tenant `TenantDetailView.tsx:334`, invoice `InvoiceDetailView.tsx:318`), `text-xl font-semibold tracking-tight md:text-2xl` (lease `LeaseDetailView.tsx:295`), `font-mono text-xl font-bold` for document numbers (payment `PaymentDetailView.tsx:327`, owner invoice `OwnerInvoiceDetailView.tsx:447`).

**Action placement (financial analogue).** `InvoiceDetailView.tsx:328-381`: right of the hero, in this order: Edit (outline), Download PDF, Print, Reminder, Collect, Record Payment (green gradient, primary), Cancel (`variant="destructive"`), Delete (outline, red text). The status badge sits above the title (`:314-317`).

**Rule.** Wrapper identical to the analogue's. In the view: the hero, StatTile grid and two-column `Section` layout are copied locally; status above the `h1`; destructive actions last and red. Money in StatTiles through the pattern-12 formatter; red for amounts owed (`UnitDetailView.tsx:378`, `:534`, `:709`: `outstanding > 0 ? "text-red-600"`, with `text-emerald-600` for zero at `:378`).

### Pattern 3. Form page

**What it is.** Three shapes exist.
1. **Section-card form in `FinancialFormShell`.** `WEB:app/dashboard/admin/financial/_components/FinancialFormShell.tsx:16-52`: white header bar with a 1-high gradient line, a square chevron back link, `h1 text-lg font-bold`, optional subtitle and `actions`, then `mx-auto max-w-6xl px-4 py-6`. Used by `expenses/_components/ExpenseForm.tsx:277-286`, `expenses/[id]/edit/page.tsx`, `invoices/_components/CreateInvoiceForm.tsx`, `invoices/_components/EditInvoiceForm.tsx`, `invoices/[id]/edit/page.tsx`, `payments/_components/RecordPaymentForm.tsx`, `owner-invoices/_components/NewOwnerInvoiceForm.tsx` (7 files import it).
2. **Multi-step wizard.** `WEB:app/dashboard/admin/buildings/_components/BuildingFormWizard.tsx:535-575` and `units/_components/UnitFormWizard.tsx`: header "Step n of N · title", an "{n}% complete" bar (`:548-557`), a left step list (`:561-575`).
3. **Dialog form on a register.** `WEB:app/dashboard/admin/financial/expense-categories/_components/List.tsx:188-234`: `Dialog` with fields, an "Active" `Switch` row (`:214-221`) and a right-aligned Cancel (outline) / Save (`bg-slate-900`) pair. Also the owner top-up and payout dialogs in `owners/[id]/page.tsx:119-149`.

**Rule.** A full record (a deal, a listing, an association) is shape 1 or 2 per its analogue; a small register entry (a budget, an exclusion, a module grant) is shape 3. `react-hook-form` is not used by any page (`grep -rl "react-hook-form\|zodResolver" app components` finds only `components/ui/form.tsx` and `components/ui/date-input.tsx`).

### Pattern 4. Dashboard

**What it is.** `WEB:app/dashboard/admin/page.tsx` (448 lines) queries and passes to `WEB:app/dashboard/admin/_components/AdminDashboardView.tsx` (1,011 lines): a title, a row of `ColorStatCard`s (`:575-614`), a row of `FinanceCard`s (`:619-690`), then chart panels in `grid xl:grid-cols-3` and `xl:grid-cols-2` (`:785`, `:850`). The owner portal has its own page (`WEB:app/dashboard/property_owner/page.tsx`) with `Card`, `HorizontalBarChart` and a `Table`, and imports `formatMoney` from the reports types (`:31`).

**Rule.** The brief adds no dashboard screen. A section that wants a dashboard tile is a question: neither dashboard has a module-aware tile today.

### Pattern 5. Report and statement page

**What it is.** The shell for read-only period reports: `ReportLayout` (`WEB:app/dashboard/admin/reports/_components/ReportLayout.tsx:3-9`: gradient background, `max-w-7xl space-y-6`, print variants), `ReportHeader` (`ReportHeader.tsx:27`: icon tile, `h1 text-2xl font-bold tracking-tight` at `:38`, a Print button calling `window.print()` at `:49-52`, an optional Export button at `:54-58`, a Back link to `/dashboard/admin/reports` at `:68`), `ReportFilters` (`ReportFilters.tsx:19-204`: a "Filters" card with Period / From / To / Building / Tenant / Cash and Bank / Category selects and a "Filter" button at `:190-200`), and `useDateRangeFilters` (`useReportQuery.ts:64-81`: draft and applied dates, applied only on Filter). A second shell, `ReportShell` (`ReportShell.tsx`), takes `crumbs` and a `toolbar` and is used by the overdue report (`overdue/page.tsx:42-58`).
Order of states under the filters: a prompt line ("Select a tenant and click Filter."), then "Loading statement…", then the error message in `text-sm text-red-600`, then the content (`tenant-statement/page.tsx:119-158`, `association-owner-statement/page.tsx:77-127`).
The default range is a 12-month window, not 5 months: `useDateRangeFilters(defaultMonthsBack = 5)` ignores its argument, and `defaultReportDateRange` (`reports/_components/types.ts:6-13`) goes back 11 months from the first of the month.
The two statement pages open with the same dark summary card, `rounded-xl border border-slate-200 bg-slate-900 px-5 py-4 text-white shadow-sm` (`tenant-statement/page.tsx:127`, `association-owner-statement/page.tsx:85`).

**Screens using it.** Tenant Statement, Cash and Bank Statement, Association Owner Statement (the only association screen in the app today), Rent Collection.

**Rule.** Period statements and the ageing report follow this shell. Date inputs are `DateInput`, month inputs are `MonthPicker`.

---

## 2. Tables

### Pattern 6. The data table, its cells and its row actions

**What it is.** One component, `WEB:components/ui/data-table.tsx` (TanStack Table). 63 files import it (`grep -rl 'components/ui/data-table"' app`); 46 files use `variant="clean"` (`grep -rl 'variant="clean"' app`).

**Behaviour, exactly.**
- State is local `useState` inside the component (`data-table.tsx:231-251`): row selection, column visibility, column filters, sorting (starts empty, `:247`), pagination. Nothing is written to the URL.
- Sorting: a column with a plain string `header` that can sort renders `SortablePlainHeader`, a ghost button with an up, down or up-down chevron (`:121-154`, `:409-423`); the click toggles asc then desc (`:413-417`). A column with a function header does not get the button.
- Row click: `getRowHref` makes the row a link (`role="link"`, `tabIndex 0`, Enter or Space navigates, `:439-469`); clicks inside `a, button, input, textarea, select, label, [role=checkbox], [role=menuitem], [role=button], [data-no-row-click]` are ignored (`:51-52`).
- Clean variant: `border-b px-3 py-2` toolbar, small upper-case headers (`:405`), `even:` striped rows (`:466`).
- Empty rows: a single cell, `h-24 text-center text-sm text-slate-500`, default text "No results." (`:109`, `:177`, `:496-508`); callers override with `emptyMessage` (`leases/_components/List.tsx:229` "No leases match this search.").
- Row accent: `getRowClassName` (`:111`, used `leases/_components/List.tsx:231`).
- Footer: none. `DataTable` has no footer or totals row (`:343-523`). Totals under a table are drawn with a hand-written `<table>` and `<tfoot>` (`accounting/_components/TenantReceivablePanel.tsx:293-311`).
- Loading: the caller renders `DataTableSkeleton` (`components/ui/data-table-skeleton.tsx:1-55`: a search-bar block, a six-column header, six rows, a pager block) instead of the table.

**Columns and cells** (`WEB:components/ui/data-table-cells.tsx`), in the order a register uses them: `dataTableSelectColumn()` (`:294-328`), `dataTableIndexColumn()` (`:330-358`, header "#"), the identity column with `meta: fillColMeta` (`:21-24`) and `StackedCell` primary / secondary / tertiary (`:45-73`), further columns with `meta: shrinkColMeta` (`:15-18`), numeric columns `numericColMeta` right-aligned (`:27-30`), `EntityContextCell` icon + title + subtitle + meta (`:76-105`), `MoneyPairCell` total with a muted "Bal" line (`:108-132`), `DateRangeCell` ("01 Aug 2026 → 31 Aug 2026" with an "Open-ended" fallback, `:174-210`), `dataTableUpdatedAtColumn()` (`:367-371`; relative time, full time in the tooltip), then `dataTableActionsColumn(...)` last (`:417-436`). A missing value is `NaCell`, the text "N/A" in slate-400 (`:37-42`).

**Row actions.** Icon buttons from `ActionIconBtn` (`:223-273`, 7x7, `title` and `aria-label` set, `href` or `onClick`), grouped in a `data-no-row-click` div. Colours: View `bg-sky-500` (buildings `Column.tsx:121-126`, tenants `:148-150`, payments `:86-88`, owners `:75-77`); Edit `bg-orange-500` (buildings `:127-132`, tenants `:154-156`) but `bg-slate-500` on owners (`owners/_components/Column.tsx:81-83`); Delete or Cancel `bg-red-500`; Send `bg-teal-500`; Create portal user `bg-violet-600`. A destructive action opens an `AlertDialog` (buildings `Column.tsx:141-172`: title "Confirm Deletion" with a red triangle, "This action cannot be undone.", Cancel and a red "Delete building" button, "Deleting…" while pending).

**Rule.** A new register is: select, index, a `fillColMeta` identity column, `shrinkColMeta` columns, Updated, Actions; `variant="clean"`; `getRowHref` to the detail page. Row actions use the colours above. Each table declares its own `filterFn` for a status column (pattern 9). Do not add a footer or new props to `DataTable` (rule 4: existing usages must stay identical). Where a roster needs a visible total, put it in a stat-card strip above the table (smaller) or use a hand-written table with `<tfoot>` as `TenantReceivablePanel` does.

### Pattern 7. Pagination

**What it is.** Two modes, plus a habit.
- **Client paging (default).** The table holds all rows and pages them: `pageSize` 20 (`data-table.tsx:248-251`), page resets to 1 on any filter change (`:268-273`). Footer text "Showing {from}–{to} of {total}" or "No rows" (`data-table-pagination.tsx:104-114`), a "Rows per page" select of `[10, 20, 30, 40, 50]` (`:78`, `:148-166`), previous, numbered pages with ellipses, next (`:169-202`; page list builder `:25-47`).
- **Server paging.** The parent passes `hidePagination`, `hideToolbar`, and `externalPagination={{pageIndex, pageSize}}` to keep the "#" column continuous, and draws `DataTablePaginationControls` itself with `showPageSize={false}` (`owners/[id]/_components/OwnerLedgerTab.tsx:164-183`, page size 10, response `pagination.totalItems` and `totalPages`).
- **Load everything.** Most registers fetch up to 100 per page and page client-side. Tenants fetch `page=1&limit=100` once (`tenants/_components/List.tsx:63`), which silently truncates a larger company. Units loop pages of 100 until a short page (`units/_components/floor-utils.ts:107-130`). Invoices load every page (`invoices/_components/List.tsx:178-200`).
- The sales listings endpoint answers `pagination: { page, limit, total }`, default limit 50 (`API:areas/sales/sales.controller.ts:136-143`); `ApiResponse.pagination` already allows `total` (`WEB:lib/api-client.ts:26-33`).

**Rule.** A register under a few hundred rows takes the default client paging. A ledger-like list takes the server mode as `OwnerLedgerTab` does.

### Pattern 8. Empty, loading and error states

**What exists.**
- **Empty (register).** Inside the white card: `flex flex-col items-center justify-center px-6 py-16 text-center`, a 12x12 slate circle with a 6x6 slate-400 icon, `h2 text-sm font-medium text-slate-900` "No {things} yet", a `text-sm text-slate-500` sentence, and a dark primary button "Add first {thing}" (`buildings/_components/List.tsx:231-251`, `tenants/_components/List.tsx:163-190`, `units/_components/List.tsx:191-209`).
- **Empty (inside a run sheet).** A 12x12 slate-300 icon, a bold line "No eligible leases" and a sentence (`AutoGenerateInvoices.tsx:745-752`); filtered-empty "No matching leases" (`:753-757`). The owner run says "No owners to invoice" and "No matching owners" (`GenerateOwnerInvoices.tsx:354-368`).
- **Empty (business-kit).** `EmptyState` (`components/business-kit/primitives.tsx:107`), for example "No tenant owes anything" / "Every invoice is paid." (`TenantReceivablePanel.tsx:272`).
- **Loading.** `DataTableSkeleton` for tables; `Skeleton` rows `h-10 w-full` for sheets (`AutoGenerateInvoices.tsx:739-744`); a spinner with "Loading {noun} profile..." for detail pages; the text "Loading statement…" for reports.
- **Error.** Lists: `<div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">Error loading {things}: {message}</div>` (buildings `:131-137`, tenants `:107-113`, units `:118-124`). Run sheets: a centred red panel titled "Preview failed" (`AutoGenerateInvoices.tsx:452-460`). Reports: a bare `text-sm text-red-600` line.

**Rule.** Copy the analogue's three states. The empty-state wording is "No {things} yet" plus a "first" action; a filter that matches nothing uses the table's `emptyMessage`.

---

## 3. Filters and search

### Pattern 9. Where filters sit, how they persist, how they clear

**Where.** Inside the table card, in the `DataTable` toolbar above the rows: a search box (`max-w-[16.5rem]`, magnifier icon, placeholder "Search..." or a `searchPlaceholder`, `data-table-toolbar.tsx:41-53`), one dropdown filter (`filterColumn` + `filterOptions` + `filterTitle`, default title "Type", `:56-62`), a "Reset" ghost button with a cross when any column filter is set (`:102-111`), an optional date-range filter (`dateFilter`, 15 files), and a "View" columns popover (`:113-157`). Run sheets and statements put their controls in a bordered card above the sheet (`AutoGenerateInvoices.tsx:487-608`, `ReportFilters.tsx:64-203`).

**Limits to know.** The toolbar knows only these second filters by column id: `isActive`, `status`, `utilityType`, `leaseStatus` (`data-table-toolbar.tsx:64-98`). A new table gets one `filterColumn` of any id plus, optionally, a column with id `status`. A third dropdown needs a change to the shared toolbar, which rule 4 forbids unless every existing usage stays identical.

**Filter functions are re-declared per table.** `booleanFilterFn` (`buildings/_components/Column.tsx:46-54`), `leaseStatusFilterFn` (`tenants/_components/Column.tsx:54-59`, single-select, compares `filterValue[0]`), `statusFilterFn` (`units/_components/Column.tsx:244`), `unitTypeCatalogFilterFn` (`:211`). The dropdown always sets a one-element array (`data-table-dropdown-filter.tsx:40-58`).

**How they persist.**
- Default: not at all. Filters, search, sort and page are component state and are lost on navigation (`data-table.tsx:231-251`).
- URL: only the Apartments list syncs one filter (`building`) both ways with `router.replace(..., { scroll: false })` (`units/_components/List.tsx:44-102`); the invoice list reads `status` and `tab` from the URL on load and writes `tab` back (`invoices/_components/List.tsx:95-121`, `:231-240`); the owner profile keeps `?tab=` (pattern 2).
- Majority: component state. Most recent behaviour: no Brief 8/9 file adds filter persistence.

**How they clear.** The toolbar "Reset" (`table.resetColumnFilters()`); custom filter bars have an "All" value (`_all`) per select (`ReportFilters.tsx:116-128`) and a "Clear all" ghost button (`AutoGenerateInvoices.tsx:725-735`); the accounting panel uses a `Segmented` control with an "All charges" option and an "Overdue only" `Switch` (`TenantReceivablePanel.tsx:182-212`).

**Rule.** Search and one filter in the `DataTable` toolbar, state local, no URL persistence, unless the analogue (Apartments) persists. Use "Reset"; do not invent a clear button.

---

## 4. Forms

### Pattern 10. Field layout, validation display, save and cancel

**Layout.** Label above control in `space-y-1.5`; label `text-sm font-medium text-slate-700` with a red asterisk for required (`<span className="text-red-500">*</span>`); a hint under the control in `text-xs text-slate-500`; two-column grid at `md:grid-cols-2`; grouped in `rounded-2xl border border-slate-200 bg-white shadow-sm` section cards with a tinted header (icon tile, title `text-sm font-semibold`, caption) (`ExpenseForm.tsx:287-304`, `:498-520`). Dates use `DateInput`, months use `MonthPicker`, accounts use `CashAndBankAccountSelect` (`financial/_components/CashAndBankAccountSelect.tsx:24`).

**Money inputs.** Entered in major units: `<Input type="number" inputMode="decimal" min={0} step="0.01">` with a `CurrencyIcon` absolutely placed at the left (`ExpenseForm.tsx:511-520`), then `parseFloat` (`:218-231`). Where an input draws the currency symbol itself, padding comes from `currencyInputPadding(code)` (`WEB:lib/money.ts:124-129`). The two places that need cents convert with a local one-liner: `const cents = (v: string) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0; }` (`accounting/manual-journals/_components/ManualJournalForm.tsx:33-36`) and `const cents = (n: number) => Math.round(n * 100)` (`accounting/_components/OpeningBalancesPanel.tsx:56`). There is no shared major-to-minor helper, so every new money field needs a local converter (pattern 12).

**Validation display.** There is no per-field error text in the form pages. Validation is thrown inside `mutationFn` and shown as a destructive toast: `if (!title.trim()) throw new Error("Title is required")`, `"Category is required"`, `"Valid amount is required"` (`ExpenseForm.tsx:221-231`), then `onError` toasts the title "Error" (`:268-274`). The invoice form also shows a persistent inline red block (pattern 16). The submit button is disabled while pending or while a precondition fails (`ExpenseForm.tsx:549-556`).

**Save and cancel.** Bottom-left, after a `border-t border-slate-100 pt-4` rule: a primary `bg-slate-900 hover:bg-slate-800` button, label "Save {thing}" ("Save expense") or "Save changes" when editing, "Saving…" with a spinner while pending (`ExpenseForm.tsx:549-566`); then an outline "Cancel" that is a `Link` back to the list (`:569`). Dialog forms: Cancel (outline) then Save, right-aligned (`expense-categories/_components/List.tsx:223-233`). After save: toast, invalidate queries, `router.push` to the list (`ExpenseForm.tsx:261-267`). Edit uses `PUT` (`:249-251`).

**Rule.** Same layout and the same Save/Cancel; validation as thrown errors plus the toast; no new field-error component.

### Pattern 11. Confirmation on destructive and irreversible actions

**The four components, by weight.**
1. **Inline `AlertDialog`** (shadcn): used by row actions; title "Confirm Deletion" with a red triangle, "This action cannot be undone." (`buildings/_components/Column.tsx:141-172`).
2. **`ConfirmActionDialog`** (`WEB:components/confirm-action-dialog.tsx:93-103`): props `title` (default "Are you sure?"), `description`, `confirmLabel`, `tone` of `destructive` (red), `warning` (amber) or `default`, `loading`, `loadingLabel` (default "Working…"), `preventAutoClose` (`:19-39`, `:46-90`). Also `ConfirmActionButton` (`:113-138`) and `useConfirmDialog()` (`:152-185`). 17 files outside the component use the family. Examples: "Generate invoices?" (`AutoGenerateInvoices.tsx:880-889`, tone default); "Generate owner invoices?" (`GenerateOwnerInvoices.tsx:510-522`, tone default, `preventAutoClose`); invoice cancel (`InvoiceDetailView.tsx:723-746`: "This will cancel invoice {number}. The invoice will no longer be payable." / "This action cannot be undone.", confirm "Yes, cancel invoice", tone `destructive`, `loadingLabel="Cancelling…"`, `preventAutoClose`).
3. **`CancelWithReasonDialog`** (`WEB:components/cancel-with-reason-dialog.tsx:23-80`): a `Dialog` with a required "Reason" textarea, placeholder "Why is this being cancelled?" (`:59`), buttons "Keep" (`:65`) and a destructive confirm that is disabled until `reason.trim().length >= 3` (`:70`). Used for recorded money events where the record stays as Cancelled: payments (`payments/_components/PaymentDetailView.tsx:791-811`: "Cancel payment {receipt}?", "The payment stays on record as Cancelled with your reason.", confirm "Cancel payment"), expenses, owner invoices, owner-invoice payments, supplier bills, bulk bills (10 files import it).
4. **`HardDeleteConfirmDialog`** (`WEB:components/hard-delete-confirm-dialog.tsx:31-`): the user must type an exact string ("Type {text} to confirm"); default title "Permanently delete?", confirm "Delete permanently", "Deleting…" while pending. Used by invoice delete only (`InvoiceDetailView.tsx:748-`, `invoices/_components/List.tsx`). The heaviest confirmation in the app.

**Gap to note.** The client minimum reason is 3 characters; the API minimums are larger: deposit correction 10 (`API:areas/sales/deal.service.ts:519`), budget cancellation 10 (`API:areas/assoc/levy-run.service.ts:147`), exclusion 10 (`:329`), hold resolution 20 (`API:areas/sales/double-sale.ts:820`), levy-payment cancellation 1 (`API:areas/assoc/levy-payment.controller.ts:38`). A short reason passes the dialog and is then refused by the API; the refusal appears as a toast (pattern 16).

**Rule.** Reversible but consequential: `ConfirmActionDialog` with the right tone. Cancelling a recorded money event (levy payment, budget, deposit correction): `CancelWithReasonDialog`. Irreversible: `HardDeleteConfirmDialog`. The three dialogs are reused unchanged; none is extended.

---

## 5. Money, dates, statuses

### Pattern 12. Money

**The one formatter.** `WEB:lib/money.ts:93-105`:
```ts
export function formatMoney(amount, code?, opts: FormatMoneyOptions = {}): string {
  const n = typeof amount === "string" ? Number(amount) : amount ?? 0;
  const value = Number.isFinite(n) ? (n as number) : 0;
  const { decimals = 2, symbol = true, compact = false, signed = false } = opts;
  const body = numberFormat(decimals, compact).format(Math.abs(value));
  const sign = value < 0 && body.replace(/[0.,]/g, "") !== "" ? "-" : signed && value > 0 ? "+" : "";
  return `${sign}${symbol ? currencyPrefix(code) : ""}${body}`;
}
```
- **Currency placement:** a prefix. Symbols `USD "$"`, `KES "KSh"`, `SOS "Sh.So."`, `EUR "€"`, `GBP "£"` (`:13-19`); `$ € £` attach tight ("$1,250.00"), word symbols take a space ("KSh 12,500.00") (`:22`, `:59-62`); an unlisted code prints as the ISO code and a space.
- **Separators and digits:** `Intl.NumberFormat("en-US")`, always two decimals, comma thousands (`:75-87`).
- **A negative:** a leading hyphen before the symbol, "-$50.00"; a value that rounds to zero prints no sign (`:103`). `signed: true` adds "+" to positives.
- **The ledger variant:** `OwnerLedgerTab.tsx:104-129` prints an explicit sign character before the amount, `{credit ? "+" : "−"}{formatMoney(amount)}` with the true minus sign U+2212, credits in `text-teal-700`, and a running balance in `text-red-600` when below zero.
- **Columns and tiles:** amounts are `tabular-nums`; right-aligned in tables (`numericColMeta`); headers can carry the symbol, `withCurrency("Amount")` giving "Amount (KSh)" (`lib/money.ts:116-118`); `compact` gives "$12.5K".
- **Active currency** is one per company, set by `CompanyCurrencyProvider` and read with `useMoney()` or `useCompanyCurrency()` (`WEB:hooks/useCompanyCurrency.ts:52-66`). Platform screens stay on USD (`lib/money.ts:7`).
- **Wrappers.** `formatMoney` is re-exported or wrapped in at least five places that all call this one function: `reports/_components/types.ts:52-54`, `units/_components/types.ts:355-361` (returns "—" for null), `leases/_components/types.ts:276-278`, `pdf-html/shared/helpers.ts:14-19` (`formatPdfMoney`), `business-kit/format.ts:4`. 90 files import `@/lib/money` directly (`grep -rl "@/lib/money" app components hooks lib`); 9 files in `app/` and `components/` format with `toFixed(2)`.

**The minor-unit problem.** Every PM amount reaching a screen is a major-unit `number` (ADR-010 leaves PM on floats). Every new association and sales amount is an integer in cents (`totalMinor`, `amountMinor`, `depositMinor`, `askingPriceMinor`, `offerPriceMinor`; quotas are `quotaBasisPoints`). The web's one converter is `export const minorToMajor = (minor: number) => minor / 100` (`WEB:lib/association-statements.ts:62`), used as `formatMoney(minorToMajor(minor))` (`association-owner-statement/page.tsx:43`, `AssocLevyNoticePdfTemplate.tsx:25`). Inputs go the other way through a local `Math.round(n * 100)` (pattern 10).

**Money the API formats for the screen, in a different style.** The API embeds its own money strings in sentences: the association statement's notes read "12.50 USD" (`API:areas/assoc/association-statement.service.ts:112`, amount first, code after); the reconciliation `identity` and `checks[].line` print "1250.00" with no symbol and no separators (`API:areas/assoc/reconciliation-rules.ts:130-134`); listings carry `askingPrice` already formatted by the API (`API:areas/sales/sales.controller.ts:61`). The web puts the symbol first with separators. A screen that shows an API sentence beside a web-formatted figure shows two money styles (round-9 candidate R9-11).

**Percent.** There is no basis-point display. The percent precedents are: `formatPercent(ratio)` = `${(ratio * 100).toFixed(1)}%` (`reports/_components/types.ts:56-58`); a stored percent printed as typed, `${value}%` (`owners/_components/FeeSettingsDialog.tsx:59`); `(x * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })` followed by `%` (`branch/[branchId]/report/page.tsx:150`); a signed one-decimal change `fmtPct` (`accounting/_components/report-kit.tsx:79-83`). One decimal on a quota of 3,333 basis points reads 33.3%, and three such units visibly sum to 99.9%. How a quota shows is round-9 candidate R9-12.

**Rule.** Money on screen goes through `formatMoney` (or the analogue's wrapper). Cents are converted with `minorToMajor` for display and a local `Math.round(n * 100)` for input. Do not print an API-formatted money string where a figure can be formatted by the web.

### Pattern 13. Dates and periods

**Formatters and their majority.** Counting `toLocaleDateString(` across `app`, `components`, `lib`: 133 call lines in 93 files. Bare `toLocaleDateString()` (browser-locale numeric) 63 lines, for example `OwnerLedgerTab.tsx:43`, `association-owner-statement/page.tsx:109`, `tenant-statement/page.tsx:41`; `toLocaleDateString(undefined, {year numeric, month short, day numeric})` 37 (`leases/_components/types.ts:280-289`, `business-kit/format.ts:12-13`); `"en-GB"` 17; `"en-US"` 16 (`units/_components/unit-media.ts:58-65`, `pdf-html/shared/helpers.ts:21-30`, `DocumentsSlider.tsx:21-27`). Twenty files import `date-fns`. The majority is the bare locale default; no single date format is the app's.

**The period labelling code.**
- `formatPeriodDate` "01 Aug 2026", fixed English month names, local calendar day: `WEB:lib/billing-period.ts:40-44`; `formatPeriodRange` "01 Aug 2026 – 31 Aug 2026" (`:47-49`); `formatPeriodShort` "Aug 2026" for one whole month, "Jul – Sep 2026" for whole months (`:59-71`). 30 call sites.
- Owner invoices: `formatOwnerInvoiceDate` "01 Oct 2026", `formatPeriodMonth` "October 2026" (full month name), `formatOwnerInvoicePeriod` "01 Oct 2026 – 31 Oct 2026" (`WEB:lib/owner-invoices.ts:271-290`). They read the ISO day directly: "Owner Invoice dates are calendar days stored at UTC midnight: read the ISO day" (`:262-263`).
- Compact "Updated": `formatCompactUpdatedAt` gives "just now", "5m ago", "3h ago", "2d ago", then "d MMM" in the current year, "d MMM yyyy" otherwise; the tooltip is `format(date, "MMM d, yyyy HH:mm")` (`WEB:lib/format-compact-updated-at.ts:10-40`).
- Table range cell: `formatRangeDate` "01 Aug 2026" (`data-table-cells.tsx:149-161`).
- PDFs: `formatPdfDate` "Nov 10, 2026" via `toLocaleDateString("en-US")` (`pdf-html/shared/helpers.ts:21-30`).
- Month input: `MonthPicker`; value key "yyyy-MM"; `monthOf`, `monthBounds` (`lib/billing-period.ts:74-90`), `monthKey` (`lib/owner-invoices.ts:293-296`).

**Trap for levy dates.** Levy periods, due dates and payment days are UTC days (`API:areas/assoc/utc-period.ts`; `levy-run.service.ts` "the number's year is the period's UTC year"). `formatPeriodDate` and `formatPdfDate` read the local calendar day (`billing-period.ts:19-26`, `helpers.ts:21-30`), so a UTC-midnight value prints a day early for a viewer west of UTC. The only formatters that read the UTC day are the owner-invoice ones (`owner-invoices.ts:262-290`). The existing association PDF templates use `formatPdfDate` (`AssocLevyNoticePdfTemplate.tsx:51-52`). Round-9 candidate R9-13.

**Rule.** A new screen names its analogue's formatter: the rent run uses `formatPeriodShort`, the owner run uses `formatOwnerInvoicePeriod`; tables use `formatCompactUpdatedAt` for "Updated"; a levy screen that shows a UTC day follows `lib/owner-invoices.ts` (`isoDay`). Do not add a fourth formatter.

### Pattern 14. Status and badges

**The mapping files.** There is no single status map. Each domain has its own, in its own `types.ts`:

| Domain | Labels | Tone | File |
|---|---|---|---|
| Active / Inactive (buildings and others) | "Active", "Inactive" | emerald `ACTIVE_STATUS_TONE`, slate `INACTIVE_STATUS_TONE` | `WEB:components/ui/data-table-cells.tsx:438-441` |
| Lease | Pending, Active, Expired, Terminated, Renewed, Cancelled | `leaseStatusTone`: Active emerald, Pending slate, Expired amber, Terminated rose, Renewed teal, default slate | `leases/_components/types.ts:36-43`, `:210-225` |
| Tenant lease state (derived) | Active, Ended, No Lease | local tones | `tenants/_components/types.ts:179-183`, `Column.tsx:100-106` |
| Rent schedule | Pending, Paid, Partial, Overdue, Waived | `scheduleStatusTone` | `leases/_components/types.ts:171-177`, `ScheduleTable.tsx:176-182` |
| Invoice | primary: Unpaid (PENDING and OVERDUE), Partially paid, Paid, Cancelled; secondary red "Overdue" or "Balance due" | `invoiceStatusTone`: Paid emerald, Partially paid orange, Unpaid and Overdue amber, Cancelled slate | `financial/_components/types.ts:422-429`, `:494-510`; display `InvoiceStatusDisplay.tsx:24-52` |
| Payment | Paid, Partial, Refunded; a cancelled payment is struck through | `paymentStatusTone`; `CANCELLED_TONE` rose with `line-through` | `financial/_components/types.ts:241-248`, `:512-520` |
| Owner invoice | Pending, Partially paid, Paid, Overdue, Cancelled | amber, sky, emerald, red, slate | `WEB:lib/owner-invoices.ts:310-326` |
| Occupancy | Rented, Owner-occupied, Vacant | emerald, violet, slate | `WEB:lib/occupancy.ts:8-18` |
| Run preview row | Will be invoiced, Already invoiced, Missing rates, Outside your buildings; later "Created" and "Skipped" | emerald, slate, amber, slate; emerald; red | `GenerateOwnerInvoices.tsx:64-85`, `:384-434` |
| Utility bill | `BILL_STATUS_BADGE` | n/a | `utility/_components/types.ts:25` |

**How a pill is drawn.** Rounded full, `text-[11px] font-semibold`, `ring-1`: `StatusPill` in `data-table-cells.tsx:275-292` (`min-w-[4.25rem]`, centred) in tables; the lease list draws its own span with `min-w-[4.75rem]` (`leases/_components/Column.tsx:50-64`); the unit hero uses `Badge` plus `OCCUPANCY_BADGE_CLASSES` (`UnitDetailView.tsx:276-278`). The schedule table draws a third inline span (`ScheduleTable.tsx:176-182`).

**Colour meaning that repeats.** Emerald = settled or good; amber = waiting or owed; orange = partly paid; red or rose = overdue, cancelled-by-error, owed-and-late; slate = inactive, cancelled, archived; violet and teal appear as identity colours. A secondary badge beside the primary status carries a time-based condition (`InvoiceStatusDisplay.tsx:38-50`).

**What exists for the new states.** Nothing has a label or a tone yet for: deal states (`LISTED, OFFER, RESERVATION, CLOSING, CLOSED, WITHDRAWN, FALLEN_THROUGH, FORFEITED`, `API:areas/sales/deal-rules.ts:21`), listing states (`DRAFT, LISTED, UNDER_OFFER, WITHDRAWN, SOLD`, `API:areas/sales/listing-rules.ts:30`), hold status OPEN or RESOLVED with CLEARED or UPHELD, reconciliation MATCHED or MISMATCH, levy run ISSUING or ISSUED, entitlement statuses and Current Use, completeness grades (`WELL_EVIDENCED, PARTLY_EVIDENCED, POORLY_EVIDENCED, NO_EVIDENCE`, `API:areas/sales/title/title-completeness.ts:45-50`). The only ones with a precedent: levy payment PAID and CANCELLED follow the payment tones (`paymentStatusTone`, `CANCELLED_TONE`); a reopened levy follows the secondary-badge pattern. For every other new state the choice of tone is a decision to record in `RUN-DECISIONS.md`, taking the nearest existing meaning from the table above (settled = emerald, waiting = amber, stopped = slate, refused or blocking = red).

**Rule.** A section writes one local `STATUS` map beside its table, in the shape of `GenerateOwnerInvoices.tsx:64-85`, `{label, tone}`, using only tones that already appear above.

---

## 6. Documents

### Pattern 15. Upload, list, preview, download, and the private path

**Upload.** `WEB:app/dashboard/admin/leases/_components/LeaseAttachmentsSection.tsx`: a dashed drop zone (`:126-170`: "Drag & drop files here, or browse", "PDF, Word, or images up to 10 MB each"), a "Choose files" button, a pending list with a display-name input and a type `Select` (`:172-240`, "Ready to upload (n)"), a 10 MB client limit toasting "File too large" (`:80-87`), accepted `.pdf,.doc,.docx,.jpg,.jpeg,.png,.webp` (`:39-40`). The request is a `FormData` with `file`, `name`, `documentType`, `description`, `isRequired`, posted one at a time through `apiFetch` (`:290-312`); `apiFetch` omits the JSON header when the body is `FormData` (`WEB:lib/api-client.ts:43-46`). Other `FormData` users: the building and unit wizards, tenant registration, company profile.

**List.** A bordered card with the header "Existing attachments (n)", rows with icon, name, "Type · date · size" and a **View** outline button that is a plain `<a href={doc.url} target="_blank">` (`LeaseAttachmentsSection.tsx:242-279`). Empty text: "No attachments yet. Upload lease agreements, ID copies, or other supporting files." (`:281-285`).

**Preview.** `DocumentPreviewDialog` (`WEB:app/dashboard/global/(pages)/companies/_components/DocumentPreviewDialog.tsx:19-48`, a `Dialog` titled "Document preview") hosting `DocumentsSlider` (`DocumentsSlider.tsx`): images by `<img src={doc.url}>`, PDFs by `<iframe src={`${doc.url}#toolbar=1&navpanes=0`}>` (`:48-67`), anything else "Preview is not available for this file type. Open or download the file to view it." with "Open file" and "Download" (`:77-92`). Type detection strips the query string before testing the extension (`:35-45`), so a URL carrying a signature query still previews. The unit page already imports this dialog from the `global` folder (`UnitDetailView.tsx:30`).

**Download.** `<a href={doc.url} download>` (`DocumentsSlider.tsx:87`, `:189`). The authenticated-blob path `downloadAuthenticatedFile` (`WEB:lib/download-authenticated.ts:7-48`) exists for API-served files such as CSV, with the bearer token and a `Content-Disposition` filename.

**Private or signed-URL path in the web app today: none.** `grep -rn -i "visibility\|signedUrl\|signed_url\|signed-url" app components lib` finds nothing relevant. The web sends no `visibility` field and has no code that requests or refreshes a signed URL. Documents are always shown from whatever `url` the API puts in the response.

**What the API does, so a screen knows what it will receive.**
- Title evidence is always stored private: `visibility: "private"` on upload (`API:controller/admin/sales/TitleController.ts:196-203`), a core Document row with `visibility: "PRIVATE"` (`:212-227`), and an existing public Document offered as evidence is refused with 422 `DOCUMENT_NOT_PRIVATE` and the text "This document is stored public-read, so it cannot be used as title evidence. Upload the file itself as title evidence: it is then stored private." (`API:areas/core/document/document.service.ts:107`). The web sends the multipart `file` plus `kind`, nothing about privacy.
- A private document is served by a signed URL made at read time and valid 300 seconds (`API:lib/digitalocean-spaces.ts:236`, `PRIVATE_URL_TTL_SECONDS = 300`). The title chain read signs every evidence document (`API:areas/sales/title/title-chain.service.ts:458-462`), and `GET /admin/units/:id` signs unit documents (`API:controller/admin/unit/UnitCompanyController.ts:301`). The signed address arrives in the same `url` field the public ones use, and `visibility` is kept on the chain read.
- Deal papers are uploaded private (`API:areas/sales/deal.service.ts:695-703`), but `GET /sales/deals/:id` returns only link rows (`documentId`, `kind`, `attachedAt`; model `DealDocument`, `prisma/schema.prisma:4423-4436`), no URL (R9-6).
- **The expiry matters to the screen.** The app-wide React Query default `staleTime` is 60 seconds (`WEB:components/providers/query-provider.tsx:12`), so a document list left open for more than five minutes holds expired links. A section that lists private documents must refetch when the list or the preview opens.

**Rule.** Upload copies `LeaseAttachmentsSection`; list and view copy its "Existing attachments" block; preview reuses `DocumentPreviewDialog` and `DocumentsSlider` unchanged. The private, signed-URL read is the API's job and the screen renders `doc.url` as given; the web adds no privacy logic. How a signed link behaves after five minutes is a question for the owner (R9-14), not something to design.

---

## 7. Refusals and toasts

### Pattern 16. How a refusal reaches the screen today, word for word

**The code path.**
1. `apiFetch` returns, for a non-2xx answer, the whole JSON payload spread plus `success: false`, `status`, and `error: payload?.error || res.statusText` (`WEB:lib/api-client.ts:121-128`). So `code`, `data`, `details`, `existingInvoiceId` and any extra field survive on the result. A network failure becomes `error: "Request failed: ..."` (`:134-139`).
2. `formatApiError(res.error)` flattens a string, or any nested object or array of strings (a validation `fieldErrors` object), into one string: unique messages joined by a single space; with nothing it says "Request failed" (`WEB:lib/format-api-error.ts:4-18`).
3. The mutation throws `new Error(formatApiError(res.error))`.
4. `onError` calls `adminToast({ title, description: e.message, variant: "destructive" })`.
5. `adminToast` is `react-hot-toast`: `toast.error("${title}\n${description}")` (red, 4 s) or `toast.success` (green, 3 s), top right (`WEB:lib/admin-toast.ts:10-19`; `Toaster` and colours at `WEB:app/layout.tsx:104-135`). `adminToast` is used in 160 files; `react-hot-toast` is called directly in 8; `sonner` in 7; the Radix `use-toast` in 1.

```ts
// WEB:app/dashboard/admin/financial/payments/_components/PaymentDetailView.tsx:188-212 (the shape repeats across the app)
mutationFn: async (reason: string) => {
  const res = await apiFetch(`/api/v1/admin/financial/payments/${payment.id}/cancel`,
    { method: "POST", body: JSON.stringify({ reason }) });
  if (!res.success) throw new Error(formatApiError(res.error));
  return res;
},
onError: (e) => adminToast({ title: "Cancel failed", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
```

There is no code that treats a 409 or a 403 differently by status or by `code` as a general rule, and no component that renders a refusal. `grep -rn "409\|403" app components lib` finds two special cases (the invoice create and edit forms, and the owner bulk-assign) and a Next image-proxy route that returns its own 403 (`app/api/proxy-image/route.ts:33`). `COMPANY_READ_ONLY`, `MODULE_DISABLED`, `MODULE_READ_ONLY`, `MODULE_ACCESS_NOT_GRANTED` and `INSUFFICIENT_PERMISSIONS` are never inspected by the web: they reach the user as a red toast with the API's sentence.

**Where a refusal is shown beyond the toast (all local, none shared).**
1. **Inline red block with a deep link, beside the toast.** `CreateInvoiceForm.tsx:808-820` catches `res.status === 409 && res.existingInvoiceId`, keeps the API message (fallback "A rent invoice for this billing period already exists."), stores it, throws a flagged error so `onError` stays silent (`:834`), and `FeedbackBlock` draws `rounded-lg border border-red-200 bg-red-50 p-3` with an alert icon, the message in `text-xs font-medium text-red-700`, a second line of advice, and a link "Open {invoiceNumber}" or "Open existing invoice" (`:1597-1626`). The same form shows any other submit error as a red block (`:1629-1636`), an amber "blocker" line before submit (`:1637-1644`), and a green "Ready to create" (`:1645-1652`). Same code in `EditInvoiceForm.tsx:318`.
2. **A 409 that opens a dialog listing the conflicts, then re-sends with a flag.** `owners/_components/bulk-assign.ts:38-42` turns a `409` with `code === "UNITS_ALREADY_OWNED"` into `{kind: "conflicts", conflicts: res.details.conflicts}`. `BulkAssignConflictsDialog` (`BulkAssignUnitsDialog.tsx:462-`) titles itself "{n} unit(s) has/have another owner", says "Nothing was assigned yet. Reassigning ends the current owner's ownership of these units and gives them to {owner}.", lists building, unit and current owner, and offers Cancel or an amber "Reassign and assign" that calls the mutation again with `confirmReassign: true` (`:196-199`).
3. **A run row that failed, with its reason under the pill:** a "Skipped" pill plus the reason in `text-[11px] text-red-600` (`GenerateOwnerInvoices.tsx:425-434`), and the "Not created" list in the result dialog (`AutoGenerateInvoices.tsx:925-946`).

**A 202 is a success.** The levy run answers 202 for "This period's levies are being issued by another request; nothing was changed" (`API:controller/admin/assoc/LevyController.ts:126`), so `apiFetch` returns `success: true` and the screen must read `data.status`.

**Error shape on the API.** `{ success: false, error: string }`, with `code` where one exists; validation answers `error` as an object of field-to-messages (`API:controller/admin/association/AssociationController.ts:47`, `:61`); `AssociationStatementController.fail` answers a 500 with `message` only and no `error` (`:36`).

**The API's refusal bodies, verbatim.**

| Layer or rule | Status | Code | Wording |
|---|---|---|---|
| Module not bought | 403 | `MODULE_DISABLED` | "This needs the {Association Management or Real Estate} module." (`API:areas/platform/access/access-refusal.ts:24`; the name is the catalogue name, `API:areas/platform/entitlements/catalogue.ts:56,66`; built at `API:areas/platform/access/module-access.ts:24`) |
| Module read-only | 403 | `MODULE_READ_ONLY` | "The {module} module is read-only for your company: its records can be viewed but not changed." (`access-refusal.ts:25`) |
| User not granted | 403 | `MODULE_ACCESS_NOT_GRANTED` | "Ask your administrator for access to the {module} module." (`:26`) |
| Role | 403 | `INSUFFICIENT_PERMISSIONS` | module layer: "You do not have permission to do that." (`:27`); the `authorize()` middleware says "Access denied. Insufficient permissions." with the same code (`API:middlewares/auth.ts:214-219`) |
| Record not in scope | 404 | `RECORD_NOT_IN_SCOPE` | "Not found." (`access-refusal.ts:28`) |
| Whole company read-only | 403 | `COMPANY_READ_ONLY` | "Your company account is in read-only mode. Contact your administrator to renew or reactivate." (`API:middlewares/company-access.ts:18-24`) |
| Reminder send, module off | 403 | `MODULE_DISABLED` | "This module is not enabled for your company." (`API:areas/assoc/levy-payment.controller.ts:140`) |
| Company admin grants an unsold module | 403 | `MODULE_DISABLED` | "Your company is not entitled to this module, so its access cannot be granted. Contact Sukaan to add it." (`API:areas/platform/entitlements/user-module-access.service.ts:56`) |
| Non-staff writes an entitlement | 403 | `ACTOR_NOT_PLATFORM_STAFF` | "Only platform staff may change a Company's Entitlement." (`entitlement.service.ts:99`) |
| Entitlement status not writable | 400 | `STATUS_NOT_WRITABLE_IN_PHASE_0` | "Phase 0 writes only active and read_only (ADR-043)." (`:104`) |
| Entitlement reason missing | 400 | `REASON_REQUIRED` | "A reason is required for every Entitlement change (ADR-043)." (`:111`) |
| Deal move not allowed (forfeit, fall through, withdraw, close) | 409 | none | from a finished deal: "The deal is {state} and can no longer change"; otherwise "A deal in {state} cannot move to {state}" (`API:areas/sales/deal-rules.ts:52-56`; states lower-cased with spaces, for example "A deal in offer cannot move to forfeited") |
| Deal changed under you | 409 | none | "The deal was changed by someone else; reload it and try again" (`API:areas/sales/deal.service.ts:73`) |
| Deal rule | 400 | none | for example "A deal change cannot be dated in the future"; "The deposit cannot be more than the agreed price"; "Choose the Cash & Bank Account the deposit is refunded from" (`deal-rules.ts:111,142`; `deal.service.ts:308`) |
| Deposit correction | 400 | none | "Say why the deposit is corrected (at least 10 characters)"; "The deal is closed: its deposit can no longer be corrected"; "The deal is {state} and holds no deposit to correct"; "The corrected deposit is the amount already recorded"; "The deal is held as a possible double sale (hold {id}): its deposit cannot be corrected until the hold is cleared" (`deal.service.ts:545-560`). A downward correction the account cannot cover is refused by the Cash and Bank rule with its own message unless `acknowledgeShortfall: true` (`:565`, `DealController.ts:209-225`) |
| Close blocked by a double sale | 409 | close returns `data: {deal, hold}`; the title check returns `code: "DOUBLE_SALE_BLOCKED"` | "Sale refused: possible double sale, hold {id} (open or upheld). {each match summary} Resolve the hold, with the parties, before closing." (`API:areas/sales/double-sale.ts:114-125`; close handler `DealController.ts:170-183`; title handler `TitleController.ts:49-51`) |
| Clear refused: the clearer worked on the deal | 403 | `HOLD_SELF_CLEARANCE_REFUSED` | "Hold {id} cannot be cleared by a user who raised or worked on deal {dealId}. Another user, who has not, must clear it." (`double-sale.ts:871-872`) |
| Clear refused: the clearer is a party | 403 | `HOLD_SELF_CLEARANCE_REFUSED` | "Hold {id} cannot be cleared by the buyer or the seller of deal {dealId}." (`:881`) |
| Clear refused: login has no Person | 403 | `HOLD_SELF_CLEARANCE_REFUSED` | "Hold {id} can only be cleared by a user whose login is linked to a Person record; this login has none." (`:866`) |
| Hold already resolved | 409 | none | "Hold {id} is already resolved ({resolution}) and cannot be resolved again" (`:901`); "Hold {id} was resolved by someone else first" (`:918`) |
| Resolution note too short | 400 | none | "A resolution needs a note of at least 20 characters saying what the parties established" (`:894`) |
| Listing needs inventory | 409 | `NO_INVENTORY_ITEM` | "This unit is not in sales inventory. Add it to sales inventory first." (`API:areas/sales/listing.service.ts:66`) |
| Levy payment | 409 or 400 | `LEVY_OVER_APPLIED` or none | "This would pay {x} on levy {n}, which charged only {y}."; "Payment exceeds what the levies still owe ({x})"; "Cannot record payment on a fully paid levy ({number})"; "This levy payment is already cancelled" (`API:areas/assoc/levy-payments.service.ts:141,208,217,322`) |
| Levy run | 409 or 400 | `LEVY_RUN_INCOMPLETE` or none | "This period overlaps the levy run for {from} to {to}"; "This association already has a budget covering part of this period"; "Units with no Participation Quota for this period: {ids}" (`levy-run.service.ts:653,129,281`) |
| Exclusion | 400 or 409 | none | "Give a reason for the exclusion (at least 10 characters)"; "This period's levies have already been run; an exclusion can only be recorded before the run"; "Unit {id} has an Owner on every day of the period; only a Unit with no Owner can be excluded" (`levy-run.service.ts:344,351,365`) |
| Quotas | 400 or 409 | none | "Participation Quotas refused: {reasons}"; "Unit(s) already attached to this Association: {ids}" (`API:areas/assoc/association.service.ts:164,169`) |
| Handover | 409 | `FUTURE_TRANSFER`, `BUYER_NOT_ON_SALE`, `UNKNOWN_TARGET` and more, with `details` | "The transfer date is in the future. Record the handover on or after the day the Unit changes hands." (`API:areas/core/unit-handover.ts:179`) |

Wording that contains a raw id (hold ids, unit ids in the quota and exclusion messages) is shown exactly as the API wrote it.

**Rule.** Refusals are toasts through `adminToast` with the API's own `error` text. Where the refusal is the point of the screen (double-sale hold, clear refusal, close blocked), use the inline red block with the API sentence and a link (`FeedbackBlock`, copied locally and named in the header comment) and keep the toast. A confirm-then-resend refusal (acknowledged shortfall, reassign) follows `BulkAssignConflictsDialog`. The wording in the table is what `demo:click` compares against.

### Pattern 17. Toast wording

Success: a short noun phrase, usually with no description: "Building deleted" with the description "{name} has been removed." (`buildings/_components/Column.tsx:102-105`); "Payment cancelled" (`PaymentDetailView.tsx:199`); "Expense recorded" / "Expense updated" (`ExpenseForm.tsx:262-264`); "Invoice created" with the total as its description (`CreateInvoiceForm.tsx:825`); "PDF downloaded". Failure titles: "Cannot delete", "Cancel failed", "Generation failed", "Generate failed", "Could not create invoice", "PDF download failed", and the generic "Error" (`ExpenseForm.tsx:270`). The description is always the API's text.

---

## 8. Locked and hidden modules

### Pattern 18. Locked modules: none exists. The hide precedent.

**There is no locked-module pattern.** No screen, menu entry or component renders a module as locked, disabled or purchasable. `grep -rn -i "MODULE_\|entitlement\|module-access\|module access" app components lib hooks` returns nothing relevant. The only "locked" visuals are unrelated data locks: the Accounting "System Start" `LockedStep` dashed box with the text "Set the System Start Date first. ..." (`WEB:app/dashboard/admin/accounting/system-start/page.tsx:113`, `:181-187`) and a `Lock` icon beside a locked start date (`:264`); and a `Lock` icon on the shop cost note (`pos/products/_components/ProductDetail.tsx:158`). None involves a module. This confirms the Brief 13 amendment to ADR-008.

**The hide precedent (decision 2).**
- `WEB:app/sidebar/_components/SidebarRoutes.tsx:714-725`: `withInHouseUtilityRoutes(sections)` maps the admin sections and appends sub-items ("Bulk Utility Bills", id 583, under route id 58; "Utility Profit", id 791, under route id 6). It is applied only when the flag is on: `sections = inHouseUtility.data?.enabled ? withInHouseUtilityRoutes(adminRoutes) : adminRoutes;` (`:737`).
- The flag is a query: `const inHouseUtility = useBulkBillContext(role === "ADMIN")` (`:729`); `useBulkBillContext` is a `useQuery` on `GET /api/v1/admin/bulk-utility-bills/context`, `staleTime` 5 minutes, enabled only for admins (`WEB:app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api.ts:94-105`). When off, the entry is absent, not shown and greyed.
- A second hide precedent, for report cards: a card in `REPORT_CARDS` may carry `requiresInHouseUtility` (`reports/_components/reportDefinitions.ts:27`, `:149`), filtered at `WEB:app/dashboard/admin/reports/page.tsx:10-11` (`REPORT_CARDS.filter((c) => !c.requiresInHouseUtility || inHouse.data?.enabled)`).
- The role switch is `if (role === "GLOBAL_ADMIN") ... else if (role === "ADMIN") ... "PROPERTY_OWNER" ... "MANAGER" ... "TENANT" ... "UTILITY_ADMIN"` (`SidebarRoutes.tsx:734-745`).
- There is no route guard in the web. `proxy.ts:9-16,58-63,78-80` only keeps a role inside its own prefix (`/dashboard/admin`, `/dashboard/global`, `/dashboard/property_owner`, ...). A typed URL for a switched-off module reaches the page; the API's refusal (pattern 16) is the guard. Decision 2 says "by menu or by URL": the URL half is the API's 403 shown as a toast on a page with nothing to show. Whether a screen must also redirect is a question.
- The module state for the menu: `GET /api/v1/admin/module-access` returns `data.modules[]` with `capability`, `name`, `entitlement`, `currentUse: {use: "full" | "read_only" | "none", reason, warning}` (`API:areas/platform/entitlements/entitlement.controller.ts:85-99`, `entitlement.service.ts:163-178`). It is ADMIN only (`API:routes/admin/index.ts:90`, `:188`). No endpoint tells the owner portal, the manager portal or the tenant portal which modules their company has.

**Rule.** The Association and Real Estate menu sections are added the way `withInHouseUtilityRoutes` adds entries: a pure function over `adminRoutes`, applied by a flag from a query that is enabled only for the admin role. `currentUse.use` of `none` leaves the section out; `read_only` leaves it in and its screens remove every write action; `full` shows it in full. The query hook lives in a route `_components` file (like `bulk-bill-api.ts`), not in a shared folder.

---

## 9. Print and PDF

### Pattern 19. Print and PDF

**Rent invoice (the model).** Two outputs from one HTML template.
- Browser print: `InvoiceDetailView` renders the template twice, once as an on-screen preview card (`InvoicePrintDocument invoice={invoice} preview`, `InvoiceDetailView.tsx:681-693`) and once inside `PrintRoot` (`:697-699`), which is `data-print-root className="hidden print:block"` (`WEB:components/print/PrintRoot.tsx:11-17`). A "Print" button calls `window.print()` (`InvoiceDetailView.tsx:340-343`). `WEB:app/print-styles.css` sets `@page { margin: 0; size: A4 }` and hides `.sidebar-navbar`, `.no-print`, dialogs and popovers when printing; `body:not(:has([data-print-root]))` gets 10 mm padding.
- PDF download: `DownloadInvoicePdfButton` mounts the template off-screen (`PDF_OFFSCREEN_MOUNT_STYLE`, `position: fixed; left: -9999px`, `WEB:components/pdf-html/generatePdf.ts:10-16`), rasterises it with `html2canvas-pro` and `jsPDF` to one A4 page (`DownloadInvoicePdfButton.tsx:31-109`). The button is outline, small, with a `Download` icon, the label "Download PDF", a spinner while pending, and toasts "PDF downloaded" or "PDF download failed" / "PDF unavailable: The template has not finished mounting. Try again." (`:47-74`).
- Template: `InvoicePdfTemplate` with the company header and footer from `useCompanyPdfContext()`. Money `formatPdfMoney`, dates `formatPdfDate`, status `statusBadgeStyle` (`pdf-html/shared/helpers.ts`, hard-coded colours: PAID green; PENDING and OVERDUE both labelled "UNPAID", blue and amber).
- Index exports: `WEB:components/pdf-html/index.ts:1-88`.

**Owner statement PDF (Brief 8 E).** `AssocOwnerStatementPdfTemplate` on the shared `PdfStatementHeader` (title "OWNER STATEMENT", scope line "Association levies · {period}", `AssocOwnerStatementPdfTemplate.tsx:29,49-51`), footer reference `"{association} · {yyyy-MM}"` (`:242`). `DownloadAssocOwnerStatementPdfButton` is the same button as the invoice one, with the file name `"{association}-{owner}-{yyyy-MM}"` (`DownloadAssocOwnerStatementPdfButton.tsx:51-55`). `PdfStatementHeader` was extracted unchanged from the utility statement template (`PdfStatementHeader.tsx:9-17`). It is a single-page A4 raster, not a print-media page.

**Levy notice and receipt (Brief 9 AS, the most recent).** The templates exist and are exported: `AssocLevyNoticePdfTemplate` and `AssocLevyReceiptPdfTemplate` (`components/pdf-html/index.ts:87-88`). The association is named in the header scope line, in its own "Association" block and in the footer reference, and `associationDocumentLabels` throws if the name is missing (`WEB:lib/association-levy-documents.ts:75-80`; notice template `data-testid="association-name"`, and an amber "Reopened {date}" box for a reopened levy at `AssocLevyNoticePdfTemplate.tsx:59-67`). The page is a single A4 page, so "every page" is page one. **No download or print button for either exists** (`grep -rn "AssocLevyNoticePdfTemplate\|AssocLevyReceiptPdfTemplate" app components` finds only the two template files and the index), and no screen fetches the printable data (`GET /assoc/associations/:id/levies/:id/notice`, `GET /associations/:id/levy-payments/:id/receipt`). The data types are in `lib/association-levy-documents.ts:17-62`.

**Payment receipt.** `PaymentDetailView` uses `PrintRoot`, `useAutoPrint` (calls `window.print()` after 600 ms once the PDF context is ready, `WEB:components/print/useAutoPrint.ts:22-29`), `DownloadPaymentReceiptPdfButton` and `PaymentReceiptDocument`.

**Rule.** A new printable is: a template component in the existing style (single A4, `PdfStatementHeader`, `PdfFooter`), a "Download X PDF" button that is a copy of `DownloadAssocOwnerStatementPdfButton` (a local file in the route's `_components` with a header comment naming it, because a new file in `components/pdf-html/` would be a new pattern), and a Print button using `window.print()` and `PrintRoot`. Import the existing templates from `@/components/pdf-html` (already exported); `index.ts` does not need to change.

---

## 10. Runs, ageing, statements, timelines

### Pattern 20. The run flow: preview, confirm, result

Two existing runs. Both are one page, both preview before committing, both end in a confirmation dialog and a result dialog. The levy run follows these exactly.

**Rent run: "Auto-Generate Invoices"** (`WEB:app/dashboard/admin/financial/invoices/auto-generate/_components/AutoGenerateInvoices.tsx`, 1,178 lines; page `auto-generate/page.tsx:3-19`).
1. Header: back link "Back to invoices" (`ArrowLeft`), `h1 text-2xl font-semibold tracking-tight` "Auto-Generate Invoices", a two-line explanation (`:466-485`).
2. Controls card: Invoice month (`MonthPicker`, with a "Custom range" checkbox), Utilities month, Due date (`DateInput`) with "Company due day: the {ordinal}", Building select, search box, a "Loading…" spinner while refetching (`:487-608`).
3. **The preview is a GET that recomputes when the period changes:** `["bulk-invoice-preview", periodStart, periodEnd, utilitiesMonth]` calling `GET /api/v1/admin/financial/invoices/bulk-generate/preview?periodStart=&periodEnd=&utilitiesMonth=` (`:244-267`). Nothing is written until the button is pressed.
4. Summary strip: Leases "n / total, billed / eligible", Invoices "to create", an indigo "Total to bill", per-charge tiles (`:610-659`).
5. The sheet: a hand-written `<table>` grouped by building with a bold group row and group total, per-row toggles, an italic "No invoice" for an unticked row, a red row on error, an "Invoiced {number}" pill for a period already billed (`:661-835`, `SheetRow` `:962-1178`).
6. **Sticky footer** (`sticky bottom-4`): "{n} invoice(s) for {n} lease(s)", "Grand total {formatMoney}", "incl. n leases hidden by filters", red "Fix n reading(s) to continue", and the indigo button "Generate {n} invoice(s)" (`:837-878`). Disabled unless `summary.leases > 0 && summary.errors === 0 && !generate.isPending` (`:462`).
7. **Confirm:** `ConfirmActionDialog`, title "Generate invoices?", description "Create {n} invoice(s) for {n} lease(s), totalling {money}, due on {date}. Back rent goes on the same invoice as the rest. Leases left empty get no invoice.", confirm "Generate invoices", tone `default` (`:880-889`).
8. **Commit:** `POST /api/v1/admin/financial/invoices/bulk-generate` with `{periodStart, periodEnd, utilitiesMonth, dueDate?, selections}` (`:408-428`); failure toast "Generation failed" (`:438-444`).
9. **Result dialog** (`:891-957`): title "{n} invoice(s) created" with a green check, or an amber triangle if any failed; description "{n} skipped (already invoiced or failed)." or "All selected leases were billed."; a "Created" list of numbers as green chips; a "Not created" list `{row label} — {message}` in red with "These rows are kept on the sheet so you can fix and retry."; buttons "Keep billing" and "View invoices". Only the failed rows stay on the sheet (`:429-437`).

**Owner run: "Generate Owner Invoices"** (`WEB:app/dashboard/admin/financial/owner-invoices/_components/GenerateOwnerInvoices.tsx`; its own docblock says "Layout mirrors the tenant AutoGenerateInvoices sheet (controls, summary strip, sheet, sticky footer)", `:88-93`). It is the closer analogue to an association run: one row per owner per month, not per lease. Differences from the rent run, all small:
- A row status column from a `STATUS` map (`:64-85`, order `READY, MISSING_RATES, ALREADY_INVOICED, OUT_OF_SCOPE` at `:86`), status chips in the summary strip that double as filters (`:306-322`), a status select with counts (`:244-258`).
- Preview: `GET /api/v1/admin/financial/owner-invoices/generate/preview?month=` (`:106-117`); commit `POST /api/v1/admin/financial/owner-invoices/generate` with `{month, dueDate}` (`:124-146`).
- Confirm: `ConfirmActionDialog` "Generate owner invoices?", `preventAutoClose`, `loadingLabel="Generating…"` (`:510-522`).
- Result: after success a toast "Created {n} owner invoice(s)" with "{n} owner(s) skipped"; the result dialog lists created invoices as links with totals, then skipped owners with reasons; a "Last result" button reopens it (`:486-495`, `:523-`). Rows show "Created" (green) or "Skipped" (red, reason under it) (`:413-434`).
- Blocker text beside the button when disabled: "Pick a month", "No owners are ready to invoice", "Choose a due date" (`:178-187`).

**What the levy run lacks.** There is no preview endpoint for it (`API:routes/admin/assoc/Levy.Routes.ts:22-31`: budgets, a POST run, levies, exclusions, notice). The run `POST /assoc/associations/:id/levy-runs { periodStart }` is idempotent and answers 201 (created), 200 (resumed or already issued), or 202 (being issued elsewhere), with `data: {status, run, levies}` (`LevyController.ts:115-128`, `levy-run.service.ts:412-422`). A preview step that shows the amounts and the residual before committing cannot be drawn from existing data without re-implementing the apportionment on the client. Round-9 candidate R9-3.

**Rule.** Same page skeleton, same controls card, same summary strip, same sheet in a hand-written table, same sticky footer, same `ConfirmActionDialog`, same result `Dialog`. The preview is the part with no endpoint (question). The two things the brief wants visible (the residual and who carried it; an excluded unit's shortfall with reason and recorder) go where the analogue puts its per-row reasons: in the row, under the status pill, in `text-[11px]` text, and in the result dialog's lists.

### Pattern 21. The ageing view

There are two, with different buckets.
1. **Tenant Receivable panel** (Accounting): `WEB:app/dashboard/admin/accounting/_components/TenantReceivablePanel.tsx`. Buckets "Not due yet" (emerald), "1–30 days" (amber), "31–60 days" (orange), "Over 60 days" (rose) (`:41-46`), drawn as a stacked `h-2.5 rounded-full bg-slate-100` bar plus a four-cell legend with amounts (`:153-181`). Above it a row of `StatTile`s (total and per charge) (`:137-151`). Toolbar: search, building select, a `Segmented` charge filter, an "Overdue only" `Switch`, "Export CSV" (`:182-212`). The table: Tenant · Unit, Owed for (coloured chips), Total owed, and an Overdue pill, danger above 60 days, warning above 30, neutral otherwise, "Not due" success (`:215-290`), with a `<tfoot>` of totals (`:293-311`). Server field names: `aging: {current, d1_30, d31_60, d60plus}`.
2. **Overdue rent report**: `WEB:app/dashboard/admin/reports/overdue/page.tsx` with `AgingTable` (`reports/_components/AgingTable.tsx`) and a bar chart, buckets "1-30", "31-60", "61-90", "90+" (`overdue/page.tsx:35`).

The association arrears endpoint returns the first set: `buckets: {current, d1_30, d31_60, d60plus, total, overdue}` per owner and `totals` (`API:areas/assoc/levy-arrears.service.ts:25-48`; `API:services/books/books-subledgers.service.ts:200-202` `receivableAgeBucket`: `late <= 0 ? "current" : late <= 30 ? "d1_30" : late <= 60 ? "d31_60" : "d60plus"`). So the ageing analogue for the levy is the Tenant Receivable panel, not the overdue report. It is hand-written (business-kit), not `DataTable`.

**Rule.** Follow `TenantReceivablePanel`: bucket names, colours, the stacked bar, the legend, the totals row, the Overdue pill thresholds.

### Pattern 22. Statements, the owner portal, and what "the owner statement that exists" is

- **No Property Management page or PDF is called an owner statement.** `grep -rIn -i "ownerstatement\|owner-statement\|owner statement" app components lib` finds only the association files. The PM owner artifacts are: the admin owner profile with Overview, Units, Ledger and Invoices tabs (`owners/[id]/page.tsx:79-95`; ledger table `OwnerLedgerTab.tsx`), Owner Invoices and Owner Receipts (templates `OwnerInvoicePdfTemplate`, `OwnerReceiptPdfTemplate`), and the owner portal's own pages.
- **The association owner statement already exists, admin side only** (Brief 8 E): `WEB:app/dashboard/admin/reports/association-owner-statement/page.tsx`, on pattern 5, built to follow the Tenant Statement (`:21-25`). It takes the association id and the owner's Person id typed by hand ("Association id", "Owner (Person) id", `:54-63`) and says in its docblock "until section B's association screens exist to pick them from". It is in no menu and not on the reports hub (`REPORT_CARDS` has no entry for it). Rows are a hand-written `<table>` (it prints allocation sub-lines), not a `DataTable` as the tenant statement uses (`tenant-statement/page.tsx:155`). Columns: Date, Description (with "Applied to {levy}: {amount}" sub-lines and "Held as credit: {amount}"), Levied, Paid, Balance (`:101-124`). The PDF button sits on the dark summary card (`:91`). The statement data carries `arrears.levies[].reopened` and `reopenedOn` (`lib/association-statements.ts:52-54`), but this page does not show them.
- **Owner portal reuse pattern.** The owner portal does not have its own tables for invoices: `property_owner/owner-invoices/page.tsx:12-51` renders the admin `OwnerInvoicesTable` and `OwnerInvoicePaymentsTable` with props `endpoint={OWNER_PORTAL_API.invoices}`, `hideOwner`, `readOnly`, `detailHref`, `emptyText="You have no owner invoices yet"`, on a `max-w-6xl` page with `h1 text-2xl font-bold tracking-tight` and a `Tabs` control of Invoices and Payments. Endpoint constants live beside the admin ones (`WEB:lib/owner-invoices.ts:208-236`). The portal dashboard links with `next/link`, not the portal-aware link (`property_owner/page.tsx:4`).
- **The owner portal has no association endpoint.** The owner API mounts `GET /dashboard, /financials, /units, /units/:id, /maintenance-requests, /owner-invoices, /owner-invoice-payments, /pdf-context` only, behind `checkRole([PROPERTY_OWNER])` (`API:routes/property-owner/PropertyOwner.Routes.ts:24-40`). All association routes are under `/admin` and `authorize(UserRole.ADMIN)` (`API:routes/admin/index.ts:90`). The owner-portal screen in decision 4 has nothing to read. Round-9 candidate R9-5.

**Rule.** The admin association statement follows the Tenant Statement and already exists; the owner-portal levy statement follows `property_owner/owner-invoices` (shared table component with `endpoint` and `readOnly` props) once an endpoint exists.

### Pattern 23. Status progression and timelines

**What exists.** Nothing draws a live record's progression with a date and an actor per step.
- `PartialPaymentGuide.tsx:183-216`: a static five-step explainer inside a `Dialog`, each step an icon tile (`size-8`, tinted), a 1px vertical connector `absolute left-4 top-9 w-px bg-slate-200`, a bold title and a `text-xs` description. It describes a process; it is not bound to a record.
- The "Timeline" `Section` on unit, building and utility-company detail is two `DetailRow`s, "Created" and "Last updated" (`UnitDetailView.tsx:720-731`, `BuildingDetailView.tsx:672-689`, `UtilityCompanyDetailView.tsx:572`); not a progression.
- Status shown as a single pill (leases, invoices); a lease list filtered by status tabs (`leases/_components/List.tsx:155`, `LEASE_LIST_FILTER_TABS` ACTIVE, EXPIRED, TERMINATED).
- Audit rows as a table of date, user, action, description (`app/dashboard/admin/audit/page.tsx:9-60`, with `DataTablePaginationControls`).
- The wizard's step list with a "{n}% complete" bar (`BuildingFormWizard.tsx:548-575`) and a stacked ageing bar (`TenantReceivablePanel.tsx:161-169`) are the only progress visuals.

**Rule.** For the deal pipeline's offer to reservation to closing progression and for the History entries there is no analogue. The nearest visual vocabulary is `PartialPaymentGuide`'s icon, connector and two lines of text, fed by the audit page's date, user and description columns. Using it is a decision for the owner (question), not something a section may assume.

---

## 11. Plumbing every new screen touches

### Pattern 24. API access, portals, links, query keys, types

- **Two `apiFetch` functions.** The client one (`WEB:lib/api-client.ts:37-140`, imported by 272 files; the body is a string; adds `Authorization: Bearer` from the NextAuth session; leaves `Content-Type` off for `FormData`) and a `"use server"` one (`WEB:lib/api.ts:31-98`, imported by 19 files, 13 of them under `app/dashboard/global`; takes an object body; reads the `auth_token` cookie). Admin screens use the client one. The platform pages use the server one (`global/(pages)/companies/(pages)/[id]/page.tsx:31`).
- **Portal rewriting.** `apiFetch` rewrites `/api/v1/admin` to `/api/v1/manager` when the browser path contains `/dashboard/building_manager`, and to `/api/v1/utility` for `/dashboard/utility` (`api-client.ts:97-105`). `portal-link` and `portal-nav` rewrite `/dashboard/admin` to the portal's base path (`WEB:lib/portal-link.tsx:6-14`, `lib/portal-nav.ts`, `lib/portal.ts:34-85`). On the owner portal path both rewrites are the identity (`portalFromPathname` knows manager, utility and admin only, `lib/portal.ts:34-38`). The new association and sales routes have no manager mirror, so new screens live under `app/dashboard/admin` only (decision 4: manager and tenant unchanged).
- **Route gating by role is by path prefix only** (`proxy.ts:58-80`). Platform screens go under `app/dashboard/global` (`GLOBAL_ADMIN`); owner screens under `app/dashboard/property_owner`; company-admin screens under `app/dashboard/admin`.
- **Query keys are plain strings.** `["buildings"]`, `["unit", id]`, `["bulk-invoice-preview", ...]`, `["owner-invoices", "list", params]` (`lib/owner-invoices.ts:243-252`). Shared invalidation helpers are in `WEB:lib/admin-query-invalidation.ts` and are PM-specific; a module with its own keys invalidates inline or in a local helper (`owners/_components/bulk-assign.ts:63-72`, `GenerateOwnerInvoices.tsx:140-145`). Default query options: `staleTime` 60 s, `refetchOnWindowFocus: false` (`components/providers/query-provider.tsx:12-13`).
- **Where types and path builders live.** Majority: a route-local `_components/types.ts` (every register has one: `buildings/_components/types.ts`, `units/_components/types.ts`, `tenants/_components/types.ts`, `leases/_components/types.ts`) and, for a set of data hooks, a route-local `*-api.ts` (`utilities/bulk-bills/_components/bulk-bill-api.ts`, `accounting/_components/accounting-api.ts`, `suppliers/_components/supplier-api.ts`). The Brief 8/9 association files instead put types and a path builder in the shared `lib/` (`lib/association-statements.ts`, `lib/association-levy-documents.ts`), following `lib/owner-invoices.ts`. Under decision 7 a new file in `lib/` is a "new pattern"; a new file in the route's `_components` is "local, following". Prefer the local `types.ts` and `*-api.ts`.
- **Names that would collide.** The admin menu already has a "Sales" dropdown that is the shop terminal (`SidebarRoutes.tsx:317-353`, id 700, `app/dashboard/admin/pos`), and `owners`, `property-owners` and `unit-assignments` are PM registers of legacy Owner records (their ids are not Person ids). A Real Estate menu or route called "Sales" or "Owners" reads as the existing ones.

### Pattern 25. The menu

`WEB:app/sidebar/_components/SidebarRoutes.tsx` holds six hard-coded role lists: `GlobalRoutes` (`:78`), `adminRoutes` (`:167`; sections Overview `:169`, Management `:181`, Inventory & Sales `:317`, System `:354`), `managerRoutes` (`:390`), `propertyOwnerRoutes` (`:562`; one "Home" section: Dashboard, My Unit, My Requests, Owner Invoices), `utilityRoutes` (`:601`), `tenantRoutes` (`:646`). A `RouteType` is `{id, icon, label, href (no leading slash), isShare, isDropdown?, subItems?}` (`:34-46`). Sections draw a `SectionDivider` title; dropdowns use `SidebarDropdown`, single entries `SidebarItem` (`:748-806`). Icons are `lucide-react`.
Ids are not unique today: sub-item ids 71, 72 and 73 appear twice in `adminRoutes` (Accounting and Admin), and the platform list reuses 1 and 2 across its sub-menus. Ids in use in the admin list: 1 to 9, 21 to 26, 31 to 34, 41 to 53, 58, 61 to 73, 79, 81 to 83, 91 to 98, 581 to 583, 600 to 605, 700 to 706, 750 to 756, 791. New entries take ids that are not in this list.
The admin menu has no module-aware entry other than `withInHouseUtilityRoutes` (pattern 18). There is no association or real-estate entry today; the association owner statement is reachable by URL only.

---

# The mapping table

Legend. Files are `WEB:` paths under `app/dashboard/admin` unless a prefix says otherwise. "Local, following" means a new file in the new route's own `_components`, whose header comment names the analogue file. Where the analogue cell begins with **NONE** the app has never had the thing and the row is a question for `PHASE-0-questions-round-9.md`; the nearest building blocks are named only so the question can be asked precisely, and they are not an invitation to stretch.

| # | New screen | Existing analogue | Files to follow |
|---|---|---|---|
| 1 | Associations list | Buildings list | `buildings/page.tsx:6-12`; `buildings/_components/List.tsx:131-262`; `Column.tsx` (stacked identity cell, `shrinkColMeta` columns, `StatusPill`, Updated, Actions); `components/ui/data-table.tsx` with `variant="clean"` and `getRowHref`. Columns from `GET /associations`: name, units, quota total, apportionment (patterns 1, 6) |
| 2 | Association detail | Building detail | `buildings/[id]/page.tsx:18-68`; `buildings/_components/BuildingDetailView.tsx:272-690` (breadcrumb, hero, `StatTile` grid, `Section` and `DetailRow` copied locally) (pattern 2) |
| 3 | Owners register with participation quotas | Tenants register (identity cell, contact cell, status pill) | `tenants/_components/List.tsx:107-206`; `tenants/_components/Column.tsx:217-296`. Rows are built by grouping `units[].owners[]` from the association read. Contact columns have no data (R9-8). A quota in percent: no precedent (R9-12) |
| 4 | Unit roster inside an association: each flat, its owner and its quota, summing visibly to 100% | Unit assignments register (Unit, Owner, Occupancy) plus a totals row from the Tenant Receivable table | `unit-assignments/_components/Column.tsx:67-130` (`EntityContextCell` for unit and owner); the sum as a stat-card strip above the table (`buildings/_components/List.tsx:164-225`, the smaller option) or a hand-written table with `<tfoot>` (`accounting/_components/TenantReceivablePanel.tsx:293-311`). `DataTable` has no footer and is not extended |
| 5 | Budget screen (create, list, cancel with reason) | A register with a create Dialog; cancel as a reason dialog | `financial/expense-categories/_components/List.tsx:188-234` (Dialog, Save and Cancel); `components/cancel-with-reason-dialog.tsx`; money input with a local `cents` as `accounting/manual-journals/_components/ManualJournalForm.tsx:33-36`; period label `lib/billing-period.ts:59-71` |
| 6 | Levy run: preview, confirm, result | Owner invoice run, and the rent invoice run it mirrors | `financial/owner-invoices/_components/GenerateOwnerInvoices.tsx:64-85,106-146,178-187,190-522,523-`; `financial/invoices/auto-generate/_components/AutoGenerateInvoices.tsx:244-267,408-444,466-957`; `components/confirm-action-dialog.tsx`. **The preview endpoint does not exist (R9-3)** |
| 7 | Levy run: the residual cent and who carried it | **NONE.** No screen shows a rounding remainder or who carried it | Nearest blocks only: the per-row reason line `GenerateOwnerInvoices.tsx:425-434`; summary tiles `:281-324`. Data: `run.residualHistory`, `run.unitAllocations`, `levy.residualMinor` carry ids, not names (R9-4) |
| 8 | Levy run: an excluded unit's shortfall, its reason and who recorded it | A run row with a "Skipped" pill and its reason under it; the result dialog's "Not created" list | `GenerateOwnerInvoices.tsx:413-434` (skipped pill, `text-[11px] text-red-600` reason); `AutoGenerateInvoices.tsx:925-946`. Data: `run.exclusions[]` and the shortfall lines of `GET /associations/:id/statement` (`excludedById` is an id) |
| 9 | Record an exclusion (units with no owner, a reason of at least 10 characters) | A reason dialog plus a unit multi-select | `components/cancel-with-reason-dialog.tsx:23-80` (reason textarea, disabled confirm); `owners/_components/BulkAssignUnitsDialog.tsx` (unit multi-select with a 409 conflict list) |
| 10 | Levy notice print | Rent invoice print and PDF | `financial/invoices/_components/InvoiceDetailView.tsx:328-343,681-699`; `InvoicePrintDocument.tsx:12-38`; `components/print/PrintRoot.tsx`; the template is already built: `components/pdf-html/AssocLevyNoticePdfTemplate.tsx`; the button is a local copy of `components/pdf-html/DownloadAssocOwnerStatementPdfButton.tsx` (no levy button exists) |
| 11 | Levy payments: record, list, cancel and correct | Rent payments | `financial/payments/_components/List.tsx`; `Column.tsx:56-95`; `RecordPaymentForm.tsx` in `FinancialFormShell`; `PaymentDetailView.tsx:188-212,791-811` (`CancelWithReasonDialog`, "Payment cancelled", "Cancel failed"); `financial/_components/CashAndBankAccountSelect.tsx:24`, `PaymentMethodSelect.tsx`; tones `paymentStatusTone` and `CANCELLED_TONE` (`financial/_components/types.ts:241-248,512-520`) |
| 12 | Levy receipt: view, print, PDF | Payment receipt | `PaymentDetailView.tsx` (`PrintRoot`, `useAutoPrint`); the template is already built: `components/pdf-html/AssocLevyReceiptPdfTemplate.tsx`; the button as row 10 |
| 13 | Arrears ageing | Tenant Receivable panel (the same four buckets as the API) | `accounting/_components/TenantReceivablePanel.tsx:41-46,153-181,182-212,215-311`; not `reports/overdue` (different buckets) |
| 14 | Association owner statement, admin | Tenant Statement; already built for the association | `reports/association-owner-statement/page.tsx` (exists; ids typed by hand, `:54-63`); `reports/tenant-statement/page.tsx:99-158`; shell `reports/_components/ReportLayout.tsx`, `ReportHeader.tsx`, `ReportFilters.tsx`; PDF `components/pdf-html/AssocOwnerStatementPdfTemplate.tsx` |
| 15 | Association's own statement (budgeted, levied, shortfall, not yet issued) | The same statement shell with the dark summary card | `association-owner-statement/page.tsx:85-124`; data `GET /associations/:id/statement` (`API:areas/assoc/association-statement.service.ts:70-98`) |
| 16 | Owner-portal levy statement and receipts | The owner portal's Owner Invoices page (shared admin table with `endpoint` and `readOnly`) | `app/dashboard/property_owner/owner-invoices/page.tsx:12-51`; `lib/owner-invoices.ts:230-236` (`OWNER_PORTAL_API`). **No owner-portal association endpoint exists (R9-5)** |
| 17 | Four-term reconciliation: bank, fund, arrears, owner credit | **NONE.** No reconciliation screen exists in the web app | Nearest blocks only: the dark four-figure summary card `association-owner-statement/page.tsx:85-99`; the `StatTile` grid `TenantReceivablePanel.tsx:137-151`. Data: `POST` and `GET /associations/:id/reconciliations` rows carry `bankMinor, fundMinor, arrearsMinor, ownerCreditMinor, differenceMinor, checks[]`; the POST also returns the printed `identity` |
| 18 | Reopened-levy marker, with its date | A secondary badge beside the primary status; the amber reopened box already in the notice template | `financial/_components/InvoiceStatusDisplay.tsx:38-50` (secondary red "Overdue" or "Balance due" badge); `components/pdf-html/AssocLevyNoticePdfTemplate.tsx:59-67`. Data `reopened`, `reopenedOn`, `reopenings[]` on `GET /assoc/associations/:id/levies` |
| 19 | Listings list | Units rows (Unit, Type and Size, Rent, Occupancy), one unit per row | `units/_components/FloorUnitsView.tsx:199-209`; `units/_components/Column.tsx:180-258` (`searchColumn="unitNumber"`, one `filterColumn`, `variant="clean"`, `getRowHref`); the asking price in a `numericColMeta` column. Listing rows carry `unitId` only; the unit label is a second read (R9-9) |
| 20 | Listing detail | Unit detail | `units/[id]/page.tsx`; `units/_components/UnitDetailView.tsx:244-785` (hero, `StatTile` grid, `Section`); "rented and listed" shows two roles through the History section (row 34) |
| 21 | Listing create, edit, change state (two steps: add to sales inventory, then list) | A section-card form in `FinancialFormShell`; a state change by confirm dialog | `financial/expenses/_components/ExpenseForm.tsx:277-569`; `components/confirm-action-dialog.tsx`; the refusal "This unit is not in sales inventory. Add it to sales inventory first." |
| 22 | Deal pipeline: list and detail | Lease list and detail for the list (status tabs, status pill); invoice detail for the detail frame | `leases/_components/List.tsx:155,229-231`; `leases/_components/Column.tsx:50-64`; `financial/invoices/_components/InvoiceDetailView.tsx:285-381` |
| 23 | Deal pipeline: the progression offer, reservation, closing, each step dated and attributed | **NONE.** The app has no progression display for a live record | Nearest blocks only: `financial/invoices/_components/PartialPaymentGuide.tsx:183-216` (icon, connector, text; static); `audit/page.tsx:9-60` (date, user, description rows). Data: `GET /sales/deals/:id` returns `events[]` with `kind, fromState, toState, occurredAt, byUserId, note, facts` (`byUserId` is an id) |
| 24 | Deposits: reserve, and the held deposit | Record payment (money into a Cash and Bank account) | `financial/payments/_components/RecordPaymentForm.tsx`; `financial/_components/CashAndBankAccountSelect.tsx:24` |
| 25 | Deposit correction with the acknowledged shortfall | A reason dialog, and a refuse, explain, confirm, resend-with-a-flag flow | `components/cancel-with-reason-dialog.tsx` (reason; minimum 10 on the API); the resend with a flag after an explained refusal: `owners/_components/bulk-assign.ts:38-42` and `BulkAssignUnitsDialog.tsx:196-199,462-` (`confirmReassign: true`, amber button). The request body is `acknowledgeShortfall: true` (`API:controller/admin/sales/DealController.ts:209-225`). The "deliberate exception" wording is the owner's to approve |
| 26 | Forfeiture and fall-through, each refusing where the rules say | A destructive confirm and a toast refusal | `financial/invoices/_components/InvoiceDetailView.tsx:723-746` (`tone="destructive"`, "Yes, cancel invoice", `loadingLabel`); refusal text from the table in pattern 16 |
| 27 | Title chain: prior owners in sequence, witnesses with documents, approvals, tax receipts | Dated rows inside a detail `Section`, with status pills and a row menu | `leases/_components/ScheduleTable.tsx:160-200` (dated rows, status pill, `DropdownMenu` row actions); `units/_components/UnitDetailView.tsx:78-132` |
| 28 | Evidence upload | Lease attachments (drop zone, pending list, existing list, View) | `leases/_components/LeaseAttachmentsSection.tsx:64-312`; preview `app/dashboard/global/(pages)/companies/_components/DocumentPreviewDialog.tsx` and `DocumentsSlider.tsx` |
| 29 | Evidence read through the private signed-URL path | **NONE.** The web app has no private or signed-URL code | The API signs `url` on the chain read (300 s); the screen renders `doc.url` as given and refetches on open (pattern 15; R9-14) |
| 30 | Completeness score, shown so a buyer sees what is missing | **NONE.** No scored checklist exists | Nearest blocks only: a progress bar `buildings/_components/BuildingFormWizard.tsx:548-557` and `components/ui/progress.tsx`; the ageing bar `TenantReceivablePanel.tsx:161-169`. Data: `GET /sales/title/chains/:id/completeness` returns `score, outOf, grade, checks[], missing[]` |
| 31 | Double-sale hold screen: what it matched and why; a clear refusal that explains itself; uphold with weight | An explained 409 (red block with the API sentence and a link) and a typed confirmation for the irreversible act | `financial/invoices/_components/CreateInvoiceForm.tsx:808-820,1597-1652` (`FeedbackBlock`); `owners/_components/BulkAssignUnitsDialog.tsx:462-`; `components/hard-delete-confirm-dialog.tsx` for the uphold; refusal sentences in pattern 16. No hold list or detail screen exists to follow: frame it as a detail page (row 2) |
| 32 | Coordinate entry that sends its decimals | **NONE.** No latitude or longitude input exists | Nearest block only: a reading input that keeps the typed text, `financial/invoices/auto-generate/_components/AutoGenerateInvoices.tsx:1054-1070` (`inputMode="decimal"`, value held as the raw string). The API field is `coordinateDecimals` on chain create and update (`API:validation/admin/sales/TitleValidation.ts:44`; the reading itself is `:40-42`) |
| 33 | Handover action at closing | An ownership assignment dialog with a conflict list | `owners/_components/BulkAssignUnitsDialog.tsx` (multi-unit, 409 conflicts); `leases/_components/SwapUnitsDialog.tsx`; the request is `POST /units/:unitId/handover` |
| 34 | Unit History section on `UnitDetailView` | The page's own `Section` and `DetailRow` for the frame | `units/_components/UnitDetailView.tsx:78-132` (`Section`), neighbour `:720-731` (Timeline). Renders only when the unit has an association or sale role; renders nothing while loading. Building-less units crash before it renders (R9-1) |
| 35 | Unit History: the dated, attributed entries as one history | **NONE.** No dated event list exists for a live record | Nearest blocks only: `PartialPaymentGuide.tsx:183-216`; `audit/page.tsx`. Data `GET /units/:id/history` returns `roles, ownerships, leases, events[]` (`id, occurredOn, type, module, sourceKind, sourceRef, text, handover`); `authorisedByPersonId` is stored (ADR-044) but not returned (R9-4) |
| 36 | Platform module switch screen | Platform Companies pages, with a Dialog form that has a Switch, Save and Cancel, and a required reason | `app/dashboard/global/(pages)/companies/(pages)/[id]/page.tsx:195-250,300-420` (`Panel`, profile header); `financial/expense-categories/_components/List.tsx:188-234` (Switch, Save, Cancel); `components/cancel-with-reason-dialog.tsx` for the required-reason shape. Platform pages call the server `apiFetch` (`lib/api.ts`) |
| 37 | Company admin: grant modules to its own users | Users register with toggle rows | `users/_components/List.tsx`; Switch rows as `hrm/designations/_components/List.tsx`; the refusal "Your company is not entitled to this module, so its access cannot be granted. Contact Sukaan to add it." |
| 38 | Association menu section | `withInHouseUtilityRoutes` and the `adminRoutes` sections | `app/sidebar/_components/SidebarRoutes.tsx:167-354,714-745`; `utilities/bulk-bills/_components/bulk-bill-api.ts:94-105` |
| 39 | Real Estate menu section | The same | The same. Do not label it "Sales" (id 700 is the shop terminal) |
| 40 | Owner-portal menu entry for the levy statement and receipts | `propertyOwnerRoutes` | `app/sidebar/_components/SidebarRoutes.tsx:562-598`. No endpoint tells the owner portal whether the company has the module (R9-5) |

Notes to the rows.
- Rows 7, 17, 23, 29, 30, 32 and 35 are **NONE**. Row 31 has analogues for two of its three demands (an explained refusal, an irreversible weight) and none for the hold list or detail frame. Row 25's "deliberate exception" has a mechanical analogue (refuse, explain, confirm, resend with a flag) but no wording or visual for it. Row 34 has its frame from the page's own `Section`, but its entries are row 35.
- Rows 3, 5, 9, 25, 36 and 37 are judgment calls where two existing screens fit about equally; the smaller (a Dialog on an existing-shaped list, not a new page) is listed.
- Each row's "local, following" file must open with a comment naming the analogue file in this table.

---

# Appendix A. The API each screen reads and writes, and the data no endpoint returns

All paths are under `/api/v1/admin` unless stated. Controller files are under `API:`. Every association and sales route carries `requireModule(...)` at the top of its router (`API:routes/admin/association/Association.Routes.ts:15`, `AssociationStatement.Routes.ts:16`, `assoc/Levy.Routes.ts:22`, `assoc/LevyPayment.Routes.ts:16`, `sales/Sales.Routes.ts:20`, `Deal.Routes.ts:21`, `Title.Routes.ts:24`), and the admin router is `authenticate` then `authorize(ADMIN)` (`API:routes/admin/index.ts:86,90`). The paths are not all one family: budgets, levy runs, levies, exclusions and the notice are under `/assoc/associations/:associationId/...` (mounted at `index.ts:168`); membership, statements, reconciliations, levy payments and arrears are under `/associations/:associationId/...` (`index.ts:109,130,170`).

| Screen (table row) | Method and path | Controller |
|---|---|---|
| Associations list (1) | `GET /associations?asOf=` returns `{id, name, propertyId, periodApportionment, moneyAccountId, unitCount, quotaSum}` | `controller/admin/association/AssociationController.ts:42`; `areas/assoc/association.service.ts:281-296` |
| Association create and edit (1, 2) | `POST /associations`; `PATCH /associations/:id`; `POST /associations/:id/membership` (attach, detach, a new quota schedule; quotas in basis points, 10,000 in total) | `AssociationController.ts:56,87,104` |
| Association detail, owners register, unit roster (2, 3, 4) | `GET /associations/:id?asOf=` returns `quotaSum`, `units[]` with `unitId, unitNumber, floorNumber, buildingId, joinedOn, quotaBasisPoints, owners[{ownershipId, personId, ownerShare, name, since}]`, and `history.units`, `history.quotaSchedules` | `AssociationController.ts:73`; `areas/assoc/association.service.ts:221-279` |
| Who owes a unit's share for a period (3, 6) | `GET /associations/:id/period-owners?periodStart=&periodEnd=` | `AssociationController.ts:121` |
| Budget (5) | `POST /assoc/associations/:id/budgets {periodStart, periodMonths?, totalMinor, memo?}`; `GET .../budgets`; `POST .../budgets/:budgetId/cancel {reason}` | `controller/admin/assoc/LevyController.ts:81,96,102` |
| Levy run (6, 7, 8) | `POST /assoc/associations/:id/levy-runs {periodStart}` returns `{status: CREATED / RESUMED / EXISTS / IN_PROGRESS, run, levies}`; `run` carries `unitAllocations`, `residualHistory`, `exclusions`, `excludedMinor`, `plannedLevies` | `LevyController.ts:116`; `areas/assoc/levy-run.service.ts:412-422`; model `prisma/schema.prisma:4210` |
| Exclusion (8, 9) | `POST /assoc/associations/:id/levy-exclusions {periodStart, unitIds, reason}`; `GET .../levy-exclusions?periodStart=` returns `{unitId, periodStart, reason, excludedById, createdAt}` | `LevyController.ts:146,161` |
| Levies list, reopened marker (18) | `GET /assoc/associations/:id/levies?periodStart=&personId=&unitId=` returns each levy with `reopened`, `reopenedOn`, `reopenings[]`, `residualMinor`, `unitAmountMinor`, `unitResidualMinor` | `LevyController.ts:131`; `levy-run.service.ts:784-800` |
| Levy notice print (10) | `GET /assoc/associations/:id/levies/:levyId/notice` | `LevyController.ts:167`; `areas/assoc/levy-printables.ts` |
| Levy payments (11) | `GET /associations/:id/levy-payments?personId=&includeCancelled=`; `POST .../levy-payments {personId, amountMinor, paidAt, accountId?, paymentMethodId?, levyIds?, notes?}`; `POST .../levy-payments/:id/correct {reason, replacement?}` | `areas/assoc/levy-payment.controller.ts:63,77,103` |
| Levy receipt (12) | `GET /associations/:id/levy-payments/:id/receipt` | `levy-payment.controller.ts:150` |
| Arrears ageing (13) | `GET /associations/:id/arrears?asOf=` returns `{asOf, rows[{personId, name, phone, openLevies, oldestDue, daysPastDue, buckets{current, d1_30, d31_60, d60plus, total, overdue}, ownerCreditMinor}], totals, ownerCreditMinor}`; `POST .../arrears/send-reminders` | `levy-payment.controller.ts:120,134`; `areas/assoc/levy-arrears.service.ts:53-98` |
| Association owner statement, admin (14) | `GET /associations/:id/owners/:personId/statement?from=&to=` | `controller/admin/association/AssociationStatementController.ts:40` |
| Association's own statement (15) | `GET /associations/:id/statement?from=&to=` returns `runs[]`, `totals`, `shortfall{totalMinor, lines[], note}`, `notYetIssued{...}` | `AssociationStatementController.ts:60`; `areas/assoc/association-statement.service.ts:70-98` |
| Owner-portal statement (16) | **none** | the property-owner router has no association route (`API:routes/property-owner/PropertyOwner.Routes.ts:28-40`) |
| Reconciliation (17) | `POST /associations/:id/reconciliations {periodStart, periodEnd}` returns the row plus `failed` and `identity`; `GET .../reconciliations`; `GET .../reconciliations/unresolved`; `POST .../reconciliations/:rid/resolve {matchedReconciliationId, reason, correctingDocument}` | `AssociationStatementController.ts:78,96,111,126`; model `prisma/schema.prisma:4282` |
| Listings (19, 20, 21) | `GET /sales/listings`; `POST /sales/listings`; `GET /sales/listings/:id`; `PATCH /sales/listings/:id`; `POST /sales/listings/:id/state`; inventory `GET /sales/units/:unitId/inventory-items`, `POST .../inventory-item`, `POST .../inventory-item/detach` | `areas/sales/sales.controller.ts:68-191` via `routes/admin/sales/Sales.Routes.ts:22-30` |
| Deals (22, 23, 24, 26) | `GET /sales/deals?state=&listingId=&unitId=`; `POST /sales/deals`; `GET /sales/deals/:id` (with `events[]` and `documents[]`); `POST .../reserve {depositMinor, moneyAccountId, paymentMethodId?, agreedPriceMinor?}`; `.../withdraw`; `.../fall-through {refundAccountId?}`; `.../forfeit`; `.../start-closing`; `.../close` (a 409 carries `data: {deal, hold}`) | `controller/admin/sales/DealController.ts:60-183` |
| Deposit correction (25) | `POST /sales/deals/:id/deposit-correction {depositMinor, note, occurredAt?, acknowledgeShortfall?}` | `DealController.ts:215` |
| Deal paper upload (28) | `POST /sales/deals/:id/documents`, multipart `file`, `kind`, `name?` | `DealController.ts:186` |
| Title chain (27) | `GET /sales/title/units/:unitId/chain`; `POST .../chain`; `GET /sales/title/chains/:id`; `PATCH .../chains/:id`; `POST .../chains/:id/links {owner, acquiredOn, acquiredOnPrecision, acquiredBy, ...}` | `controller/admin/sales/TitleController.ts:89,106,119,132,149` |
| Evidence (28, 29) | `POST /sales/title/chains/:id/evidence`, multipart `file` or JSON `documentId`, with `kind`, `titleLinkId?`, `person?`, `issuedOn?`, `reference?`, `issuer?`, `note?`; stored private | `TitleController.ts:170` |
| Completeness (30) | `GET /sales/title/chains/:id/completeness`; `GET /sales/title/rules` (the weights and thresholds in force) | `TitleController.ts:246,259` |
| Double sale (31) | `GET /sales/title/deals/:dealId/double-sale` (preview, no hold raised); `POST` (the closing check); `GET /sales/title/holds?status=&unitId=&dealId=`; `GET .../holds/:id`; `GET .../holds/:id/print` (plain text, or `?format=json`); `POST .../holds/:id/resolve {outcome: CLEARED / UPHELD, note, resolvedOn}` | `TitleController.ts:263,276,289,303,316,333` |
| Coordinate entry (32) | `POST` and `PATCH /sales/title/.../chain` with `latitude, longitude, coordinateAccuracyM, coordinateDecimals (0 to 8)` | `TitleController.ts:89,132`; `API:validation/admin/sales/TitleValidation.ts:40-44` |
| Handover (33) | `POST /units/:unitId/handover {saleRef, to: pm / assoc, associationId?, quotas?, transferDate, buyers?, residualShareHolder?}` | `controller/admin/unit/UnitHandoverController.ts:28`; routes `routes/admin/unit/UnitHandover.Routes.ts:43` |
| Unit History (34, 35) | `GET /units/:unitId/history` | `UnitHandoverController.ts:84`; `areas/core/unit-history.service.ts:275-317` |
| Unit read and list (19, 20, 34) | `GET /units?page=&limit=`; `GET /units/:unitId` (documents signed) | `controller/admin/unit/UnitCompanyController.ts:183,231,301` |
| Cash and Bank accounts (24) | `GET /financial/accounts` (an existing PM endpoint used by `CashAndBankAccountSelect`) | existing |
| Platform module switch (36) | `GET /api/v1/global/entitlements/companies/:companyId`; `PUT .../companies/:companyId/:capability {status, source?, startsOn?, endsOn?, reason, paymentRef?}` (statuses writable in Phase 0: `active`, `read_only`) | `areas/platform/entitlements/entitlement.controller.ts:48,59`; routes `routes/global/entitlementRoutes.ts:10-11`, mounted `routes/global/index.ts:83` |
| Company-admin grants (37) | `GET /module-access` returns `{modules[], users[]}` with each user's `access.{assoc, sales}: {granted, explicit}` (users are staff logins, ADMIN and MANAGER only, `user-module-access.service.ts:30`); `PUT /module-access/users/:userId/:capability {granted, reason?}` | `entitlement.controller.ts:86,102`; `user-module-access.service.ts:68-81` |
| Menu gating (38, 39) | `GET /module-access` (`modules[].currentUse.use`) | `entitlement.controller.ts:86` |

### Data the brief wants shown that no endpoint returns (round-9 candidates)

Each is named by the screen it blocks. "Composable" means existing endpoints together can supply it; the section must still raise it, because composing is the screen reading endpoints in a way the contract did not plan.

- **R9-1. Units without a Building break Property Management files.** `building` comes back `null` for building-less units (`UnitCompanyController.ts:183-185`, `:231-240`) and the web dereferences it (`floor-utils.ts:33,48,60`, `UnitDetailView.tsx:223,295,299,385,551,624,631-635`). Blocks the Apartments list, the unit page, and therefore row 34. Fixing it touches PM files (`floor-utils.ts`, `UnitDetailView.tsx`, `units/_components/types.ts:86,128-130`). Not run; established by reading the code and the seed.
- **R9-2. No endpoint lists or searches Persons.** A deal offer needs `buyerPersonId`; a levy payment, an arrears row and a statement need `personId`. The only Person ids a screen can read are inside `GET /associations/:id` (`owners[].personId`) and `GET /units/:id/history` (`ownerships[].personId`). `GET /owners` is the legacy Owner record and returns no `personId` (no `personId` in `controller/admin/owner/*.ts`). Blocks rows 3, 11, 14 and 24 for a person who is not already an owner in an association.
- **R9-3. The levy run has no preview.** The rent and owner runs answer a `GET .../preview`; the levy run is `POST` only. The residual, who carries it and the exclusions can be seen only after the run (rows 6, 7, 8).
- **R9-4. Attribution without names.** `excludedById`, `createdById` (budget, run), deal events `byUserId`, hold `raisedByUserId` and `resolvedByUserId`, and the residual history by `personId` and `unitId` are ids only. User names are composable from `GET /users`; Person names for past owners are not returned. `UnitEvent.authorisedByPersonId` (ADR-044, `prisma/schema.prisma` model `UnitEvent`) is stored but absent from the `/history` event (`unit-history.service.ts:301-313`). Blocks "who recorded it" (row 8), "every transition attributed" (row 23), History entries (row 35).
- **R9-5. The owner portal has no association endpoint, and no non-admin role can read the company's modules.** Blocks rows 16 and 40 entirely. `GET /module-access` is admin-only.
- **R9-6. A deal paper has no readable URL.** `GET /sales/deals/:id` returns `documents[{documentId, kind}]`; the signed URL appears only in the `GET /units/:unitId` documents (composable by `documentId`). Row 28 for deal papers.
- **R9-7. An association's property is an id only.** There is no property endpoint; `propertyId` is optional on create (`validation/admin/association/AssociationValidation.ts:16`). Rows 1 and 2 can show the id or nothing.
- **R9-8. Owners' phone and email are selected but not returned.** `readAssociation` selects `phone` and `email` for persons (`association.service.ts:237`) and maps only `name` (`:261`). The tenants register analogue has a Contact column (row 3).
- **R9-9. A listing row has no unit label.** `ListingRow` carries `unitId` only (`listing.service.ts:36`); the unit number and building are a second read of `GET /units` (composable). Row 19.
- **R9-10. Two reads for one screen.** The completeness result is returned inside the chain read and again by its own endpoint; row 30 should take it from one call. Not a missing datum; listed so it is not mistaken for one.
- **R9-11. Two money styles on one screen (money a user would notice).** API sentences use "12.50 USD" (`association-statement.service.ts:112`) and "1250.00" (`reconciliation-rules.ts:130-134`); `askingPrice` is formatted by the API; the web prints "$12.50".
- **R9-12. How a quota shows.** There is no basis-point precedent; the nearest percent formats are one decimal (`reports/_components/types.ts:56-58`) or as typed (`FeeSettingsDialog.tsx:59`). One decimal cannot make three 3,333-point quotas read as 100%. Rows 3 and 4.
- **R9-13. UTC days against local-day formatters.** Rows 6, 10, 11, 14. Follow `lib/owner-invoices.ts` or ask.
- **R9-14. A signed link lives 300 seconds; the app's query cache holds data 60 seconds.** Rows 28 and 29.
- **R9-15. The reports hub has no entry for the association statement.** Not a data gap: a decision whether the Association menu or the reports hub is the front door (the hub would need `reportDefinitions.ts` edited, see Appendix B).

---

# Appendix B. The diff-guard allowlist

The guard fails if a section branch touches any file that exists on `phase-0/screens` @ `9349fe3` and is not on this list. Everything else a screen needs is a **new file**: route folders such as `app/dashboard/admin/associations/**`, `app/dashboard/admin/real-estate/**`, `app/dashboard/admin/module-access/**`, `app/dashboard/global/(pages)/modules/**`, and new pages under `app/dashboard/property_owner/**`, each with its own `_components`.

## The allowlist (existing files a screen section may modify)

1. **`app/sidebar/_components/SidebarRoutes.tsx`.**
   - Reason: the Association and Real Estate sections, the owner-portal entry (`propertyOwnerRoutes`, the "owner portal's route list"), the platform module-switch entry (`GlobalRoutes`) and the company-admin grant entry all live in this one file as hard-coded lists (`:78`, `:167`, `:562`), and the hide precedent is a function in it (`:714-725`, applied at `:737`).
   - Constraints: additive only; the existing `adminRoutes`, `managerRoutes` and `tenantRoutes` arrays stay byte-identical; new sections come from a pure function applied after the flag, like `withInHouseUtilityRoutes`; ids are not ones already used (pattern 25); the flag query is enabled only for `role === "ADMIN"` and its hook is a new route-local file.
   - **Harness note.** With a module on, the sidebar of the seeded demo company gains the new sections, so a DOM snapshot of any PM route taken with the modules on will differ from the baseline by exactly those entries. The harness must compare the PM sidebar with the modules off, or mask the new sections, or it will fail by design.
2. **`app/dashboard/admin/units/_components/UnitDetailView.tsx`.**
   - Reason: the History section. `Section` is declared inside this file and is not exported (`:78-132`; section 0, finding 3), so the section can only be written here.
   - Constraints: it renders nothing at all while loading, on error, and when the unit has no association or sale role, so every rental-only unit renders byte-identically; it reads `GET /units/:id/history` with a `useQuery` inside the view or a new route-local hook (no change to `units/[id]/page.tsx`).
   - If the owner decides R9-1 is fixed in the web, the null-safe `building` reads at `:223`, `:295`, `:299`, `:385`, `:551`, `:624` and `:631-635` are the only other edits allowed in this file, and they must print the same text for a unit that has a building.

## Allowed only after a decision (listed so a section does not touch them on its own)

3. **`app/dashboard/admin/reports/association-owner-statement/page.tsx`** (a Brief 8 E file, not Property Management). It is the admin association statement and takes ids typed by hand; its docblock says that is temporary (`:21-25`). Editing it to accept `?associationId=&personId=` or to use pickers is the natural link target for rows 3, 11 and 14, but a new page under the Association route can do the same job without touching it. Not on the allowlist unless the orchestrator says so.
4. **`app/dashboard/admin/units/_components/floor-utils.ts` and `app/dashboard/admin/units/_components/types.ts`** (PM): only if R9-1 is resolved on the web side. Otherwise the fix is on the API side (round 9).
5. **`app/dashboard/admin/reports/_components/reportDefinitions.ts`** (the reports hub): only if the owner wants the association statement on the hub (R9-15); it would be a second use of the hide flag.

## Considered and not needed (so the guard can stay tight)

- `components/pdf-html/index.ts`: the levy notice and receipt templates and `PdfStatementHeader` are already exported (`:80-88`); import them as they are.
- `lib/association-statements.ts` and `lib/association-levy-documents.ts`: import `minorToMajor` and the existing types; new types go in route-local `types.ts` files.
- `lib/admin-query-invalidation.ts`, `lib/portal.ts`, `lib/portal-link.tsx`, `lib/portal-nav.ts`, `lib/api-client.ts`, `lib/money.ts`: no new behaviour is needed; a section that finds it needs one has hit a shared-component question (rule 4).
- `proxy.ts`: role gating is by path prefix; the new routes sit under existing prefixes.
- `app/layout.tsx`; `components/ui/*` (including `data-table*.tsx`); `components/business-kit/*`; `components/confirm-action-dialog.tsx`, `cancel-with-reason-dialog.tsx`, `hard-delete-confirm-dialog.tsx`; `components/print/*`: reused unchanged. Any extension is an "extended" component under decision 7 and must be harness-proven against every consumer first; none is expected.

---

# Counts for the orchestrator

- Patterns catalogued: 25.
- Mapping rows: 40 (rows 1 to 40).
- Rows marked NONE: 7 (rows 7, 17, 23, 29, 30, 32, 35); three more are partial (rows 25, 31, 34).
- Round-9 entries in Appendix A: 15 (R9-1 to R9-15). Thirteen are candidates (R9-1 to R9-9 and R9-11 to R9-14). R9-10 and R9-15 are noted so they are not mistaken for gaps. R9-1, R9-3 and R9-5 block a screen outright.
- Allowlist: 2 files (`SidebarRoutes.tsx`, `UnitDetailView.tsx`), plus 3 files listed as decision-gated.
