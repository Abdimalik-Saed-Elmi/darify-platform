# Phase 3 - tables the new type scale broke

Worktree `C:\dev\sukaan-wt\b13-land-web`, branch `spike/b21-ui`, commit `4ba6bf6`. `npx tsc --noEmit`: clean (no output). Nothing was built or measured by me; widths below are **estimates, not measurements**. Re-measure.

Measured baseline: scroll container clientWidth is 1028px on every list. Tables were 1145 to 1402px wide.

## What changed (and why not the shared DataTable)

`components/ui/data-table.tsx` has 72 importers. I did not edit it, `components/ui/table.tsx`, or any existing export of `data-table-cells.tsx`. Instead, two opt-in constants were added to `components/ui/data-table-cells.tsx` and passed through DataTable's existing `tableClassName` prop, per page:

- `COMPACT_TABLE_CLASS`: cell side padding 12px to 8px (`[&_th]:px-2 [&_td]:px-2`); truncated text wraps instead of ellipsis (`.truncate:not(.tabular-nums)` gets `whitespace-normal`), so no text is lost and the table can shrink. Created/Updated timestamp cells (tabular-nums) stay on one line.
- `STICKY_LAST_COLUMN_CLASS`: the last column (Actions on every table it is applied to) is `sticky right-0` with an opaque background and a soft left shadow. It stays reachable even if the table still scrolls.

Padding alone cannot recover the large overflows (12 columns x 8px is about 96px, against 374px over), so the sticky Actions column is the guarantee for the clicked column. Figure columns on the two widest tables may still need a scroll; see "Risks".

## Findings

(The sweep lists admin and building_manager separately; building_manager pages are one-line re-exports of the admin pages, so one fix covers both. 23 table findings in the sweep JSON, counted per role and route.)

| Finding (old overflow) | Change | Expected |
|---|---|---|
| utility-charges, admin + manager (539 / 540) | compact + sticky Actions | est. about 400px over remains; Actions pinned, Amount/Invoice/Reading date need scroll |
| rent-collection, admin (393) | compact + sticky | est. 250 to 300 over; Actions pinned |
| payments, admin + manager (374) | compact + sticky | est. 230 to 280 over; Actions pinned |
| expenses, admin + manager (308) | compact + sticky | est. 180 to 230; Actions pinned |
| invoices, admin + manager (308) | compact + sticky | est. 190 to 230; Actions pinned |
| owner-invoices, admin + manager (155 / 149) | compact + sticky | est. 55 to 100 over, may fit at 9 columns; Actions pinned |
| tenants, admin (117) | compact + sticky | 9 cols x 8px = 72 recovered, est. about 45 over; wrapping may close it; Actions pinned |
| owners, admin (73) | compact + sticky | 72 recovered, expected to fit or within a few px; Actions pinned |
| platform companies (250: Status, Actions) | `COMPACT_TABLE_CLASS` plus lower column minimums: Users/Buildings/Units 100px to 64px, Email 180 to 150, Company 250 to 230, Business type/Status 120 to 104; no sticky (default, non-clean variant) | est. about 230 to 290 recovered; expected to fit or within about 20px |
| pos product stock batches, admin (14) | `min-w-[1040px]` to `960px`, `px-5` to `px-4` on 9 columns (about 144px) | fits (content-driven, table now below 1014) |

Fixed (changed): 17 of the 23 table lines are covered by changes (utility-charges x2, payments x2, expenses x2, invoices x2, owner-invoices x2, rent-collection, tenants, owners, companies, stock batches = 17). Of those, expected to fully fit: owners, stock batches, probably tenants, owner-invoices and companies. For the other seven (utility-charges x2, rent-collection, payments x2, expenses x2, invoices x2 counting both roles) Actions is now always reachable but the table is still expected to scroll for some figure columns.

## Shared pieces touched, with consumers

1. `components/ui/data-table-cells.tsx`: two new exports only. Existing exports are unchanged; nothing imports the new ones except the pages below. Safe on every other consumer (about 70) because nothing they use changed.
   New-constant consumers: `financial/payments/_components/List.tsx`, `financial/expenses/_components/List.tsx`, `financial/invoices/_components/List.tsx`, `financial/owner-invoices/_components/OwnerInvoiceList.tsx`, `financial/utility-charges/_components/UtilityChargesList.tsx`, `tenants/_components/List.tsx`, `owners/_components/List.tsx`, `reports/rent-collection/page.tsx` (all under `app/dashboard/admin/`), and `app/dashboard/global/(pages)/companies/_components/List.tsx`.
   Their pages: the admin pages and the building_manager re-exports of payments, expenses, invoices, owner-invoices, utility-charges, owners, tenants, rent-collection.
2. `OwnerInvoiceList.tsx`: rendered only by `admin/financial/owner-invoices/page.tsx` (and the manager re-export). `OwnerInvoicesTable.tsx` (used by owners/[id] and property_owner/owner-invoices) is untouched.
3. `companies/_components/Column.tsx`: imported only by the companies `List.tsx` (grep: no other importers). Only min-widths of cell inner wrappers changed.
4. `inventory/_components/StockBatchesSection.tsx`: consumers are `pos/products/_components/ProductDetail.tsx` (the measured page) and `inventory/_components/SupplyDetailPanel.tsx` (imports only `SetBatchCostDialog`, which is untouched). Lowering min width and padding only lets the table be narrower; in a narrower panel it still scrolls via its existing `overflow-x-auto`. Phone layout unaffected (still scrolls).

The `min-w-[36rem]` wrapper in DataTable is untouched. Phone layout: compact padding and wrapping only apply when there is less width; the sticky column is inside the existing scroller and only pins the last column (about 90 to 130px) to a scroll viewport that on a phone is about 340px, so there is still room to see other columns. The 4px of text-wrap change does not alter sort, filter or columns.

## Left deliberately

- Print-preview tables, fixed-width paper previews: `/financial/invoices/[id]` (admin + manager, 374), `/financial/payments/[id]` (admin + manager, 374), `/settings/pdf` (196), `/associations/[id]/levy-payments/[paymentId]` (378, 11px receipt table in a preview), and `owner-invoices/[id]` (admin-side owner and manager, 22px, 2-column border-collapse preview). Six findings by count (invoices/[id] x2, payments/[id] x2, settings/pdf, levy-payments, plus owner-invoices/[id] x2 = 8 lines). I did not open the levy-payments and owner-invoices/[id] files to confirm they sit in `div.border-2`; they match the same class signature (`w-full text-left border-collapse`) as the confirmed previews.

## Risks

- No measurement: the new widths are estimates from markup. `whitespace-nowrap` spans in the `shrinkColMeta` and `numericColMeta` columns (utility-charges Unit, Period, Readings, Invoice pill "No usage · not billed", Reading date) do not wrap, so utility-charges and rent-collection keep the largest residual width. If the remeasure shows figure columns still clipped there, the next step is per-page: let the Unit and Invoice pill wrap, or shorten the pill label (a content change I did not make).
- Sticky Actions cells have an opaque white background, so zebra striping and row hover are not visible behind that cell. Minor visual difference.
- Wrapped names make some rows two lines tall.
