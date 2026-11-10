# Brief 13 section 1: independent review of the pattern catalogue

**Reviewer:** Opus, independent; did not see the catalogue being produced.
**Document reviewed:** `docs/ui/PATTERN-CATALOGUE.md` (625 lines, 25 patterns, 40 mapping rows, R9-1 to R9-15, allowlist).
**Checked against:** web `C:\dev\sukaan-wt\b12-web` @ `9349fe3`; API `C:\dev\sukaan-wt\b12-demo` @ `5ec0066` (and `git diff fcf7f55 5ec0066`).
**Read first:** `CONTEXT.md`, every ADR in `docs/decisions/`, `BRIEF-13.md`, `b13/RUN-DECISIONS.md`.
**Method:** each claim opened in the code. Nothing was run; nothing in either repo was modified.

## Verdict: ACCEPTED WITH CORRECTIONS

The catalogue's citations are accurate, and its refusal wording is correct word for word. The mapping table has a different problem. It marks four rows **NONE** although the app already has the pattern, and it stretches three shared dialogs past what they can do unchanged. R9-1 is also larger than stated, and that affects how the harness can be built.

**Two Blocking and six High corrections must land, with the changed rows re-checked, before any screen section branches or the harness baseline is taken.** The Medium and Low items can be fixed in the same pass.

## Citation sample

- **Sample:** 212 file:line citations opened, weighted to the mapping table, Appendix A and the refusal table. Every refusal-table row and every Appendix A controller line was checked.
- **Wrong:** 3 (1.4%).
  - `audit/page.tsx:9-60` (finding 17).
  - `levy-payment.controller.ts:63,77,103`, the handlers in the wrong order (finding 18).
  - `levy-payments.service.ts:322`, the code given as "none" (finding 19).
- **Wrong claims that are not citations:**
  - The basis line "= `fcf7f55` plus demo scripts" (finding 12).
  - R9-4's "Person names for past owners are not returned" (finding 13).
  - R9-2's list of blocked rows (finding 6).

---

## Findings, most severe first

### 1. Blocking: four rows marked NONE have existing analogues (rows 17, 23, 30, 35; also finding 4 in section 0 and the "Nothing draws a live record's progression" text in pattern 23)

The catalogue's searches (`reconcil`, "timeline") missed patterns that are in the app today. Its stand-in for history, `PartialPaymentGuide`, is a static explainer inside a dialog. Using it would bring a vertical-connector timeline into the app, which is new design language: the failure the brief forbids.

**What exists:**
- **A dated, attributed history of a live record.** `WEB:app/dashboard/admin/inventory/_components/StockHistorySection.tsx:77-191` is a section titled "History": "every Stock In, use or sale and Stock Adjustment, newest first, with who".
  - Columns: Date, What (a typed `Badge` from `TYPE_LABEL`/`TYPE_CLASS`, `:17-37`), quantity, value, Details, and By (user name, `:173-181`).
  - States: loading spinner, red error line, empty state "Nothing recorded yet." (`:99-122`).
  - Reused by `pos/products/_components/ProductDetail.tsx:26`.
- **A conditional dated list inside a detail view's own `Section`.** `WEB:app/dashboard/admin/financial/invoices/_components/InvoiceDetailView.tsx:540-579` draws a "Payment History" `Section` (local `Section`, with `badge` and `description`) **only when** `allocatedPayments.length > 0`, as a `<ul>` of dated entries. This is the exact precedent for decision 3: a section that renders only when there is something to show, so other pages stay as they are.
- **The audit log as dated, attributed cards** (`WEB:app/dashboard/admin/audit/page.tsx:225-256`): action and entity badges, timestamp, description, "User: {name}".
- **A live progression with done, current and pending steps.** `ProgressRail` in `WEB:app/dashboard/admin/accounting/system-start/page.tsx:123-160` is bound to real state (`done` per step).
  - Done steps get a check, the current step is highlighted, pending steps get a circle, and a connector line joins them.
  - It is derived from the record, not static.
