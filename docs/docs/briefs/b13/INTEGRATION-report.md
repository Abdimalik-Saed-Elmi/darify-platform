# Brief 13 integration report (sukaan-web `phase-0/screens`)

**Date:** 2026-11-10. **Worktree:** `C:\dev\sukaan-wt\b13-int-web`, branch `spike/b13-integration` cut from `origin/phase-0/screens` @ `e92d777`. **Scripts and logs:** `C:\dev\sukaan-wt\.b13-int-scripts\`. **API for the comparison:** sukaan-api worktree `C:\dev\sukaan-wt\b13-hist-api` (detached at `5ec0066`, the commit the baseline was captured against; never edited), harness ports mongod 27195 (`C:\dev\sukaan-wt\.mongo-b13-harness`, the baseline's own seed, same calendar month), API 4100, web 3100.

**Tip:** `9ef20e7` (see section 7). Every commit by `abdimalik <abdimaliksaedelmi@gmail.com>`, no attribution line.

## 1. The merges (`git merge --no-ff`, in the brief's order)

| # | Branch | Tip merged | Contains e92d777 | Conflicts | Resolution |
|---|---|---|---|---|---|
| 1 | `spike/b13-s2` | `a589844` | no | none | merge commit `9029a8b` |
| 2 | `spike/b13-s3` | `e1b22f3` | no | none | `ebfa889` |
| 3 | `spike/b13-s4` | `c297268` | yes | none | `c9ff90e` |
| 4 | `spike/b13-s5` | `931479f` | yes | `app/sidebar/_components/SidebarRoutes.tsx`, 4 hunks (import line, section constant, appender function, the call) | both sides kept: `associationSection` + `realEstateSection`, `withAssociationSection` + `withRealEstateSection`, both calls; the `SectionType.dataModule` change and the `data-module` wrapper attribute were identical on both sides and merged without conflict; `980a646` |
| 5 | `spike/b13-s6` | `69a784f` | yes (its own merge `40f76ec`) | none | `b1155eb` |
| 6 | `spike/b13-s7` | `2f01e0d` | yes | none | `2462697` |
| 7 | `spike/b13-s9` | `d5f253c` | yes | `SidebarRoutes.tsx`, 5 hunks (import, section constant, appender, the `useSession` lines, the call) | all three sections and all three calls kept (`moduleAccessSection`, `withModuleAccessSection` added after the other two); the import consolidated to the one helper (section 2 below) in the same commit, because the conflict was exactly that duplication; `8cd42b3` |
| 8 | `spike/b13-hist` | `dbba1b1` | yes | none | `9f2fc3b` |
| 9 | consolidation of the association helpers (section 3) | | | | `9ef20e7` |

No two sections built the same route: the 97 new files have 97 distinct paths (checked across all eight branches before merging, `C:\dev\sukaan-wt\.b13-int-scripts\all-files.tsv`). The only files touched by more than one branch were `SidebarRoutes.tsx` (s2, s5, s9). `UnitDetailView.tsx` is touched by hist alone.

### SidebarRoutes.tsx on the tip (one named extension, three sections)
- `SectionType` gains `dataModule?: string` once; the section wrapper renders `data-module={section.dataModule}` once (decision 14).
- One import: `anyModuleOn, moduleUseFor, useModuleAccess, type ModuleAccessData` from `@/app/dashboard/admin/module-access/_components/module-access-api` (the same shape as the existing `useBulkBillContext` import from `utilities/bulk-bills/_components/bulk-bill-api`).
- Sections, all appended before "System" by pure functions applied after the flag, in this order: Association (ids 810, 811/8111-8114, 812/8121-8122, `dataModule: "assoc"`), Real Estate (820-823, `"sales"`), Module Access (881, `"module-access"`). `GlobalRoutes` gains the "Modules" section (880, `dataModule: "platform-modules"`; Appendix B names the value `platform`, the harness masks any `data-module` value, so the mask is unaffected; recorded for the owner).
- The gating is one pure function, `moduleUseFor(data, userId, capability)` (decision 9), called with `"assoc"` and `"sales"`; the grant entry uses `anyModuleOn(data)` (Appendix B A.1: "present when any switched module's currentUse.use is not none"), which is a different rule by design, not a second copy.
- `adminRoutes`, `managerRoutes`, `tenantRoutes` are byte-identical to the base (the diff hunks are only the import, the type, `GlobalRoutes`' appended section, the new constants and functions, the three calls, and the wrapper attribute).

## 2. The module-access helper: three copies to one

| Branch | File | Fate |
|---|---|---|
| s9 | `app/dashboard/admin/module-access/_components/module-access-api.ts` | **kept as the one helper.** It is the module-access route's own `*-api.ts` (follows `bulk-bill-api.ts`), so it is route-local, not a shared-folder file (decision 7 makes a new shared-folder file a new pattern, and Appendix B A.1 says the flag hook is "a new route-local file"). It gained section 2's `moduleUseFor` (typed with s9's `ModuleKey`), a `ModuleUse` type, and the two screen hooks `useAssociationUse()` and `useSalesUse()` (one private `useModuleUse(capability)` behind them; s2's and s5's bodies were identical apart from the capability). Query key `["module-access"]`, path and `staleTime` were already identical in all three copies. |
| s2 | `app/dashboard/admin/associations/_components/module-access-api.ts` | deleted; `associations/_components/List.tsx` and `AssociationDetailView.tsx` import `useAssociationUse` from the one helper |
| s5 | `app/dashboard/admin/real-estate/listings/_components/module-access-api.ts` | deleted; `real-estate/listings/_components/List.tsx` and `ListingDetailView.tsx` import `useSalesUse` from the one helper |
| s2/s5/s9 | `SidebarRoutes.tsx` | one import (above) |

Note for the owner: the helper is imported across route folders (sidebar, associations, listings import from `module-access/_components`). The precedent is the sidebar's own import of `bulk-bill-api.ts` from a route folder; nothing was placed in `lib/` or `components/`.

## 3. The association helpers (s2 vs s3 vs s4)

True duplicates (same endpoint, same shape) merged into section 2's `associations/_components/association-api.ts`:

| Was | Endpoint | Now |
|---|---|---|
| s3 `_levy/AssociationPicker.tsx` inline `useQuery` (key `["assoc-levy","associations"]`) | `GET /admin/associations` | `useAssociations()` from `../_components/association-api` (`AssociationRow` carries the `id`, `name`, `unitCount` it read); the unused `levyKeys.associations` key removed from `_levy/levy-api.ts` |
| s4 `[id]/_components/AssociationScope.tsx` inline `useQuery` (key `["associations","picker"]`) | `GET /admin/associations` | `useAssociations()` from `../../_components/association-api` |
| s4 `[id]/_components/levy-api.ts` `useAssociation(id)` (key `["association", id]`, the same key as s2's) | `GET /admin/associations/:id` | `export { useAssociation } from "../../_components/association-api"` (re-export, so the five s4 screens' local imports stand); s4's `AssociationRead` is structurally a subset of s2's `AssociationDetail` (identical `AssociationUnit` / `AssociationOwner`), so `ownerNameMap` and `useOwnerOptions` type-check unchanged; the dead `levyKeys.association` removed from `levy-types.ts` |

Left where they are, as distinct functions:
- s3 `_levy/levy-api.ts` `useAssociation(id, asOf?)`: the as-of read (`GET /associations/:id?asOf=<period start>`) the levy run needs; a different endpoint variant and key family. Its header now says so.
- s3 `useUserNames()` (returns a lookup function) and s4 `useCompanyUserNames()` (returns the raw query): same `GET /users`, different shapes and keys; not merged.
- s3's `AssociationPicker` (a `Select` in the owner-run controls-card idiom) and s4's `AssociationScope` (a `SearchableSelect` in the report-filters idiom, wrapping the page): two pickers, each following the analogue its screens follow; both now read the one list. Recorded as a round-9 note (one picker idiom for the six flat routes would be a question for the owner, not a change for the integrator).
- s6 `deal-api.ts` reads `GET /associations` and `GET /associations/:id` for party names in the real-estate route; a different section and folder, untouched.

## 4. Gates on the tip

| Gate | Result |
|---|---|
| `npm run guard` | **OK**: 99 changed paths, 97 new files, 2 allowed modifications (`UnitDetailView.tsx` A.2, `SidebarRoutes.tsx` A.1), 0 untracked, no `M`/`D` outside the allowlist |
| `npx tsc --noEmit` | **exit 0, 0 errors** (`tsc1.log`, 69 s) |
| `next build` (`web-b13.mjs build`, `NEXT_PUBLIC_API_URL=http://localhost:4100` baked in) | **exit 0**: "Compiled successfully in 120s", **255 static pages** generated (the base had 239 on the hist branch; 27 new routes, some dynamic), 3 min 39 s wall (`build.log`) |
| NUL-byte scan | 99 changed files (A+M vs `e92d777`), **0 with a NUL byte** |
| lint | not run (decision 18) |
| `harness:compare`, all six roles | section 5 |

