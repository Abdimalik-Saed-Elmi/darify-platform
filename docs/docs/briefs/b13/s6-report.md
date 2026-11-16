# Brief 13 section 6 report (s6): the deal pipeline, deposits and the handover

Branch `spike/b13-s6` (web worktree `C:\dev\sukaan-wt\b13-s6-web`), pushed; tip `69a784f`, which includes the merge of `origin/phase-0/screens` @ `e92d777`. API worktree `C:\dev\sukaan-wt\b13-s6-api` (detached at `origin/spike/b12-demo`, never edited). Ports 27206 / 4206 / 3206. Scripts and screenshots: `C:\dev\sukaan-wt\.b13-s6-scripts\` (`shots\`, `exercise.log`, `shots\results.json`). Scope: catalogue rows 22 to 26 and 33. Row 34 and 35 (unit History) not touched. `SidebarRoutes.tsx` not touched.

## 1. Screens (all new files under `app/dashboard/admin/real-estate/deals/`)

| Route | Row | Follows | Endpoints (under `/api/v1/admin`) | Screenshot (in `shots\`) |
|---|---|---|---|---|
| `real-estate/deals` | 22 | `leases/page.tsx`, `leases/_components/List.tsx`, `Column.tsx` | `GET sales/deals`, `GET units/:id`, `GET associations`, `GET associations/:id`, `GET units/:id/history` (names) | `01-deals-list.png`, `25-deals-list-after.png` |
| `real-estate/deals/new` (offer) | 22 | `financial/payments/record` + `ExpenseForm` section card in `FinancialFormShell` | `GET sales/listings?state=LISTED`, `POST sales/deals` | `05-offer-form.png`, `06-offer-form-filled.png` |
| `real-estate/deals/[id]` | 22, 23, 25, 26, 33 | `financial/invoices/[id]/page.tsx`, `InvoiceDetailView.tsx` | `GET sales/deals/:id` (with events), `GET sales/listings/:id`, `GET users`, `GET financial/accounts`, `POST .../start-closing`, `/close`, `/withdraw`, `/fall-through`, `/forfeit`, `/deposit-correction`, `POST units/:id/handover`, `GET units/:id/history` | `02`, `03`, `07`, `11`, `13`, `14`, `16`, `17`, `20`, `21`, `23`, `26`, `27-deal-narrow.png` |
| `real-estate/deals/[id]/reserve` (deposit) | 24 | `RecordPaymentForm.tsx` in `FinancialFormShell` | `POST sales/deals/:id/reserve`, `GET financial/accounts`, `GET financial/payment-methods` | `10-take-deposit.png` |

- **Progression (row 23):** `ProgressRail` copied unchanged (aria-label only differs) into the route; Offer, Reservation, Closing, each hinted with its date and the user's name; each stage has its own dated, attributed section; below it the History table (Date, What badge, Details, By) in the `StockHistorySection` shape fed by `events[]`. Confirmed hidden at 900 px (`railHiddenNarrow: "none"`, shot 27), as the original is (R9-20).
- **Deposit correction (row 25):** local dialog, own wording ("Correct the deposit", amount field, "What was wrong" of at least 10 characters, amber "Correct deposit", "Keep as recorded"); the correction lands in History as "Deposit corrected" with the amounts before and after and the reason (`12`, `13`, `18`).
- **Forfeiture and fall-through (row 26):** `ConfirmActionDialog`; fall-through and withdraw carry the optional "Refund paid from (Cash & Bank)" select (`CashAndBankAccountSelect`, as TerminationWizard's refund account); forfeit says the deposit is kept and owed to the seller (`22`, `19`).
- **Handover (row 33):** "Hand over unit" shown on a closed deal that has no handover on the unit history; dialog (into Property Management or an association, transfer date). After it, the Closing section reads "Handed over {date} into Property Management" (`15`, `16`).

## 2. Component count
- **Reused unchanged:** `DataTable`, `data-table-cells` (`ActionIconBtn`, `StackedCell` cells, columns), `DataTableSkeleton`, `ConfirmActionDialog`, `FinancialFormShell`, `StatCard` (financial), `CashAndBankAccountSelect`, `PaymentMethodSelect`, `SearchableSelect`, `DateInput`, `Dialog`, `AlertDialog`, `Badge`, `SkeletonBar` (business-kit), `formatOwnerInvoiceDate`, `minorToMajor`.
- **Extended:** none. No existing file modified (`npm run guard`: OK, 14 new files, base `e92d777`).
- **Local, following (each has a `// Follows:` header):** `page.tsx` (leases page), `new/page.tsx`, `[id]/page.tsx`, `[id]/reserve/page.tsx`, `_components/DealList.tsx` (leases List), `DealColumns.tsx` (leases Column), `DealDetailView.tsx` (InvoiceDetailView; local `Section`/`DetailRow`/`FeedbackBlock` copies), `OfferForm.tsx`, `ReserveDepositForm.tsx` (RecordPaymentForm), `ProgressRail.tsx` (system-start `ProgressRail`), `CorrectDepositDialog.tsx` and `HandoverDialog.tsx` (cancel-with-reason-dialog / BulkAssignUnitsDialog), `deal-types.ts` (leases `types.ts`), `deal-api.ts` (bulk-bill-api.ts).
- **New patterns: 0.**

