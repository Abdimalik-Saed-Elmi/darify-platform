# Brief 16 Phase 3, P3-A: independent ledger review

Reviewer: ledger review (read-only on code). Friday 13 November 2026.
Subject: `spike/b16-p3a` @ 73f82cb in `C:\dev\sukaan-wt\b16-sa`, four commits on `fac1d3e`. I reviewed it by reading only. The worktree has no node_modules, so nothing was compiled or run. The builder ran nothing either (p3a-report.md, "Nothing was run"), so every test named below is unproven until the orchestrator's gates run.

I checked the builder's statement "no posting code changed" against the diff. It is true: nothing under `src/services/books/**` changed, and nothing in `deal-posting-plans.ts` or `settleDeposit`. What did change is who the existing postings now run for.

---

## Question 1: money when the Company itself is the seller

The deal postings, unchanged (`src/areas/sales/deal-posting-plans.ts:6-9`, called from `src/areas/sales/deal.service.ts:315-367` and `:370-415`). Both sales accounts are company-Book LIABILITY accounts (`src/services/books/sales-deposit-accounts.ts:21-24`: 2050 Buyer Deposits Held, 2060 Owed to Sellers). The lines carry only a `unitId` dimension: no `ownerId` and no seller party (`deal-posting-plans.ts:27-53`).

Worked example: price $55,000, deposit $5,500, seller = the Company's own Person.

| Step | Entry | Effect |
|---|---|---|
| OFFER | nothing | |
| OFFER -> RESERVATION (`reserve`, deal.service.ts:395-409) | Cash & Bank Account +5,500; JE **Dr Bank 5,500 / Cr 2050 Buyer Deposits Held 5,500** | Correct for any seller. The buyer's money is held. |
| RESERVATION -> CLOSING | nothing | |
| CLOSING -> CLOSED (`close` -> `settleDeposit` APPLY, :355-363) | JE **Dr 2050 5,500 / Cr 2060 Owed to Sellers 5,500**, memo "Deposit applied to the price, owed to the seller" | 2060 now holds 5,500 "owed to" the Company itself. |
| -> WITHDRAWN / FALLEN_THROUGH (REFUND, :325-345) | Cash & Bank -5,500; JE **Dr 2050 5,500 / Cr Bank 5,500** | Correct for any seller. |
| -> FORFEITED (:346-354) | JE **Dr 2050 5,500 / Cr 2060 5,500** | Same as the close: owed to the Company itself. |
| Deposit correction (:559-673) | Bank and 2050 move by the difference | Correct for any seller. |
| The other $49,500 of the price | **nothing, by any code** | Not posted. Nothing posts the balance of the price for any seller. |

After the close: Bank 5,500 Dr, 2060 5,500 Cr. The trial balance closes, and the Book stays balanced at every step. The Fund dimension is unchanged.

What is misleading: 2060 carries a liability whose creditor is the Company itself. Nothing can ever settle it in the ordinary way, because there is no "pay the seller" path out of 2060 for anyone (grep: only the two plan functions write it). The only way to clear it is a Manual Journal (`accounting.service.ts:765`, any company-Book account). For ten company flats at $5,500 each, the balance sheet shows $55,000 of liabilities that are really the Company's own equity or sale proceeds. No cash is lost or misdirected.

Nothing appears on an owner ledger, owner statement or payout screen for the Company's Person:
- The sales lines carry no `ownerId`.
- 2060 has no `systemKey`, so the per-party breakdown (`accounting.service.ts:615-625`, `PARTY_ACCOUNTS[systemKey]`) does not apply to it.
- PM's owner money is keyed on `Ownership.ownerId` (a User). The Company's Person has no User and no Ownership.

**Recommendation: leave the postings as they are, and list this as a known gap until the trading P&L run.** Of the three options:
- **Refusing the deposit step for company-owned sales: rejected.** The buyer's $5,500 is real cash in the bank. If the step is refused, staff will record that cash some other way, most likely a Manual Journal to income. That would put a deposit into income, which breaks a non-negotiable.
- **Posting nothing: rejected.** Cash would sit in a Cash & Bank Account with no journal entry, and the Account and its ledger would disagree.
- **Leaving it as is: recommended.** The receipt, refund and correction entries are right for any seller. The close and forfeit entries are balanced and only mis-label who the money belongs to. They can be reclassified later by one dated journal per deal (Dr 2060 / Cr the trading account), and the deal's `sellerPersonId` already identifies which balances need it. See F5 for the record.

