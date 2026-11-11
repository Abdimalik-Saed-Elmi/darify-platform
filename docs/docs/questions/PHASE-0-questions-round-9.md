# Phase 0 questions, round 9 (from Brief 13)

**Date:** 2026-11-10
**What qualifies.** Brief 13 opens an entry only for: a screen that needs data no endpoint returns; a shared component that cannot be extended without changing an existing usage; a flow the existing design has no analogue for; or anything touching money a user would notice. Source: `docs/ui/PATTERN-CATALOGUE.md` Appendix A, as corrected by `docs/briefs/b13/CATALOGUE-REVIEW.md`. The owner is away; each entry carries the default applied this run so he can overturn it.

---

**R9-1. Units with no Building crash Property Management pages.** *(touches PM files; "Property Management must not move")*
Plots have no Building (ADR-028) and the API returns `building: null`; the web reads `unit.building.id`, `.name` and so on unconditionally in about 25 PM files (list in the catalogue, R9-1). The Apartments list, a new lease, unit edit and every plot's unit page throw. The seeded demo has four such plots.
- **Why it matters:** the unit page is the proof of the architecture, and the DOM-snapshot baseline would otherwise pin a crash.
- **Options:** (a) null guards in those PM files; (b) an API shim returning a synthetic building (ADR-018 compliant, but invents data); (c) keep plots out of the PM unit endpoints.
- **Default applied this run:** (a), as **an exception to the brief's "no PM screen file is edited", taken under section 1's shared-component rule (every unit with a building byte-identical, harness-proven), applied this run as one revertible commit; the owner confirms or reverts.** Display guards in the listed files, and option filters that omit building-less units from every form or dialog that offers units for a lease or an assignment, so a plot cannot be leased from the web this run (about 50 further files that only a leased plot would reach are left alone). The baseline records the crashing pages as "crash at baseline", then they must render after the fix. Files: catalogue Appendix B section B.

**R9-2. No endpoint lists or searches Persons; deals return ids only.**
A deal offer needs an existing `buyerPersonId`; the deal list and detail return `buyerPersonId`, `sellerPersonId`, `unitId`, `listingId` with no names. Names exist only for current association owners and unit-history ownerships. Only the offer (catalogue row 22) is blocked: levy payments and the owner statement take their Person from the association's `owners[]`, as the owners register does.
- **Why it matters:** an offer form cannot pick a buyer, and an id is not an acceptable display.
- **Options:** (a) a persons search endpoint; (b) names added to the deal reads; (c) resolve client-side from existing endpoints and leave the rest as gaps.
- **Default applied this run:** (c). A picker only from endpoints that return `personId` with a name; if none, the offer form is a NONE-question row; unresolvable columns are marked gaps, never shown as ids.

**R9-3. The levy run has no preview.**
The rent and owner runs have a GET preview; the levy run is POST only.
- **Why it matters:** "preview before commit" with the residual visible.
- **Options:** (a) a preview endpoint; (b) show inputs from existing endpoints, result after; (c) compute in the browser (rejected: it duplicates the apportionment).
- **Default applied this run:** (b). The confirm shows association, period, budget total, roster units and quotas, and exclusions; the result shows residual and exclusions. The analogue is `GenerateOwnerInvoices.tsx`, not the rent run.

**R9-4. `authorisedByPersonId` is stored but not returned by the unit history.**
Past owners' names and user names are composable from existing endpoints; "who authorised" (ADR-044) is not.
- **Why it matters:** History entries should say who authorised them.
- **Options:** (a) add the field to the history event; (b) omit "authorised by".
- **Default applied this run:** (b). The By column uses names composable from `GET /users` where the event has a user; otherwise it is blank.

**R9-5. The owner portal has no association endpoint, and non-admin roles cannot read the company's modules.**
- **Why it matters:** decision 4's owner-portal levy statement and receipts, and gating that menu entry.
- **Options:** (a) owner-scoped endpoints and a modules read; (b) defer.
- **Default applied this run:** (b). Catalogue rows 16 and 40 are not built.

