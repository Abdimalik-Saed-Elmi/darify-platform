# Frontend UI conventions

Area: `Frontend/` (Next.js 16, Tailwind v4, shadcn "new-york" `components/ui`, lucide icons).
Written by the cartographer from the code as it stands. It describes what exists and does not prescribe anything. Paths are relative to `Frontend/` unless stated.

Domain notes that affect the UI:
- **ADR-002.** UI labels keep saying "Owner Service Charge" through Phase 0. Do not rename them to "Management Charge" in Phase 0 screens.
- **ADR-010.** Every existing amount reaching the UI is a Float in major units, and `formatMoney` expects major units. New `assoc`, `sales` and `books` fields will be integer minor units (cents). No frontend helper converts minor units yet (see Observations).
- **ADR-008.** The UI has no pattern yet for a Module that is read-only or in its Wind-down Period. The only read-only pattern today is whole-Company.

There is no git history in this checkout, and every file has the same mtime (2026-10-15 14:28). Where this report says "most recent", the evidence is in the code: `@deprecated` aliases, "Prefer X" and "Legacy" comments, and the business kit's own header, which calls itself "the one design system".

---

## 0. Two design systems live side by side

| | **"Admin classic"** (DataTable family) | **Business kit** (`components/business-kit`) |
|---|---|---|
| Entry | `components/ui/data-table.tsx`, `components/ui/data-table-cells.tsx`, `app/dashboard/admin/financial/_components/StatCard.tsx` | `import { … } from '@/components/business-kit'` (`components/business-kit/index.ts`) |
| Used by | Property-management core: invoices, payments, tenants, buildings, units, leases, owners, HRM, maintenance. 63 files import `DataTable`, 24 import `StatCard` | Supplies/inventory, POS/Shop, accounting, suppliers, bulk utility bills, Cash & Bank accounts, two reports (~60 files) |
| Self-description | none | `/* Business kit: the one design system for SkyProperty's business pages (Supplies, Shop, Bulk bills, Accounting, Reports, Cash & Bank). */` |

**Majority:** admin classic, by screen count. **Most recent:** the business kit. It carries `@deprecated` aliases (`KpiStrip`, `KpiCell`, `ShopPage`), and its tokens describe the app inputs as "gradient-tinted", treating them as the thing being replaced. Each pattern below gives both variants.

---

## 1. Page anatomy

### Shell
`app/dashboard/admin/layout.tsx` wraps every admin page in `app/sidebar/_components/Layout.tsx`:
- A fixed dark navbar, 60px high (`bg-[#1a2234]`).
- A fixed sidebar whose width is `var(--sidebar-width,15.625rem)`, collapsing to `4.5rem`.
- `MobileSidebarDrawer` below `md`.
- A `<main className='sidebar-main-content … bg-[#f4f7f9] px-4 py-5 … md:px-8 md:py-8 …'>` wrapped in `<CompanyCurrencyProvider>`.
- Navbar and sidebar are `print:hidden`.

### Page frame
**Admin classic.** A thin `page.tsx` renders a `<main>` and delegates to a `_components/List.tsx` or `*DetailView.tsx`:
```tsx
// app/dashboard/admin/financial/invoices/page.tsx
<main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
  <div className="mx-auto max-w-7xl">
    <InvoiceList />
```
`buildings/page.tsx` is identical. `tenants/page.tsx` uses `bg-slate-50/50`.

**Business kit.** `BusinessPage` (`components/business-kit/layout.tsx`) gives `max-w-7xl`, `space-y-5` and `print:bg-white print:p-0`, and resets h1–h4 to the sans face.

### Header
**Admin classic.** The list header is hand-rolled in each list:
```tsx
// financial/invoices/_components/List.tsx
<div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
  <div className="space-y-1">
    <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
    <p className="max-w-xl text-sm text-muted-foreground">…</p>
  </div>
  <div className="flex shrink-0 flex-wrap items-center gap-2"> …buttons… </div>
```
The title size varies: `text-2xl` on invoices, `text-xl … text-slate-900` on buildings and tenants.

**Business kit.** `PageHeader({ title, description, breadcrumbs, actions, icon, meta })` renders the breadcrumb, an optional orange gradient icon tile (hidden on phones), the title (`titleCls`), the description, and right-aligned `actions`. Reports use `ReportHeaderBar`, which adds Print and Export buttons and a print-only title block. The admin reports area has its own `app/dashboard/admin/reports/_components/ReportHeader.tsx`, `ReportLayout.tsx` and `ReportShell.tsx`.

### Breadcrumb
- `components/ui/breadcrumb.tsx` exists, but **no admin screen imports it**.
- Admin classic detail views hand-roll a breadcrumb (`buildings/_components/BuildingDetailView.tsx:273`, `invoices/_components/InvoiceDetailView.tsx`):
  ```tsx
  <nav className="text-sm text-slate-500">
    <Link href="/dashboard/admin/buildings" className="transition-colors hover:text-slate-900">Buildings</Link>
    <span className="mx-2 text-slate-300">/</span>
    <span className="font-medium text-slate-900">{building.name}</span>
  </nav>
  ```
- Business kit: `PageHeader breadcrumbs={[{ label: 'Financial' }, { label: 'Suppliers' }]}`, with a `ChevronRight` separator.
- List pages in admin classic have no breadcrumb.