## 3. Refusals exercised (on screen, through the standard red toast unless noted)
- Forfeit from an offer: "A deal in offer cannot move to forfeited" (`08`).
- Fall through from an offer: "A deal in offer cannot move to fallen through" (`09`).
- Fall through or forfeit a finished deal (page loaded as a reservation, forfeited elsewhere, then clicked): "The deal is forfeited and can no longer change" (`24`).
- Close blocked by a double sale (seeded Plot 14A, in closing): the API sentence "Sale refused: possible double sale, hold {id} (open). ... Resolve the hold, with the parties, before closing." in the inline red block, no toast; the deal stays in closing, and the refusal appears in History as "Close refused" (`03`).
- Forfeit blocked by the same hold: the same sentence in the toast titled "Forfeit failed" (`04`).
- Insufficient balance: "Insufficient balance in S6 Empty Account" when a fall-through refund is chosen from an account with no funds (`18b`). The same sentence is the one R9-16 names for a downward deposit correction.
- **Not captured:** the downward-correction shortfall itself. My drain failed (the account also held another deal's deposit, so it covered the reduction, balance logged 5550); the correction succeeded instead. The wording is the same cash-and-bank sentence above. Not re-run.

## 4. Round 9
- **R9-16 (default applied):** the API sentence in the standard red toast; the acknowledged-shortfall path (`acknowledgeShortfall: true`) is NOT built. The dialog says only that "a correction down that the account cannot cover is refused". Note for the owner: the section brief asked that the acknowledged shortfall read as a deliberate exception, but the default says it is not built, so there is no exception path to design until R9-16 is answered.
- **R9-2 (default (c) applied):** unit and listing names come from `GET units/:id` and `GET sales/listings/:id`. Party names come only from association owners and from the ownerships of units in deals (`GET units/:id/history`). The offer's buyer picker uses the same sources: association owners, owners of units in any deal, owners of the chosen listing's unit. **Gap:** a buyer who is not yet an owner of anything cannot be offered a deal from the web; no persons endpoint exists. A buyer or seller no endpoint names reads "name not available" (never an id). On the seeded Plot 14A the buyer shows this way.
- **R9-4 default:** user names from `GET users`.
- **R9-20:** `ProgressRail` hidden below `lg`.
- **Status tones (recorded here, not in RUN-DECISIONS):** Offer amber, Reservation sky, Closing teal, Closed emerald, Withdrawn and Fell through slate, Forfeited rose. All from tones already in the app.
- **New candidates:**
  - C1. The hold named in a refused close has no screen yet (section 7), so the block states the hold id as the API wrote it and links nowhere.
  - C2. Handover cannot give a new quota schedule (a unit new to an association is refused "QUOTAS_REQUIRED") or joint buyers; the API takes both, no precedent here.
  - C3. Deal papers (documents) not shown or uploaded (R9-6; not in rows 22 to 26).
  - C4. The offer cannot be corrected or the listing re-chosen after the fact; no endpoint.
  - C5. The reserve form's agreed price and the deposit are typed in major units and converted with a local `Math.round(n*100)` (pattern 10).
  - C6. The seeded Plot 14A (close blocked) shows an open hold: any "resolve hold" action is section 7's.

## 5. Evidence
- tsc: exit 0 (whole app, merged tree). ESLint (flat `eslint-config-next`): exit 0 on `app/dashboard/admin/real-estate`.
- `npm run guard`: OK (14 new files, 0 modified).
- Click-through and exercise (`exercise.mjs`, ahmed@gmail.com, own database): list, offer form, offer, deposit, correction, closing, close, handover (Plot 15 handed over into Property Management; Closing section shows it), fall through with a refund account, forfeiture, stale-page refusal, 27 screenshots; no page errors of mine (one hydration warning from the existing dashboard clock).
- `next build`: the first run failed because the script ran `next` from the wrong folder (my script fault, not the code); the rerun printed "Compiled successfully" and was in its TypeScript step when this report was written. Result of the final line is in `C:\dev\sukaan-wt\.b13-s6-scripts\build.log`.
- Harness: merged `e92d777`; `harness:compare` NOT run, as instructed (the integrator runs it).
- Commits: `7e04b4a` screens, offer picker, dialogs mount on open (lint), merge `40f76ec`, `69a784f` party names from every deal's unit.
- Process note: two of my watcher shells were killed by the machine's memory guard; the batch itself still completed its exercise.