- **A reconciliation that shows every term, not only pass or fail.** `HealthCheckPanel` in `WEB:app/dashboard/admin/accounting/account-balances/page.tsx:234-340`:
  - one row per check, with a check or cross icon;
  - "Records {amount}" and "Books {amount}" side by side;
  - "Agrees" or "Off by {money}";
  - a header pill, "All agree" or "{n} mismatch(es)";
  - a "Re-run" button.
  `BalancedPill` (`accounting/_components/report-kit.tsx:178-188`, "Balanced" or "Out by {money}") and the balance sheet's "Difference" row (`balance-sheet/page.tsx:133-137`) complete the vocabulary.

**Corrections:**
- **Row 17 (reconciliation).** Analogue: the Health check panel and `BalancedPill`. One row per term (bank, fund, arrears, owner credit) and per `checks[]` entry, each with its own figure and ok/off icon, and "Off by" on the difference. Business-kit vocabulary, because its analogue is. Not NONE.
- **Row 23 (deal progression).** Analogues: `ProgressRail` for offer, reservation and closing (done, current, pending), and the `StockHistorySection` table (Date, What badge, Details, By) for `events[]`. Not NONE. Who did it is still an id (R9-4).
- **Row 30 (completeness).** Analogue: the Health check rows, check or cross per `checks[]` entry with the missing ones in rose, plus a `BalancedPill`-style headline pill for the grade. Not NONE.
- **Rows 34 and 35 (History).** Frame: `InvoiceDetailView`'s conditional "Payment History" `Section`, adapted to `UnitDetailView`'s own `Section`. Entries: `StockHistorySection`'s Date / What badge / Details / By shape. Not NONE.
- Remove "a reconciliation screen" and "a vertical dated event timeline for a live record" from section 0 finding 4. Rewrite pattern 23 around the analogues above, and drop the `PartialPaymentGuide` suggestion.
- Update the counts: NONE rows become 3 (7, 29, 32).

### 2. Blocking: R9-1 is larger than stated, and the DOM-snapshot baseline taken on the seeded demo will record it

The reading in R9-1 is correct. The demo seed creates four plots (A to D) in the PM demo company with no `buildingId` (`scripts/demo/seed-three-lines.ts:326`, called at `:377,390,400,402`). `GET /admin/units` has no building filter (`UnitCompanyController.ts:160-187`). `GET /admin/units/:id` is null-safe on the server (`rebuildBuildingAddressFields` drops nulls, `building-address-compat.ts:31`), so the web receives `building: null`.

R9-1 lists only `floor-utils.ts` and `UnitDetailView.tsx`. More PM screens throw on the same data:
- **New lease.** `leases/_components/LeaseForm.tsx:408` builds options with `u.building.name`, from `GET /admin/units?forLeaseAssignment=true` (`:270-283`). The plots are vacant, so they are always in that list.
- **Assign unit type.** `unit-types/_components/AssignUnitTypeToUnitsDialog.tsx:95` sorts by `a.building.name`.
- **Edit apartment** for a plot. `units/_components/UnitFormWizard.tsx:268,275` reads `unit?.building.id` and `unit?.building.floors`.
- **Apartments list.** `units/_components/List.tsx:57` runs `groupUnitsByFloor` inside `useMemo`, so the throw happens during render. There is no `error.tsx` anywhere under `app/`, so the user sees Next's client-exception screen.

**Consequence for decision 5.** The harness signs in on the seeded demo and requires an exact match against a baseline from `spike/b12-demo-web`. On that seed, the baseline for `/dashboard/admin/units`, `/dashboard/admin/leases/new` and every plot's unit page is a crash page. A harness that pins those pages pins the defect, and any web-side fix of R9-1 fails it.

**Corrections:**
- Extend R9-1's file list with the three files above.
- State that the harness baseline must either exclude these routes or be taken on a seed without building-less units, decided before Fable builds the harness.
- Add `LeaseForm.tsx`, `AssignUnitTypeToUnitsDialog.tsx` and `UnitFormWizard.tsx` to the decision-gated part of Appendix B (item 4), beside `floor-utils.ts` and `types.ts`.

### 3. High: the harness note covers only the admin sidebar with modules on; several planned changes alter PM-role DOM whatever the module state (Appendix B item 1, harness note)