### Detail page header ("profile card")
Buildings, invoices and tenants share a pattern:
- A rounded `2xl` white card with a 1.5px gradient strip on top. The strip is `from-slate-800 via-slate-600` on buildings and `from-indigo-500 via-purple-500 to-pink-500` on invoices.
- A 64–72px icon or logo tile.
- Status badges above an `h1`, then a subtitle line.
- A right-hand action cluster: `flex shrink-0 flex-wrap gap-2`.

Below it sit a `grid grid-cols-2 gap-3 lg:grid-cols-4` of `StatCard`s, then a `grid gap-6 lg:grid-cols-3` body: two columns of sections and one column of side panels.

Detail pages load through `[id]/page.tsx`, which shows a centred spinner, then an error state with a "Back to …" outline button, then the view (`buildings/[id]/page.tsx`, `financial/invoices/[id]/page.tsx`).

In the business kit, detail views are mostly **centred dialogs** (`DetailDialog`), not pages. The kit's comment says: "Every detail view and form opens in the middle of the screen (never a side sheet)". `suppliers/[id]/page.tsx` is the one full-page kit detail.

### Tabs
- **Admin classic list tabs.** The default shadcn `Tabs` pill style sits inside the table card header: `invoices/_components/List.tsx` has `<TabsList>` with Active and Cancelled tabs, and `owner-invoices/_components/OwnerInvoiceList.tsx` matches it. Other admin-classic screens restyle `TabsList` ad hoc: `owners/[id]/page.tsx`, `branch/[branchId]/page.tsx`, `expense/_components/List.tsx`.
- **Business kit.** Underline tabs come from tokens: `<TabsList className={underlineTabsList}>` and `<TabsTrigger className={underlineTabsTrigger}>`. Inside a `DetailDialog`, use `stickyTabsList`. Fade panels with `tabPanelMotion`. Used in `inventory/_components/List.tsx`, `pos/_components/List.tsx`, `suppliers/[id]/page.tsx` and `pos/_components/SaleDetailView.tsx`.
- Status filtering in the kit uses `Segmented` (pills with counts), not tabs.

### Action button placement
- **List header (right).** Secondary actions are `variant="outline" size="sm"`. The primary action comes last and is the default (orange) variant. For example, invoices: "Bulk Record Payment" and "Auto-Generate Invoices" (outline), then "Create Invoice" (primary).
- **Detail header (right).** The order is Edit, Download PDF, Print, contextual actions, then the destructive actions last: "Cancel" (`variant="destructive"`) and "Delete" (outline with red text) in `InvoiceDetailView.tsx`.
- **Forms.** The footer is right-aligned and reverses on phones: `flex flex-col-reverse gap-3 sm:flex-row sm:justify-end`, with Cancel (outline) and then Save (`TenantRegistrationForm.tsx`).

**Best to copy.** For a kit-style page, copy `app/dashboard/admin/suppliers/page.tsx`. For a PM list, copy `app/dashboard/admin/financial/invoices/_components/List.tsx`. For a PM detail page, copy `app/dashboard/admin/buildings/_components/BuildingDetailView.tsx`.

---

## 2. Cards, stat tiles and panels

| Component | File | Look | Used in |
|---|---|---|---|
| `StatCard` | `app/dashboard/admin/financial/_components/StatCard.tsx` | White, `rounded-xl`, a 0.5px gradient top bar per `tone` (`default, rent, deposit, collected, outstanding, pending, overdue, paid, partial`), uppercase label, `text-2xl font-bold tabular-nums`, 40px icon chip. Takes `icon: React.ElementType` | Invoices, buildings, invoice detail (24 files) |
| `KpiCard` / `KpiGrid` | `components/business-kit/kpi.tsx` | `surface` card, 13px label, 22–24px value, `sub` line with `trend` arrow, `tone: amber/rose/emerald/orange/brand`, built-in `loading` skeleton. Clickable cards act as filters (`active` ring). Takes `icon: ReactNode` | Suppliers, POS, inventory, accounting (26 files) |
| `StatTile` | `components/business-kit/kpi.tsx` | Compact tile for inside a dialog or `Section` | `suppliers/[id]/page.tsx` |
| `KpiCard` (report) | `app/dashboard/admin/reports/_components/KpiCard.tsx`, `ReportStatCard.tsx` | Report-local variants | Reports |
| `Section` (kit) | `components/business-kit/layout.tsx` | `surface` card, header row (title, description, actions), `flush` for tables | Kit pages |
| `Section` (local) | Defined inside `invoices/_components/InvoiceDetailView.tsx` | Icon chip plus a `headerGradient` header | Invoice detail only |
| `Card` (ui) | `components/ui/card.tsx` | `bg-gradient-to-br from-white to-blue-50/30 … border-blue-200/50 … shadow-blue-500/10` | Legacy pages |
| `Card` (kit) | `components/business-kit/layout.tsx` | Plain `surface` | Kit |

The kit `surface` token is:
`rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_1px_3px_rgba(15,23,42,0.06)] dark:border-border dark:bg-card`

**Best to copy.** For PM stat rows, copy the `StatCard` grid in `invoices/_components/List.tsx`. For kit KPIs, copy the `KpiGrid` in `suppliers/page.tsx`.

---

## 3. Tables