**R9-6. A deal paper has no readable URL.** The deal read returns link rows only; signed URLs appear in the unit's documents.
- **Options:** (a) URLs on the deal read; (b) join by `documentId` from `GET /units/:id`.
- **Default applied this run:** (b), refetched on open.

**R9-7. An association's property is an id only.** No property endpoint. **Options:** (a) add a name to the association read; (b) omit it. **Default applied this run:** (b).

**R9-8. Owners' phone and email are selected but not returned by the association read.** **Options:** (a) return them; (b) omit the Contact column. **Default applied this run:** (b).

**R9-9. A listing row has no unit label.** **Options:** (a) add unit number and building to the listing read; (b) a second read of `GET /units`. **Default applied this run:** (b).

**R9-11. Two money styles on one screen.** *(money a user would notice)* API sentences print "12.50 USD", "1250.00" and "12.50"; the web prints "$12.50".
- **Options:** (a) show the API sentences as given beside web-formatted figures; (b) the API stops embedding money; (c) the screen shows only the figures.
- **Default applied this run:** (a), sentences unmodified (ADR-018 frozen wording).

**R9-12. How a quota shows.** There is no basis-point precedent; one decimal makes three 3,333-point quotas read 99.9%.
- **Options:** (a) two decimals ("33.33%"); (b) one decimal plus an explicit total from `quotaSum`; (c) basis points.
- **Default applied this run:** (b), the existing one-decimal `formatPercent`, with the total taken from `quotaSum`; no new format.

**R9-13. Levy dates are UTC days; most web formatters read the local day.**
- **Options:** (a) the owner-invoice formatters, which read the ISO day; (b) the billing-period ones.
- **Default applied this run:** (a).

**R9-14. A signed document link lives 300 seconds; the query cache holds 60; a null or `file://` URL can arrive.**
- **Options:** (a) refetch on open and treat null as "not available"; (b) a longer TTL.
- **Default applied this run:** (a). In `demo:click` the local-storage driver's `file://` links will not preview; the demo says so.

**R9-16. The acknowledged shortfall is refused as a 400 with no code.** *(money a user would notice)* "Insufficient balance in {account}".
- **Options:** (a) the API adds a code; (b) an up-front acknowledgement checkbox sending `acknowledgeShortfall: true`.
- **Default applied this run:** neither; the API sentence in the standard red toast, and the acknowledged path is not built.

**R9-17. Unit History with a module off.** The history read is not module-gated and returns association and sales events; ADR-008 says history stays complete, Brief 13 section 9 says a switched-off module's data is not reachable.
- **Options:** (a) show all entries; (b) hide the module's entries at Current Use none.
- **Default applied this run:** (a), resting on ADR-008 ("Unit History stays complete") and `CONTEXT.md`.

**R9-18. Note, decision 2: "shown locked" waits for a design.** The web app has never had a locked-module pattern. Switched-off modules are hidden (`withInHouseUtilityRoutes` precedent); `read_only` keeps the section with no write actions. "Shown locked" returns only when the owner approves a locked design (ADR-008 amendment).

**R9-19. Note, decision 4: the manager and tenant portals are unchanged.** The new endpoints have no manager or tenant mirror.

**R9-20. Note: the deal stages are hidden below `lg`.** The `ProgressRail` analogue is `hidden lg:block`; followed as it is, a narrow screen shows no stage list. **Default applied this run:** follow the analogue.