---

## Findings

### F1 (Medium): unproven. No test or compiler has run.
Every test in this change is written but has never been run. The builder's own top risks are types (the zod union flowing into `OwnerRef`, the `target === undefined` narrowing at `unit-handover.ts:234-235`, `person.create` with an explicit `id`) and FakePrisma behaviour the tests depend on.
**Fix:** run the orchestrator's steps 1 to 6 of p3a-report.md, including the fail-on-fac1d3e run, before anything lands. Nothing in this review replaces that run.

### F2 (High): the Company as title holder now outranks a recorded Owner, and the handover then ends that Owner's Ownership.
Where:
- `src/areas/sales/deal.service.ts:166-170`: `resolveSeller` looks for a company title holder before the Ownership rule.
- `src/areas/core/ownership.service.ts:196-201, 254-256`: when `active.length > 0` the seller is never compared with the active owners. The new `sellerPersonId` is read only when there are none.
- The builder's test `deal-company-seller.test.ts`, "the title holder decides even when a stand-in owner is on record", fixes this behaviour as intended.

Scenario:
1. Unit 7 is owned by Faarax: an active Ownership, managed in PM, with $1,200 in rent on his owner ledger. Its title chain reads "Faarax, from 2019", with no date of giving up title.
2. A sales user appends `owner: { companySelf: true }`. `addTitleLink` checks neither that the previous holder relinquished title nor what the Ownership says.
3. An offer with no seller resolves to the Company. Before this change it resolved to Faarax, and the close was then held as `SELLER_NOT_TITLE_HOLDER`.
4. The close passes, because the seller is the last link. The SHARED_PRIOR_OWNER pairs that involve the Company's link are skipped. The $5,500 deposit goes to 2060 "owed to the seller", which is now the Company.
5. Handover with `to: "none"` or `"pm"`: `active = [Faarax]`, so his Ownership is ended on the transfer date and the buyer's begins. PM's listener ends his Mandate.

Faarax's $1,200 stays on his User's ledger, so it is not lost. But his title has been ended by a sale he was not party to, and the deposit has been booked as owed to the Company.

Part of this hole already existed: an explicitly named ordinary seller is never compared with the Ownership at handover. This change makes it the default when no seller is named, and the company path is what silences the close's check.

**Smallest fix, two lines:**
1. In `resolveSeller`, return the company title holder only when the Unit has no active Ownership. Otherwise fall through to the existing owner rule, so a disagreement between chain and Ownership shows up at the close as `SELLER_NOT_TITLE_HOLDER`.
2. In `transferOwnership`, refuse (for example `SELLER_NOT_RECORDED_OWNER`, 409) when `sellerPersonId` is the Company's own Person and `active.length > 0`.

Invert the "stand-in" test, and add a handover test for this exact case. Recommended but not required: refuse whenever `sellerPersonId` is given and is not among `active[].personId`. That closes the older version of the hole too, but check it against existing handover tests first.

### F3 (Medium): the Company's Person can be chosen as a buyer, prospective tenant, committee member or levy payer, by id.
Where:
- `src/areas/sales/deal.service.ts:137-142` (`findPerson`, used for the buyer)
- `src/areas/pm/reservation/reservation.service.ts:132-137`
- `src/areas/assoc/building-attachment.service.ts:156-163` (`assertLivePersons`, committee)
- `src/areas/assoc/levy-payments.service.ts:173`

None of them filters on `isCompanySelf`. Only the `/persons` picker hides it (`person-directory.service.ts:77`). The id is now on every company-held chain read (`links[].owner.id`) and in the contract, so a crafted body or a future picker that reads chains can use it.

Scenario: an offer on Faarax's flat with `buyerPersonId = <company Person>`.
- The close writes the Company onto the chain as current owner, and 2050 holds the Company's "own" $5,500 deposit.
- The handover is then refused (`BUYER_HAS_NO_OWNER_LOGIN`; the company Person can never get a login, `owner-login.service.ts:87`).
- The Unit is left closed in sales, with the title recorded to the Company and Faarax's Ownership still open.