### Admin classic: `DataTable` (`components/ui/data-table.tsx`, TanStack Table)
Columns live in `_components/Column.tsx` and are built from helpers in `components/ui/data-table-cells.tsx`:
- **Leading columns.** `dataTableSelectColumn()` (checkbox) and `dataTableIndexColumn()` (`#`).
- **Cell components.** `StackedCell` (primary, secondary and tertiary lines), `EntityContextCell` (icon plus title and subtitle, for "Tenant & unit"), `MoneyPairCell` (total plus "Bal …"), `DateRangeCell`, `NaCell`, and `StatusPill` (see §5).
- **Trailing columns.** `dataTableUpdatedAtColumn()` sits immediately before `dataTableActionsColumn(render)`.
- **Width and alignment meta.** `shrinkColMeta`, `fillColMeta`, and `numericColMeta` (`text-right`). Only 6 files use `numericColMeta`. Invoice amounts use a left-aligned `MoneyPairCell`.
- **Density.** Use `variant="clean"` (47 call sites): an 8-unit header with `text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500`, cells `px-3 py-1.5`, zebra `even:!bg-slate-50/45`, and `min-w-[36rem]` with horizontal scroll.
- **Row click.** `getRowHref={(row) => …}` makes the row a link. Controls inside are ignored through `ROW_CLICK_IGNORE` and `data-no-row-click`.
- **Search and filter.** Use either:
  - the built-in toolbar (`searchColumn="name" filterColumn="isActive" filterOptions={…} filterTitle="Status"`, as in buildings and tenants), or
  - `hideToolbar` plus a custom toolbar component with server filters (`InvoiceListToolbar.tsx`), with `paginationResetKey={debouncedSearch}` and a 350 ms debounce.
- **Date filter.** `dateFilter` adds a Created/Updated range filter and the timestamp columns.
- **Sort.** Plain string headers become `SortablePlainHeader` automatically (ghost button with `ArrowUp`, `ArrowDown` or `ChevronsUpDown`). The client-side sort starts empty, and screens pre-sort data with `sortByUnit` (`lib/unit-order.ts`).
- **Pagination.** `DataTablePagination` is client-side with page size 20 and options `[10, 20, 30, 40, 50]`. When the parent pages, use `hidePagination` plus `externalPagination`. Lists often load all pages up front (`FETCH_PAGE_SIZE = 100` loop in `invoices/_components/List.tsx`).
- **Container.** The admin classic table sits in a card: `rounded-lg border border-slate-200 bg-white` on buildings and tenants, `overflow-hidden rounded-lg border bg-card shadow-sm` on invoices.

### Row actions
29 Column files use a row of **solid coloured icon buttons**, `ActionIconBtn` (28px, white icon). Each verb has a colour:
```tsx
// buildings/_components/Column.tsx
<ActionIconBtn href={`/dashboard/admin/buildings/${building.id}`} label="View building" icon={Eye} className="bg-sky-500 hover:bg-sky-600" />
<ActionIconBtn href={`…/edit`} label="Edit building" icon={Edit} className="bg-orange-500 hover:bg-orange-600" />
<ActionIconBtn label="Delete building" icon={Trash2} className="bg-red-500 hover:bg-red-600" onClick={() => setShowDeleteDialog(true)} />
```
The invoice colours are: view sky, edit violet, PDF indigo, reminder amber, pay emerald, delete red. Edit is **violet** on invoices and **orange** on buildings.

A `DropdownMenu` row menu appears in only 4 Column files: `branch`, `facilities`, `maintenance` and `expense/ExpenseColumn.tsx`. `ActionIconGroup` (bordered, ghost) is used in 2 files.

### Business kit: raw `<table>` with tokens (`components/business-kit/table.tsx`, `tokens.ts`)
```tsx
<TableShell toolbar={<FilterBar …><SearchField …/><Segmented …/></FilterBar>} footer={<span>{rows.length} of {data.rows.length} Suppliers</span>}>
  <BizTable className="min-w-[760px]">
    <thead><tr><th className={th}>Supplier</th><th className={cn(th, 'text-right')}>Payable</th>…
    <tbody>{isLoading ? <SkeletonRows cols={6} /> : rows.map(r => <tr className={cn(tr, 'cursor-pointer')} onClick={…}>
      <td className={cn(td, num)}>{money(r.totals.outstanding)}</td>
```
- **Tokens.** `th` is a sticky, uppercase 11px header. `td` is `px-3 py-2.5`. `num` is `text-right tabular-nums`. `tfootRow` is the totals row.
- **Pagination.** None. The footer shows "x of y".
- **Search.** `SearchField` (`w-72`, clear button, optional `Kbd` hint).
- **Filters.** `Segmented` pills with counts.

**Best to copy.** For a PM entity list, copy `buildings/_components/List.tsx` with `Column.tsx`: the simplest complete `DataTable` with the built-in toolbar. For server filters, copy `financial/invoices/_components/List.tsx` with `InvoiceListToolbar.tsx`. For a money table with right-aligned figures, copy `suppliers/page.tsx`.

---

## 4. Empty, loading and error states

### Loading
- **Admin classic lists.** `<DataTableSkeleton />` (`components/ui/data-table-skeleton.tsx`, 36 files) inside the table card. Stat rows are simply hidden while loading (`{!isLoading && (…)}`).
- **Admin classic detail pages.** A centred spinner (14 files):
  ```tsx
  <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
  <p className="text-sm text-slate-500">Loading building profile...</p>
  ```
- **Business kit.** In-place skeletons that keep the layout: `KpiCard loading`, `SkeletonRows cols={n}`, `SkeletonBar`, and `DetailDialog loading` with `DetailSkeleton`.
- **Buttons.** `Loader2 className="mr-2 h-4 w-4 animate-spin"` plus "Saving…", "Deleting…" or "Working…".