- **The owner-portal menu entry.** It is a change to `propertyOwnerRoutes` (`SidebarRoutes.tsx:562`). R9-5 says no endpoint tells the owner portal whether the company has the module, so the entry cannot be flag-gated. It would appear on every PROPERTY_OWNER route.
- **The platform module-switch entry.** It goes in `GlobalRoutes` (`:78`), so it changes every GLOBAL_ADMIN route.
- **The company-admin "grant modules" entry.** The catalogue does not say whether it is unconditional, a change to `adminRoutes` that the constraints forbid, or flag-gated.
- **The History section.** It renders on every PM unit page whose unit has an association or sale role. On the seed that is all twelve Waberi Heights flats (the association) and plot 14 (handed over into PM). Those PM routes differ by design.

**Correction:**
- Add each of these to the harness note as a by-design difference, with the masking rule (which selectors, which routes).
- Say the grant entry comes from the same flag-driven pure function: present when any switched module's `currentUse.use` is not `none`.
- State that the owner-portal entry waits on R9-5 rather than shipping unconditionally.

### 4. High: three shared dialogs are assigned to jobs they cannot do unchanged (rows 9, 25, 31, 36; pattern 11 rule "reused unchanged; none is extended")

**`CancelWithReasonDialog`** (`WEB:components/cancel-with-reason-dialog.tsx:23-80`) has a fixed label "Reason", a fixed placeholder "Why is this being cancelled?" (`:59`), a fixed "Keep" button (`:65`), no other fields, and a minimum of 3 characters (`:70`).
- **Row 9, exclusion.** Not a cancellation. It also needs the unit multi-select.
- **Row 25, deposit correction.** Needs the new `depositMinor` amount field, which the dialog has no place for.
- **Row 36, module switch.** Needs a status choice; the placeholder would ask why something is being cancelled.

**`HardDeleteConfirmDialog`** (`WEB:components/hard-delete-confirm-dialog.tsx:19-40`) has no note field.
- **Row 31, uphold.** `POST .../holds/:id/resolve` requires a `note` of at least 20 characters (`API:areas/sales/double-sale.ts:820,894`). The dialog's defaults ("Permanently delete?", "Delete permanently") describe a deletion, and an uphold deletes nothing.

**Correction.** Rows 9, 25 and 36 use a "local, following" copy of the reason dialog with its own wording and fields; or the orchestrator records a run decision that these are new patterns. Row 31's uphold needs a typed confirmation *and* the note, so a local copy combining both shapes, named as such. Change the pattern 11 rule to: reuse unchanged where the dialog's fixed wording fits (budget cancel, levy-payment cancel); otherwise make a local copy.

### 5. High: the acknowledged shortfall comes back with no code, so row 25's analogue cannot be followed

A downward correction that the account cannot cover is refused by the Cash and Bank rule:
- 400, "Insufficient balance in {account name}" (`API:services/financial/cash-and-bank-posting.service.ts:111`);
- answered through `cashAndBankRuleMessage` (`DealController.ts:39-40`);
- **with no `code`**.

Row 25's analogue, `bulk-assign.ts:38-42`, keys on `status === 409 && code === "UNITS_ALREADY_OWNED"`. To recognise this refusal, a screen would have to match on the English text.

**Correction:**
- Add this row to the refusal table.
- Raise a round-9 candidate (money a user would notice): either the API gives it a code, or the screen asks for the acknowledgement before sending (a checkbox in the correction dialog, `acknowledgeShortfall: true`). The second needs no API change but is a new interaction.

### 6. High: deals carry no names, and R9-2's blocked rows are wrong

- **Deals return ids only.** The `Deal` model (`prisma/schema.prisma`, model `Deal`) has `buyerPersonId`, `sellerPersonId`, `unitId` and `listingId`. `getDeal` and `listDeals` return the rows as stored (`API:areas/sales/deal.service.ts:659-677`). The deal list and detail (row 22) can show neither buyer, seller nor unit without other reads, and no endpoint returns a buyer's name unless that buyer is a current association owner. Add this to Appendix A as part of R9-2/R9-4.
- **R9-2's list of blocked rows.** It says rows 3, 11, 14 and 24.
  - **Row 3 is not blocked.** The owners register is built from `GET /associations/:id` `owners[]`, which carries `personId` and `name` (`association.service.ts:258-260`).
  - **Row 24 is not blocked.** Reserve takes no Person (`DealController.ts:102`).
  - **What is blocked** is creating the offer: `buyerPersonId` is required and must already exist (`DealController.ts:84-95`, `deal.service.ts:177`). Row 22.
  - Correct the list to rows 11, 14 and 22.