This was already possible for a backfilled company Person, but its id was not exposed. The payout risk is nil: no Ownership, so no owner ledger. Merge: no merge service exists. Delete: `setPersonDeleted` has no product caller. Login: refused.
**Fix:** refuse `isCompanySelf` in those four lookups ("The company itself cannot be the buyer / tenant / committee member"). Deciding whether the Company may buy is an owner question, but until it is decided the answer should be no.

### F4 (Medium): "the Company itself" on a chain is the only key to selling a Unit with no recorded owner. Any sales-module user may set it, and it leaves no audit row.
Where: `src/controller/admin/sales/TitleController.ts:157-174` (`addLink`), `:383-387`, and `src/routes/admin/sales/Title.Routes.ts:24-31`. The only gates are `requireModule("sales")` and the record scope. `src/areas/sales/double-sale.ts:604` is the skip, unchanged but newly reachable.

Before this change, a Unit with no Ownership could not be handed over at all (`NO_RECORDED_SELLER`). Now one link with `companySelf: true` does three things:
- it lets an offer name no seller and no owner login;
- it removes the shared-owner check for every pair that involves that link;
- it lets the handover end nothing and start the buyer.

Scenario: an off-system owner's flat (no Ownership, title deed in Cali's name) is marked "the company itself" by a sales clerk and sold. The $5,500 deposit lands in 2060 as owed to the Company. The only trail is the Unit Event `TITLE_EVIDENCE_RECORDED` (`personIds: [company]`, `recordedByUserId` on the link). There is no AuditLog row, and the facts carry no flag saying the owner is the Company.

What the skip does not open:
- Pairs of real people (X on both chains) are still matched.
- SAME_UNIT and `SELLER_NOT_TITLE_HOLDER` still stop the same Unit being sold twice: after the first close the buyer is the last link.

So the residual double-sale exposure is the Company double-selling its own stock across two Unit records, plus the takeover in this scenario.

**Smallest fix:**
- Allow `owner: { companySelf: true }` only to the company administrator. Reuse the `NOT_COMPANY_ADMIN` gate of `owner-login.service.ts:56`.
- Write an AuditLog row when it is used.
- Put `ownerIsCompanySelf: true` in the link's Unit Event facts.

### F5 (Low): the company-self 2060 balances need a record that says so.
Where: `deal.service.ts:354, 363` (`facts.to = "OWED_TO_SELLERS"`).
This is the Question 1 recommendation in record form. No posting change is needed. Do two things:
- Add a known-gaps entry: "2060 includes deposits applied to or forfeited on the Company's own sales; they are the Company's money, to be reclassified by the trading P&L run."
- Optionally add `sellerIsCompany: true` to the APPLY/FORFEIT DealEvent facts, so the later reclassification reads a stored fact rather than recomputing from live Person data. This follows the "snapshot the basis" rule.

Any future "pay the seller out of 2060" feature must refuse company-self deals.

### F6 (Low): `TRANSFER_INSIDE_EARLIER_OWNERSHIP` is right. It is strict in one dead end.
Where: `src/areas/core/ownership.service.ts:204-219`.

What is right:
- It refuses any earlier row that starts on or after the transfer date, has no end date, or ends after it.
- `endDate == transferDate` is allowed, which matches the `[start, end)` periods.
- It is scoped to the company and ignores soft-deleted rows. So no two Ownerships can cover one day, and none can start inside an earlier one.
- No earlier Ownership is touched, so no owner ledger, Management Charge or levy balance attached to an earlier Ownership is moved or lost.

Its limit: a row with `isActive: false, endDate: null` covers nothing (`ownersForPeriod`), yet it is refused for ever, and the message's advice ("choose a later date") cannot help.
**Fix:** either treat an inactive row with no end as covering nothing, as `ownersForPeriod` does, or say in the message "an earlier Ownership has no end date; correct it first". This is the owner's question 4.

The company-held gap between the earlier owner's end and the buyer's start is UNOWNED for levies. A levy run over it needs an exclusion (`levy-run.service.ts:298-304, 365`). That is the "company has no Ownership row" decision, not a defect here, but the owner should know the Company's own flats then pay no levy for those days.

### F7 (Low): `to: "none"` on a Unit that is still in PM or an Association is recorded as "into no other business".
Where: `src/areas/core/unit-handover.ts:234, 276` and `src/controller/admin/unit/UnitHandoverController.ts:60-63`. `"none"` detaches only sales. An open RentalUnit or AssocUnit continues, yet `attached: null` and the audit text say the Unit entered no business.
The money is safe: PM's `beforeOwnershipChange` rent guards and joint-owner refusal still run for every target (`pm/unit-handover.ts:228-260`).
**Fix:** in the `"none"` path, report open roles of other modules, or word the audit "into no new business".