**R9-21. The unit history returns no user, so the History "By" column is "—" on every row.** *(the owner's note, Brief 13)*
The History section on the unit page (decision 3) was built and shows `—` in "By" for every entry. The history read returns no user id at all, not even the `authorisedByPersonId` R9-4 names, so there is nothing to resolve through `GET /users`.
- **Why it matters (the owner):** this page is meant to be the proof of the whole architecture: one unit, every business line's events, in order. A history with no attribution is a weak proof. Every entry should say who did it.
- **Ask:** the history endpoint returns the acting user (and, where ADR-044 records one, the authorising person) on each event. This is a response addition, so it needs the owner's approval under ADR-018. It supersedes R9-4's default (b).
- **Default applied this run:** "By" shows `—`, and the screen will fill it unchanged once the field is returned.

---

## From P2-1 (agent B, Brief 13 run 2): four rulings that block slice 7

Slices 5, 6 and 7a are built and proven (`docs/briefs/b13/run2-p21-report.md`). The 12 entries left (and the 3 schema entries) wait on these four. Each is marked **blocking P2-1 slice 7**.

*R9-22, R9-23 and R9-28 were numbers used briefly in run 2. They are now R9-33, R9-34 and R9-35, and the earlier numbers are not reused.*

**R9-24. P2-1 slice 7: where ExpenseCategory lives, and who keeps its Ledger Account link (R3-1).** *(blocks P2-1 slice 7; money: it decides which account an Expense posts to)*

The books write `ExpenseCategory` in five places (`accounting.service.ts` `createLedgerAccount` creates or links a category for a new expense Ledger Account and `updateLedgerAccount` renames it; `books.service.ts` `linkExpenseCategory` stores the link and `ensureExpenseCategoriesLinked` creates the offered categories) and read it in six (the chart, the sync, and `resolveRef`, which turns `category:<id>` into the Ledger Account at posting). `ExpenseCategory` and `Expense` are pm's (ADR-019 provisional). P2-1 says R3-1 "must be decided first". Slices 5 and 6 left it alone.

- **Options:**
  - (a) **ExpenseCategory stays pm's; pm keeps the link.** The books expose what they already have (`ensureSystemLedgerAccount`, `createLedgerAccount`, `matchBuiltInExpenseAccount`); pm owns `ensureExpenseCategoriesLinked` and `linkExpenseCategory` and runs them when the books' `ensureChartOfAccounts` asks through the pm port; when an admin creates or renames an expense Ledger Account, the books tell pm through two port listeners (`expenseAccountCreated(name, ledgerAccountId)`, `expenseAccountRenamed(ledgerAccountId, name)`) and pm makes its own category write; the Expense plan input carries `ledgerAccountId` resolved by pm instead of `expenseCategoryId` resolved by the books (`resolveRef` loses the `category:` kind). Criterion 7 test per event (category created, linked, renamed). `accounting-reports.service.ts:147` (the P&L's category names) follows.
  - (b) **ExpenseCategory moves to the books** (register change, ADR-019 amendment): the chart owns its categories and pm reads them. No port; one model moves area; every pm Expense screen then reads a books model (allowed).
  - (c) **Leave the two entries and the five writes on the allowlist** and close P2-1 with 2 entries, recorded as a Phase 1 item beside the Expense home.
- **Default proposed:** (a). It is what every other module already does for its own records; the writes end up in the module that owns the record, in the same call that posts, which is criterion 7's wording; and it decides nothing about the Expense home that ADR-019 has not decided. (b) is smaller to code but moves a pm model into the books on an argument from convenience. (c) does not close criterion 1.
- **If wrong:** (a) is reversible: the listeners are two functions and the plan-input change is one field.

**R9-25. P2-1 slice 7: the shape of the payment-rail dispatch port (ADR-009).** *(blocks P2-1 slice 7; money: it is the path a WaafiPay approval takes to become a recorded Payment)*

`WaafiPayWebhookController` (books, the payment rail) loads the `WaafiPayTransaction` by `referenceId` and calls pm's `finalizeWaafiApprovalOrAlarm` / `handleWaafiPayHppWebhook` to record the rent Payment (indirect write path 5; the M1 refusals `AMOUNT_REFUSED` and the terminal states live in the controller). Today there is one kind of transaction behind this controller: a rent Invoice. Assoc's levy gateway payments do not pass through it (`levy-payments.service.ts` handles its own `gatewayReference`).

- **Options:**
  - (a) **A registry keyed by the transaction's kind**, `src/services/books/ports/payment-rail-port.ts`: a module registers `{ kind, finalizeApproval(tx, response, origin), handleHpp(...) }`; the controller resolves the transaction, keeps its own refusals, and dispatches by kind. pm registers the one kind that exists. The behaviour is today's call through a registry; a second rail client (levies, sales deposits) registers later without touching the controller.
  - (b) **Move the webhook controller into pm.** The rail stays a books model but its callback handler becomes pm's. Contradicts ADR-009 ("payment rails" are books') and leaves assoc or sales with no way in but a second controller.
  - (c) **Leave the entry** as the one tolerated books -> pm import, recorded against the Phase 1 rail work.
- **Default proposed:** (a). It is ADR-009's intent, it is the smallest change (one registration, one lookup), and the refusals that make the rail safe (M1) do not move.
- **If wrong:** (a) is one file plus one registration; (b) and (c) are each a decision against an ADR or against criterion 1.

**R9-26. P2-1 slice 7: making the three `WaafiPayTransaction` relations opaque.** *(blocks P2-1 slice 7; a schema change, the first in P2-1; no data changes)*

The three schema entries (`WaafiPayTransaction.invoice -> Invoice`, `.tenant -> Tenant`, `.financialPaymentId -> FinancialPayment`) are the last of criterion 1 ("made opaque or moved"). ADR-041(e)/(g) already treats journal-line module dimensions and `sourceId` as opaque. Four reads in pm's `waafi-invoice-payment.service.ts` (lines 815, 833, 958, 1583) go through `include: { invoice ... }`.

- **Options:**
  - (a) **Drop the two `@relation`s and the `Invoice.waafiPayTransactions` / `Tenant.waafiPayTransactions` back-relations; keep the three id fields; list them in the opaque-reference list with a rationale.** MongoDB stores only the ids, so no document changes and no migration; `prisma generate` changes the client types; the four pm includes become explicit pm reads of the Invoice by id (pm -> pm); the mirror snapshot (ADR-041(i)) shrinks by the two back-relations in the same commit, or the build fails stale. ADR-021 (no collection rename) is untouched.
  - (b) **Move `WaafiPayTransaction` to pm** (a register change): the rail record becomes pm's; `PlatformWaafiPayTransaction` (billing) already shows the pattern of a per-area rail record. Contradicts ADR-009's "payment rails (WaafiPay)" in books, and the rail-dispatch port (R9-25) would then be pm reaching a pm record.
  - (c) **Leave the three schema entries** and close criterion 1 with "code 0, schema 3", recorded for Phase 1.
- **Default proposed:** (a). It is the reading ADR-041(g) already gives to every other module reference the books hold, it changes no data, and the four pm reads are a pure rewrite. The ledger should see the four rewritten reads: they are on the path that records a gateway payment.
- **If wrong:** the relations can be re-added in one schema edit; nothing in the data moves either way.

**R9-27. P2-1 slice 7: mapping two report files so criterion 1's "every books file is mapped" can be met (ledger D4; P1-T1's ground).** *(blocks P2-1 slice 7)*