### 7. High: two of the four verbs are written for PM only; the new APIs update with PATCH and have no delete

- **Update.** Pattern 10 says "Edit uses `PUT`" (`ExpenseForm.tsx:249-251`). Every edit route in the new modules is `PATCH`:
  - `routes/admin/association/Association.Routes.ts:20`;
  - `routes/admin/sales/Sales.Routes.ts:29`;
  - `routes/admin/sales/Title.Routes.ts:30`.
  A form copied with its method unchanged sends `PUT` and gets a 404.
- **Delete.** There is no `DELETE` route anywhere in `routes/admin/association`, `assoc`, `sales` or `module-access`. In these modules "delete" is cancel (budget, levy payment), withdraw or fall-through (deal), a listing state change, or detach (inventory, membership). Pattern 6's row-action list includes a red Delete button, and pattern 11 offers `HardDeleteConfirmDialog`.

**Correction.** Add a "four verbs in the new modules" rule:
- Save is `POST`. Update is the method the API names (`PATCH`).
- No Delete row action and no hard-delete dialog on any association or sales record.
- The red last action is the domain's cancel, withdraw or detach, with the reason dialog where the API takes a reason.

### 8. High: row 26's analogue is the lease termination wizard, not invoice cancel

Fall-through refunds the deposit from a chosen account (`fall-through {refundAccountId?}`, and "Choose the Cash & Bank Account the deposit is refunded from", `deal.service.ts:308`). Forfeiture keeps it. The app already has that decision: the lease `TerminationWizard`'s "Deposit Settlement" step (`WEB:app/dashboard/admin/leases/_components/TerminationWizard.tsx:76-77`):
- a refund status that includes `FORFEITED` (`:237`);
- a refund account through `CashAndBankAccountSelect` (`:60-62,239-240`);
- the computed refund (`:263-292`).

`InvoiceDetailView`'s cancel confirm is a plain destructive confirm with no deposit outcome.

**Correction.** Row 26 follows the termination wizard's deposit settlement for the money choice, and `ConfirmActionDialog` with `tone="destructive"` for the confirm. Refusals stay as toasts.

### 9. Medium: pattern 16's rule contradicts the analogue it cites

The rule says that where the refusal is the point of the screen, use the inline red block **and keep the toast**. The cited code does the opposite. On the 409 duplicate it throws a flagged error so that `onError` returns early **without** a toast (`CreateInvoiceForm.tsx:816-818,834`). It shows both only for other errors (`:835-837`).

**Correction:** inline block only for the refusal with a link; toast plus block for any other error.

### 10. Medium: the menu flag ignores layer 2, and the hide precedent is narrower than described (pattern 18)

- **Layer 2.** An ADMIN with an explicit `granted: false` row is refused (`userMayEnter`, `API:areas/platform/entitlements/user-module-access.service.ts:32-41`). A menu gated only on `modules[].currentUse.use` shows that admin a section whose every page answers `MODULE_ACCESS_NOT_GRANTED`. `GET /module-access` already returns `users[]` with each user's `access` (`entitlement.controller.ts:86-99`).
  - **Correction:** the section shows only when `currentUse.use !== "none"` **and** the signed-in user's own `access.{capability}.granted` is true.
- **The precedent.** `withInHouseUtilityRoutes` appends **sub-items to existing dropdowns** (route ids 58 and 6, `SidebarRoutes.tsx:714-725`). It never adds a section.
  - **Correction:** say that a new `SectionType` built by the same kind of function is a small extension of the precedent, and record it in `RUN-DECISIONS.md`.
- **read_only.** "Remove every write action" has a named precedent the catalogue does not use: the `readOnly` prop on `OwnerInvoicesTable` and `OwnerInvoicePaymentsTable` (`property_owner/owner-invoices/page.tsx:30-45`). Name it as the mechanism.
- **The History section with a module off.** `GET /units/:id/history` is not module-gated (`routes/admin/unit/UnitHandover.Routes.ts:56-57`) and reads assoc and sales events whatever the switch (`unit-history.service.ts:265-274`). ADR-008 says Unit History stays complete. Brief section 9 says a switched-off module's data is not reachable.
  - **Correction:** state which applies to the History section's assoc and sales entries at Current Use none, or raise it in round 9.

