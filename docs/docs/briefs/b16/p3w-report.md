# P3-W report: web fixes so the Dayax story can be clicked

Branch `spike/b16-p3w` (sukaan-web, worktree `C:\dev\sukaan-wt\b16-w1`), cut from `spike/b16-web-int` @ f7f8819. Tip `e20debe`, pushed. Four commits: c87e98d (W1+W3), 06d8639 (W2), 185c8da (W5+W7), e20debe (W6+W8). Nothing could be compiled, linted or run (no node_modules): everything below is by reading.

## Status
W1 done. W2 done. W3 done (Buyer and committee picker). W4 report only. W5 done on Edit association; not at creation (see questions). W6 done. W7 done. W8 done.

## Existing files changed (add to harness/allowlist.json)
- app/dashboard/admin/real-estate/deals/_components/OfferForm.tsx
- app/dashboard/admin/real-estate/deals/_components/ReserveDepositForm.tsx
- app/dashboard/admin/real-estate/deals/_components/DealDetailView.tsx
- app/dashboard/admin/real-estate/deals/_components/deal-types.ts
- app/dashboard/admin/real-estate/deals/_components/HandoverDialog.tsx
- app/dashboard/admin/buildings/_components/PersonSelect.tsx
- app/dashboard/admin/buildings/_components/businesses-api.ts
- app/dashboard/admin/buildings/_components/TitleChainDialog.tsx
- app/dashboard/admin/real-estate/titles/_components/AddOwnerDialog.tsx
- app/dashboard/admin/real-estate/titles/_components/title-types.ts
- app/dashboard/admin/real-estate/titles/_components/TitleDetailView.tsx
- app/dashboard/admin/real-estate/titles/_components/TitleEvidenceUpload.tsx
- app/dashboard/admin/owners/new/page.tsx
- app/dashboard/admin/owners/_components/BulkAssignUnitsDialog.tsx
- app/dashboard/admin/unit-assignments/_components/AssignDialog.tsx
- app/dashboard/admin/unit-assignments/_components/BulkAssignToOwnerDialog.tsx
- app/dashboard/admin/associations/_components/EditAssociationDialog.tsx
- app/dashboard/admin/associations/[id]/_components/RecordLevyPaymentForm.tsx
- components/ui/searchable-select.tsx (shared, one optional prop added; every existing use unchanged)
- app/dashboard/admin/financial/_components/CashAndBankAccountSelect.tsx (shared, two optional props added; every existing use unchanged)

No new files. Components created: 0 (two tiny local helpers: `MoveDate` in DealDetailView.tsx, `useDebounced` copied into PersonSelect.tsx; `dealOccurredAt` in deal-types.ts). Reused: DateInput (14 placements), PersonSelect, SearchableSelect, CashAndBankAccountSelect, Checkbox, ConfirmActionDialog, FinancialFormShell sections, local-day helpers.

## W1: dates on the deal screens
- API (read in b15-int): every deal move takes `occurredAt` (string, `new Date(...)`): `POST /sales/deals` (offer), `POST /sales/deals/:id/reserve`, `/start-closing`, `/close` (DealController.ts:28, 53, 83; deal.service `transitionDate`). Rules: not in the future by more than a day; not before the deal's previous move.
- OfferForm: field "Offer date" (DateInput, default today, max today), after Seller; also in the confirm summary. ReserveDepositForm: "Deposit date". DealDetailView: Start closing and Close sale confirm dialogs each carry a date ("Closing started on", "Sale closed on") through a local `MoveDate`, in the shape of the existing `RefundFrom` in the same file. Analogue: RecordLevyPaymentForm / RecordPaymentForm "Payment date".
- Format decision: `dealOccurredAt(ymd)` sends nothing when the day is today (API uses now) and `YYYY-MM-DDT00:00:00.000Z` otherwise. Reason: `dayToApiInstant` would send 00:00 UTC today, which is before the offer made earlier today, and the API would refuse "before the deal's previous change". A past-dated chain (offer 20 Mar, deposit 20 Mar, closing 20 Mar) is accepted (equal is allowed).
- Not verified: a DateInput popover inside an AlertDialog (ConfirmActionDialog) opening and being clickable. HandoverDialog already has one inside a Dialog; RefundFrom has a Select popover inside the same AlertDialog.
- Not changed: the Books Start Date (1 Aug 2026) may still refuse a deposit dated in March; unknown, not tested.