`src/services/report/**` is unmapped (P1-T1 maps routes, reports and exports in Phase 1). Two files there are books or stock code in substance: `accounting-reports.service.ts` (the health check, trial balance, P&L; it reads `ExpenseCategory` at line 147, one more read for R9-24) and `stock-valuation.service.ts` (`buildStockValuation`, and `openLegacyStockItems`, which creates OPENING stock batches and is called from three GET handlers in `AccountingController`: indirect write path 6). D4 says moving books code into an unmapped path does not satisfy criterion 1; by the same token leaving books code there does not either.

- **Options:**
  - (a) **Map the two files by name now** (contract paragraph 1: each file outside the folder rules gets its own line): `accounting-reports.service.ts` -> books, `stock-valuation.service.ts` -> stock. `openLegacyStockItems` becomes a stock port method (`stockSubledger().openLegacyItems`) the books call where they call it today, so the write is stock's; the GET-triggered write itself stays (an ADR-034-class Phase 1 item, named). Any crossing the mapping surfaces is counted against a threshold written first (expected: the one `ExpenseCategory` read, which R9-24 removes) and recorded, never allowlisted silently.
  - (b) **Wait for P1-T1** to map `services/report/**` whole, and close P2-1 with the two files unmapped and a note.
  - (c) **Move the two files** into `services/books/` and `services/stock/` instead of mapping them (the folder rules then apply). Same effect as (a) with 30 import changes.