### Empty
- **Admin classic.** Hand-rolled in each list: an icon tile, an `h2`, a hint, and CTA buttons. The copy differs between "no data", "no match" and "filtered" (`invoices/_components/List.tsx`, `buildings/_components/List.tsx`, `tenants/_components/List.tsx`). The icon tile differs between screens: `size-16 rounded-xl bg-muted` on invoices, `h-12 w-12 rounded-full bg-slate-100` on buildings and tenants.
- **Inside DataTable.** `emptyMessage` defaults to `"No results."`.
- **Business kit.** `EmptyState({ icon, title, body, action, compact })` (23 files).

### Error
- Invoices: a destructive-tinted card with `AlertTriangle`.
- Buildings and tenants: a one-line `rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700` box.
- Business kit: `ErrorState({ message, action })`.

**Best to copy.** For the PM list states, copy `financial/invoices/_components/List.tsx`. For the kit states, copy `suppliers/page.tsx`.

---

## 5. Status badges

There are **three** status components:

1. **`StatusPill` in `components/ui/data-table-cells.tsx`** (35 files). It takes a free tone class string:
   ```tsx
   export function StatusPill({ label, tone }: { label: string; tone: string }) {
     return <span className={cn("inline-flex min-w-[4.25rem] justify-center rounded-full px-2 py-0.5 text-[11px] font-semibold", tone)}>{label}</span>
   ```
   Shared tones: `ACTIVE_STATUS_TONE = "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15"` and `INACTIVE_STATUS_TONE = "bg-slate-100 text-slate-600 ring-1 ring-slate-300/40"`. Each feature then owns a `*StatusTone()` function in its `types.ts`. Invoices (`financial/_components/types.ts:494`):

   | Status | Label | Tone |
   |---|---|---|
   | `PAID` | Paid | emerald-100 / emerald-700 |
   | `PARTIALLY_PAID` | Partially paid | orange-100 / orange-800 |
   | `PENDING`, `OVERDUE` | **Unpaid** (both) | amber-100 / amber-800 |
   | `CANCELLED` | Cancelled | slate-100 / slate-600 |

   `InvoiceStatusDisplay` (`financial/_components/InvoiceStatusDisplay.tsx`) adds a secondary red "Overdue" badge, or "Balance due" for a partially paid invoice. Its comment reads: "Overdue is a secondary red badge, never the primary label."

2. **`StatusPill` in `components/business-kit/primitives.tsx`** (15 files). It has semantic tones and a dot:
   `tone: 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info'`, which map to slate, orange, emerald, amber, rose and sky. The comment says: "Keep colour for real state only". Suppliers maps Inactive→neutral, Overdue→danger, open bills→warning and Settled→success.

3. **`Badge` in `components/ui/badge.tsx`** (25 files). Its variants are solid fills (`success` = `bg-emerald-600 text-white`, `warning` = `bg-amber-500 text-white`), and it is often overridden inline. For example, the building detail uses `className="border-0 … bg-emerald-100 text-emerald-700"`.

PDFs use their own map, `statusBadgeStyle()` in `components/pdf-html/shared/helpers.ts`. There, `PENDING` is **blue** (`#dbeafe` / `#1d4ed8`), whereas on screen it is amber.

**Best to copy.** For PM tables, copy `InvoiceStatusDisplay` with `invoiceStatusTone`. For kit screens, copy the `StatusPill tone=…` usage in `suppliers/page.tsx`.

---

## 6. Buttons

`components/ui/button.tsx` (cva):
- **Variants.** `default` is orange `bg-primary` with `shadow-md shadow-primary/25`. `outline` has an orange-tinted border, `border-primary/35`. The others are `destructive`, `secondary`, `ghost` and `link`, plus two legacy variants: `sky` (also primary) and `dark` (`bg-foreground`).
- **Sizes.** `default` h-9, `sm` h-8, `lg` h-10, `icon` size-9.

The hierarchy in practice:
- **Primary.** `<Button size="sm">` (orange) on invoices and the kit. Buildings and tenants instead use a hand-styled **slate-900** `<Link className="… bg-slate-900 … hover:bg-slate-800">` or `<Button className="bg-slate-900 hover:bg-slate-800">`.
- **Secondary.** `variant="outline" size="sm"`. Admin classic often adds `className="border-slate-200"`, and the kit adds `"border-slate-300 bg-white"`, to neutralise the orange border.
- **Destructive.** `variant="destructive"` for Cancel. Delete is `variant="outline" className="border-red-200 text-red-700 hover:bg-red-50"` (`InvoiceDetailView.tsx`).
- **One-off colours.** Record Payment uses `bg-linear-to-r from-emerald-600 to-teal-600`. WaafiPay uses `bg-teal-600`. Reminder uses amber outline.
- **Icons.** Lucide at `h-4 w-4`, with either `mr-1.5` or the button's built-in `gap-2`.

**Best to copy.** For the plain hierarchy (outline secondaries, one default primary), copy the header in `financial/invoices/_components/List.tsx`.

---

## 7. Forms and dialogs

