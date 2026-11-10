# Brief 13 section 3: budget and the levy run (report)

Branch `spike/b13-s3` (sukaan-web, worktree `C:\dev\sukaan-wt\b13-s3-web`). API worktree `C:\dev\sukaan-wt\b13-s3-api` at `5ec0066`, run only. Scripts and screenshots: `C:\dev\sukaan-wt\.b13-s3-scripts\` (shots in `shots\`).

## 1. Per screen

Routes follow section 2's flat menu paths (the association is chosen with `?association=<id>` and an in-page picker).

| Screen | Route | Catalogue row | Follows | Endpoints | Screenshot |
|---|---|---|---|---|---|
| Budgets (list, add, cancel with reason) | `/dashboard/admin/associations/budgets?association=<id>` | 5 | `financial/expense-categories/_components/List.tsx` and `Column.tsx` | `GET/POST /assoc/associations/:id/budgets`, `POST .../budgets/:budgetId/cancel`, `GET /associations/:id`, `GET /associations`, `GET /users` | `shots\31-budgets.png`, `01-budgets.png`, `04-budget-dialog.png`, `06-budgets-after.png`, `30-budgets-choose-association.png` |
| Run levies (inputs, confirm, result, last result) | `/dashboard/admin/associations/levy-runs?association=<id>&month=yyyy-MM` | 6, 7, 8 | `financial/owner-invoices/_components/GenerateOwnerInvoices.tsx` (owner run wins, ruling 4) | `POST /assoc/associations/:id/levy-runs` (period only), `GET .../levies?periodStart`, `GET .../levy-exclusions?periodStart`, `GET /associations/:id?asOf`, `GET /associations/:id/period-owners`, `GET /associations/:id/statement`, `GET /users` | `07`, `15`, `17` (before), `18` (confirm), `19` (result), `20`, `32` (after), `14` (issued October) |
| Record an exclusion | dialog on the run screen | 9 | `components/cancel-with-reason-dialog.tsx` plus `BulkAssignUnitsDialog` multi-select | `POST .../levy-exclusions` | `08`, `16` |
| Levy notice print | dialog opened by "Notice" on each levy row | 10 | `InvoiceDetailView.tsx` Print and Download PDF, template `components/pdf-html/AssocLevyNoticePdfTemplate.tsx` (Brief 9, unchanged) | `GET .../levies/:levyId/notice` | `21`, `33`, `22-...print-media` |

Row 7 (residual and who carried it): shown in three places, all from the API. The run result dialog lists `run.residualHistory.units` in award order with the owners from `residualHistory.owners`, and the unit's cents from `run.unitAllocations`. The page keeps a "Rounding cent: who carried it" card and a "Carried the cent" chip (a filter, like the analogue's status chips), and per-row lines under the amount ("Unit took 1 residual cent", "Owner carried n cent(s)") from the levies' `unitResidualMinor` and `residualMinor`. Unit numbers come from `GET /associations/:id?asOf=<period start>`, owner names from its `owners[]`.

Rows 8 and 9 (excluded unit): the roster row carries an amber "Excluded" pill, the reason under it (`text-[11px]`), "Recorded by {user} on {date}" (user name from `GET /users`), and "Shortfall {amount}" from the statement's shortfall line (or from `run.exclusions` after the run). The result dialog repeats it in an amber list. The exclusion dialog lists only units the period-owners read marks as having no owner on some day.

Money: nothing is computed in the browser. Cents are only converted for display (`minorToMajor`, `formatMoney`) and parsed on input (`Math.round(n * 100)`). Quotas use the existing one-decimal `formatPercent` and the association's `quotaSum` (R9-12). Dates use the owner-invoice UTC-day formatters (R9-13).

## 2. Component count

- reused (imported unchanged): `ConfirmActionDialog`, `CancelWithReasonDialog`, `DataTable`, `DataTableSkeleton`, `StatusPill` (ui/data-table-cells), `ActionIconBtn`, `dataTableActionsColumn`, `dataTableIndexColumn`, `NaCell`, `numericColMeta`, `Button`, `Input`, `Label`, `Textarea`, `Select*`, `Dialog*`, `Checkbox`, `Skeleton`, `PrintRoot`, `MonthPicker` (owner-invoices `owner-invoice-form-ui`), `AssocLevyNoticePdfTemplate`, `useCompanyPdfContext`, `generatePdfFromElement`, `formatPercent`, the owner-invoice date formatters, `formatMoney`, `minorToMajor`.
- extended: none.
- local-following (new files, each naming its analogue in its header):
  - `associations/budgets/page.tsx` (expense-categories page)
  - `associations/budgets/_components/BudgetList.tsx` (expense-categories `List.tsx`)
  - `associations/budgets/_components/BudgetColumns.tsx` (expense-categories `Column.tsx`)
  - `associations/levy-runs/page.tsx` (owner-invoices `generate/page.tsx`)
  - `associations/levy-runs/_components/RunLevies.tsx` (`GenerateOwnerInvoices.tsx`)
  - `associations/levy-runs/_components/LevyExclusionDialog.tsx` (`CancelWithReasonDialog` and `BulkAssignUnitsDialog`)
  - `associations/levy-runs/_components/LevyNoticeDialog.tsx` (`InvoiceDetailView` print and preview)
  - `associations/levy-runs/_components/DownloadAssocLevyNoticePdfButton.tsx` (`DownloadAssocOwnerStatementPdfButton`)
  - `associations/_levy/AssociationPicker.tsx` (controls-card Select of `GenerateOwnerInvoices`) **overlaps section 2's picker; reconcile at integration**
  - `associations/_levy/levy-api.ts` (`lib/owner-invoices.ts` endpoint constants and keys) **overlaps section 2's association API helper**
- new patterns: **0**.

Existing files modified: none (`git diff --name-status origin/phase-0/screens` shows only added files).

## 3. Refusals exercised (wording as shown on screen, red toast through `adminToast`)

- Cancel a budget with a short reason: "Cancel failed / Say why the budget is cancelled (at least 10 characters)".
- Cancel a budget that has been levied: "Cancel failed / Levies were issued against this budget (the run for 2026-10-01 to 2026-10-31, ISSUED): it can no longer be cancelled".
- Add an overlapping budget: "Error / This budget's period overlaps the association's budget for 2026-11-01 to 2026-11-30; owners would be billed twice for the same days".
- Exclusion with a short reason: "Exclusion failed / Give a reason for the exclusion (at least 10 characters)".
- Not exercisable through the screen: "an exclusion can only be recorded before the run" (after a run the dialog finds no unit to offer once all unowned units are excluded; in the seed run only one unit was unowned) and "Unit ... has an Owner on every day" (the dialog offers only unowned units). Both remain API sentences in the catalogue.
- The run's button is disabled with a blocker text ("There is no budget for this period", "This period's levies were already issued"), as the owner run does, so the budget-missing and run-overlap refusals are prevented on screen rather than shown.

## 4. Round 9

Defaults applied: R9-3 (inputs before the confirm, nothing computed in the browser), R9-4 (names from `GET /users`), R9-11 (no API money sentence is printed beside web figures on these screens), R9-12 (one-decimal percent and the `quotaSum` total), R9-13 (owner-invoice UTC formatters), R9-2 not touched.

New candidates:
- **R9-21. `residualHistory` is returned only by the run POST.** There is no read of a past run. After a reload the screen can show who carried the cent only from the levies' `unitResidualMinor` and `residualMinor` (no award order, and the owner level only when it is on a levy). Options: (a) a GET for a levy run (not allowed this run), (b) as built. Default applied: (b).
- **R9-22. Seed or data note, not a question.** In the December run the history lists unit 301 as carrying a cent although the budget (5,000.00) and quotas divide exactly; the screen shows what the API returns ("took a cent"). Worth the owner's committee understanding: it follows the excluded unit's days.
- **R9-23. Page-level run record.** "Last result" survives only in the browser session.
- The PDF template prints dates with `formatPdfDate` (local day), the R9-13 trap; not changed (Brief 9 file).
- Puppeteer typing into any Radix dialog fails in this headless environment (also on the untouched expense-categories dialog), so dialog fields were filled with the native value setter and an input event.

## 5. Evidence

See the end of this file, filled in at completion.

### Evidence (final)

- `tsc --noEmit`: exit 0 (after clearing stale `.next` types). `next build`: exit 0. Lint: plain `next lint` and eslint fail at baseline with the legacy config, so the new files were linted with section 2's flat config (`.b13-s2-scripts\eslint.flat.mjs`, copied to `.b13-s3-scripts\eslint.flat.mjs` with `file://` imports): exit 0, no problems.
- Guard: `harness:compare`/`npm run guard` not on this branch; manual `git diff --name-status origin/phase-0/screens` shows only `A` entries (no `M` or `D`).
- Harness: done-pending-harness (not run; no existing file was touched).
- Browser pass (puppeteer, `ahmed@gmail.com`, seeded API on 4202, web 3202): every screen and every refusal in section 3 was exercised; screenshots are in `C:\dev\sukaan-wt\.b13-s3-scripts\shots\`. The old-route shots (01 to 22) were taken at `[id]/budgets` and `[id]/levy-run` before section 2 fixed the flat paths; `30` to `33` were re-taken at the final flat routes. The page content is unchanged apart from the picker.
- Commits on `spike/b13-s3`: `cf323cc`, `e1b22f3`. Pushed.
- Data note: for the December run I ended unit 304's ownership at 2026-12-01 through the existing `PUT /ownerships/:id` on my own local database, to create an unowned unit for the exclusion.
- Menu paths for the orchestrator: `/dashboard/admin/associations/budgets` and `/dashboard/admin/associations/levy-runs` (both take `?association=<id>`; levy-runs also `&month=yyyy-MM`). Back links go to section 2's `/dashboard/admin/associations/<id>`.
- Run on a loaded machine: API with `CORS_ORIGIN=http://localhost:3202`; servers and mongod stopped, ports 27202, 4202, 3202 confirmed closed; run slot released.