### F8 (Low): the fixed id.
Where: `src/areas/core/person.service.ts:154-156, 168-194`.

Across Companies it is safe:
- It is a SHA-256 of a prefixed company id, cut to 96 bits. A collision is negligible.
- Every lookup that uses it is scoped by `companyId` (`isCompanySelfPerson` :197-201, `findPerson`). The test "another Company's own Person: NO_RECORDED_SELLER" covers this.

Three small issues:
1. The id's leading 4 bytes are not a timestamp, so the comment "oldest first" in `readCompanySelfPerson` (orderBy id) is false for this row. Anything that orders Persons by id as a proxy for creation will misplace it.
2. If this Person is ever soft-deleted, the next `ensure` collides on its own `_id`, finds no live winner, and rethrows P2002 as a 500. No product path deletes it today.
3. `companySelfOwner` runs before the record-scope and chain checks in both controllers. So a caller who is then refused can still cause the Person to be created. That is harmless: there is one row, and it is idempotent.

**Fix:**
- (2): refuse with a plain error ("the company's own record was deleted; restore it") rather than a raw duplicate key.
- (1): correct the comment.

### F9 (Low): golden master.
For a Company that never uses this, I found nothing in the existing Phase 0 golden-master surface that moves:
- `resolveSeller` adds a read that returns null unless the chain's last link is an `isCompanySelf` Person.
- `transferOwnership` changes only when there is no active Ownership and the seller is that Person.
- `ownerRefSchema` accepts every old body, and the old shapes now also tolerate `companySelf: false`.
- New Persons are created only on `companySelf: true`.

Two outputs do change:
1. The `BUYER_HAS_NO_OWNER_LOGIN` `error` text (`ownership.service.ts:244`). The code and details are kept, and no other test pins the old text (grep).
2. The `UNKNOWN_TARGET` text. It is unreachable over HTTP, because validation answers first.

Both belong to spike routes, not to the frozen Phase 0 responses (ADR-018).

One theoretical case: a Company whose backfilled BACKFILL_COMPANY Person was already put on a chain as the last link by id would now see a no-seller offer resolve to it. **Fix:** none needed. The golden master run (expected 28/31) confirms it.

### F10 (Low): test gaps.
The real fail-then-pass tests, if they run: the handover's company-seller path (on old code, `NO_RECORDED_SELLER`), `TRANSFER_INSIDE_EARLIER_OWNERSHIP`, the offer with no seller (old code: "Name the seller"), the validation 400s, and the double-sale sibling cases, with their control on an ordinary Person (good).

Tests that restate the code:
- The FakePrisma race test stubs the duplicate-key error itself, because the fake does not hold `_id` unique. The only real proof is `person-company-self.mongo.test.ts`, and it is skipped without `TIER2_INDEX_TEST_URL`.

Untested:
- the close and forfeit postings for a company-seller deal: `close()` is never driven, by design ("it posts money");
- F2's case (company title plus another Person's active Ownership, then handover);
- the company Person as buyer, tenant or committee member (F3);
- the soft-deleted fixed-id path (F8);
- `"none"` on a Unit with an open PM role (F7).

**Fix:** add one `close()` test on a company-seller deal that pins the two JEs above (2050 -> 2060, $5,500), so the trading P&L run starts from a stated baseline. Add the F2 handover test with the fix.

---

## Questions 2 to 5 in brief
- **Ownership:** no overlapping Ownership or start-inside-earlier is possible on the new path (F6). No earlier owner's balance is touched. The real hole is the existing-Owner takeover (F2).
- **The double-sale skip:** newly reachable. Any sales user may set it, and only a Unit Event records it (F4).
- **The company Person:** it cannot get a login, it is not matched or merged (no merge exists), it is not deleted by any product path, and it receives no payout. It **can** be chosen by id as a buyer, tenant, committee member or levy payer (F3). The id is safe across Companies (F8).
- **Golden master:** no expected movement (F9).
- **Tests:** written, not run. See F1 and F10.