### Forms
- **No form library is used.** Each form uses `useState` with a `validate()` function and an `errors: Record<string,string>` map. `react-hook-form`, `zod` and `components/ui/form.tsx` are installed, but no screen uses them (0 files call `useForm(`).
- **Field wrapper.** Each form defines its own local `Field` wrapper. In `tenants/_components/TenantRegistrationForm.tsx` it is a `Label` (`text-sm font-medium text-slate-700`, red `*` when required), the control, and `<p className="text-xs text-red-600">`. Invalid inputs get `border-red-300`.
- **Input styling.** Inputs are `components/ui/input.tsx` (gradient-tinted, h-9), often overridden. The tenant form's `baseInput` is `"h-10 bg-white border-slate-200 …"`, and the kit's `fieldCls` is `"h-9 rounded-lg border-slate-300 bg-white bg-none …"`.
- **Controls.** `components/ui/select.tsx` and `DateInput` (`components/ui/date-input.tsx`). Use `MonthPicker` or `SearchableSelect` where they fit.
- **Page shells.**
  - Financial forms use `FinancialFormShell` (`financial/_components/FinancialFormShell.tsx`): a white top bar with a gradient strip, a back chevron, a title and `max-w-6xl`. Used by the create and edit invoice forms, `RecordPaymentForm`, `ExpenseForm` and `NewOwnerInvoiceForm`.
  - The tenant and building forms hand-roll the same shape at `max-w-4xl`, using numbered `<section className="rounded-lg border border-slate-200 bg-white p-6 md:p-8">` blocks ("1. Personal Details").
  - Business kit forms open in `FormDialogContent`, not a page.
- **Feedback.** `adminToast({ title, description?, variant? })` (`lib/admin-toast.ts`, on top of `react-hot-toast`). API errors go through `formatApiError` (`lib/format-api-error.ts`).
- **Money inputs.** Draw the symbol inside the input and pad it with `currencyInputPadding()` (`lib/money.ts`).

**Best to copy.** For a page form, copy `tenants/_components/TenantRegistrationForm.tsx`. For a financial document form, copy `FinancialFormShell` with `financial/payments/_components/RecordPaymentForm.tsx`. For a kit dialog form, copy `suppliers/_components/SupplierDialogs.tsx`.

### Dialog primitives
- `components/ui/dialog.tsx` is legacy-styled (`bg-blue-900/20` overlay, blue gradient surface).
- `components/ui/alert-dialog.tsx` is the confirm primitive.
- The kit has `DetailDialog` (14 files) and `FormDialogContent` (17 files). The comment on `FormDialogContent` reads "Drop-in replacement for ui/dialog DialogContent". The kit's `neutralDialog` token is marked "Legacy… Prefer FormDialogContent".
- `components/ui/sheet.tsx` is used in 1 file. The kit rule is "never a side sheet".

### The three confirm dialogs: when each is used

| Dialog | File | What it does | Used for |
|---|---|---|---|
| **`ConfirmActionDialog`**, plus `ConfirmActionButton` and the imperative `useConfirmDialog()` | `components/confirm-action-dialog.tsx` | AlertDialog with `tone: destructive \| warning \| default`, `loading`, `preventAutoClose` | Non-delete confirmations (17 files): **cancelling a tenant rent Invoice** (`InvoiceDetailView.tsx`, "Yes, cancel invoice", `tone="destructive"`), auto-generate and generate runs, bulk record payment, reminders and receipt sends, lease change-unit and swap, utility readings, bank deposits, email templates, automation settings |
| **`CancelWithReasonDialog`** | `components/cancel-with-reason-dialog.tsx` | Dialog with a required reason textarea (≥3 chars). Buttons are "Keep" and a destructive confirm. Doc comment: *"Cancel a recorded money event by a Reversal (Payment, Expense, Owner Invoice, Owner Invoice Payment). Nothing in the books is deleted…"* | **Payments** (`payments/_components/List.tsx`, `PaymentDetailView.tsx`), **expenses** (`financial/expenses/_components/Column.tsx`, `expense/_components/ExpenseColumn.tsx`), **owner invoices** (`OwnerInvoiceDetailView.tsx`, `OwnerInvoiceDialogs.tsx`, `OwnerInvoiceRowDialogs.tsx`), **owner invoice payments** (`OwnerInvoicePaymentsTable.tsx`), **supplier bills and payments** (`suppliers/[id]/page.tsx`), **bulk utility bills and payments** (`utilities/bulk-bills/_components/BulkBillDetailDialog.tsx`) |
| **`HardDeleteConfirmDialog`** | `components/hard-delete-confirm-dialog.tsx` | AlertDialog where the user must type `confirmText` exactly. The button is "Delete permanently" | **Only the tenant rent Invoice**, in two places: `financial/invoices/_components/List.tsx` (row Trash action) and `financial/invoices/_components/InvoiceDetailView.tsx` (header Delete). `confirmText` is the invoice number, and the description warns that linked payments are reversed and WaafiPay payments must be refunded first |
| Inline `AlertDialog` (no shared wrapper) | ~38 files, e.g. `buildings/_components/Column.tsx`, `tenants/_components/Column.tsx`, `units/_components/Column.tsx`, `owners/_components/Column.tsx`, `users/_components/Column.tsx`, HRM and settings Columns | Hand-built "Confirm Deletion" dialog with an `AlertTriangle` red title and `AlertDialogAction className="bg-red-600 hover:bg-red-700"` | Ordinary deletes of master data: buildings, tenants, units, owners, users, facilities, categories, payment methods, HRM items |

The rule the code follows:
- Use **CancelWithReason** for any posted money document other than the tenant Invoice.
- Use **ConfirmAction** for cancelling a tenant Invoice and for non-destructive confirmations.
- Use **HardDelete** for permanently erasing a tenant Invoice, the only hard delete of a financial document.
- Use an **inline AlertDialog** to delete master data.

The tenant Invoice is the exception: it is cancelled without a reason, unlike every other money document.

**Best to copy.** For a reversal of money, copy `financial/payments/_components/PaymentDetailView.tsx`. For a generic confirm, copy the `ConfirmActionDialog` block in `InvoiceDetailView.tsx`.

