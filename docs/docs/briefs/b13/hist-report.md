# Brief 13 section 8: the unit History section (catalogue rows 34 and 35, run decision 3)

**Date:** 2026-11-10. **Branch:** sukaan-web `spike/b13-hist` from `origin/phase-0/screens` @ `e92d777`. **API:** sukaan-api `spike/b12-demo` @ `5ec0066` (detached worktree `C:\dev\sukaan-wt\b13-hist-api`, never edited). **Ports:** mongod 27211 (`C:\dev\sukaan-wt\.mongo-b13-hist`), API 4211, web 3211. **Scripts and logs:** `C:\dev\sukaan-wt\.b13-hist-scripts\`.

## 1. The screen

| Route | Row | Follows | Endpoints | Screenshot |
|---|---|---|---|---|
| `/dashboard/admin/units/[id]` (the existing unit page; a "History" `Section` is added after the detail grid and before the photo gallery) | 34, 35 | Row 34: the conditional "Payment History" `Section` of `financial/invoices/_components/InvoiceDetailView.tsx:540-579`, adapted to `UnitDetailView`'s own `Section` (`:78-132`). Row 35: the History table of `inventory/_components/StockHistorySection.tsx:77-191` (Date, What badge from a `TYPE_LABEL` / `TYPE_CLASS` map, Details, By; "Nothing recorded yet."). | `GET /api/v1/admin/units/:id` (unchanged, the page's own) and `GET /api/v1/admin/units/:unitId/history` (new read, existing endpoint) | `C:\dev\sukaan-wt\.b13-hist-scripts\shots\01-plot-14-sold-handed-over.png`, `02-association-flat.png`, `03-rental-only-unit.png` (absent), `04-manager-unit-page.png` (absent); `*-section.png` are the section alone; `*.history.json` the API read |

**What it renders.** One table of every Unit Event the history read returns, newest first (the analogue's order): **Date** (`formatUnitDate`, the unit page's own formatter, used by its Timeline section), **What** (an outline `Badge` labelled in business language: Ownership began / ended, Leased, Lease terminated / renewed, Correction, Title evidence recorded, Double-sale hold raised / resolved; a role event names its role: Mandate began / ended for the PM role, Joined / Left Association, Added to / Taken out of sales inventory), **Details** (the API's own `text` sentence, unmodified; an event that belongs to a handover adds a small line "Handover from Real Estate to Property Management, {date}"), **By** (blank, see R9-4). The `Section` header carries the `History` icon, the description "{n} event(s) recorded" and the count badge, as the Payment History section does.

**When it renders.** Only when `roles[]` of the history read contains a role of module `assoc` or `sales` (open or ended: Plot 14's sales role was detached by the handover and the section still shows). Nothing is rendered while the read is loading, on error (the manager portal rewrites the path to `/api/v1/manager/...`, which has no history route and answers 404: nothing renders there, decision 4), or for a unit whose only roles are PM. So every rental-only unit page is byte-identical to today's. The hook is called unconditionally at the top of the view (hooks rule), so each unit page makes one extra `GET .../history`; nothing of it reaches the DOM unless the condition holds.

**`data-module="history"`.** The local `Section` gained an optional `dataModule?: string` prop, emitted as `data-module` on its `<section>`; React omits the attribute when the prop is undefined, so the eight existing `Section` usages on the page render identically (harness-proven below). Only the History section sets it. No other element carries the attribute.

## 2. Component count

| File | Class | Analogue |
|---|---|---|
| `app/dashboard/admin/units/_components/UnitDetailView.tsx` (edited, allowlisted A.2) | **extended**: local `Section` gains `dataModule?`; a hook call and one conditional `<Section>` block added | its own `Section`; `InvoiceDetailView.tsx:540-579` for the conditional block |
| `app/dashboard/admin/units/_components/unit-history-api.ts` (new) | **local-following** | `inventory/_components/stock-item-api.ts` (path builder, query key) and `utilities/bulk-bills/_components/bulk-bill-api.ts` (the `useQuery` hook); types kept here because `units/_components/types.ts` is allowlisted for R9-1 guards only |
| `app/dashboard/admin/units/_components/UnitHistoryTable.tsx` (new) | **local-following** | `inventory/_components/StockHistorySection.tsx:17-37, 99-191` (label and class maps, table markup, empty state) |
| `Badge` (`components/ui/badge`), `History` icon (lucide), `apiFetch`, `formatApiError`, `useQuery`, `formatUnitDate` | **reused** | imported unchanged |

**New patterns: 0.** New files: 2, both route-local with a header comment naming their analogue. Shared folders untouched.

## 3. Refusals

None: the section is read-only and the rows name no refusal. A 404 or 500 from the history read renders nothing (constraint A.2), which is the one place this screen departs from the analogue's red error line, on purpose.

## 4. Round 9

- **R9-4 (default (b)) applied.** The history event carries no user at all (`id, occurredOn, type, module, sourceKind, sourceRef, text, handover`), so By is "—" on every row, as `StockHistorySection` shows a row with no user. `authorisedByPersonId` stays the gap. The handover's `saleRef` is a deal id and is not shown (ruling 6); its `from` / `to` are module codes and are shown as the module names from `CONTEXT.md`.
- **R9-17 (default (a)) applied.** Association and Real Estate entries show as the API returns them, whatever the switch; nothing in the section reads the company's module state. (The section message's parenthesis, "that module's data is not reachable", is Brief 13 section 9's wording; R9-17's recorded default is the opposite and rests on ADR-008 "Unit History stays complete". The default was followed; the owner can overturn it.)
- **R9-1.** Plot 14's page renders only because of the R9-1 guards already on `phase-0/screens`; nothing further was needed.
- **No new candidate.** Every datum shown comes from the history read.

## 5. Decisions (two safe options, the smaller taken; for `RUN-DECISIONS.md` if the orchestrator agrees)

1. **Order: newest first**, as the analogue table (`StockHistorySection` docblock); the API returns oldest first. The alternative (API order) was the other safe option.
2. **Placement: full width after the detail grid, before the photo gallery**, the page's own conditional-Section slot (`{gallery.length > 0 && <Section …>}`), rather than inside the two-thirds column where the invoice puts Payment History; a four-column table wants the width.
3. **Tones** from pattern 14's meanings: emerald for a beginning (ownership began, leased, renewed, role attached), slate for an end (ownership ended, lease terminated, role detached, hold resolved, title evidence recorded), amber for Correction, rose for a double-sale hold raised.
4. **Badge wording for role events** uses `CONTEXT.md`'s words where it has them (Mandate began / ended; Joined / Left Association) and the API's own audit words for the sales role ("Unit added to sales inventory" / "taken out of sales inventory", `sales.controller.ts:81,98`); "Listed" and "Sold" were not used because the sales role is the inventory entry, not the listing or the deal.
5. **The marker is a prop on the local `Section`**, not a wrapper `div`, mirroring re-check N3's `dataModule` on `SectionType`.

## 6. Evidence

**Commits (sukaan-web `spike/b13-hist`, by abdimalik, no attribution lines):** `dbba1b1` "Brief 13 decision 3: History section on the unit page (rows 34, 35)", three files, pushed. NUL-byte scan of the three files: 0 bytes.

| Gate | Result |
|---|---|
| `npm run guard` | **green**: 1 allowed modification (`UnitDetailView.tsx`, Appendix B A.2), 2 new files, nothing else |
| `tsc --noEmit` | **green** (`tsc exit 0`, `.b13-hist-scripts\tsc.log`) |
| `next build` (`web-b13.mjs build`, `NEXT_PUBLIC_API_URL=http://localhost:4211` baked in) | **green** (`build exit 0`, 239 static pages, `build.log`; the build sits in `b13-hist-web\.next`) |
| lint | not run: `next lint` is gone in Next 16 and `npx eslint` crashes on the unchanged tree (HARNESS-report section 4, a repository defect) |
| seed, API, web, screenshots, `harness:compare` | **not run.** The batch took the run slot at 17:21, passed prisma generate, tsc and the build, and the seed failed at 17:27 (`reset exit 1`): `ts-node` run from the API worktree on a script outside it did not pick up the API's `tsconfig.json` (TS5109, `module` NodeNext vs `moduleResolution`). The batch then waited on the API's health check with no bound and was stopped by Claude Code's memory reaper while idle; the slot was released. Fixed since: `reset.sh` and `start-api.sh` export `TS_NODE_PROJECT=<api>/tsconfig.json` (verified with `--showConfig`: commonjs/node10), every wait in `batch.sh` is bounded and a failed seed or start exits and releases the slot, and `SKIP_BUILD=1` reuses the green build. Not restarted on my own: the reaper note says to restart only when asked. |