**Verdict: may land after F2 (and after F1's gates have actually run).**

---

## Re-look: `73f82cb..4f9bda9` (three commits: F2, F3, F4 and F8)

I reviewed this by reading only. The coordinator reports tsc is clean and the changed unit tests pass. The mongo suites and the golden master have not run yet.

**F2: closed at both ends, with one gap left at the offer (F11 below).**
- **The offer end.** `deal.service.ts:171-181`: `resolveSeller` now reads the active Ownerships (`isActive: true, isDeleted: false`) first, and asks the chain only when there are none. Faarax's scenario now resolves to Faarax, and the close is held as `SELLER_NOT_TITLE_HOLDER`. Tested (deal-company-seller.test.ts, "the reviewer's scenario"); the stand-in test is inverted.
- **The handover end.** `ownership.service.ts:220-228`: `SELLER_NOT_RECORDED_OWNER` refuses a company-self seller whenever any active Ownership exists. The refusal comes before any Ownership is written. The sales role's detach runs earlier in the same transaction, so a refusal rolls it back. The test shows Faarax's Ownership untouched and the sales role still open, for every target.
- **Inactive or ended Ownerships.**
  - An inactive row with no end date: `resolveSeller` may choose the Company, but `TRANSFER_INSIDE_EARLIER_OWNERSHIP` then refuses the handover.
  - An ended row whose end falls on or before the transfer date: allowed, with no overlap, as before.
  - A row still marked `isActive: true` but carrying a past end date: treated as an owner, so the Company is refused. That fails closed.
  - Nothing reopens the takeover.

**F11 (Medium, new; not a landing blocker).** A seller named outright is still accepted at the offer (`deal.service.ts:162-166`, the explicit branch).

Scenario: `sellerPersonId = <company Person>` on Faarax's flat.
1. The offer is accepted.
2. The close passes, because the chain's last link is the Company. The $5,500 deposit goes Dr 2050 / Cr 2060, and the buyer is appended to the chain.
3. The handover is then refused (`SELLER_NOT_RECORDED_OWNER`).

Faarax's Ownership is safe, which was F2's harm. But the deal is CLOSED and has no exit. The chain says the buyer owns the flat, while the Ownership still says Faarax.

Before P3-A, the same explicit naming with any Person was worse: the handover ended Faarax's Ownership.

**Smallest fix:** in the explicit branch, refuse a company-self seller when the Unit has an active Ownership ("The company cannot sell a unit that someone else owns"). That puts the same refusal at the offer, before any money moves.

**F3: closed.** All four refusals sit before any write:
- **Deal buyer:** `findPerson` runs before the offer's transaction. Tested, and no deal is written.
- **Reservation tenant:** `reservation.service.ts:217`, before the hold checks and the transaction.
- **Committee:** `assertLivePersons`, called at `:293` (before "anything is written", as its own comment says) and at `:427` (before the duplicate checks and writes).
- **Levy payer:** `levy-payments.service.ts:179`, before the gateway-reference read and every write.

The seller path still admits the company Person, as it must.

**F4: partly built. The missing audit row should not stop the landing.**
- Naming the Company is now refused to anyone without company-wide scope, by the `addTitleLink` check `scope.buildingIds !== null`.
- The check also catches the Company given by its Person id. `resolveOwner` detects it, and the building-level path reaches `addTitleLink` with the scope, so it is covered too.
- Every such link's Unit Event stores `ownerIsCompanySelf: true` beside `recordedByUserId` and `authorisedByPersonId`.

That is an attributed record that is never edited (ADR-012 and ADR-044), and it says who did it and when. The AuditLog row would duplicate it. List it for the owner.

One side note: the controller creates the company Person before this check runs, so a refused caller can still cause the single, idempotent row to exist. That is harmless.

**F8: closed.** A soft-deleted company Person now answers 409 `COMPANY_PERSON_DELETED`, both before the insert and after a duplicate key. The comment on the id order is corrected.

**Nothing new is broken that I can find.**
- The new refusals are additive and named.
- Only `LINK_RECORDED` facts grow, by a key that appears only for company links.
- No posting code changed.
- Nothing moves in the golden master for a Company that never names itself.

Still open from the first review: F5, F6, F7 and F10 (all Low), plus the mongo and golden-master runs.

**Verdict (re-look): may land. F11 should follow before the Company's own sales are used beyond the demo, and the mongo and golden-master gates must still pass.**
