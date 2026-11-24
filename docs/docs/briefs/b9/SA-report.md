# Brief 9 SA (sales): report

**Branch:** sukaan-api `spike/b9-sa-sales`, from `spike/three-lines-integration` @ `9fad621`. **Worktree:** `C:\dev\sukaan-wt\b9-sa`. Throwaway worktree for the parent runs and the GU check: `C:\dev\sukaan-wt\b9-sa-scratch`, detached, left clean.
**Mongod:** 127.0.0.1:27172, dbpath `C:\dev\sukaan-wt\.mongo-b9-sa`. **Scripts and raw outputs:** `C:\dev\sukaan-wt\.sa-scripts\` (the golden-master script refuses any port but 27172), outputs in `.sa-scripts\out\`.
**Commits:** see the end. Committed as abdimalik, with no co-author line.

## What was done

| Item | State |
|---|---|
| A3 critical and high: H-1 to H-8 | **closed**, each with a fail-then-pass test |
| A3 medium and low: H-9 to H-16 | **closed** except the parts listed under "Not closed" (P3 datum, the printed resolution's names) |
| B: closing appends the buyer to the title chain | **done**, in the closing transaction. A resale by the buyer closes with no hold. A resale by the previous owner is refused (`SELLER_NOT_TITLE_HOLDER`) |
| B: G's deposit correction | **done**: `correctDeposit`, DealEvent kind `DEPOSIT_CORRECTED`, new books plan `src/services/books/deposit-correction-posting-plans.ts`. Refused once CLOSED and while a hold blocks. **Needs ledger review** (postings below) |
| D: R6-H-1 | **done**: any shared owner, prior or current, whatever the dates (R7-H-1(a)). Unit numbers normalised within a Building (`3A` = `3-A` = `3 a` = `3a`). The radius itself is unchanged |
| D: R6-H-5 | **done**: a user who opened, moved or raised a deal's hold may not CLEAR it; nor may its buyer or seller |
| Layer 4 (record scope) | **done** in sales' services, with the refusal type in a marked `STUB` block (`src/areas/sales/record-scope.ts`), because SW's tip had no layer-4 type |
| AC's deal-paper interface (`deal.service.ts` `attachSignedPaper`) | **applied**, per AC-report section 6: `uploadFile(..., { visibility: "private" })` and `recordDocument(..., { visibility })` in place of the inline `tx.document.create`. Because AC's `uploadFile`/`recordDocument`/`DOCUMENT_PRIVATE` exist only on AC's branch, they are stand-ins with AC's exact signatures inside a marked `STUB` block at the top of `deal.service.ts`. **At integration, delete the stub and import AC's versions.** On this branch alone the visibility is dropped (the base has no private upload and no `Document.visibility`). `recordDocument` writes the same fields the inline create did (status APPROVED, isRequired false). After this lands AC's one-line `"SALES_"` addition to `PRIVATE_ONLY_TYPE_PREFIXES` can go in |

## Gates

- **Golden master:** see "Commits". Run with `.sa-scripts/gm.sh` (slot-held, released by a trap), hook `phase0-through-step7.ts`, `--from-seed three-base/golden-master-out/t2-seed`, compared with `three-base/golden-master-out/base-steps`.
- **Architecture test, check-without-merge against GU's tip `b246a02`:** throwaway worktree, `merge --no-commit --no-ff b246a02`, `vitest run src/architecture`, **102/102**, then `merge --abort`. On my own tree: 82/82. No `code-area-map.ts` line was needed: every new file is under `src/areas/**` or `src/services/books/**`. No schema change.
- **tsc --noEmit:** clean.
- **Full vitest (FakePrisma), my tree:** **1296 passed, 0 failed**, 67 skipped (the mongo-backed files without a URL). The parent gives 1260.

### Mongo-backed tests, live mongod 127.0.0.1:27172, reported separately

| File | Parent `9fad621` | After |
|---|---|---|
| `src/areas/sales/double-sale.mongo.test.ts` (`TITLE_TEST_URL`) | **20 failed, 3 passed (23)**: `Argument offerPriceMinor is missing` (H's helper wrote H's stub Deal) | **24/24 passed** (the 23, plus the new real-close resale case) |
| `src/areas/sales/deal.service.mongo.test.ts` (`TIER2_INDEX_TEST_URL`) | **4 failed (4)**: `Argument currency is missing` on `listing.create` (F's Listing gained required fields after G wrote the fixture). Not in A3's list; found here | **4/4 passed** |
| `src/areas/sales/role-tables.mongo.test.ts` | 3/3 | 3/3 |

Parent outputs: `.sa-scripts\out\parent-mongo-double-sale.txt`, `parent-mongo-deal.txt`.

## Each defect, with its fail-then-pass test

All in `src/areas/sales/b9-sa-defects.test.ts` (FakePrisma with the schema, the real services, H's real check, nothing mocked but the global client, which is the same fake). New APIs are imported inside each test, so on the parent each test fails on its own.

**On the parent** (the file copied into the throwaway worktree at `9fad621`, run, then removed): **33 failed, 2 passed (35)**. The 2 that pass are deliberate characterisation guards that must keep passing: "the same name with two different identity numbers is two people (no match)" and "plot 12 in two genuinely different districts still does not match". Full output: `.sa-scripts\out\parent-defects.txt`.
**After:** **36/36 passed** (the 35, plus "a correction down the account cannot pay is refused", added with the postings assertion).

| Defect | Test | Parent: the failure | After |
|---|---|---|---|
| **H-1** (P6) seller not checked | `H-1 (P6): X sold to P, P is on the chain; X selling the same unit again to Q is refused` | `expected [] to include 'SELLER_NOT_TITLE_HOLDER'` (passed through) | pass |
| **H-1** (P6b) | `H-1 (P6b): a closed sale's buyer who is on the chain only from before that sale's seller does not count` | `expected undefined to be true` (no hold) | pass |
| **H-2** (P7) empty chain | `H-2 (P7): a unit whose chain has no owner and no identifier cannot close` | `expected [] to include 'NO_TITLE_CHAIN'` | pass |
| **H-3** (P10) edit to evade | `H-3 (P10): chain B's coordinates moved 10 km away before the close still match chain A's` | `expected [] to include 'SAME_COORDINATES'` | pass |
| **H-4** (G2) forfeit under a hold | `H-4 (G2): a deal held as a possible double sale is refused forfeiture, and the deposit stays held` | `promise resolved "{ depositMinor: 2500000, … }" instead of rejecting` (forfeited) | pass |
| **H-5** (P12) | `H-5 (P12): X gave up chain A in 2015 and is the current owner, and seller, on chain B` | `expected [] to include 'SHARED_PRIOR_OWNER'` | pass |
| **H-5** (P11) | `H-5 (P11): the same owner gave up title in 2015 on one chain and in 2023 on the other` | `expected [] to include 'SHARED_PRIOR_OWNER'` | pass |
| **H-6** (P14) | `H-6 (P14): the resolver's Person is never taken from the request` | `expected '…d0002' not to be '…d0002'` (the forged Person recorded) | pass |
| **H-6** | `H-6: the resolve endpoint's body may not name a resolver Person` | `expected true to be false` (zod accepted it) | pass |
| **R6-H-5** | `R6-H-5 (P14): the user who opened the deal cannot clear its hold` | `promise resolved "{ status: 'RESOLVED', … }" instead of rejecting` | pass |
| **R6-H-5** | `R6-H-5: the user who raised the hold cannot clear it; another user can` | `promise resolved "{ status: 'RESOLVED', … }" instead of rejecting` | pass |
| **H-7** (P4) | `H-7 (P4): Maxamed Cabdi Xasan and Mohamed Abdi Hassan, no ID, are one owner that cannot be ruled out` | `expected [] to include 'SHARED_PRIOR_OWNER'` | pass |
| **H-7** (P4b, phone) | `H-7 (P4b): the identical name on two Person rows; and the same phone` | `Target cannot be null or undefined` (no hold at all) | pass |
| **H-8** (P13) | `H-8 (P13): cleared while the other deal was an OFFER; that deal then CLOSES; the retry is held again` | `expected null not to be null` (closed through) | pass |
| **H-9** entry | `H-9: a swapped latitude and longitude is refused at entry in a Somali Company` | `promise resolved … instead of rejecting` | pass |
| **H-9** (P1, P2, P3b) | `H-9 (P1, P2, P3b): swapped, degrees-minutes typed as decimal, and a 3-dp rounding all match` | `expected [] to include 'SAME_COORDINATES'` | pass |
| **H-10** (P8) | `H-10 (P8): plot number 12 and parcel number 12 are compared as one set` | `expected null not to be null` | pass |
| **H-10** (P8b) | `H-10 (P8b): 12/B and B-12 are one key` | `expected null not to be null` | pass |
| **H-10** (P9) | `H-10 (P9): Wardhiigley and Wardigley are one district` | `expected null not to be null` | pass |
| **H-10** (P16) | `H-10 (P16): Arabic-Indic digits are digits` | `expected null not to be null` | pass |
| **R6-H-1** unit numbers | `R6-H-1: 3A, 3-A, 3 a and 3a are one unit number` | `undefined is not a function` (no normaliser) | pass |
| **H-11** (P17) | `H-11 (P17): one flat as 3A and 3-A in one Building, with the same (non-developer) owner, is held` | `expected [] to include 'SAME_UNIT_NUMBER'` | pass |
| **H-12** (P15) | `H-12 (P15): one photo behind every row and a witness entered twice do not score 100` | `expected 100 to be 55` | pass |
| **H-12** | `H-12: a witness who is a party to the transfer is no witness; an OTHER document is no sale deed` | `expected [ 'ELDERS_APPROVAL', … ] to include 'TRANSFER_DOCUMENTS'` | pass |
| **H-12** | `H-12: a tax receipt dated 2099 is refused at entry` | `promise resolved … instead of rejecting` | pass |
| **H-13** (G1) | `H-13 (G1): the hold from a refused close names the user who tried to close` | `expected null to be '…05af'` | pass |
| **H-14** | the mongo suite and G's real close (table above), plus `closing writes the buyer onto the chain…` in `double-sale-suite.ts`, run on both runners | 20/23 and 4/4 failed | 24/24 and 4/4 |
| **H-15** | `H-15: entries missing after the hold was written are written when the hold is found again` | `expected +0 to be 1` | pass |
| **H-16** (P5b) | `H-16 (P5b): SO-0012-3456 and SO 12 3456 cannot be ruled out as one owner` | `expected [] to include 'SHARED_PRIOR_OWNER'` | pass |
| **B** closing append | `B: a resale of a unit sold through the system closes without a hold; the previous owner selling again is refused` | `expected false to be true` (the resale was held) | pass |
| **B** correction | `B: corrected down and then up, attributed and dated…` / `refused once the deal is CLOSED` / `refused while a double-sale hold blocks the deal` | `correctDeposit is not a function` (×3) | pass |
| **Layer 4** | `Layer 4: a user scoped to one Building is refused a deal in another, with the layer-4 code` | `Cannot find module './record-scope'` | pass |

### How each is fixed (one line each)

- **H-1:** new match `SELLER_NOT_TITLE_HOLDER`: the deal's `sellerPersonId` must be the same human (same Person, or a shared identity number; never a look-alike) as the chain's last link, and that link must not be relinquished. A CLOSED counterpart deal counts as a resale only if its buyer holds a link **after** that deal's seller's last link.
- **H-2:** a chain with no owner, or with nothing that places the plot (no coordinates, plot or parcel number, Address, or numbered description), is `NO_TITLE_CHAIN` (key `NO_TITLE_CHAIN:<unit>:EMPTY`).
- **H-3:** coordinates, plot/parcel numbers, descriptions and Addresses are compared on **every value each chain has ever held**, replayed backwards from the `CHAIN_LOCATION_CHANGED` facts already written to Unit History on each edit. No schema change. The summary says when a match is on an earlier value.
- **H-4:** `forfeit` runs the same double-sale check as `close` first. On a block it writes a `FORFEIT_BLOCKED` DealEvent and throws `DoubleSaleBlocked` (409). FALLEN_THROUGH (refund) stays open.
- **H-5:** any owner on both chains, prior or current, matches whatever the dates. The window and precision slack only add words to the summary now.
- **H-6:** `resolvedByPersonId` is gone from the service input and from the body schema (`.strict()`, so a body naming one is a 400). The service finds the Person from the signed-in user's own login.
- **H-7:** `possiblySamePerson` (used only where a match blocks): a shared loose identity number, or, when the two do not carry *different* identity numbers, the same Somali-normalised full name (at least two words: x→h, c dropped, dh→d, kh→k, q→k, doubled letters collapsed, the Mohamed spellings folded) or the same normalised phone (digits, without 00/+252/leading 0).
- **H-8:** a SAME_UNIT key carries the counterpart's standing (`SAME_UNIT:<deal>:<LIVE|CLOSED>`). Chain-match and unit-number keys carry the sorted live/closed deals on the other unit (`…|<deal>:<standing>,…` or `|NO_SALE`). A counterpart opening or closing a sale raises a new hold.
- **H-9:** entry refuses coordinates outside the Company's country box (Somalia only is known). Matching also tries the other reading swapped and read as degrees-minutes, and widens the radius by both readings' rounding error (3 dp: about 79 m).
- **H-10:** plot and parcel numbers are one key set; tokens inside a key are sorted; Arabic-Indic and Eastern Arabic-Indic digits become ASCII first; localities are compared after Somali normalisation. Two genuinely different districts still veto (see RUN-DECISIONS).
- **H-11:** within one Building, coordinates, plot and Address are still not compared (R6-H-1 keeps that), but owners are, except the pair where both are owner 1 (the developer). Plus `SAME_UNIT_NUMBER`.
- **H-12:** a document attached to more than one item of evidence backs none of them (order-independent, so the score stays deterministic). Witnesses count once each and never if they are the transfer's buyer or seller. Only a SALE_DEED is a transfer document. Evidence dated more than a day in the future is refused at entry. The `missing` lines say why.
- **H-13:** `close` (and `forfeit`) pass `{ byUserId, byPersonId }` to the check.
- **H-14:** the suite's Deal helper writes G's required fields and names the seller. The raw-row mongo cases write G's required fields. G's mongo fixture writes F's Listing fields and a title chain. A real `close` with the real check runs in the shared suite, on both runners.
- **H-15:** a hold's `DOUBLE_SALE_HOLD_RAISED` entries are written idempotently (skipped per Unit when present) after the hold is created **and whenever the hold is found again**, so a failure between them delays an entry but never loses it.
- **H-16:** a loose identity key strips leading zeros from each digit run, used only as "cannot be ruled out".
- **B, closing:** `recordSaleOnTitleChain` runs inside the closing transaction, after the deposit is applied. It gives the seller's link its end date (only when it has none) and appends the buyer through `addTitleLink`. It fails closed if the Unit has no chain or no owner. The DealEvent's facts carry `titleLinkId`.
- **R6-H-5:** `HoldSelfClearanceRefused` (403, `HOLD_SELF_CLEARANCE_REFUSED`) on CLEARED when the resolver is the deal's `createdById`, the hold's `raisedByUserId`, or any DealEvent's `byUserId` on that deal, or when the resolver's Person is the deal's buyer or seller. UPHELD is open to anyone.
- **Layer 4:** `assertSalesRecordInScope` in `loadDeal`, `openOffer`, `getDeal`, `attachSignedPaper`, every transition, `correctDeposit`, the title chain's create/update/link/evidence, and `resolveDoubleSaleHold`. Company admins and global admins are Company-wide. Any other user is limited to their assigned Buildings, and a Unit in no Building is out of scope (fails closed). Another Company's record stays a 404. The controllers pass `salesRecordScope(req.user, companyId)` and put a refusal's `code` on the response. Today `/admin/sales` is ADMIN-only, so nothing a user sees changes.

## The deposit correction: postings, for the ledger agent

`correctDeposit({ companyId, dealId, depositMinor, note, occurredAt?, byUserId })`, `POST /admin/sales/deals/:dealId/deposit-correction`.

- **Allowed** in RESERVATION or CLOSING with a held deposit (`depositOutcome` null, `depositMinor > 0`, `depositAccountId` set).
- **Refused:**
  - once CLOSED, and in every state with no held deposit;
  - while any hold on the deal is not RESOLVED+CLEARED;
  - with no signed-in user, or a reason under 10 characters;
  - when the amount is unchanged, or more than the agreed price;
  - when dated in the future or before the deal's last change.
- **One transaction:**
  - a compare-and-set on `state`, `version` and the old `depositMinor` (`version` +1, `state` unchanged);
  - the Books gate;
  - the Cash & Bank row;
  - the Journal Entry;
  - the `DEPOSIT_CORRECTED` DealEvent (`fromMinor`, `toMinor`, `differenceMinor`, `accountId`, `accountTransactionId`, `journalEntryId`, byUserId, occurredAt, the reason as `note`).

| Correction | Journal (`sourceType` / `sourceId`) | Cash & Bank (`referenceType` `SALES_DEPOSIT_CORRECTION`, referenceId = Deal.id) |
|---|---|---|
| up by Δ (recorded less than was paid) | `SALES_DEPOSIT_CORRECTION` / `<dealId>:correction:<newVersion>`: **Dr Cash & Bank Δ / Cr Buyer Deposits Held Δ** | CREDIT Δ, `requireActive` |
| down by Δ (recorded more than was paid) | same source: **Dr Buyer Deposits Held Δ / Cr Cash & Bank Δ** | DEBIT Δ, `requireFunds` (refused if the account's balance cannot cover it) |

**Asserted in the test, exactly:** received 25000, corrected to 2500, then to 3000:

```
SALES_DEPOSIT_RECEIVED [<deal>]:              Dr Bank 25000                / Cr Buyer Deposits Held 25000
SALES_DEPOSIT_CORRECTION [<deal>:correction:2]: Dr Buyer Deposits Held 22500 / Cr Bank 22500
SALES_DEPOSIT_CORRECTION [<deal>:correction:3]: Dr Bank 500                  / Cr Buyer Deposits Held 500
Cash & Bank: CREDIT 25000 SALES_DEPOSIT; DEBIT 22500 SALES_DEPOSIT_CORRECTION; CREDIT 500 SALES_DEPOSIT_CORRECTION
```

Afterwards: held 3000, bank ledger 3000, account balance 1000 + 3000. Every entry balances, and no line touches a REVENUE account.

- **The plan** is `planHeldDepositCorrectionJournal` in the new `src/services/books/deposit-correction-posting-plans.ts`. It is built only from `planHeldDepositReceiptJournal` / `planHeldDepositRefundJournal`; **`deposit-posting-plans.ts` is not edited.** Its sales wrapper is `planDealDepositCorrection` (`deal-posting-plans.ts`), addressed to Buyer Deposits Held (2050).
- **The original receipt entry is left as it was.** The correction is its own dated entry.
- **Constants added**, additive lines in marked blocks: `JOURNAL_SOURCE.SALES_DEPOSIT_CORRECTION` (`posting-plans.ts`) and `CASH_AND_BANK_REFERENCE.SALES_DEPOSIT_CORRECTION` (`cash-and-bank-rules.ts`).
- **Closing, unchanged:** the deposit applied is the corrected `depositMinor`, Dr Held / Cr Owed to Sellers.

**Questions for the ledger agent:**
1. Is "the correction moves the cash record too" right? The other reading is that the cash was right and only the liability was mistyped.
2. Should a downward correction that the account can no longer cover be refused? It is today.
3. Is a per-version `sourceId` acceptable for `postingKey` uniqueness?

## RUN-DECISIONS (the smaller safe option, for the orchestrator to file)

- **SA-RD-1.** The deposit correction is a DealEvent kind (`DEPOSIT_CORRECTED`), not a new model. No schema change, so no `FROZEN_RESPONSE_OMIT` question arises.
- **SA-RD-2.** H-3 is solved by replaying the Unit History facts already written on each edit, rather than by a new append-only table or by refusing edits. No schema change.
- **SA-RD-3.** At closing, the seller's link gets its `relinquishedOn` only when it has none (a set-once CAS), with its own Unit History entry. Without it every sale through the system lowers the chain's completeness (LINKS_DATED). A recorded date is never changed.
- **SA-RD-4.** H-4: forfeiture runs the full double-sale check, not only "no open hold". This also covers a deal that never tried to close. Consequence: a deal with no title chain cannot be forfeited until it has one or its hold is cleared.
- **SA-RD-5.** R6-H-5: "raised or owns" is read as the user who opened the deal, any user who moved it (any DealEvent), and the user the hold was raised by. Nobody can clear it as the deal's buyer or seller. Only CLEARED is restricted. A deal with no recorded users does not block clearing.
- **SA-RD-6.** H-7: a name match needs at least two words after normalisation, and is overruled when both records carry different identity numbers. The brief's phrase "an exact normalised name plus another identifier" is read as "build the exact normalised name match, plus one other identifier (phone)". Each one alone is "cannot be ruled out", which matches A3's minimal fix and P4b.
- **SA-RD-7.** H-10: two **genuinely** different districts (after normalisation) still veto a plot-number match, so "plot 12, Hodan" and "plot 12, Wadajir" do not match. A3 asked for "never veto". I kept R6-H-1's "leave as built" and fixed only the transliteration case (P9). See round 7.
- **SA-RD-8.** H-11: within one Building, plot numbers are not compared either (A3 said skip only coordinates and Address). Flats share the building's plot number, so comparing it would hold every flat sale. The pair skipped for owners is "owner 1 on both chains" (the developer).
- **SA-RD-9.** H-9: the rounding-error widening is added on top of the capped radius (15 m, or the accuracies up to 50 m). The radius rule itself is untouched.
- **SA-RD-10.** H-9: the country box is enforced only for a Company whose `country` is Somalia (SO/SOM/SOMALIA). Other countries are unchecked.
- **SA-RD-11.** H-12: a document used by more than one item backs **none** of them, rather than "the first one wins". It is order-independent, so the score stays deterministic.
- **SA-RD-12.** Layer 4: an internal service caller that passes no `scope` acts Company-wide; the controllers always pass it. Cross-Company stays a 404 (no existence disclosure), not a layer-4 403.
- **SA-RD-13.** Layer 4's refusal is a STUB (`RecordScopeRefused`, 403, code `ACCESS_RECORD_SCOPE`, `layer: 4`) in `record-scope.ts`, because SW's tip had no layer-4 type. **Replace it with SW's at integration.**
- **SA-RD-14.** AC's deal-paper interface is behind a STUB in `deal.service.ts`, with AC's signatures. Delete it at integration (see the top table).
- **SA-RD-15.** Two files were found **zeroed (all NUL bytes)** after the 11:30 crash: `DealController.ts` and `Deal.Routes.ts`. I restored them from git and re-applied my edits. No other file of mine was affected (checked every modified file for NUL bytes).

## Round 7 candidates

- **R7-SA-1 (user-visible, money).** "Whatever the dates, any position" (R7-H-1(a)) means every sale by a person who owns another unit of the same Company is held. So is every sale between owners shared by two chains, including buyers who bought two units through the system. The rule is right for safety. But the hold volume, and the phone call each one costs, should be decided knowingly. One option: no hold when the shared owner's other link was itself recorded by a closed system sale.
- **R7-SA-2 (user-visible).** Name matching will hold common names that have no identity number (two-word "Mohamed Ali" pairs). Is the two-word minimum enough, or should it be three?
- **R7-SA-3 (irreversible in practice).** R6-H-5 as built: in a two-admin company where both admins touched the deal, nobody can clear its hold. There needs to be an escalation path (a third user, or GLOBAL_ADMIN), or a two-approver rule (R6-H-5's open question).
- **R7-SA-4 (money).** The deposit correction moves the Cash & Bank record with the liability, and refuses a downward correction the account cannot cover. The alternative is liability-only. Ledger decision.
- **R7-SA-5 (user-visible).** Plot 12 in two different districts: should it veto (as now, SA-RD-7) or only lower confidence (A3's ask)? A3 frames "never veto" as erring toward refusing. Building it would hold every same-numbered plot across a city.
- **R7-SA-6 (user-visible).** The country box refuses non-Somali coordinates at entry for a Somali Company. Is a Company ever going to hold land outside its country?
- **R7-SA-7.** Forfeiture now needs the title chain (SA-RD-4). A buyer who defaults on a unit with no chain cannot have their deposit forfeited until a chain exists. Is that the intended consequence of "no chain, no money to the seller"?

## Not closed, and why

- **P3, another datum (150 m):** not detectable without a radius change, and the radius is the owner's (R6-H-1). Unchanged.
- **A3 Q1 condition (SAME_UNIT inside the closing transaction):** not built. Protection still rests on F's Listing compare-and-set.
- **A3 Q2 condition (a `CHECK_FAILED` hold on a read failure):** not built. A read failure still refuses the close, with a 500 and no record.
- **The printed resolution naming people, not ids** (A3 Q3 gap): not built.
- **P19 (cross-Company):** by design (ADR-022).

## Where the brief or contract is wrong

1. **"Closing calls `addTitleLink`" alone would have made double sales the normal path.** A3 H-1 shows why: once the buyer is appended, the previous owner selling again passes, because the seller was never compared with the title. The brief's B fix is safe only together with H-1. Both are built here.
2. **A3's "the mongo suite that fails 20/23" was not the only broken one.** G's `deal.service.mongo.test.ts` also fails 4/4 at `9fad621`: F's Listing gained required `currency` and `stateChangedAt` after G's fixture was written. The integration report's "1,260 passed" hid both behind the skip.
3. **Contract §3, "SA adds the deposit-correction record" to `schema.prisma`:** not needed. A DealEvent kind is the record (SA-RD-1).
4. **R6-H-5's "the person who … owns a deal":** a Deal has no owner field. I read it as "the users who opened or moved it" (SA-RD-5).
5. **The architecture number:** the orchestrator's 82 is now 102 on GU's tip. I checked against `b246a02`.
6. **AC's line numbers drift:** `deal.service.ts:436`, `title-chain.service.ts:299/324` and `TitleController.ts:173` are base line numbers. On this branch they have moved (for example `attachSignedPaper` is now about line 620). I touched none of AC's TitleController upload lines, nor the chain's `DOCUMENT_SELECT` or read loop.
7. **"Normalise unit numbers within a Building (`3A` = `3-A`)" does not restore the shared-owner check inside a Building.** That is A3 H-11's point. Both are built here.

## Commits

| Commit | What | Golden master | Architecture vs GU `b246a02` |
|---|---|---|---|
| `393e7ee` | All the work above | **31/31 identical**, slot 1, run exit 0, compare exit 0, leak check clean (`golden-master-out/sa-c1*`) | 102/102 |
| `d6ddbfb` | The exact postings assertion, and the "correction the account cannot cover is refused" test (test only) | **31/31 identical**, slot 1, same checks (`sa-c2*`) | 102/102 |

- **Pushed:** `git push -u origin spike/b9-sa-sales`. Upstream tracking was lost when the config was rebuilt.
- **Commit messages:** each first commit was made with a placeholder message, then gated, then amended with the results **before** it was pushed. Nothing pushed was rewritten.
- **The defects test file during c1:** it was edited while c1's golden master ran. The golden master loads no test file, and the file went into `d6ddbfb` with its own run.
- **Left clean:**
  - mongod 27172 stopped at the end;
  - both GM slots released;
  - the throwaway worktree `b9-sa-scratch` left detached, with no changes and no merge in progress (I did not remove it: `git worktree remove` is forbidden);
  - no stash, no force-push, no branch deleted, nothing merged.

## Summary

1. All 16 A3 defects are closed in sales, except P3 (datum, the owner's radius) and the hold printout's names. Each has a test that fails on `9fad621` and passes after: 33 of 35 fail on the parent, and 36/36 pass after.
2. The seller must now hold the title (H-1). An empty chain counts as no chain (H-2). Every past identifier is compared (H-3).
3. Closing writes the buyer onto the title chain in the closing transaction. A resale by that buyer closes with no hold, and a resale by the previous owner is refused.
4. A deal held as a possible double sale can no longer be forfeited. Forfeiture runs the same check as closing.
5. The deposit correction is built with its own DealEvent kind and a new books plan beside `deposit-posting-plans.ts`, which is unedited. It moves the cash and the liability together, never touches income, and is refused once CLOSED or while held. It needs ledger review.
6. R6-H-1: any shared owner matches, whatever the dates. Unit numbers are normalised in a Building. R6-H-5: nobody who worked on a deal can clear its hold, and the resolver's Person comes only from their login.
7. Layer 4 (record scope) runs in every sales service, with a STUB refusal type until SW's exists. AC's deal-paper interface is applied behind a STUB with AC's signatures.
8. The mongo suites on a live mongod (27172): double-sale goes from 20/23 failing to 24/24, and G's deal suite from 4/4 failing to 4/4 passing.
9. Gates: GU check-without-merge 102/102; tsc clean; vitest 1296 passed, 0 failed; golden master as in Commits.
10. Two files zeroed by the 11:30 crash were restored from git. Seven round 7 candidates are listed above; the biggest is the hold volume that "whatever the dates" will produce.

## Reopened after reviews

**From `d6ddbfb` to `7452248`** on `spike/b9-sa-sales`, after the ledger review (`b9/LEDGER-REVIEW-SA-deposit.md`, defect SA-1 and the low note Q4) and the A3 re-check (`b9/RECHECK-A3-double-sale.md`, N-1 to N-4). Worktree `C:\dev\sukaan-wt\b9-sa`; mongod 127.0.0.1:27172 (stopped at the end); the throwaway worktree `b9-sa-scratch` for the d6ddbfb run and the GU check, left detached and clean. Scripts and raw outputs stay in `C:\dev\sukaan-wt\.sa-scripts\` (`out\d6ddbfb-reopened.txt`, `rev-probes-after.txt`, `rev-fixture-explicit-decimals.txt`, `mongo-reopened.txt`, `full-vitest-r1.txt`, `gm-r2.txt`). Committed as abdimalik, no co-author line.

### Each fix, with its fail-then-pass test

All in the new `src/areas/sales/b9-sa-reopened.test.ts` (FakePrisma with the schema, the real services, H's real check). **On `d6ddbfb`** (the file copied into the throwaway worktree, run, then removed): **17 failed, 5 passed (22)**. The 5 that pass are characterisation guards that must keep passing (a transition dated before the last transition is still refused; an owner current on both chains with the same acquisition day is still held; P11 and P12 are still caught; UPHELD is open to any login; a deed reused across two transfers, and the P15 photo, still back nothing). **After: 22/22.**

| Defect | Test | On `d6ddbfb`: the failure | After |
|---|---|---|---|
| **SA-1** (probe 1) | `SA-1 (probe 1): a second correction dated before the first is refused, so the dated books never show a negative held deposit` | `promise resolved "{ depositMinor: 200000, … }" instead of rejecting` (accepted; Held as of 11-03 was −27,000) | pass: refused, Held as of 11-03 is 1000.00 and as of 11-05 is 30,000.00 |
| **SA-1** (probe 2) | `SA-1 (probe 2): a withdraw dated before a correction is refused; dated after it, it goes through` | `promise resolved "{ depositMinor: 300000, … }" instead of rejecting` | pass |
| **N-1** cap | `N-1: a reading recorded to 1 decimal place is compared within 50 m, not 7.9 km` | `expected { distanceM: 2764.4, … } to be null` (a chain 2.8 km away matched) | pass: radius 50 |
| **N-1** 4 dp | `N-1: two readings recorded to 4 decimal places are compared within 15.8 m (7.9 m each), so plots 25 m apart stay apart` | `expected … to match object { radiusM: 15.8 }` (was 30.7) | pass |
| **N-1** legacy row | `N-1: a reading with no recorded precision (a row from before) uses the cap, never more` | `expected … to match object { radiusM: 50 }` | pass |
| **N-1** at entry | `N-1: the precision is recorded at entry (typed, or given), kept on an edit, and read by the check from the row, not the Float` | `typedDecimals is not a function` | pass |
| **N-1** probe | `N-1 (the reviewer's probe): one chain at 2.03, 45.3 no longer matches every other chain in the Company` | `expected [ 'SAME_COORDINATES' ] to not include 'SAME_COORDINATES'` | pass |
| **N-1** probe | `N-1 (the reviewer's probe): plots 25 m apart at 4 decimal places are not held on their coordinates` | `expected [ 'SAME_COORDINATES' ] to not include 'SAME_COORDINATES'` | pass (and a reading edited onto its neighbour's point is still caught) |
| **N-1** replay | `N-1: a chain recorded before precision was kept is compared within the cap` | `expected [] to include 'SAME_COORDINATES'` | pass |
| **N-2** | `N-2: an owner who is current on both chains, with acquisition dates years apart, is a person with two plots, not a double sale` | `expected [ 'SAME_COORDINATES', …(1) ] to not include 'SHARED_PRIOR_OWNER'` | pass |
| **N-3** (P14b) | `N-3 (P14b): a login with no Person may not clear a hold at all` | `expected 'CLEARED' to be 'HOLD_SELF_CLEARANCE_REFUSED'` | pass |
| **N-3** | `N-3: a second login of the human who opened the deal is refused; a login of another human clears` | `expected 'CLEARED' to be 'HOLD_SELF_CLEARANCE_REFUSED'` | pass |
| **N-3** | `N-3: the buyer under a second Person row sharing their identity number is refused` | `expected 'CLEARED' to be 'HOLD_SELF_CLEARANCE_REFUSED'` | pass |
| **N-4** | `N-4: one deed carrying the witnesses' signatures backs the transfer and both witnesses` | `expected [ 'TRANSFER_DOCUMENTS', …(4) ] to not include 'TRANSFER_DOCUMENTS'` (both zeroed) | pass |
| **N-4** | `N-4: the same paper uploaded twice (two Document rows, one content key) behind two approvals backs neither` | `expected [ 'TRANSFER_DOCUMENTS', …(2) ] to include 'ELDERS_APPROVAL'` (both counted) | pass |
| **N-4** service | `N-4 (through the service): two Document rows on one stored object are one paper` | `expected [ 'PRIOR_OWNER', …(4) ] to deeply equal ArrayContaining{…}` | pass |
| **Q4** | `Q4: a write conflict that survives the retries is DealStateChanged (409) for a correction and for an exit` | `expected 'Error:-' to be 'DealStateChanged:409'` (a raw error, no status) | pass |

### How each is fixed

- **SA-1.** One helper, `dateMove` (`deal.service.ts`, marked block), dates every move against the later of `deal.stateChangedAt` and the latest `occurredAt` among the deal's dated moves (DealEvent kinds `TRANSITION` and `DEPOSIT_CORRECTED`). Both `transition` and `correctDeposit` call it; `transitionDate` itself is unchanged. `CLOSE_BLOCKED` and `FORFEIT_BLOCKED` are left out on purpose: they are stamped with the clock, not a business date, and move nothing.
- **N-1.** `matchLocationLoose` now applies round 6's rule as written: radius = min(50 m, max(15 m, allowance A + allowance B)), where a reading's allowance is its stated accuracy plus the rounding error of the precision it was recorded to. The 15 m is untouched. The precision is a new `TitleChain.coordinateDecimals Int?` (schema, marked SA block, the first schema change by SA; `npx prisma generate` is needed after it): recorded at entry from an explicit `coordinateDecimals` (validation: integer 0..8) or, when the form gives none, from the values as typed (`typedDecimals`: a string keeps its trailing zeros, a number is read in its shortest form, and the greater of the two axes is taken, since a trailing zero on one axis is a zero, not a coarser reading). An edit of the reading records it again, and the `CHAIN_LOCATION_CHANGED` facts carry it, so the H-3 replay keeps each earlier reading's own precision; an earlier reading edited before this fix has none. A row with no recorded precision (null) is matched within the cap, 50 m, never more. Matching reads only the stored value: nothing infers precision from the Float any more (`recordedDecimals` is gone).
- **N-2.** `SHARED_PRIOR_OWNER` matches whatever the dates only when the shared owner **gave up** title on at least one of the two chains (`la.relinquishedOn || lb.relinquishedOn`). An owner still current on both has sold neither, and matches only when the two acquisition dates are close (one deed recorded twice). `double-sale.ts:524-557`, as the reviewer proposed. This is the orchestrator's default; the question stays with round 7 (R7-SA-1).
- **N-3.** `assertMayClear` (`double-sale.ts`, in the R6-H-5 block). A CLEARED needs a resolver with a Person (a login with none is refused: it cannot be told from anyone), and that Person is compared as the same human (`sameHuman`: the same row, or a shared identity number; never a look-alike) with the Person of every user who opened, moved or raised the deal, and with the deal's buyer and seller. The login comparison stays as well. Three existing fixtures (the defects test, `double-sale-suite.ts`, `TitleController.test.ts`) now give the clearing user a Person, as any real clearer must have.
- **N-4.** The pure scorer takes a `documentKey` per item: what identifies the paper's content (a content hash when the upload records one, else its stored object, else the Document id). `chainForScore` passes the Document's `url` (the stored object), because nothing records a content hash today. One transfer's `SALE_DEED` and its `WITNESS` items may share one paper (the deed carries the witnesses' signatures); any other reuse, across kinds or across transfers, makes the paper back none of its items, as before. The P15 photo still scores 55.
- **Q4.** `dealTransaction` wraps `withCashAndBankTransaction` for `transition` and `correctDeposit`: a write conflict that survives the five retries is thrown as `DealStateChanged` (409), not a raw Prisma error.

### The reviewer's probes and fixture, re-run (`.sa-scripts\out\rev-probes-after.txt`)

P0 to P20 as the reviewer left them (every deal naming the chain's current owner), on this tree:

- P1, P2, P3b still match; P3 (150 m, another datum) still passes, the owner's radius.
- P4, P4b, P5, P5b, P11, P12, P16, P17: still held on the same kinds. **P11 and P12 are still caught** (`SHARED_PRIOR_OWNER`): the owner gave up title on one chain.
- P14a and P14b: `HOLD_SELF_CLEARANCE_REFUSED`, now because the login has no Person. P14c: refused.
- P15: 55/100 PARTLY_EVIDENCED, unchanged.
- P13 **no longer runs as written**: its `OTHERUSER` has no Person, so the clearance is refused (N-3). The scenario is kept by H-8's test, whose clearer now has one.

**Hold rates on the reviewer's 120-plot fixture:**

| Fixture | Before (reviewer) | After |
|---|---|---|
| B: 120 clean plots, 15 people owning 2 each, 6 dp | **30/120 (25%)** SHARED_PRIOR_OWNER | **0/120** |
| A: the same plus one subdivider, first owner of 80 plots, 5 dp | **80/120 (67%)** SHARED_PRIOR_OWNER | **80/120**, all SHARED_PRIOR_OWNER: the subdivider gave up title on every one of the 80, so the rule still holds them; nothing on coordinates |
| C: as B, coordinates at 4 dp, plots 25 m apart | **119/120** SAME_COORDINATES | **13/120** SAME_COORDINATES with the precision read from the JSON number (the 13 are plots where both 4-dp values happened to end in 0, read as 3 dp, so the cap, 50 m, reached a 49.7 m neighbour); **0/120** when the form gives `coordinateDecimals: 4` (`rev-fixture-explicit-decimals.txt`) |
| The single 2.03, 45.3 chain | matched by every other chain (radius 7,885 m) | radius 50 m; matches only a chain within 50 m (test above) |

The subdivider case is the one the reviewer said needs the owner's decision: see R7-SA-8.

### RUN-DECISIONS (added)

- **SA-RD-16.** N-1 is a schema change (`TitleChain.coordinateDecimals Int?`, nullable, in a marked SA block). Recording precision at entry has to live on the row; a Unit History fact alone would not survive a read of the chain. No `FROZEN_RESPONSE_OMIT` question: TitleChain is a Brief 8 model. The field is additive, so the golden master is untouched (31/31).
- **SA-RD-17.** N-1, when the form sends no `coordinateDecimals`: the precision is read once, at entry, from the values as typed, taking the greater of the two axes. That is still a reading of what was typed, but it is fixed at entry and never re-derived; the web form should send the decimals explicitly, which gives 0/120 on fixture C against 13/120 without.
- **SA-RD-18.** N-1, a reading recorded before the fix (null precision) is matched within the cap, 50 m, rather than 15 m: the safer side, for existing rows only.
- **SA-RD-19.** N-3 refuses a CLEARED from any login with no Person. Consequence: in a company whose admins have no Person rows, no hold can be cleared until one is created and linked. UPHELD is unchanged.
- **SA-RD-20.** N-4's content identity is the stored object (`Document.url`) today, because no content hash exists on Document and the upload call site is AC's. The scorer already keys on a hash when one is passed (`documentKey`); AC's `recordDocument` would need to record one for duplicate uploads to be caught as one paper. The legitimate-sharing group is narrow on purpose: one transfer's deed and its witnesses, nothing else.
- **SA-RD-21.** SA-1 counts only `TRANSITION` and `DEPOSIT_CORRECTED` events as dated moves. A refused close or forfeiture is stamped with the clock and is not a move.

### Round 7 candidates (added)

- **R7-SA-8 (user-visible).** The subdivider: a person who was the first owner of 80 plots and sold each one holds 80/120 sales as SHARED_PRIOR_OWNER, under both the old rule and N-2's. One option: no hold where the shared owner's link on the *other* chain ended by a recorded sale whose buyer is that chain's next owner (the title passed on, in the record). It needs the owner's decision.
- **R7-SA-9 (ops).** N-3: every user who may clear holds needs a Person linked to their login (ADR-024's single login per Person). Today's admin accounts may have none.
- **R7-SA-10 (interface ask, AC).** A content hash on Document, recorded at upload, so the completeness score sees a file uploaded twice as one paper.

### Gates for this commit

- **Golden master:** `.sa-scripts/gm.sh r2` on the committed tree, slot 1 (15:11 to 15:13, released by the trap), hook `phase0-through-step7.ts`, `--from-seed three-base/golden-master-out/t2-seed`, compared with `three-base/golden-master-out/base-steps`: **31/31 files identical**, run exit 0, compare exit 0; simulated provider calls 6, refused 0; leak check clean (`gm-r2.txt`). An earlier run on the uncommitted tree with the same code (`gm-r1.txt`) was also 31/31.
- **Architecture, check-without-merge against GU's `b246a02`:** `merge --no-commit --no-ff` in the throwaway worktree at `7452248`, `vitest run src/architecture` **102/102**, `merge --abort`, tree clean. On my own tree: 82/82.
- **tsc --noEmit:** clean.
- **Full vitest (FakePrisma):** **1319 passed, 0 failed**, 67 skipped (the mongo-backed files without a URL); 117 files passed, 10 skipped. The tree at `d6ddbfb` gave 1296. (`full-vitest-r1.txt`).
- **Sales, sales controllers, books, financial, validation and test-support files:** 591 passed, 11 skipped (602).

### Mongo-backed tests, live mongod 127.0.0.1:27172, reported separately

| File | Result |
|---|---|
| `src/areas/sales/double-sale.mongo.test.ts` (`TITLE_TEST_URL`) | **24/24 passed** |
| `src/areas/sales/deal.service.mongo.test.ts` (`TIER2_INDEX_TEST_URL`) | **4/4 passed** |
| `src/areas/sales/role-tables.mongo.test.ts` (`TIER2_INDEX_TEST_URL`) | **3/3 passed** (3/3 alone, exit 0, `mongo-reopened-roles.txt`; the three-file run passed 31/31 but exited 1 on two vitest-worker `Timeout calling "onTaskUpdate"` RPC errors, because the full FakePrisma run overlapped it) |

One false start, recorded: my first run gave the URLs a database path (`/sa_title_reopened?…`), and `role-tables.mongo.test.ts` then read its raw client from `b8f_role_tables_test` and its Prisma client from the path (`Unit not found`, 3/3 failed). The suites document a URL with no path; with it, all pass (`mongo-reopened.txt`).

### Commit

| Commit | What | Golden master | Architecture vs GU `b246a02` |
|---|---|---|---|
| `7452248` | SA-1, N-1 to N-4, ledger Q4, with the 22 tests above | **31/31 identical**, slot 1, run exit 0, compare exit 0, leak check clean (`golden-master-out/sa-r2*`, `.sa-scripts\out\gm-r2.txt`) | 102/102 |

Pushed with `git push -u origin spike/b9-sa-sales`. The commit was made with a placeholder message, gated, then amended with the results before it was pushed; nothing pushed was rewritten. Left clean: mongod 27172 stopped, no slot held, `b9-sa-scratch` detached at `7452248` with no merge in progress, no stash, no force-push, nothing deleted or merged.

### Summary

1. SA-1 is closed: one dating helper serves `transition` and `correctDeposit`, and both ledger probes are now refused; the dated books never show a negative held deposit.
2. N-1 is closed: the widening is capped at 50 m, precision is recorded at entry on a new nullable `coordinateDecimals`, rows without one use the cap, and the 2.03, 45.3 chain and the 4-dp grid no longer mass-hold (119/120 to 13/120, or 0/120 with the precision sent).
3. N-2 is closed as the reviewer proposed: a shared owner matches whatever the dates only after giving up title on one chain; fixture B goes from 30/120 to 0/120, the subdivider's 80/120 stays and is R7-SA-8; P11 and P12 are still caught.
4. N-3 and N-4 are closed: clearing compares Persons and refuses a login with no Person; a shared paper is known by its content key, and one transfer's deed may back its witnesses.
5. Ledger Q4 is done: a surviving write conflict answers "deal changed" (409).
6. Gates: 17 of 22 new tests fail on d6ddbfb and 22/22 pass after; golden master 31/31; GU check 102/102; tsc clean; mongo suites live and green on the documented URL.

## N-1 per the owner's ruling

**From `7452248` to `1b89aa4`** on `spike/b9-sa-sales`, pushed (`7452248..1b89aa4`). The owner (round 7, N-1, `docs/questions/PHASE-0-answers-round-7-partial.md`): *"Coarse coordinates are not weak location evidence, they are no location evidence: below a stated precision, drop the location check for that chain entirely and let the other checks decide, rather than widening a circle until it matches the whole book."* The 50 m cap built at `7452248` is replaced by that rule, in its smallest form. Worktree `C:\dev\sukaan-wt\b9-sa`; mongod 127.0.0.1:27172 (stopped at the end); the throwaway worktree `b9-sa-scratch` for the 7452248 runs and the GU check, left detached at `1b89aa4` and clean. Scripts and raw outputs in `C:\dev\sukaan-wt\.sa-scripts\out\` (`7452248-n1-owner.txt`, `rev-probes-7452248-before-n1.txt`, `rev-probes-after-n1.txt`, `rev-fixture-explicit-after-n1.txt`, `gm-n1.txt`, `mongo-n1.txt`, `tsc-n1.txt`, `gu-merge-n1.txt`, `gu-arch-n1.txt`, `full-vitest-n1.txt`). Committed as abdimalik, no co-author line.

### The change

- **A reading counts as location evidence only when it fits inside the 15 m radius**: recorded to at least 4 decimal places (`MATCH_THRESHOLDS.minCoordinateDecimals`; one step of the last digit is about 11 m) and, when a stated accuracy is given, that accuracy is 15 m or better. `isLocationEvidence` / `locationEvidenceGap` in `title-match-rules.ts` are the one place this is decided.
- **Otherwise the location comparison is dropped for that chain in both directions**: `matchLocationLoose` (and the strict `matchLocation`) return null when either reading does not count. It neither matches nor blocks; same unit, same plot, same address and shared owner still run.
- **No widening and no cap.** The radius between two qualifying readings is exactly `sameLocationRadiusM` (15 m, the owner's, unchanged). `maxLocationRadiusM`, `readingAllowanceM` and `roundingErrorM` are removed.
- **Null `coordinateDecimals`** (no stated precision) is not location evidence (SA-RD-22 below).
- **Completeness:** `COORDINATES` is earned only when the coordinates count; `chainForScore` passes `coordinateDecimals`; the missing line names the gap: "The coordinates do not count as location evidence: coordinate precision not recorded." / "...: coordinate precision too coarse (2 decimal places; at least 4 are needed)." / "...: coordinate accuracy (20 m) worse than 15 m."
- **The H-2 empty-chain reason** counts coordinates as placing the plot only when they count (SA-RD-23).
- **The H-3 replay:** `updateTitleChainLocation` writes the precision into the `CHAIN_LOCATION_CHANGED` fact whenever the reading changes, even if the precision itself is unchanged, so the replay reads the earlier reading's own precision instead of nulling it (SA-RD-24). Without this, H-3 (P10) failed under the new rule: a reading moved from one 4-dp point to another omitted the unchanged precision from the fact, the replay read it as null, and the earlier reading stopped counting.

### Fail-then-pass tests

Run on `7452248` with the new test files copied into `b9-sa-scratch` (`7452248-n1-owner.txt`): **15 failed, 89 passed (104)** across the five files. On `1b89aa4`: all pass (sales tree 153/153; full run below).

| Test (file) | On `7452248`: the failure | After |
|---|---|---|
| `N-1: a reading below 4 decimal places matches nothing by location, however near; two at 4 or more are compared within exactly 15 m` (reopened) | `expected { distanceM: +0, radiusM: 50, ... } to be null` | pass: radius 15 |
| `N-1: a stated accuracy worse than 15 m makes a reading no location evidence; 15 m or better keeps it` (reopened) | `expected { distanceM: 3, radiusM: 40, ... } to be null` | pass |
| `N-1: a reading with no recorded precision is no location evidence (SA-RD-22)` (reopened) | `expected { distanceM: +0, radiusM: 50, ... } to be null` | pass |
| `N-1 (the reviewer's probe): the 2.03, 45.3 chain matches nothing by location, near or far, and alone it places nothing` (reopened) | `expected [ 'SAME_COORDINATES' ] to not include 'SAME_COORDINATES'` (a chain 10 m away was held) | pass: no SAME_COORDINATES near or far; the coarse chain itself is held `NO_TITLE_CHAIN` ("no coordinates precise enough to count") |
| `N-1 (the reviewer's probe): plots 25 m apart at 4 decimal places are not held on their coordinates; one edited onto its neighbour's point, at 4 dp, is` (reopened) | `expected { radiusM: 15.8, ... } to match object { radiusM: 15 }` | pass: 0 location holds on the grid; the edited neighbour is caught within 15 m |
| `N-1: two qualifying chains 10 m apart are still held, within exactly 15 m; so are two 4-dp readings one step (11 m) apart` (reopened) | `expected { radiusM: 15.8 ... } to match object { radiusM: 15 }` | pass |
| `N-1: a coarse chain on the same plot number is still held, by SAME_PLOT alone` (reopened) | `expected [ 'SAME_COORDINATES', 'SAME_PLOT' ] to deeply equal [ 'SAME_PLOT' ]` | pass |
| `N-1: P12 and P11 are still caught when every chain's coordinates are coarse: a shared owner who gave up title` (reopened) | `expected [ 'SAME_COORDINATES', 'SHARED_PRIOR_OWNER' ] to deeply equal [ 'SHARED_PRIOR_OWNER' ]` | pass (the N-2 P11/P12 test with fine coordinates also still passes) |
| `N-1: a chain recorded before precision was kept (null) is no location evidence: it neither matches nor blocks, and the other checks decide` (reopened) | `expected [ 'SAME_COORDINATES' ] to deeply equal []` | pass: the same point is not matched; the same plot number still is (SAME_PLOT) |
| `N-1: coordinates that do not count as location evidence earn nothing in the completeness score, and the gap is named` (reopened) | `expected { key: 'COORDINATES', met: true, ... } to match object { met: false, earned: +0 }` | pass |
| `never widens the radius (round 7 N-1): a stated accuracy worse than 15 m makes a reading no location evidence` (rules) | `expected { distanceM: 3, radiusM: 40, ... } to be null` | pass |
| `a reading below 4 decimal places, or with no recorded precision, is no location evidence` (rules) | `TypeError: isLocationEvidence is not a function` | pass |
| `coordinates that are not location evidence ... earn nothing, and the gap is named` (completeness) | `expected 100 to be 95` | pass |
| `never widens the radius (round 7 N-1): two 20 m fixes 3 m apart are no location evidence and are not held; two 10 m fixes are, within 15 m` (double-sale suite, FakePrisma and mongo) | `expected [ { ...(5) } ] to deeply equal []` (held within 40 m) | pass, in both the FakePrisma and the live mongo run |
| `H-9 (P1, P2, P3b): swapped and degrees-minutes typed as decimal match; a 3-dp rounding is no location evidence` (defects) | `expected [ 'SAME_COORDINATES' ] to not include 'SAME_COORDINATES'` | pass |

Guards that pass before and after, kept: the N-2 P11/P12 test; `N-1: the precision is recorded at entry (typed, or given), kept on an edit, and read by the check from the row, not the Float`. Fixtures updated for the rule, not weakened: the completeness `full()` rows and the H-12 / N-4 `base()` rows now carry `coordinateDecimals: 5` (a `ChainForScore` without it earns no `COORDINATES`); the suite's 100/100 row carries `coordinateDecimals: 4`; the N-2 two-plots test places its chains at 4 dp (at 2 dp, alone, they would place nothing); H-9's raw rows carry the precision the row would have.

### The reviewer's probes and fixture, before and after (`rev-probes-7452248-before-n1.txt`, `rev-probes-after-n1.txt`)

P0 to P20 as the reviewer left them. Identical before and after except:

- **P3b** (one reading rounded to 3 dp, no plot number): `BLOCKED:SAME_COORDINATES` -> `BLOCKED:NO_TITLE_CHAIN`. The 3-dp reading is no location evidence, and with nothing else on the chain it places nothing (SA-RD-23). It is still refused, for the right reason.
- **P10** and **P18** (coordinates edited to a 1-dp point): `SAME_COORDINATES` -> `NO_TITLE_CHAIN,SAME_COORDINATES`. The earlier 4-dp reading still matches through the H-3 replay; the current 1-dp reading places nothing.
- P0, P1, P2 (4 and 5 dp) still match; P3 (150 m) still passes; P4 to P9, P11, P12, P14, P15 (55/100), P16, P17, P19, P20 unchanged. P13 still does not run as written (its clearer has no Person, N-3).

**Hold rates on the reviewer's 120-plot fixture:**

| Fixture | `7452248` (before) | `1b89aa4` (after) |
|---|---|---|
| A: one subdivider, first owner of 80 plots, 5 dp | 80/120 SHARED_PRIOR_OWNER | **80/120** SHARED_PRIOR_OWNER (R7-SA-8, unchanged) |
| B: 120 clean plots, 15 people owning 2 each, 6 dp | 0/120 | **0/120** |
| C: as B, 4 dp, plots 25 m apart, precision read from the JSON number | 13/120 SAME_COORDINATES (values ending in 0 read as 3 dp; the cap reached a 49.7 m neighbour) | **0/120** |
| C with `coordinateDecimals: 4` sent by the form | 0/120 | **0/120** (`rev-fixture-explicit-after-n1.txt`) |
| The single 2.03, 45.3 chain | radius 50 m: matched any chain within 50 m | matches nothing by location; alone, held `NO_TITLE_CHAIN` |

### RUN-DECISIONS (added)

- **SA-RD-22.** A reading with no recorded precision (`coordinateDecimals` null: a row or an earlier fact from before precision was kept) is **not** location evidence. The owner's rule speaks of "a stated precision"; none is stated. Such a chain is still compared on plot, address and owners, and if it has a plot number, parcel number, Address or numbered description it is placed. The previous default (SA-RD-18, the cap for such rows) is withdrawn.
- **SA-RD-23.** The H-2 empty-chain test counts coordinates as placing the plot only when they count as location evidence. A chain with only coarse coordinates has nothing any check can compare, so its sale is held `NO_TITLE_CHAIN` ("nothing that places the plot (no coordinates precise enough to count, ...)") until a plot number, Address or a precise reading is added: err toward refusing. The smaller option (treat coarse coordinates as placing the plot) would let such a chain close with no comparison made at all.
- **SA-RD-24.** When a reading changes, its `CHAIN_LOCATION_CHANGED` fact carries `coordinateDecimals` before and after even when the precision is unchanged. The precision is part of the reading; the replay must not have to guess it. A fact with a reading and no precision is from before precision was kept and reads as none.
- **SA-RD-25.** The strict `matchLocation` (exported, used by its tests) is given the same gate and the same fixed radius as `matchLocationLoose`, so there is one location rule, not two.

### Round 7 candidates (added)

- **R7-SA-11 (interface ask, web).** The form must send `coordinateDecimals` explicitly. SA-RD-17 made this advisable; the owner's rule makes it consequential: a 4-dp reading whose last digit is 0 (2.0470), sent as a JSON number, reads as 3 dp and is no location evidence. The API accepts the field today (`TitleValidation`, 0..8).

### Gates for this commit

- **Golden master:** `.sa-scripts/gm.sh n1` on `1b89aa4`, slot 1 (19:33:23 to 19:34:34, released by the trap), hook `phase0-through-step7.ts`, `--from-seed three-base/golden-master-out/t2-seed`, compared with `three-base/golden-master-out/base-steps`: **31/31 files identical**, run exit 0, compare exit 0 (`gm-n1.txt`).
- **Mongo-backed tests, live mongod 127.0.0.1:27172** (`mongo-n1.txt`): `double-sale.mongo.test.ts` (`TITLE_TEST_URL`) **24/24**; `deal.service.mongo.test.ts` (`TIER2_INDEX_TEST_URL`) **4/4**; `role-tables.mongo.test.ts` (`TIER2_INDEX_TEST_URL`) **3/3**. The eight non-sales suites in this tree were run in the same pass: five pass; `assoc-statements-fund`, `levy-payments` and `unit-handover` fail with `PrismaClientValidationError` (`Argument listingId is missing` on `deal.create`, `Argument basisPoints is missing` on `levy.create`): the three-base-era copies of B1's and AS's suites on this branch, which pass none of those fields, against a schema that has required them since before `7452248` (`git show 7452248:...` has 0 occurrences of either in the suites). Pre-existing on this branch, untouched by `1b89aa4` (nine sales and test-support files, no schema), and all three pass on the integration tip (INTEGRATION-report, "Re-integration after N-1").
- **tsc --noEmit:** clean (`tsc-n1.txt`).
- **Architecture, check-without-merge against GU's `b246a02`:** in `b9-sa-scratch` detached at `1b89aa4`, `merge --no-commit --no-ff b246a02` ("Automatic merge went well"), `vitest run src/architecture` **102/102**, `merge --abort`, tree clean (`gu-merge-n1.txt`, `gu-arch-n1.txt`).
- **Full vitest (FakePrisma, no database variables):** **1325 passed, 0 failed**, 67 skipped (the mongo-backed files without a URL); 117 files passed, 10 skipped. `7452248` gave 1319 (`full-vitest-n1.txt`).

One interruption, recorded: the session was stopped once after the commit and before the push; a background full-vitest run died with it and was re-run in the foreground (the result above). The stop left `b9-sa-scratch`'s index file corrupt (`bad signature 0x00000000`); that cache file was removed and rebuilt with `git reset` (nothing else touched; the worktree was clean before and after). Left clean: mongod 27172 stopped, no slot held, no stash, no force-push, nothing deleted or merged on the SA branch.

### Summary

1. The owner's N-1 is built in its smallest form: a reading is location evidence only at 4 or more recorded decimal places with any stated accuracy within 15 m; otherwise the location check is dropped for that chain in both directions and the other checks decide; the radius is exactly 15 m, with no widening and no cap.
2. Fifteen tests fail on `7452248` and pass on `1b89aa4`: the 2.03, 45.3 chain matches nothing by location, 4-dp plots 25 m apart give 0 location holds (13/120 -> 0/120 on the reviewer's fixture C), two qualifying chains 10 m apart are still held, a coarse chain on the same plot number is still held by SAME_PLOT, P11/P12 are still caught, and null precision is no location match.
3. Run decisions: null precision is no evidence (SA-RD-22), coarse-only coordinates place nothing (SA-RD-23, which turns P3b from SAME_COORDINATES into NO_TITLE_CHAIN), the location fact carries the precision (SA-RD-24), one location rule (SA-RD-25). One round 7 candidate: the form must send the decimals (R7-SA-11).
4. Gates: golden master 31/31, sales mongo suites live 31/31, tsc clean, GU check 102/102, full vitest 1325/0. Pushed `7452248..1b89aa4`.