**To finish the proof (one command, inside the slot, about 15 minutes for the unit pages plus 35 to 55 for the full compare):** `cd C:\dev\sukaan-wt\.b13-hist-scripts && SKIP_BUILD=1 FULL=1 bash batch.sh > batch.log 2>&1`. It writes `shoot.log` and `shots\*.png` / `*.history.json` (Plot 14 with the section, a Waberi Heights flat with it, 101 Hodan Towers without it, the manager page without it), `compare-units.log` (`--roles admin,manager,owner,plotOwner --only units,my-unit`) and `compare-full.log`, then stops web, API and mongod and releases the slot. Ports 27211, 4211 and 3211 are closed now; `C:\dev\sukaan-wt\.mongo-b13-hist` was never created.

**Why the harness result is expected to be identical.** The baseline's `units/[id]@flat` (admin and manager) is 101 Hodan Towers, a rental-only unit, so the rental-only path is compared exactly; `@plot` is Plot 14, crash-at-baseline, so it is a must-render check; every PM `Section` renders without the attribute because `dataModule` is undefined; the only element that differs on a unit with an association or sale role is the one carrying `data-module="history"`, which the harness masks (N10).

## 7. What the brief got wrong

- The section message's gloss on R9-17 ("ADR-008: that module's data is not reachable") is the opposite of R9-17's recorded default (a), which rests on ADR-008's "Unit History stays complete". The default was built.
- The By column cannot be filled on any row: the history read returns no user id at all, not merely no `authorisedByPersonId`. R9-4's "where the event has a user" never holds here.
- The harness's own API scripts cannot be copied to a folder and run from another worktree as HARNESS-report section 1 describes without `TS_NODE_PROJECT` (or `--cwdMode`): `ts-node` resolves `tsconfig.json` from the script's folder, not the cwd.
- A section's batch must bound every wait: an unbounded `until curl` held the run slot for two hours on a failed seed.