### 11. Medium: the listing already says "rented and listed" (row 20, pattern 14)

Listing reads return `possession` (`VACANT_POSSESSION`, `SUBJECT_TO_TENANCY` or `UNKNOWN`) and `tenancyEndsOn` (`API:areas/sales/listing.service.ts:36`, `listing-rules.ts:79-87`), read from pm through the composition root. Brief section 5's "shows both roles without either screen knowing about the other module" is met by this field, not by the History section.

**Correction:**
- Row 20: show possession from the listing read.
- Add the three possession values to pattern 14's list of new states needing a tone.

### 12. Medium: documents can arrive with no URL, or one the browser will not open, and the basis line is inaccurate (pattern 15, section 0)

- **A null URL.** `documentReadUrl` returns `null` when signing fails (`API:areas/core/document/document.service.ts:118-125`). `DocumentsSlider` calls `doc.url.toLowerCase()` (`DocumentsSlider.tsx:38,44`), so a null URL throws in the preview. "Renders `doc.url` as given" needs "and treats null as not available".
- **The demo's URLs.** `5ec0066` is not "`fcf7f55` plus demo scripts". Three `src/` files differ:
  - `src/index.ts`: rate limit from the environment;
  - `src/lib/digitalocean-spaces.ts`: the `LOCAL_STORAGE_DIR` driver;
  - `src/areas/sales/sales.controller.ts`: `startOfUtcDay`, so lines move by one against `fcf7f55`.
  With `LOCAL_STORAGE_DIR` set, `generateSignedUrl` returns a `file://` URL. A browser will not load that in an `<img>` or `<iframe>` on an `http://localhost` page, so in `demo:click` the evidence previews and the unit's private documents come up empty.
- **Correction:** fix the basis line, and flag this for sections 7 and 10.

### 13. Medium: R9-4 overstates the gap

`GET /units/:id/history` returns `ownerships[].name` for every Ownership, ended ones included (`API:areas/core/unit-history.service.ts:276-299`). `GET /associations/:id?asOf=` returns the owners as of any day (`association.service.ts:221-260`). Past owners' names can therefore be composed.

**Correction.** The gaps that stand are:
- `authorisedByPersonId` on events;
- user ids (`byUserId`, `excludedById`, `createdById`, `raisedByUserId`, `resolvedByUserId`), which are composable from `GET /users`;
- deal buyer and seller (finding 6).

### 14. Medium: nearer analogues for rows 36 and 37, and the platform toast vocabulary

- **Row 36.** The platform already has a per-company status switch: "Company Status" with a `Switch` on the platform company edit page (`WEB:app/dashboard/global/(pages)/companies/(pages)/[id]/edit/page.tsx:803-822`, mutation `:290-309`). Platform pages toast with `sonner` (`:25`), not `adminToast`. Pattern 16's rule ("toasts through `adminToast`") is wrong for platform screens; name `sonner` for them.
- **Row 37.** The nearest per-user scoped grant is the manager's building assignment in `users/_components/UserForm.tsx:41-43,111-119`: checkboxes over `staffAssignments`, which ADR-015's Role Assignments generalise. It is nearer than `hrm/designations`, whose only `Switch` is the dialog's "Active" (`:186-189`).

### 15. Medium: Appendix B misses files the run itself must touch

- `npm run demo:click` (decision 6) and the harness (decision 5) need entries in `package.json`. Puppeteer is a dependency of the web app (`b12-web/package.json:58-59`), whose `scripts` has no demo entries. On the API side, `demo:*` already exists.
- **Correction:** list `package.json` (scripts only) on the allowlist, or state that harness, diff-guard and demo files are exempt from the guard, and name them.

### 16. Medium: the levy run's primary analogue departs from the letter of the brief (row 6, pattern 20)

The brief says "following the rent invoice run exactly". The catalogue makes the owner run primary. That choice is defensible: the owner run's commit `POST {month, dueDate}` with no per-row selections (`GenerateOwnerInvoices.tsx:124-130`) matches the levy run's `POST {periodStart}`, and the rent run sends `selections`. But the two runs differ in visible ways:
- the owner run toasts on success and has a "Last result" button (`:132-138`, `:488-492`);
- it uses `preventAutoClose` and `loadingLabel` on the confirm.