- **Default proposed:** (a). Two lines in the map, no file moves, and P1-T1 keeps the rest. (b) leaves criterion 1 formally unmet on the books' own health check.
- **If wrong:** two map lines are removed; the port method stays harmless.

**R9-29. Sales deposits are visible in the Company's books when Real Estate is off.** *(locked-state sweep, run 2 agent E; money; needs the owner)*
With sales set to `none`, `GET /accounting/journal-entries/<id>` for a `SALES_DEPOSIT_RECEIVED` entry returns 200 with the whole entry, and the trial balance is byte-identical to the one with sales on. The cause: sales has `bookRefPrefix: null`, so its deposit rows post into the Company's own book, not into a module book as the association's do. The owner's rule for the sweep was "a company without a module reaches none of its data — not by URL, not in a report, not in an export."
- **Options:** (a) by design: a deposit is Company money held in the Company's own book; the books stay whole whatever the module switch says, and only the sales screens and endpoints lock; (b) filter the sales source types out of the journal and its reports while sales is `none`, which leaves the trial balance out of balance against the bank; (c) give sales its own book prefix (a posting change; it belongs with P2-1 and the ledger).
- **Default proposed:** (a), recorded in DEMO.md. A trial balance that changes with a module switch is worse than a visible deposit line. Nothing was changed this run.
- **If wrong:** (c) is a ledger brief of its own.

**R9-30. Read-only mode still shows three write buttons.** *(locked-state sweep; web)*
With the module at `read_only`, the levy payment receipt shows "Cancel payment" and "Correct payment", and the deals list shows "New offer". The API refuses each one. The association register, association detail and the listings hide their write buttons correctly. Levies, record payment, budgets, levy runs, arrears, reconciliation, holds and titles were not driven at `read_only`.
- **Default proposed:** hide them, using the same module-access check those screens already use (a web-only fix, allowlisted module files). The remaining screens are swept at `read_only` in the same pass.

**R9-31. `/admin/reports/occupancy-vacancy` returns 500 in every module state.** *(locked-state sweep; PM; pre-existing as far as the sweep can tell)*
It fails with both modules on as well, so it is not a lock defect. It needs a look on the API line before the demo shows this report.

**R9-32. Smaller run 2 items.** *(defaults applied; none blocks)*
- (a) **Forfeiting a deposit under a hold** shows the close-refusal sentence in the toast. That is the API's own wording, so it stays; the catalogue should say so.
- (b) **The deal list makes one double-sale preview call per deal** to show buyer and seller names (`useDealParties`). It is correct, but a parties read in one call would be cleaner. Phase 1.
- (c) **The API's "future transfer date" check uses the UTC day.** In the first three hours of a Mogadishu day, a handover is refused for "today" and has to be recorded as the day before. The web now sends the local day (run 2 F), but the API should compare in the Company's time zone. A user would notice this, because the transfer date is the recorded date on a sale.
- (d) **The frozen-price refusal** ("The asking price cannot change while the listing is UNDER_OFFER.") has no row in catalogue pattern 16. Add it.
- (e) **S3's candidate:** `residualHistory` is only returned by the levy-run POST, not by a later read of the run. Record it as a gap; the screen shows it only straight after the run.

