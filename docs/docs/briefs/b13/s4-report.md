# Brief 13 section 4 report (s4): payments, arrears, statements, reconciliation

Status: screens built, committed and pushed (head `d0896dd`). The batch run was NOT executed: it queued for the run slot for over 30 minutes and I cancelled it (nothing of mine is running; ports 27203/4203/3203 closed; I never held the slot at release time). Heavy evidence (browser click-through of statement, reconciliation and levies pages, the money exercise, `next build`) is **queued behind the single run slot** (script `C:\dev\sukaan-wt\.b13-s4-scripts\batch.sh`); see "Evidence" for what is already proven and what is pending. Harness: pending (done-pending-harness).

Web worktree `C:\dev\sukaan-wt\b13-s4-web`, branch `spike/b13-s4` (pushed). API worktree `C:\dev\sukaan-wt\b13-s4-api` (detached at `origin/spike/b12-demo`, never edited). Ports 27203 / 4203 / 3203, all stopped now.

## 1. Screens (all under `app/dashboard/admin/associations/`, new files only; `SidebarRoutes.tsx` untouched)

**Menu routes, per section 2's message (flat, `?association=<id>`, in-page picker `AssociationScope`):**
`/dashboard/admin/associations/payments`, `/arrears`, `/statements` (the association's own statement, row 15, with a button to the existing owner-statement report), `/reconciliation`.
**Id routes (record, receipt, levies):** `/dashboard/admin/associations/[id]/levy-payments/record`, `/dashboard/admin/associations/[id]/levy-payments/[paymentId]` (`?print=1`), `/dashboard/admin/associations/[id]/levies`.
The route column below shows the first layout; the four list screens now live at the flat paths (same components, in `[id]/_components/`).

Association id in the demo: `6af2c7029b48b7bd14540595` (Waberi Heights Owners' Association).

| Route (exact) | Row | Follows | Endpoints (under `/api/v1/admin`) | Screenshot |
|---|---|---|---|---|
| `associations/[id]/levy-payments` | 11 | `financial/payments/_components/List.tsx`, `Column.tsx` | `GET associations/:id/levy-payments`, `GET associations/:id`, `GET financial/payment-methods`, `POST associations/:id/levy-payments/:pid/correct` (cancel) | `shots\01-levy-payments.png` |
| `associations/[id]/levy-payments/record` | 11 | `RecordPaymentForm.tsx` in `FinancialFormShell` | `POST associations/:id/levy-payments`, `GET associations/:id`, `GET financial/payment-methods` | `shots\02-record-payment.png` |
| `associations/[id]/levy-payments/[paymentId]` (`?print=1` auto-prints) | 11, 12, 18 | `payments/[id]/page.tsx`, `PaymentDetailView.tsx`, `PaymentReceiptDocument.tsx` | `GET .../levy-payments`, `GET .../levy-payments/:pid/receipt`, `GET assoc/associations/:id/levies`, `POST .../correct` (cancel, and correct with replacement) | `shots\03-payment-receipt.png` |
| `associations/[id]/arrears` | 13 | `accounting/_components/TenantReceivablePanel.tsx` | `GET associations/:id/arrears?asOf=` | `shots\04-arrears.png` |
| `associations/[id]/statement` | 15 | `reports/association-owner-statement/page.tsx` (ReportLayout, ReportHeader, ReportFilters, dark card) | `GET associations/:id/statement?from=&to=`, `GET users` | `shots\05-statement.png` (earlier run was CORS-blocked; clean one pending) |
| `associations/[id]/reconciliation` | 17 | `accounting/account-balances/page.tsx` HealthCheckPanel, `BalancedPill` | `GET/POST associations/:id/reconciliations`, `GET .../reconciliations/unresolved` | pending |
| `associations/[id]/levies` | 18 | payments list + `InvoiceStatusDisplay` secondary badge | `GET assoc/associations/:id/levies` | pending |

Row 14: **not built, linked.** `reports/association-owner-statement` is untouched; arrears owner names, the statement's summary card link to it. It takes ids typed by hand and reads no query string, so a link cannot prefill it (see Round 9 candidate C3). Row 16 deferred (R9-5), not built.

Receipt print/PDF: the Brief 9 `AssocLevyReceiptPdfTemplate` is used unchanged (screen preview, `PrintRoot` print, local download button). The receipt preview rendered correctly in `03-payment-receipt.png` (association named in header, block and footer).

## 2. Component count

Reused (unchanged imports): `DataTable` + cells, `DataTableSkeleton`, `CancelWithReasonDialog`, `FinancialFormShell`, `PaymentMethodSelect`, `StatCard` (financial), `PrintRoot`, `useAutoPrint`, `useCompanyPdfContext`, `generatePdf` helpers, `AssocLevyReceiptPdfTemplate`, `ReportLayout`, `ReportHeader`, `ReportFilters`, `useDateRangeFilters`, business-kit (`StatTile`, `Section`, `StatusPill`, `EmptyState`, `SearchField`, table tokens), report-kit `BalancedPill`, shadcn `AlertDialog`, `Dialog`, `DateInput`, `SearchableSelect`, `Switch`, `lib/owner-invoices` date formatters, `lib/association-statements` `minorToMajor`, `CANCELLED_TONE`.

Extended: none. Existing files modified: none (`git diff --name-status origin/phase-0/screens` shows only `A`).

Local, following (all in `associations/[id]/_components/`, each with a `// Follows:` header):
- `LevyPaymentList.tsx` (payments `List.tsx`), `LevyPaymentColumns.tsx` (`Column.tsx`)
- `RecordLevyPaymentForm.tsx` (`RecordPaymentForm.tsx`)
- `LevyPaymentDetailView.tsx` (`PaymentDetailView.tsx`; local `Section`/`DetailRow` copies as catalogue finding 3)
- `LevyReceiptDocument.tsx` (`PaymentReceiptDocument.tsx`)
- `DownloadLevyReceiptPdfButton.tsx` (`DownloadAssocOwnerStatementPdfButton.tsx`)
- `CorrectLevyPaymentDialog.tsx` (`cancel-with-reason-dialog.tsx`, ruling 3)
- `LevyArrearsPanel.tsx` (`TenantReceivablePanel.tsx`)
- `AssociationStatementView.tsx` (`association-owner-statement/page.tsx`)
- `LevyReconciliationPanel.tsx` (`account-balances` HealthCheckPanel; not exported there, so copied)
- `LevyRegister.tsx` (payments list)
- `ReopenedBadge.tsx` (`InvoiceStatusDisplay.tsx` secondary badge)
- `levy-types.ts`, `levy-api.ts` (route-local `types.ts` / `*-api.ts`, per pattern 24)
- seven `page.tsx` wrappers.

New patterns: **0** (see candidates below for things that came close).

Shared-helper overlap note: I keep `levy-types.ts`/`levy-api.ts` prefixed `levy-` so they cannot collide with section 2's `types.ts` in the same `[id]/_components` folder. Possible overlap with section 3: the `levies` register (row 18 needs a vehicle for the marker). If section 3 builds a levies page at the same path, keep one.

## 3. Refusals
To be captured by the pending money exercise (`exercise.mjs`): over-payment ("Payment exceeds what the levies still owe (x)", shown by the standard red toast titled "Error" with the API sentence) and a second cancellation ("This levy payment is already cancelled", toast "Cancel failed"). Screenshots land in `shots\10-refusal-overpayment.png` and `16-refusal-already-cancelled.png`. Wording is the API's own, not reworded.

## 4. Round 9
Defaults applied: R9-2 (owner names from the association read, not ids; a levy whose owner has since left shows "—"), R9-4 (recorder names from `GET /users`), R9-11 (API sentences, e.g. the reconciliation identity and check lines, shown as written beside web-formatted figures), R9-13 (owner-invoice formatters read the UTC day), R9-3 not touched.

New candidates:
- C1. The association's Cash & Bank account has no name anywhere an endpoint returns it (`GET /financial/accounts` omits it; the association read gives `moneyAccountId` only). The payments list shows Method instead of the rent list's "Method / Acct", and detail/record state "the association's own Cash & Bank Account" (the API refuses any other, so this is true, not invented). 
- C2. The levies list carries no paid/outstanding per levy, so the register shows the reopened mark but no primary Paid/Unpaid status (one notice call per levy would be N+1). Likewise owner and unit names for past owners are unresolved.
- C3. The existing owner-statement report cannot be deep-linked (ids typed by hand, no query read). Either allowlist item 4 (read `?associationId&personId`) or build the in-menu successor.
- C4. Payment allocation to chosen levies (`levyIds`) is supported by the API but the record form always applies oldest-due-first (no precedent for a levy multi-select inside a payment form).
- C5. Arrears "Send reminders" and the reconciliation "resolve a mismatch" endpoints exist; neither is in rows 11-18 so neither is built. Unresolved mismatches are counted in a banner only.
- C6. `npm run lint` is `next lint`, which Next 16 no longer has; the repo script fails on the baseline. I linted with ESLint 9 and `eslint-config-next` directly (config in my scripts folder), clean.
- Operational: the API's CORS whitelist only has `localhost:3000`; section runs on other ports need `CORS_ORIGIN` set (I did, in `env.sh`).

Where I deviated knowingly: no money sums in the browser. The payments list stat cards are counts only (the rent list sums); arrears tiles, bar and totals row use the API's `totals`, so the totals row always covers all owners even when the table is filtered (it says so). The reconciliation shows each term's previous value beside the current one and marks "Changed" (comparison, no arithmetic) to answer "which term moved".

## 5. Evidence
- tsc: clean on the first version of the code (whole app); re-run queued in the batch after the final small edits.
- eslint (direct, see C6): clean on `app/dashboard/admin/associations`; re-run queued.
- Guard (manual): `git diff --name-status origin/phase-0/screens` shows only `A` entries, none `M`/`D`. NUL-byte scan of the new files: none.
- Browser (puppeteer, ahmed@gmail.com, seeded demo): payments list, record form, receipt detail (with receipt preview) and arrears rendered with real data (screenshots above). Statement, reconciliation, levies and the money exercise: queued.
- `next build`: queued.
- Harness: not run (not landed on my base); done-pending-harness.
- Commits on `spike/b13-s4`: `19a74cc` (screens), plus a follow-up commit (method name, account statement, plural).

## 6. What remains (run `C:\dev\sukaan-wt\.b13-s4-scriptsatch.sh` under the slot; it starts mongod/API/web, runs shoot.mjs and exercise.mjs, stops them, then tsc, eslint and next build, and releases the slot)
- Re-run tsc, eslint (reuse `C:\dev\sukaan-wt\.b13-s2-scripts\` flat config or mine in `.b13-s4-scripts\eslint.config.mjs`) and `next build` after the final edits (flat routes, `AssociationScope` with Suspense for `useSearchParams`; build has never run on this branch).
- Click-through screenshots of the flat pages (payments, arrears, statements, reconciliation) and levies; the money exercise (refusals, reopened levy, reconciliation terms moving). Seeded DB for it exists at `.mongo-b13-s4` (already reset; seed refs in `b13-s4-api\.demoefs.json`). The flat-path click-through and the exercise have not been seen in a browser; only payments list, record form, receipt and arrears were (old `[id]` paths).
- Harness compare.