---

## 8. Money, date and number formatting

### Money: `lib/money.ts` is the single source
- `formatMoney(amount, code?, { decimals=2, symbol=true, compact=false, signed=false })` returns `"$1,250.00"`, `"KSh 12,500.00"` or `"-$50.00"`. It uses the `en-US` number format, and the symbol is a prefix. The symbols are `$ € £` (tight), `KSh` and `Sh.So.` (spaced), and unknown currencies fall back to the ISO code.
- Other exports: `formatAmount(n, decimals)` (no symbol), `withCurrency("Amount")` (`"Amount (KSh)"`), `currencySymbol`, `currencyPrefix`, `currencyInputPadding`, `SUPPORTED_CURRENCIES`.
- **Active currency.** `CompanyCurrencyProvider` (`components/providers/company-currency-provider.tsx`) calls `setActiveCurrency()`, caches the code in `localStorage` (`skyproperty.companyCurrency`), and keys its subtree on the code so that non-hook formatters re-render.
- **Hooks** (`hooks/useCompanyCurrency.ts`): `useCompanyCurrency()` returns the code, and `useMoney()` returns `{ currency, symbol, prefix, format }`. `useMoney` has **0 callers**. Screens call `formatMoney` directly (124 files).
- **Wrappers that all delegate to `formatMoney`:**
  - `reports/_components/types.ts` `formatMoney`, re-exported by `financial/_components/types.ts:473`. Invoices import it from there.
  - Business kit `money()`, which treats null as 0, and `unitCost()` (2 or 4 decimals) in `components/business-kit/format.ts`.
  - The kit `<Money value tone="auto" signed muted0 />` component.
  - `formatPdfMoney` in `pdf-html/shared/helpers.ts`.
- **Currency icon.** `CurrencyIcon` and `CircleCurrencyIcon` (`components/ui/currency-icon.tsx`) follow the Company currency in place of lucide `DollarSign`.
- **Alignment.** Money is always `tabular-nums`, right-aligned in kit tables (`num`) and in `numericColMeta` columns.

### Dates: no single helper
- `lib/format-compact-updated-at.ts`: `formatCompactUpdatedAt` ("just now", "5m ago", "3d ago", "d MMM", "d MMM yyyy") and `formatUpdatedAtTitle` ("MMM d, yyyy HH:mm"). Used by the Created/Updated table columns.
- Business kit (`components/business-kit/format.ts`): `shortDate` (`toLocaleDateString(undefined, { month:'short', day:'numeric', year:'numeric' })`), `dateTime` and `timeOnly`.
- `formatPdfDate` (`en-US`, "Jan 5, 2026") for PDFs.
- `fmtDay` (`suppliers/_components/supplier-api.ts:196`) pins dates to UTC noon to avoid day shifts.
- **Local copies.** 38 local `format*Date` functions and 110 raw `toLocaleDateString` calls. For example:
  - The invoice Column uses `formatShortDate` → `en-GB` `dd/mm/yyyy`.
  - The invoice detail uses bare `new Date(x).toLocaleDateString()` (browser locale).
  - `DateRangeCell` uses "05 Jan 2026".
  - 19 files use `date-fns` `format`.
- Billing periods: `invoicePeriodSummary` and `formatPeriodSummary` in `lib/billing-period.ts`.

### Numbers and labels
- Kit `qty(n)` uses `toLocaleString()`. `formatPercent(ratio)` gives `"12.3%"` (`reports/_components/types.ts`).
- Units: `formatUnitDisplay` ("Unit 101", never "Unit UNIT 101"), `formatUnitContext(building, unit)` ("Building — 101"), `formatUnitReference` and `formatUnitWithFloor` in `lib/format-unit-label.ts`.
- `toFixed(2)` appears only in CSV export rows (accounting pages).
- The platform screens (`app/dashboard/global/*`) hard-code `$`. By the comment in `lib/money.ts`, that is intentional: "Platform (global admin) screens have no Company and stay on USD".

**Best to copy.** For money, use `formatMoney` from `@/lib/money`, or `money`/`<Money>` on kit screens. For dates, prefer the kit `shortDate`/`dateTime`, or `formatCompactUpdatedAt` for audit columns. No date helper is canonical.

---

## 9. Colour, typography, spacing, theming, icons and mobile