**R9-33. The admin meter-readings report answers 500 on the seed: a plot has no Building.** *(a known defect, pinned by the harness; touches PM behaviour)*
`GET /api/v1/admin/financial/utility-charges/report?type=ELECTRICITY&month=<current>` throws `TypeError: Cannot read properties of null (reading 'name')` at `API:controller/admin/financial/UtilityChargeController.ts:460` (`buildingName: u.building!.name` inside `getMeterReport`, mapped over every unit of the company); the four seeded plots (ADR-028, R9-1) have `building: null`. The API logs `Failed to build meter reading report` and answers `{ success: false, error: "Failed to build meter reading report" }` with 500 on each of React Query's attempts (integration run, `C:\dev\sukaan-wt\.b13-int-scripts\api.log` lines 85755, 86094, 86156: ~200 ms, then ~35 ms each). The baseline (`phase-0/screens` @ `9349fe3`, before Brief 13) already shows the page's red error card with that sentence, so this is pre-existing, not a Brief 13 regression; the manager mirror of the same page answers 200 because the manager API scopes units to the manager's buildings. The harness took the page twice inside the retry window (one of the integration's two residual "flakes"); run 2 lengthened the post-error quiet window and the readiness deadline so the final error state is what is captured (RUN-DECISIONS decision 20).
- **Why it matters:** the Electricity and Water meter-reading reports are unusable for any company that has a plot, which after Phase 0 is every company with land.
- **Options:** (a) the API tolerates building-less units (`u.building?.name ?? ""`), the server-side twin of R9-1's display guard; (b) the report takes only units with a building; (c) leave it and let the page show the error.
- **Default applied this run:** none applied (the API is not edited in Brief 13); the page keeps showing the API's sentence, and the harness now captures that state deterministically. The owner picks (a) or (b) for the API line.

**R9-34. The manager portal's SMS logs page calls a route the manager API does not mount.** *(a known defect, pinned by the harness)*
`app/dashboard/building_manager/notifications/sms-logs/page.tsx` re-exports the admin page, whose read is `/api/v1/admin/sms/messages?page=1&limit=25`; `lib/api-client.ts:98-101` rewrites `/api/v1/admin` to `/api/v1/manager` for a manager session, and `API:routes/manager/Manager.Routes.ts` mounts no `/sms` router (the admin router does, `routes/admin/index.ts:124`), so the API's catch-all answers 404 `Route not found` (`API:src/index.ts:275`) on every attempt (integration run, `api.log` lines 61432, 61567, ...; 18 to 40 ms each). The baseline already shows `Route not found` in red on this page, so it is pre-existing. It is the flake HARNESS-report section 4 recorded and the integration saw again; the longer post-error window (decision 20) captures the final state.
- **Why it matters:** a building manager who opens Notifications, SMS logs sees an error, not the logs. Either the manager has no business reading SMS logs (then the menu entry should not be there) or the manager API needs the route.
- **Options:** (a) mount the SMS routes under the manager API, scoped to the manager's buildings; (b) remove the entry from `managerRoutes` in `SidebarRoutes.tsx`.
- **Default applied this run:** none applied (neither the API nor `managerRoutes` is edited in Brief 13); the page keeps showing `Route not found`, and the harness now captures that state deterministically.

**R9-35. The API still says SkyProperty in its e-mail defaults and templates.** *(branding, API line; found by the run 2 compare)*
The web's branding change (Appendix B A.4) cannot reach text the API renders. `platform/settings/email-templates` shows the welcome template's subject default `Welcome to SkyProperty — {{companyName}}` and a preview whose heading, footer and logo `alt` say SkyProperty: they come from `API:services/integration/platform-email-defaults.ts` (`:3,22,32,...`) through `platform-email-template.service.ts`. The same name is in `services/emailService.ts` (`:217,223,305,357`, the booking e-mail and its from-name), `services/integration/resend.service.ts`, `controller/global/settings/SettingsController.ts`, `controller/global/company/CompanyController.ts`, `controller/global/system-fee/SystemFeeController.ts` and `routes/global/reportsRoutes.ts`. Under the declared substitution `SkyProperty=>Sukaan` that one page keeps 7 differing lines (all of them this API text); every other page is identical.
- **Why it matters:** a company admin's welcome e-mail and the platform's e-mail previews name the old product.
- **Options:** (a) the API's visible defaults change to Sukaan (text only; the `platformName` template variable keeps its name, it is a contract); (b) leave until the API line's next brief.
- **Default applied this run:** (b); the web is done, the API is not edited in Brief 13.