## 5. The one full PM comparison

**How it ran.** `batch.sh` under the run slot: `next build`, then the API from `b13-hist-api` (`start-api.sh`: `TS_NODE_PROJECT` exported, `CORS_ORIGIN=http://localhost:3100`, the harness's rate-limiter pass-through hook, mongod 27195 on the baseline's own dbpath, no re-seed), then `next start` on 3100, then `node harness/dom-snapshot.mjs compare --parallel 2` over all six logins (20:25 to 20:40, 15 min; the harness's in-page readiness, not network idle). Logs: `compare-full.log` (12,056 lines), `harness/.compare/report.json` and `diffs/` in the worktree (ignored by git). Then the one permitted re-capture (`recapture.sh`: `compare --keep --parallel 1 --roles admin,manager --only <the 16 patterns>`, 20:45 to 20:52), and the stack stopped both times (`stop.log`, `stop2.log`: "ports still listening: none").

**What the harness said, and why it is not the answer by itself.** The harness replaces each `data-module` element by a `<masked data-module="x">` placeholder and then hashes the page (HARNESS-report section 1 step 6, rule N10). The baseline has no `data-module` element, so every admin page that now carries the three new menu sections (and every platform page that carries the "Modules" section) hashes differently from its baseline by exactly those placeholders, and the harness lists it as DIFFERENT. Its own summary was therefore `identical: 121; unfillable both times: 6; crash-at-baseline now rendering: 10; new pages not in baseline: 27 (informational); DIFFERENT (185)`, exit 1. The diffs it prints are also CRLF-polluted (the baseline files are checked out with CRLF by `core.autocrlf`, the current capture is LF; the hash comparison is from the manifests and unaffected, only the printed diff is).

`classify-diffs.mjs` (in the scripts folder) therefore re-reads every baseline page and its current capture, strips `\r`, removes only the `<masked data-module="…">` / `</masked>` placeholder lines, and compares line by line.

| Pages in the baseline | 322 |
|---|---|
| unfillable both times (seed has no such record) | 6 |
| crash-at-baseline, **now rendering** (the R9-1 pages, must-render) | 10 |
| hash-identical | 121 |
| **masked-only** (identical once the `data-module` placeholders are removed) | **169** (153 admin or manager pages with `assoc,sales,module-access`; 16 platform pages with `platform-modules`) |
| not masked-only on the first run | 16 |
| of those, identical or masked-only on the single re-capture | 10 (`admin/maintenance/[id]`, `manager/maintenance/[id]`, `admin/reports/building-performance`, `admin/reports/maintenance-summary`, `admin/reports/occupancy`, `manager/notifications`, `manager/tenants`, `manager/users`, `manager/users/[userId]`, `manager/users/new`: all were "Loading…" or a spinner where the baseline has the API's deterministic error state, taken inside React Query's retry window under `--parallel 2`; the API answered 500/404 exactly as in the baseline run) |
| **still different after the re-capture** | **6**, listed below |

So **316 of 322 comparable pages are identical apart from the `data-module` masks** (121 + 169 + 10 crash-fixed + the 10 re-captured + 6 unfillable, out of 322), and the 6 that remain are these:

| Page | Element | What it is |
|---|---|---|
| `admin/owners/[id]@first` | `<head>`: `<meta name="next-size-adjust">` and the two `theme-color` `<meta>` swap places | **head order only.** The set of `<meta>`/`<link>` lines is identical (0 diff lines when the head lines are sorted) and the body is identical (0 diff lines outside the head, masks removed). Same on both captures. |
| `admin/owners/[id]@plot-owner` | same | same |
| `admin/reports/communication/sms-delivery` | same | same |
| `manager/pos/products/[productId]/edit` | same | same |
| `admin/reports/meter-readings` | the report card `<div class="rounded-xl border border-slate-200 bg-white p-4 print:hidden">` where the baseline has `<div class="… border-red-200 bg-red-50 … text-red-700">Failed to build meter reading report</div>` | **retry-window readiness flake**, both captures. The page's read, `GET /api/v1/admin/financial/utility-charges/report`, answered **500 three times in each of this run's API logs**, as it did in the baseline run (the baseline shows the final error state); the capture was taken before the last retry resolved. |
| `manager/notifications/sms-logs` | `<p class="text-sm text-slate-600">Loading…</p>` where the baseline has `<p class="text-sm text-red-600">Route not found</p>` | **the same flake HARNESS-report section 4 recorded** on this very page (`GET /api/v1/manager/sms/messages` answers 404 four times with growing pauses; this run's logs show the 404s). Still a flake on the single re-capture at `--parallel 1`. |

None of the six pages renders a file changed by Brief 13: the changed files are `SidebarRoutes.tsx` (its new sections are the masked placeholders, present and masked on these pages), `UnitDetailView.tsx` (the `units/[id]` pages, which compared identical: `admin/units/[id]@flat` and `manager/units/[id]@flat` hash-identical, `@plot` now renders) and the 97 new files under new route folders. The two flakes are harness determinism classes already described in HARNESS-report (the React Query retry window), and the head order is a normalisation gap in the harness (elements inside `<head>` are not order-normalised; attributes are, N14), not a page change.

**Decision taken:** the brief says any non-masked difference stops the push, so `phase-0/screens` was **not** fast-forwarded. The tip is pushed as `origin/spike/b13-integration` @ `9ef20e7` (a fast-forward of `phase-0/screens`), with this evidence, for the orchestrator to move `phase-0/screens` (`git push origin 9ef20e7:phase-0/screens`) or to ask for a normalisation rule for head order and a longer post-error quiet window first.

**Other things the capture found (new pages, informational in the harness):**
- `platform/modules` (S9, row 36) **crashes** with Next's client-exception screen for platform staff. Probed with puppeteer (`probe-modules.mjs`, signed in as `platform.staff@sukaan.test`): `pageerror: Minified React error #185` (maximum update depth exceeded) before any `GET /api/v1/global/entitlements/...` reaches the API. Cause, by reading: `ModuleSwitchPage.tsx:57-64`: `const { data: modules = [] } = useQuery({ ..., enabled: !!companyId })` makes `modules` a new `[]` on every render while no company is chosen, and `useEffect(() => setOn(...), [modules])` then sets state on every render. One-line fix for S9 (a module-level `const NONE: CompanyModule[] = []` as the default, or depending on `data`); not made here (outside the integrator's remit). S9 never saw this page in a browser (decision 19). `C:\dev\sukaan-wt\.b13-int-scripts\platform-modules.png` is the screenshot.
- The five `associations/[id]/…` routes are `UNFILLABLE` for the harness ("no id resolver for associations/[id]"): the harness's `FAMILIES` table has no association family. Nothing to do for Brief 13; a harness follow-up when a baseline for the new modules is wanted.
- All other 22 new pages rendered `ok` for the admin (the flat association routes render their picker when `?association` is absent).

## 6. The component count across all sections (after consolidation)

Files on the tip vs `e92d777`: 97 new (`A`), 2 modified (`M`), 2 new files deleted again by the integration (the s2 and s5 module-access copies).

| Class | Count | What |
|---|---|---|
| **reused** (imported unchanged) | 56 import sources | 41 shared modules under `@/components` (ui: button, label, input, dialog, data-table, data-table-cells, data-table-skeleton, textarea, date-input, select, searchable-select, badge, alert-dialog, checkbox, switch, skeleton, table, card, breadcrumb, currency-icon; business-kit; confirm-action-dialog; cancel-with-reason-dialog; print/PrintRoot, print/useAutoPrint; pdf-html index, generatePdf, useCompanyPdfContext, AssocLevyNoticePdfTemplate) and `@/lib` (api-client, api, format-api-error, admin-toast, portal-link, portal-nav, owner-invoices, money, association-statements, association-levy-documents, occupancy, utils) plus 15 PM route-local modules imported as they are (financial `FinancialFormShell`, `StatCard`, `PaymentMethodSelect`, `CashAndBankAccountSelect`, `types`; owner-invoices `owner-invoice-form-ui`; reports `ReportLayout`, `ReportHeader`, `ReportFilters`, `useReportQuery`, `types`; accounting `report-kit`; units `types`, `floor-utils`, `unit-media`) |
| **extended** | 2 | `SidebarRoutes.tsx` (`SectionType.dataModule?`, decision 14, harness-masked) and `UnitDetailView.tsx` (its local `Section` gains `dataModule?`, plus the History hook call and one conditional `Section`; hist report) |
| **local, following** | 97 files | every new file sits in its route's own folder and its header names the PM file it follows (checked: 97 of 97 carry a `// Follows:` line). By section after consolidation: s2 12, s3 10, s4 24, s5 10, s6 14, s7 18, s9 7, hist 2 |
| **new pattern** | **0** | the two near-misses were resolved the other way: no helper went into a shared folder (section 2), and no new component was written by the integrator (the consolidation only re-pointed imports and re-exported) |

Per-section local-following files (from the section reports, minus the two deleted copies):
- s2 (`associations/`): `page.tsx`, `new/page.tsx`, `[id]/page.tsx`, `[id]/owners/page.tsx`, `_components/List.tsx`, `Column.tsx`, `AssociationDetailView.tsx`, `OwnersList.tsx`, `AssociationForm.tsx`, `EditAssociationDialog.tsx`, `types.ts`, `association-api.ts`.
- s3 (`associations/budgets`, `levy-runs`, `_levy`): `budgets/page.tsx`, `BudgetList.tsx`, `BudgetColumns.tsx`, `levy-runs/page.tsx`, `RunLevies.tsx`, `LevyExclusionDialog.tsx`, `LevyNoticeDialog.tsx`, `DownloadAssocLevyNoticePdfButton.tsx`, `_levy/AssociationPicker.tsx`, `_levy/levy-api.ts`.
- s4 (`associations/[id]/_components` plus the flat pages): 17 components (`AssociationScope`, `AssociationStatementView`, `CorrectLevyPaymentDialog`, `DownloadLevyReceiptPdfButton`, `LevyArrearsPage`, `LevyArrearsPanel`, `LevyPaymentColumns`, `LevyPaymentDetailView`, `LevyPaymentList`, `LevyReceiptDocument`, `LevyReconciliationPage`, `LevyReconciliationPanel`, `LevyRegister`, `RecordLevyPaymentForm`, `ReopenedBadge`, `levy-api.ts`, `levy-types.ts`) and 7 pages (`payments`, `arrears`, `statements`, `reconciliation`, `[id]/levies`, `[id]/levy-payments/record`, `[id]/levy-payments/[paymentId]`).
- s5 (`real-estate/listings`): 4 pages, `List.tsx`, `Column.tsx`, `ListingDetailView.tsx`, `ListingForm.tsx`, `listing-api.ts`, `types.ts`.
- s6 (`real-estate/deals`): 4 pages, `DealList`, `DealColumns`, `DealDetailView`, `OfferForm`, `ReserveDepositForm`, `ProgressRail`, `CorrectDepositDialog`, `HandoverDialog`, `deal-types.ts`, `deal-api.ts`.
- s7 (`real-estate/titles`, `holds`): 4 pages, `TitleUnitList`, `TitleDetailView`, `CompletenessPanel`, `TitleEvidenceUpload`, `TitleLocationDialog`, `AddOwnerDialog`, `CoordinateFields`, `title-types.ts`, `title-api.ts`, `HoldList`, `HoldDetailView`, `ResolveHoldDialog`, `hold-types.ts`, `hold-api.ts`.
- s9 (`module-access`, `global/(pages)/modules`): 2 pages, `ModuleAccessPage`, `module-access-api.ts` (the one helper), `ModuleSwitchPage`, `ModuleReasonDialog`, `modules-api.ts`.
- hist (`units/_components`): `UnitHistoryTable.tsx`, `unit-history-api.ts`.

## 7. Every route now on the tip (27 new `page.tsx`)

Association (admin, `data-module="assoc"` section): `/dashboard/admin/associations`, `/associations/new`, `/associations/[id]`, `/associations/[id]/owners`, `/associations/budgets`, `/associations/levy-runs`, `/associations/payments`, `/associations/arrears`, `/associations/statements`, `/associations/reconciliation` (the six flat routes take `?association=<id>`), `/associations/[id]/levies`, `/associations/[id]/levy-payments/record`, `/associations/[id]/levy-payments/[paymentId]`.

Real Estate (admin, `"sales"`): `/dashboard/admin/real-estate/listings`, `/listings/new`, `/listings/[id]`, `/listings/[id]/edit`, `/real-estate/deals`, `/deals/new`, `/deals/[id]`, `/deals/[id]/reserve`, `/real-estate/titles`, `/titles/[id]`, `/real-estate/holds`, `/holds/[id]`.

Switches: `/dashboard/admin/module-access` (`"module-access"`), `/dashboard/global/modules` (`"platform-modules"`).

Existing page extended: `/dashboard/admin/units/[id]` (History section, `data-module="history"`, only for units with an association or sale role).

## 8. Commits on `spike/b13-integration` (all `abdimalik`, no attribution lines)

See `git log --first-parent e92d777..9ef20e7`: eight merge commits (one per section, in the brief's order) and one consolidation commit, then the fast-forward of `phase-0/screens`.

## 9. Notes and decisions taken (two safe options, the smaller taken)

1. The one module-access helper lives in `module-access/_components` (route-local, s9's file) rather than a new `lib/` file: Appendix B A.1 says the hook is a route-local file and decision 7 makes a shared-folder file a new pattern; the cross-route import follows the sidebar's existing `bulk-bill-api` import.
2. The three section appenders stayed three functions (each section's entries and call kept, as the brief asked); only the gating predicate is shared.
3. s4's `useAssociation` became a re-export rather than an import rewrite in five screens: smaller diff, same single query.
4. s3's as-of read and the two picker idioms were left alone (distinct functions; a single picker idiom is a round-9 question, not an integration change).
5. The comparison ran against the baseline's own seeded database (`.mongo-b13-harness`, seeded 2026-11-10 09:46 by the harness section, same calendar month), not a re-seed, so the data is exactly what the baseline saw.
6. `GlobalRoutes`' marker value is `platform-modules` (s9) where Appendix B wrote `platform`; functionally equal under the mask; left as built, for the owner.

## 10. What is still unverified after this pass (for `docs/DEMO.md`)

Per decision 19, the per-section browser proofs that never ran are not part of this pass: S4's money exercise and flat-page shots, S2's quota-sum refusal, the S5 create/inventory walk, the S9 walk and its refusal, the S6 downward-correction shortfall, the History shots. The demo agent runs the click-through.
