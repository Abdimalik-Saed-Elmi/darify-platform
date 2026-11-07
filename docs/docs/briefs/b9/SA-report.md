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
