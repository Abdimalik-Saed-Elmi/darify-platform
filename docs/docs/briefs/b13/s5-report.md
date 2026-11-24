# Brief 13 section 5: real estate listings (report)

Branch `spike/b13-s5` (web worktree `C:\dev\sukaan-wt\b13-s5-web`), pushed, tip `931479f` (my commit `06418cc` plus a normal merge of `origin/phase-0/screens` @ `e92d777`). API worktree `C:\dev\sukaan-wt\b13-s5-api` (only run, never edited). Scripts and shots: `C:\dev\sukaan-wt\.b13-s5-scripts\`.

**Status: built and gated, click-through PARTLY done.** The last walk (list, detail, edit and the frozen-price refusal) ran and is shot. The create, inventory refusal, rented-and-listed, edit and state-change steps are written (`walk.mjs`, fixed after a first failed run) but not yet run: the run slot has been held since 17:21:31 by a lock with no process behind it (see Blockers).

## Per screen

| Route | Row | Follows | Endpoints | Screenshot |
|---|---|---|---|---|
| `/dashboard/admin/real-estate/listings` | 19 | `units/page.tsx`, `units/_components/List.tsx`, `Column.tsx` | `GET /admin/sales/listings` (all pages of 100), `GET /admin/units` (unit label, R9-9 b) | `shots/01-listings-list.png` |
| `/dashboard/admin/real-estate/listings/[id]` | 20 | `units/[id]/page.tsx`, `UnitDetailView.tsx` | `GET /sales/listings/:id`, `GET /units/:id`, `POST /sales/listings/:id/state` | `shots/02-detail-sold.png`, `03-detail-under-offer.png` |
| `/dashboard/admin/real-estate/listings/new` | 21 | `financial/expenses/new/page.tsx`, `ExpenseForm.tsx` | `POST /sales/listings`, `GET /sales/units/:id/inventory-items`, `POST /sales/units/:id/inventory-item` | `06`..`09` (pending run) |
| `/dashboard/admin/real-estate/listings/[id]/edit` | 21 | `expenses/[id]/edit/page.tsx` | `PATCH /sales/listings/:id` | `shots/04-edit-form.png`, `05-edit-refusal.png` |
| Menu "Real Estate" (Listings, Deals, Titles, Holds) | 39 | section 2's Association section | `GET /admin/module-access` | visible in every shot (sidebar) |

Menu: top-level section `Real Estate`, `dataModule: "sales"`, ids 820-823, paths exactly as fixed. `SectionType.dataModule` and the `data-module={section.dataModule}` wrapper are copied identically from section 2; the new function is `withRealEstateSection`, applied after the flag like section 2's. Expect a textual merge conflict in `SidebarRoutes.tsx` (imports, the function block, and the call line); resolve by keeping both sections and both calls. Deals, Titles, Holds link to sections 6 and 7 (404 until they merge).

Rented and listed: the detail shows `possession` and `tenancyEndsOn` straight from the listing read (state pill beside a possession pill, a Possession section, a StatTile), plus the unit's own occupancy from `GET /units/:id`. Neither screen imports the other module. The seed has no tenanted listing, so the walk creates one on a rented Hodan Towers unit (pending run).

## Component count

- reused: `DataTable`, `DataTableSkeleton`, `data-table-cells` (ActionIconBtn, StackedCell, StatusPill, NaCell, column helpers), `FinancialFormShell`, `ConfirmActionDialog`, `SearchableSelect`, `DateInput`, `Input`, `Label`, `Textarea`, `Select`, `Button`, `Badge`, `CurrencyIcon`, `fetchAllUnits`, `minorToMajor`, `formatMoney`, `formatOwnerInvoiceDate`, `unit-media.formatSize`, `units/types`.
- extended: `SidebarRoutes.tsx` (the one named extension plus a section; guard OK).
- local-following (all under `app/dashboard/admin/real-estate/listings/`): `page.tsx` (units/page), `new/page.tsx`, `[id]/page.tsx`, `[id]/edit/page.tsx`, `_components/List.tsx` (units List, StatCard copied), `Column.tsx` (units Column), `ListingDetailView.tsx` (UnitDetailView; Section, DetailRow, StatTile copied), `ListingForm.tsx` (ExpenseForm), `listing-api.ts` (bulk-bill-api.ts), `types.ts` (units types.ts), `module-access-api.ts` (local copy of section 2's, plus `useSalesUse`).
- new patterns: none.

## Refusals

- Exercised: price change on a frozen listing, toast "Error / The asking price cannot change while the listing is UNDER_OFFER." (`shots/05-edit-refusal.png`; the form sends the price only when changed).
- Pending the run: "This unit is not in sales inventory. Add it to sales inventory first." (new form, step one skipped). A bad transition ("A listing cannot move from LISTED to LISTED.") is shown from the API only; no button offers it.
- A listing under offer or sold shows no state buttons (the deal moves it).

## Round 9

Applied: R9-9 (b), a second read of `GET /units` for the unit label; R9-11 (a) not needed (the API's `askingPrice` string is not shown, the web formats cents); R9-13 (a), UTC days through `formatOwnerInvoiceDate` for `availableFrom`, `tenancyEndsOn` and timestamps; R9-18 hide, `read_only` removes New, Edit and state buttons via `useSalesUse`.

Decisions to record (RUN-DECISIONS): listing state tones: Draft slate, Listed sky (owner-invoice "partially paid" sky), Under offer amber, Withdrawn slate, Sold emerald; possession tones: vacant emerald, subject to tenancy amber, not known slate. All tones already exist in the app.

New candidates: (1) the inventory step is a button on the new-listing form ("Add to sales inventory", an outline button in an amber note) because row 21 says two steps but names no analogue for the first; (2) a plot has no building, so the unit column shows "Floor n" alone; (3) the StatTile "Possession" value truncates ("Vacant posses...") because the copied StatTile truncates; the units view never had a value this long.

## Evidence

- tsc: green (0 errors, `tsc2.log`), run on my commit before the merge of `e92d777`.
- `next build`: green (exit 0, `build2.log`), same tree.
- lint: `next lint` and plain eslint fail at baseline; I used the `eslint-config-next` flat config (`eslint.config.mjs`, file:// URLs). 0 findings in `app/dashboard/admin/real-estate`; `SidebarRoutes.tsx` has one pre-existing warning (`Layers` unused). The other 23 problems are in untouched sidebar files.
- guard: `npm run guard` OK after the merge (11 new files, 1 allowed modification).
- harness:compare: not run, per the coordinator (the integrator runs it).
- Browser: first run of the walk got through list, both details, edit form and the refusal, no page errors apart from a dashboard hydration clock mismatch that is not mine. The rest is pending.
- Re-run after the merge: tsc and build were not repeated on the merged tree (the merge only added harness files and the R9-1 null guards).

## Blockers and process notes

- The run slot dir `.b13-run-slot` has existed since 17:21:31 with no node, mongod or running batch behind it (s6's `batch.log` is empty, so it is queued too). My queued job is `.b13-s5-scripts\batch3.sh` (start stack, walk, stop; the seed is already reset in `.mongo-b13-s5`). If the lock is stale, remove it and run `bash batch3.sh`, then `bash stop.sh` and confirm 4205, 3205, 27205 are closed. At my last check nothing of mine was running and the ports were closed.
- Lost time: the `node_modules` copy started from a shell that was killed, so my first batch ran with no modules and had to be redone. A command line of mine that killed processes by pattern was refused by the permission layer; I did not retry it.
- Commits: only `06418cc` (named files) and the merge `931479f`; no attribution line.