**Correction.** Record the choice in `RUN-DECISIONS.md`, and say which run's behaviour wins on each of those differences.

### 17. Low: wrong citation, audit page (pattern 23, rows 23 and 35)

`audit/page.tsx:9-60` is imports and state. The log is rendered at `:225-256`, as cards, not "a table of date, user, action, description".

### 18. Low: wrong citation, levy-payment handlers (Appendix A, levy payments row)

`levy-payment.controller.ts:63,77,103` is given in the order GET, POST, correct. The handlers are: list `:103`, create `:63`, correct `:77`.

### 19. Low: wrong code, levy payment already cancelled (refusal table, levy payment row)

"This levy payment is already cancelled" carries `code: "ALREADY_CANCELLED"`, status 409 (`levy-payments.service.ts:322`), not "none".

### 20. Low: pattern 14 details

- The owner run's `STATUS` map has the shape `{label, tone, chip}` (`GenerateOwnerInvoices.tsx:64-85`), not `{label, tone}`.
- The `ui` `StatusPill` draws no ring itself (`data-table-cells.tsx:275-292`); `ring-1` comes from the tone strings (`:438-441`).

### 21. Low: R9-11 overstates the money-style gap

The API's `formatMoney` (`API:utils/money.ts:22-33`) prints the same style as the web: a symbol, then the amount with thousands separators and two decimals. So `askingPrice` matches. Only the statement notes ("12.50 USD") and the reconciliation lines ("1250.00") differ. The levy-payment refusals also print a bare "12.50" (`levy-payments.service.ts:57`); add those.

### 22. Low: isoDay is not exported (pattern 13 rule)

`isoDay` is a private function (`lib/owner-invoices.ts:263`). Name the exported formatters, `formatOwnerInvoiceDate` and `formatOwnerInvoicePeriod`.

### 23. Low: business-kit also exports StatTile (section 0 finding 3)

Business-kit exports `StatTile` as well (`components/business-kit/kpi.tsx:128`), and that is the one `TenantReceivablePanel` uses. Finding 3 should say so, so that row 13 imports the business-kit one and row 2 copies the local one.

### 24. Low: an exclusion is not a failure (rows 7 and 8)

Rows 7 and 8 put the exclusion under the "Skipped" pill with red reason text (`GenerateOwnerInvoices.tsx:420-434`). In the owner run, red means a failure. An exclusion is a recorded decision. Pick its tone in `RUN-DECISIONS.md`: amber, "waiting or owed", is the nearest existing meaning.

---

## What held up (checked, no correction needed)

- **The refusal wording.** All the module-layer, company read-only, entitlement, deal, hold, listing, levy, exclusion, quota and handover sentences match the code word for word.
- **R9-3.** The levy run is `POST` only, with no preview or dry-run flag: `Levy.Routes.ts:22-31`, and `postLevyRun` takes only `periodStart` (`LevyController.ts:116-128`).
- **R9-5.** The owner router mounts no association route (`PropertyOwner.Routes.ts:24-40`), and no non-admin route exposes `currentUse`.
- **R9-6, R9-7, R9-8, R9-9:** as stated.
- **The ageing analogue.** `TenantReceivablePanel` is right: its buckets are exactly the API's `receivableAgeBucket` (`books-subledgers.service.ts:200-202`). The overdue report's buckets are not.
- **The two-vocabulary rule** ("take the analogue's vocabulary, import the analogue's `StatusPill`") is clear and defensible.
- **The local copies.** `Section` is declared locally in exactly the nine files named. Making a local copy with a header comment fits decision 7.
- **Route gating.** It is by path prefix only (`proxy.ts`). There are no route-level layout guards, and `next.config.ts` needs no change.

## Finding counts

| Severity | Count | Findings |
|---|---|---|
| Blocking | 2 | 1, 2 |
| High | 6 | 3, 4, 5, 6, 7, 8 |
| Medium | 8 | 9, 10, 11, 12, 13, 14, 15, 16 |
| Low | 8 | 17, 18, 19, 20, 21, 22, 23, 24 |
| **Total** | **24** | |

Citation sample: 212 opened, 3 wrong.