- **Tokens** (`app/globals.css`, Tailwind v4 `@theme inline`): shadcn variables in OKLCH. `--primary` is orange (`oklch(0.62 0.19 43)`, about orange-500/600), and so are `--ring` and `--chart-1`. The neutrals are zinc-ish. There is a full `.dark` block. Raw brand hex values are `--brand-accent: #f97316`, `--brand-accent-strong: #ea580c` and others, mirrored in `lib/brand-theme.ts` `BRAND`.
- **In practice** screens mostly use raw Tailwind `slate-*`, plus emerald, amber, rose and red for state, rather than the semantic tokens (`text-muted-foreground` is mixed in). The kit's `tokens.ts` documents its palette as "neutral slate surfaces, the app primary (brand orange) as the one accent, semantic emerald / amber / rose used sparingly". Chart colours are the kit's `chartColors` (brand `#ea580c` plus a slate ramp).
- **`tailwind.config.js` is not loaded.** The project is on Tailwind v4 (`@tailwindcss/postcss`, `@import "tailwindcss"`) and `globals.css` has no `@config`, so its `primary: '#1162d4'`, `gold` and other colours have no effect. No screen uses `gold`, `certificate-cream` or `background-light`.
- **Typography.** Inter is `--font-sans` and Playfair Display is `--font-serif`, both from `app/layout.tsx`. The base layer sets **h1–h6 to the serif**. The kit cancels this with `sansHeadings` (`[&_h1]:font-sans …`). Admin classic pages do not reset it, so their `<h1>`s render in Playfair unless they add `font-sans`. Kit sizes: page title `text-[22px] sm:text-2xl font-semibold`, section title `text-[15px] font-semibold`, label `text-[11px] uppercase tracking-[0.06em]`.
- **Spacing.** Pages use `space-y-6` (classic) or `space-y-5` (kit). Stat grids use `gap-3`, and body grids use `gap-6`. Card padding is `p-4 sm:p-5` (kit) or `px-5 py-4` and `p-6 md:p-8` (classic). Radius `--radius: 0.625rem`: cards `rounded-xl`, header cards and dialogs `rounded-2xl`.
- **Dark mode.** The CSS (`.dark` variables, `@custom-variant dark`) and the kit's `dark:` classes exist, but **nothing ever adds the `.dark` class**. There is no `next-themes` and no toggle, so the app is light-only.
- **Company theming.** `hooks/useCompanyTheme.ts` reads `session.user.company.themeColors` (or a `themeColorsUpdated` window event) and sets `--company-primary`, `--company-secondary` and `--brand-accent*` on `<html>`. Only the sidebar (`SidebarRoutes.tsx`) and the chat page call it. It does **not** override `--primary`, so buttons stay orange whatever the company colour. A second, older `contexts/ThemeContext.tsx` (defaults `#2563eb` and `#0ea5e9`) defines another `useCompanyTheme`, and nothing mounts its provider. Company **logo and colours for documents** come from `useCompanyBranding` (`hooks/useCompanyBranding.ts`) and `useCompanyPdfContext`.
- **Icons.** `lucide-react` only, configured as `iconLibrary: "lucide"` in `components.json`. `react-icons` and `@radix-ui/react-icons` are installed but imported nowhere except `components/ui/data-table-toolbar.tsx`. In-button icons are `h-4 w-4`, and in-cell icons are `h-3.5 w-3.5 text-slate-400`.
- **Responsive.**
  - Mobile-first stacks: headers use `flex-col … sm:flex-row`, stat grids `grid-cols-2 lg:grid-cols-4`, and bodies `lg:grid-cols-3`.
  - Tables never turn into cards on phones. They scroll horizontally (`min-w-[36rem]` and `overflow-x-auto` in DataTable, `min-w-[760px]` in the kit).
  - The sidebar becomes `MobileSidebarDrawer`.
  - The kit `DetailDialog` goes full-screen below `sm`, moves header actions to their own row, and honours `env(safe-area-inset-*)`.
  - `hooks/use-mobile.ts` is used only by `components/ui/sidebar.tsx`.

---

## 10. Print and PDF

### On-screen print
`app/print-styles.css` (A4, `margin: 0`) hides the shell (`.sidebar-navbar`, `.no-print`, dialogs and toasts). It has two modes:
- **Report mode.** `body:not(:has([data-print-root]))` prints the page with 10mm padding. Use `print:hidden` on controls, and `ReportHeaderBar` gives a print-only title with "Printed {date}".
- **Isolated document mode.** Wrap the document in `<PrintRoot>` (`components/print/PrintRoot.tsx`, `data-print-root`, `hidden print:block`) and only that subtree prints. `useAutoPrint(enabled, ready)` fires `window.print()` after the PDF context loads. Invoice detail supports `?print=1`.
  ```tsx
  // InvoiceDetailView.tsx
  useAutoPrint(autoPrint, !pdfContextLoading);
  …
  <PrintRoot><InvoicePrintDocument invoice={invoice} /></PrintRoot>
  ```

### PDF download: `components/pdf-html` (the live path)
- HTML/React templates are rasterised client-side with `html2canvas-pro` and `jsPDF` (`generatePdf.ts`: `generatePdfFromElement`, `generateMultiPagePdfFromElement` and `safePdfFilename`). Each template is mounted off-screen with `PDF_OFFSCREEN_MOUNT_STYLE`.
- **Templates and buttons:**
  - `InvoicePdfTemplate` and `DownloadInvoicePdfButton` (tenant rent invoice)
  - `PaymentReceiptPdfTemplate` and `DownloadPaymentReceiptPdfButton`
  - `OwnerInvoicePdfTemplate`, `OwnerReceiptPdfTemplate` and their buttons
  - `BillPdfTemplate` (utility bill)
  - `UnitUtilityStatementPdfTemplate` (unit utility statement)
- **Branding.** `useCompanyPdfContext()` returns the `CompanyPdfContext` (`types.ts`: company name, logo and size, `brandColor`, `accentColor`, contact, tax ID, bank details, `show.*` toggles and `currency`). It is edited in settings through `PdfSettingsStudioPanel`, `PdfBrandingEditorColumn` and `PdfLogoSizeControls`. Utility-provider documents use `useUtilityPdfContext`.
- **Helpers.** `formatPdfMoney`, `formatPdfDate`, `statusBadgeStyle`, `brandGradient` and `footerStrokeGradient` (`shared/helpers.ts`), plus `PdfHeaderLogo` and `PdfFooter`.
- **Same template for print and PDF.** `InvoicePrintDocument` renders the same `InvoicePdfTemplate` for print, and for an on-screen preview in a `max-w-[210mm]` frame.
- **The `@react-pdf/renderer` tree is unused.** `components/pdf` (`InvoiceDocument`, `PaymentReceiptPdf`, `InvoicePdf`, `DownloadFinancialPdfButton`) is imported by **no screen**.

