# Brief 16 item 3 (web half): webfix report

Branch spike/b16-webfix, worktree C:\dev\sukaan-wt\b16-webfix, cut from origin/phase-0/screens 27f8984. Tip f736abc, pushed. No node_modules, no build, no slot used.

## 1. "Total Units"
Changed `app/dashboard/admin/_components/AdminDashboardView.tsx:576` label "Total Apartments" to "Total Units" (one line). The file is already in the guard allowlist (group "Brief 14: the owner's sidebar restructure and the Service rename", harness/allowlist.json:142), so no new allowlist entry is needed.
Harness consequence: that view also renders the manager dashboard, so the baseline changes on harness/baseline/admin/index.html, manager/index.html, manager/financial__payments__record.html, manager/leases__archive.html (the manager shell shows the same dashboard tile there; the occupancy page below is a different file). The declared change must be named at compare time.

### Other user-visible "Apartment(s)" strings (listed, NOT changed; owner to rule)
Admin dashboard files themselves (app/dashboard/admin/page.tsx, _components):
- app/dashboard/admin/_components/UnitQuickSetupFields.tsx:162 "Apartment Settings"
(page.tsx has none.)
Elsewhere under app/dashboard/admin (outside the dashboard files, for the owner's information):
- financial/invoices/_components/EditInvoiceForm.tsx:505 "Apartment"
- leases/_components/ChangeUnitDialog.tsx:97 "Apartment updated"
- leases/_components/LeaseDetailView.tsx:508 title "Apartment"
- leases/_components/LeaseForm.tsx:87, 721 "Apartment and billing frequency"; 795, 820 label "Apartment"; 830 "Select Apartment"; 1257 "Apartment will be marked occupied once the lease is created."
- leases/_components/TerminationWizard.tsx:333 "Apartment marked vacant and termination recorded."; 1096 "Apartment"
- real-estate/listings/_components/List.tsx:91 "Apartments and plots offered for sale"; ListingDetailView.tsx:327 title "Apartment"
- real-estate/titles/_components/TitleUnitList.tsx:5 is a code comment only
- reports/occupancy-vacancy/page.tsx:105 label "Total Apartments" (same tile wording, a report page)
- tenants/_components/TenantDetailView.tsx:618 "Assigned Apartments"
- unit-types/_components/List.tsx:359 "Apartments that ..."
- units/[id]/page.tsx:46 "Apartment not found"
- units/_components/BulkUnitCreateForm.tsx:218, UnitTableCreateForm.tsx:225 "Apartment created"
- units/_components/List.tsx:131 h1 "Apartments"; UnitDetailView.tsx:263 breadcrumb "Apartments", :559 "Apartment details"
- units/_components/UnitFormWizard.tsx:485 "Apartment saved"/"Apartment created", :677, :740 "Apartment Details", :1112 "Apartment Images", :1239 "Save Apartment"
Count: 1 in the admin dashboard files (UnitQuickSetupFields:162) besides the changed tile; 31 further user-visible occurrences in 17 other admin files (code identifiers such as ApartmentOption and totalApartments excluded; the API field apartments excluded).

## 2. U1: NOT BUILT. Why not
The API (b15-int src/routes/admin/inventory/Inventory.Routes.ts) has only per-item reads: GET /inventory/items/:itemId/usages (:41), GET /inventory/items/:itemId/history (:50), GET /inventory/items/:itemId/batches (:52). Writes are POST /items/:itemId/usages and POST /items/:itemId/stock-in. There is no endpoint that lists stock receipts across items, and none that lists usages across items. A list page would have to call the item list and then N per-item endpoints, which is a composed fake list (N+1 reads, no common paging or order), so I stopped. The menu entries and the stock-in/usage pages are untouched.
Question for the owner/API: add GET /inventory/stock-ins and GET /inventory/usages (company-wide, paged, with item name), or accept that stock history lives on each item's page (StockHistorySection.tsx, per item). Analogue ready for when the endpoint exists: inventory/_components/List.tsx / ItemsTab.tsx (pattern 1) and StockHistorySection.tsx.

## Counts
Components created: 0. Reused: 0 new use (only a label edit). No new patterns.

## Existing files modified (for the guard)
1. app/dashboard/admin/_components/AdminDashboardView.tsx (already allowlisted; reason: tile label "Total Units").
Created: none (this report is uncommitted).

## What the brief got wrong
- Said "list every other Apartment string in the admin dashboard files": only one exists (UnitQuickSetupFields:162); the many others are in other admin screens.
- Implied the tile is admin-only; the same view renders on the manager dashboard, so 4 harness baseline pages change.
- U1 assumed a list could be read from existing endpoints; none lists across items.