## W2: ownership start date
- API: `startDate` is `z.coerce.date()` on `POST /units/:id/owners/bootstrap` (required), `POST /owners/:id/ownerships/bulk` (optional), `PUT /units/:id/assignment` (optional).
- Added "Ownership start date" (DateInput, default today, max today, sent through `dayToApiInstant`) to: Owners > New (shown only when a unit is chosen; replaces `new Date().toISOString()` and the "today's date as start" sentence), BulkAssignUnitsDialog (owners), BulkAssignToOwnerDialog and AssignDialog (unit-assignments; in AssignDialog only when the save starts an ownership: a new assignment or a different owner). The owner's edit page already had a start date.
- Not verified: how the server treats a start date of today at 00:00 UTC when a reassigned previous owner started later the same day.

## W3: Person directory
- `GET /admin/persons?q=&kind=&limit=`: `q` is a server search on name, phone, national ID, passport, email; limit max 50 (default 20). The company's own Person is excluded. So the list cannot be "all" but search works.
- `PersonSelect` (the committee picker, buildings/_components) now asks the server again as the user types (300 ms debounce, as RecordUsageForm), keeping the chosen person on the button. To allow it, `SearchableSelect` got an optional `onSearchChange` (when given the list is not filtered again). `fetchPersons(q)` takes the text. This also fixes the committee picker's first-50 limit (both BusinessesStep and OpenAttachmentEditors use it). Search placeholder is now "Search by name, phone or ID…".
- OfferForm Buyer now uses `PersonSelect`; the sentence "no list of people exists yet" is gone; the now unused association-owners and deal-owners reads were removed from this form (the hooks stay in deal-api.ts, used elsewhere).
- Not verified: cmdk with `shouldFilter={false}` and `onValueChange` on the input (cmdk's `CommandInput` supports both).

## W4
Committee office "Chair": left as is.

## W5: the association's own account (contract p3b)
- EditAssociationDialog: new field "Cash & Bank Account". Not yet set: `CashAndBankAccountSelect` offering only `balance === 0` rows (new optional `filter`, `emptyText` props), with the contract's sentence "Choose an account that has never been used. Create one on Cash & Bank with an opening balance of 0 if there is none." Sent as `PATCH /associations/:id { name, periodApportionment, moneyAccountId }` only when one is chosen. Already set: read-only input with the account's name, from `GET /financial/accounts/:moneyAccountId` (the account is no longer in the list); no clear or change offered (the contract says not to).
- RecordLevyPaymentForm: when the loaded association has `moneyAccountId == null`, the "Receive into" hint becomes an amber sentence: "This association has no Cash & Bank Account yet, so a payment cannot be recorded. Set one on the association's page: Edit, then Cash & Bank Account." with a link to the page. The API's own refusal still shows in the toast if it is hit.
- AssociationForm (creation) not changed: the contract names only PATCH. The building tick creates the association with no account, so the step is: tick, then Edit association.
- Not verified: the association detail read carries `moneyAccountId` (types say so); the form's association read key matches the dialog's invalidation `["association", id]` (per the file's own comment).

## W6: the company itself as a title owner (contract p3a section 1)
- TitleChainDialog (building) and AddOwnerDialog (unit): a tick row "The company itself" (the tick-row idiom of BusinessesStep shared parts); ticked, Name and National ID are hidden and the body is `owner: { companySelf: true }`; unticked it is `owner: { identity: {...} }` as before. Evidence's "Transfer it belongs to" labels read ": the company itself".
- Displays: `PersonView.isCompanySelf?` added; TitleDetailView shows the name with "The company itself" under it and no national ID; the "Transfer to owner N: name (the company itself)" labels in TitleDetailView and TitleEvidenceUpload.

## W7: handover third choice (contract p3a section 3)
- HandoverDialog: "Hand over into" has "No business yet (the buyer simply becomes the owner)" (`to: "none"`, no associationId sent), with a sentence saying the unit joins no business yet. DealDetailView's Handover row reads "to the buyer, in no business yet" for `to === "none"`.
- The reworded owner-login refusal needs nothing (the button is keyed on the code).
- Not verified: what the unit-history event's `handover.to` holds for a "none" handover (I assumed `"none"`); an unexpected value would print "into an owners' association".

## W8: seller when the company holds the title (contract p3a section 2)
- OfferForm reads the unit's chain (`useUnitChain`); when the last link has `owner.isCompanySelf` and no `relinquishedOn`, Seller is a read-only input "<name> (the company itself)" with "The company holds the title of this unit, so it is the seller. There is nothing to pick.", and no `sellerPersonId` is sent.

## Questions for the orchestrator (no endpoint invented)
1. No endpoint lets a screen record a new Person (`POST /admin/persons` exists per the route fixture and the controller, but no web screen calls it). The Buyer can now be any recorded Person, but a brand-new buyer still has to be recorded elsewhere first. Should the Buyer picker (and the handover) offer "Record a new person" using `POST /admin/persons` { name, phone, nationalId }? I did not build it (no analogue form in the web).
2. Should the Edit association account be changeable once set, or clearable? The contract says not to offer it.
3. Creation with an account (Associations > New, and the building tick): the API contract has PATCH only. Fine to leave as tick, then Edit?
4. `GET /admin/persons` caps at 50 and has no paging; search is the only way past 50.

## Risks
- Nothing compiled. Highest-risk lines: the `SearchableSelect` change (shared by roughly 40 screens; the change is only active when the new prop is passed), the DateInput inside AlertDialog, and TS narrowing in TitleDetailView (`!l.owner?.isCompanySelf && (l.owner?.nationalId || ...) && ...`).
- `todayLocal()` is used for the "today" default and `max`; east of UTC near local midnight, `dealOccurredAt` sends nothing (now), which is correct.
- Line endings: PersonSelect.tsx was written with LF (git warned it will convert to CRLF); other files were edited in place.
- Property Management screens: only Owners > New, the owners' bulk-assign dialog and the unit-assignments dialogs changed, each by one added date field; no existing field moved.

## Follow-up (after the contract amendments)
- W8 tightened: OfferForm shows the company as the seller only when the last title link is the company itself, not relinquished, AND the unit's history (already read by `useUnitOwners`, `GET /units/:id/history`) shows no current owner (`isActive` and no `endDate`; a `current` flag was added to the hook's rows in deal-api.ts, existing callers unaffected). Waits for that read to succeed before claiming the company. Files: OfferForm.tsx, deal-api.ts.
- New error codes, checked by reading, no change needed: SELLER_NOT_RECORDED_OWNER and TRANSFER_INSIDE_EARLIER_OWNERSHIP (HandoverDialog throws the API sentence into the red toast; only BUYER_HAS_NO_OWNER_LOGIN is special-cased by code); COMPANY_PERSON_DELETED (AddOwnerDialog and TitleChainDialog toast the API sentence); COMMITTEE_PERSON_IS_COMPANY (Businesses step shows the sentence in a toast and the inline refusal block); PAYER_IS_COMPANY (levy payment form toast); ASSOCIATION_ACCOUNT_NOT_DELETABLE (Cash & Bank Column.tsx delete: toast "Cannot delete" with the API sentence). Delete is not hidden for an association's account (the web has no read telling which account belongs to one without a new call).
- Contract note 53 (names of a company-sold deal's seller): DealDetailView resolves the seller through the double-sale preview, which names the seller itself; not checked against the company's Person. Could not verify without running.