### Statements
- Tenant and account statements (`reports/tenant-statement/page.tsx`, `reports/account-statement/page.tsx`) are report pages: `ReportLayout`, `ReportHeader` with `window.print()` and Export, and a `DataTable`. They have no PDF template.
- The supplier statement is a tab in `suppliers/[id]/page.tsx`.
- The only statement with a PDF is the unit utility statement.

**Best to copy.** For a new financial document, copy `pdf-html/InvoicePdfTemplate.tsx` with `DownloadInvoicePdfButton.tsx`, and wire print through `InvoicePrintDocument`, `PrintRoot` and `useAutoPrint` as `InvoiceDetailView.tsx` does.

---

## Observations: inconsistencies between screens

1. **Two design systems.** The PM core (DataTable, `StatCard`, hand-rolled headers) is the **majority**. The business kit (`PageHeader`, `KpiCard`, `TableShell`, `DetailDialog`) is the **most recent** and calls itself "the one design system". The kit does not cover PM screens yet.
2. **Two `StatusPill`s with the same name.** The one in `data-table-cells` takes raw class strings (35 files, majority). The one in the business kit takes semantic tones (15 files, newer). A third mapping lives in the PDF `statusBadgeStyle`, where `PENDING` is blue while it is amber on screen. `ui/Badge` is used ad hoc with inline colour overrides.
3. **Two KPI tiles.** `StatCard` (gradient bar, 24 files) and the kit `KpiCard` (26 files) are roughly tied. Reports add their own `KpiCard` and `ReportStatCard`. The two names collide.
4. **Primary button colour.** Invoices and the kit use the orange default `Button`. Buildings, tenants and the tenant form use hand-styled `bg-slate-900`. Some primaries are one-off gradients (Record Payment). Edit is violet on invoices and orange on buildings.
5. **Row actions.** Solid coloured `ActionIconBtn` rows are the majority (29 Column files). `DropdownMenu` (4 files) and ghost `ActionIconGroup` (2 files) are the minority. Kit tables usually make the whole row clickable and open a dialog, with no per-row buttons.
6. **Delete and cancel confirmations.** About 38 inline `AlertDialog` copies (majority) do the same job that `ConfirmActionDialog` does as a shared component. `HardDeleteConfirmDialog` has exactly one entity, the tenant Invoice. The tenant Invoice is cancelled through `ConfirmActionDialog` with no reason, while every other money document (Payment, Expense, Owner Invoice, Owner Invoice Payment, supplier and bulk bills) requires a reason through `CancelWithReasonDialog`.
7. **Date formatting has no canonical helper.** There are 110 raw `toLocaleDateString` calls and 38 local `format*Date` functions, mixing `en-GB` (`dd/mm/yyyy`), `en-US` ("Jan 5, 2026"), browser locale and date-fns patterns. One invoice shows its due date as `dd/mm/yyyy` in the list and in browser-locale format on its detail page.
8. **Money formatting is consistent.** Everything routes to `lib/money.ts`, through several wrappers. `useMoney()` is unused, and leases and units keep local `formatCurrency` wrappers (`leases/_components/types.ts:276`, `units/_components/types.ts:355`). Nothing converts integer minor units (ADR-010). The first `assoc`, `sales` or `books` screen will need a `formatMinor` (or `cents / 100`) step, and none exists.
9. **Breadcrumbs.** `ui/breadcrumb` is unused. Detail pages hand-roll a `/`-separated breadcrumb, the kit uses `ChevronRight`, and PM list pages have none.
10. **Tabs.** Kit underline tokens (7 files, newer) sit beside default shadcn pill tabs and several one-off `TabsList` restylings (majority).
11. **Loading.** List skeletons (`DataTableSkeleton`, 36 files) are consistent. Detail pages use a full-page spinner (14 files), and the kit uses in-place skeletons. Empty and error states are hand-rolled per screen in admin classic, and differ in icon size, shape and copy.
12. **Dead or half-wired theming.**
    - `tailwind.config.js` is ignored under Tailwind v4.
    - `.dark` styles exist, but nothing turns dark mode on.
    - Company theme colours reach the sidebar and scrollbars only, not `--primary`.
    - `contexts/ThemeContext.tsx` duplicates `hooks/useCompanyTheme.ts`, with blue defaults, and is never mounted.
    - `ui/card` and `ui/dialog` still carry a blue gradient look, which the kit replaces.
    - The app metadata `BRAND.themeColor` is sky blue `#0078f0` while the UI accent is orange.
13. **Heading font.** Global h1–h6 use Playfair (serif). Kit pages reset them to sans, and admin classic pages mostly do not, so page titles differ in typeface between, say, Suppliers and Invoices.
14. **Unused code.** The `components/pdf` (`@react-pdf/renderer`) tree has no importers, and `pdf-html` is the only live PDF path. `react-hook-form`, `zod` and `ui/form` are installed but unused. Every form is hand-validated with `useState`.
15. **Container cards differ.** Table cards are `rounded-lg border bg-card shadow-sm` on invoices, `rounded-lg border border-slate-200 bg-white` on buildings and tenants, and the kit `surface` (`rounded-xl` with a two-layer shadow). Page backgrounds vary between `bg-slate-50`, `bg-slate-50/50` and `bg-slate-50/60`.
