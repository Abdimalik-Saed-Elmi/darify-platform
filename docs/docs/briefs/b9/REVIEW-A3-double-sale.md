# Review A3: section H's double-sale detection and its matching logic

**Reviewer:** independent (Brief 9), read-only.
**Code reviewed:** sukaan-api `spike/three-lines-integration` @ `9fad621` (H's own tip `spike/b8-h-title-evidence` @ `b77a65c`).
**Worktree:** `C:\dev\sukaan-wt\b9-rev-h` (detached). **mongod:** 127.0.0.1:27162, dbpath `C:\dev\sukaan-wt\.mongo-b9-rev-h`, stopped at the end.
**Read:** CONTEXT.md, every ADR in `docs/decisions/` and RUN-DECISIONS (H-1 to H-20), BRIEF-8 §G and §H, H-report.md, round 6 answers (R6-H-1 to R6-H-6).
**Files:** `src/areas/sales/double-sale.ts`, `src/areas/sales/title/*`, `src/areas/sales/deal.service.ts` `close`, plus `TitleController.ts`, `TitleValidation.ts`, `listing.service.ts`, and the H test suite.

**Probes.** Three throwaway test files, invented names only, run in the worktree and then deleted (`git status` clean afterwards). Copies are kept outside the repo at
`C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\74a5b042-9b49-4c29-9f53-0886f3191cb9\scratchpad\probes\`:
- `zz-probe-revh.test.ts`: 26 matching probes (P0 to P20) on FakePrisma with the schema, through the real `assertNoDoubleSale`;
- `zz-probe-revh.mongo.test.ts`: 2 probes on the real mongod, through the real Prisma client (M1, M2);
- `zz-probe-revh-money.test.ts`: G's real `close` and `forfeit`, with H's real check, on G's own FakePrisma books setup (G1, G2).

**Golden master: not run.** I took no `.gm-slot`. Nothing reviewed here writes a PM table, and H's report gives 31/31 on `b77a65c`. I have not re-verified that number on `9fad621`. Architecture test plus all sales and sales-controller tests on FakePrisma: **189 passed, 0 failed** on `9fad621`.

## Verdicts

| # | Question | Verdict |
|---|---|---|
| 1 | Misses | **REJECT** |
| 2 | Fail-closed | **ACCEPT WITH CONDITIONS** |
| 3 | Holds | **REJECT** |
| 4 | The score | **REJECT** (it is deterministic and explainable, but it can be gamed to 100/100) |
| 5 | Money | **ACCEPT WITH CONDITIONS** |

**Defects found: 16** (H-1 to H-16). Two are critical and six are high. Round 6's changes fully fix one (H-5, and only if built as the brief states), partly fix two (H-6, H-11), and make one worse (H-1).

## The probe results

"PASSES" means `assertNoDoubleSale` let the close through. Every row except P0, P5 and P18 is a case the check should block or flag.

| Probe | Case | Result |
|---|---|---|
| P0 | control: identical coordinates on two chains | BLOCKED SAME_COORDINATES |
| P1 | latitude and longitude swapped on one chain | **PASSES** |
| P2 | degrees-minutes typed as decimal (2.02814, 45.19092 for 2.0469, 45.3182) | **PASSES** |
| P3 | the same point in another datum (150 m shift) | **PASSES** |
| P3b | one reading rounded to 3 dp (about 80 m off) | **PASSES** |
| P4 | the same owner as "Maxamed Cabdi Xasan" / "Mohamed Abdi Hassan", no ID, identical dates | **PASSES** |
| P4b | the same owner, **identical name**, two Person rows, no ID, identical dates | **PASSES** |
| P5 | passport `p 0123 4567` vs nationalId `P01234567` | BLOCKED SHARED_PRIOR_OWNER (correct) |
| P5b | nationalId `SO-0012-3456` vs `SO 12 3456` | **PASSES** |
| P6 | X sold to P (deal CLOSED, P appended to the chain as R6-H-3 requires), then X sells the same Unit to Q | **PASSES** |
| P6b | as P6, but P is on the chain only as a 2005 owner and no append was made | **PASSES** |
| P7 | the same plot as a second Unit with an **empty** title chain | **PASSES** |
| P8 | plotNumber "12" (description "Plot 12, Block 3, Hodan") vs parcelNumber "12" | **PASSES** |
| P8b | plot "12/B" vs "B-12" (one side mentions other numbers) | **PASSES** |
| P9 | plot 12 in "Wardhiigley" vs plot 12 in "Wardigley" | **PASSES** |
| P10 | coordinates edited away before the close, then edited back | **PASSES** |
| P11 | same owner (same ID) gave up title in 2015 on one chain and in 2023 on the other | **PASSES** |
| P12 | X gave up chain A in 2015 and is still the current owner on chain B | **PASSES** |
| P13 | hold cleared while the other deal was an OFFER; that deal then CLOSED; retry | **PASSES** |
| P14 | the deal's creator clears its own hold, naming another Person as resolver | RESOLVED/CLEARED, then **PASSES** |
| P15 | completeness: one holiday photo behind every row, one witness entered twice, a tax receipt dated 2099 | **100/100 WELL_EVIDENCED** |
| P16 | plot "Plot 12" vs the same number in Arabic-Indic digits | **PASSES** |
| P17 | one flat as Units "3A" and "3-A" in one Building, same owner, same coordinates | **PASSES** |
| P18 | held, then coordinates edited away, retried | BLOCKED, the same hold (correct) |
| P19 | the same plot recorded in another Company | PASSES (by design, ADR-022) |
| P20 | the Company's own Person on both chains, no location data | PASSES (by design, H-14) |
| M1 | real mongod: link precision fields never written | Prisma reads them as `DAY`; still BLOCKED (correct) |
| M2 | real mongod: hold `status` never written, `resolution: CLEARED` | Prisma reads `OPEN`; still BLOCKED (correct) |
| G1 | G's close with no title chain | closed=false, NO_TITLE_CHAIN hold, deposit still held (25000); **`raisedByUserId` null** |
| G2 | `forfeit` on that deal while the hold is OPEN | **FORFEITED: deposit moved to Owed to Sellers (25000)** |

## Defects, most severe first

### H-1. Critical. The seller is never checked against the title, so the original owner can sell the same Unit twice
- **Where:** `double-sale.ts:204-215`. A CLOSED deal on the Unit is waved through when `chainOwners.find(...)` finds its buyer **anywhere** on the chain. The deal's `sellerPersonId` (`deal.service.ts:94-107`, schema `Deal.sellerPersonId`) is never compared with the chain's current owner, and the buyer's link is never required to come after the closing.
- **Failure (P6):** X sells to P and the deal closes. P is appended to the chain, which is exactly what R6-H-3 now requires. G's close does not transfer the core Ownership. So on the next offer `resolveSeller` (`deal.service.ts:98-106`) **defaults the seller to X again**. X then sells to Q, and the check passes: P is on the chain, and Q is not P. **P6b:** with no append, a closed buyer who appears only as a 2005 owner also satisfies the check.
- **Round 6:** not fixed, and made worse. Today the missing append keeps resales blocked by accident (H-report §"For section G"). Once closing appends the buyer, P6 becomes the normal path.
- **Minimal fix:** add a `SELLER_NOT_TITLE_HOLDER` match. The deal's `sellerPersonId` must be `samePerson` with the chain's last link, and that link must have no `relinquishedOn`. For a CLOSED deal, its buyer must hold the last link, or a link whose sequence is after the closed deal's seller link.

### H-2. Critical. An empty title chain satisfies "no title chain, no close"
- **Where:** `title-chain.service.ts:76-106`. `createTitleChain` accepts every identifier as null, with no owner. `double-sale.ts:229-237` refuses only `!chain`.
- **Failure (P7):** the same plot is entered as a second Unit with an empty chain. All four overlap checks have nothing to compare, and the close passes. One POST to `/units/:unitId/chain` turns R6-H-3's gate off.
- **Round 6:** not fixed. R6-H-3 approved the gate in name only.
- **Minimal fix:** treat a chain with no coordinates, no plot or parcel number, no Address, or no owner link as `NO_TITLE_CHAIN` ("nothing to compare").

### H-3. High. Plot identifiers are edited in place, and matching reads only the current values
- **Where:** `title-chain.service.ts:130-161` (`updateTitleChainLocation`, a plain `update`). `double-sale.ts:243-246` and `254-267` read the live row.
- **Failure (P10):** move chain B's coordinates 10 km, close, then move them back. The close passes. The before and after values are in Unit History (`CHAIN_LOCATION_CHANGED`), but the check never reads them. An edit made after a hold does not clear that hold (P18 is correct), but an edit made **before** the first check evades it completely.
- **Round 6:** not fixed. R6-H-9 (re-raise when matched values change) was not adopted.
- **Minimal fix:** compare every value a chain has ever held (from the `CHAIN_LOCATION_CHANGED` facts, or an append-only location table). Or refuse identifier edits while the Unit has a live deal.

### H-4. High. A deal blocked as a possible double sale can still be forfeited, which pays the buyer's deposit to the seller
- **Where:** `deal.service.ts:353-356` (`forfeit`) and `241-293` (`settleDeposit` FORFEIT). There is no hold check anywhere in `deal.service.ts` except `close` (grep: line 375 only).
- **Failure (G2):** the close is refused with an OPEN hold. Staff then forfeit the deal, and 25000 moves from Buyer Deposits Held to Owed to Sellers. With an UPHELD hold (it *is* a double sale), the defrauded buyer's deposit becomes a payable to the double-seller.
- **Round 6:** not fixed. R6-G-1 approved the forfeit posting, not forfeiture under a hold.
- **Minimal fix:** refuse `FORFEITED` while the deal has any hold that is not RESOLVED and CLEARED. Name `FALLEN_THROUGH` (a refund) as the exit.

### H-5. High. The shared-owner window misses the textbook double sale
- **Where:** `double-sale.ts:293-301`. If any pair of dates is comparable and none falls within 30 days (plus precision slack), the owner is skipped.
- **Failure:** P11 (gave up title in 2015 and in 2023) passes. **P12** also passes: X gave up chain A in 2015 and is still the current owner on chain B. That is the classic "sell, wait, sell again" case.
- **Round 6:** P11 is fixed by R6-H-1. **P12 is fixed only if the build is as the brief states it** ("a shared prior owner on both chains matches whatever the dates"). R6-H-1's own wording, "who **gave up** title on both chains", still misses P12, because X has not given up chain B. It would also miss it if "prior" is read as excluding the current owner (the last link).
- **Minimal fix:** any owner on both chains (the same Person or a shared identity number) matches, whatever the dates and whatever their position on either chain.

### H-6. High. Anyone can clear their own hold, and the resolver's Person is whatever the request says
- **Where:** `double-sale.ts:473-498` makes no check of who resolves. `TitleController.ts:320` uses `parsed.data.resolvedByPersonId ?? who.personId`, and `TitleValidation.ts:74` accepts any string. It is not checked to exist, to belong to the Company, or to be the signed-in user's Person.
- **Failure (P14):** the deal's creator clears its own NO_TITLE_CHAIN hold with a 35-character note and records the branch manager's Person as the resolver. `DOUBLE_SALE_HOLD_RESOLVED` is written with `authorisedByPersonId` set to the manager (`double-sale.ts:508-509`). The close then passes.
- **Round 6:** partly fixed. R6-H-5 forbids the deal's raiser or owner from clearing it. That rule must compare **users** (`resolvedByUserId` against `Deal.createdById` and the users who moved the deal). If it compares the body-supplied Person, the forged Person defeats it.
- **Minimal fix:** drop `resolvedByPersonId` from the body and always use the signed-in user's Person. Implement R6-H-5 on user ids.

### H-7. High. The same owner is recognised only by Person id or an identity number, never by name or phone
- **Where:** `double-sale.ts:115-120` (`samePerson`). `PERSON_FIELDS` (`double-sale.ts:150`) selects `phone` and never uses it.
- **Failure:** P4 (Maxamed Cabdi Xasan / Mohamed Abdi Hassan) passes, and so does **P4b: the identical name** on two Person rows with no ID. Informal chains often have no ID for older owners, and ADR-003 means duplicate Persons are normal (no merging).
- **Round 6:** not fixed.
- **Minimal fix:** when neither side has a conflicting identity number, treat as "cannot be ruled out" any of: an equal Somali-normalised full name (x/h, c dropped, dh/d, doubled vowels collapsed, Maxamed/Mohamed/Mohammed folded), or an equal normalised phone.

### H-8. High. A CLEARED match key outlives a change in what it matched
- **Where:** `double-sale.ts:218`. The key is `SAME_UNIT:<otherDealId>`, the same whether the other deal is LIVE or CLOSED. `double-sale.ts:386-389` clears by key.
- **Failure (P13):** deal 1's hold is cleared because "buyer B phoned to say he is withdrawing his offer" (B's deal was an OFFER). B instead closes. Deal 1 is retried, the key is unchanged, and it closes. The Unit is now sold twice, and the clearance was given on facts that no longer hold.
- **Round 6:** not fixed. R6-H-5 keeps "CLEARED covering exactly its match keys", but what goes into a key is H's choice.
- **Minimal fix:** put the counterpart's standing in the key (`SAME_UNIT:<dealId>:<LIVE|CLOSED>`), so a counterpart closing raises a new hold.

### H-9. Medium. Coordinate errors that are common in the field are missed
- **Where:** `title-match-rules.ts:52-80`. Validation is the global range only (`title-chain.service.ts:67-73`).
- **Failure:** P1 (swapped), P2 (degrees-minutes typed as decimal), P3 (another datum, 150 m) and P3b (3-dp rounding, about 80 m) all pass.
- **Round 6:** not fixed. The radius is the owner's call; these are not radius questions.
- **Minimal fix:** refuse coordinates outside the Company's country box at entry (Somalia is roughly lat -1.7 to 12, lon 41 to 51.5), which rejects a swap. Record the datum and the format (WGS84 decimal only). Widen the radius by the precision the decimals imply.

### H-10. Medium. Plot matching misses ordinary variants
- **Where:** `title-match-rules.ts:193-206` compares plot keys only with plot keys and parcel keys only with parcel keys. `:128-136`: the key depends on token order. `:197-205`: two named localities that share no word **veto** a plot-number match. `:93-103`: non-Latin digits are stripped.
- **Failure:** P8 (plotNumber 12 vs parcelNumber 12), P8b ("12/B" vs "B-12"), P9 ("Wardhiigley" vs "Wardigley": a transliteration becomes proof of two different plots) and P16 (Arabic-Indic digits) all pass.
- **Round 6:** not fixed. R6-H-1 keeps the "plot with no district" rule. This is about a district that is named differently.
- **Minimal fix:** compare plot and parcel keys as one set. Sort the tokens inside a key. Let differing localities lower confidence but never veto. Map Arabic-Indic and Eastern Arabic digits to ASCII before normalising.

### H-11. Medium. Units in one Building skip every chain check, shared owner included
- **Where:** `double-sale.ts:250`.
- **Failure (P17):** one flat recorded as "3A" and "3-A", with the same owner, the same coordinates and a closed sale on one row, passes on the other row.
- **Round 6:** partly fixed. Unit-number normalisation catches 3A / 3-A. It does not catch "3A" vs "Flat 3, first floor", and it does not restore the shared-owner check for a non-developer owner.
- **Minimal fix:** within one Building, skip only coordinates and Address. Keep SHARED_PRIOR_OWNER for every owner except the first link (the developer), and match on the normalised unit number.

### H-12. Medium. The completeness score can be gamed to 100/100
- **Where:** `title-completeness.ts:118`, `163`, `170-174` and `185`. `title-chain.service.ts:261-264` accepts any Company Document.
- **Failure (P15):** one holiday photo backs the deed, both witness IDs, the elders' approval, the municipal approval and the tax receipt. One witness Person is entered twice. The tax receipt is dated 2099. The result is **100/100 WELL_EVIDENCED** with nothing missing. The score is deterministic (it reads no clock, and links are sorted by sequence) and every point is explained, but it tells a buyer something false.
- **Round 6:** not fixed. R6-H-2 is about the weights only.
- **Minimal fix:** a document counts once per chain. Witnesses on a transfer must be distinct Persons and not a party to it. `issuedOn` may not be in the future. An `OTHER` document no longer satisfies TRANSFER_DOCUMENTS.

### H-13. Medium. Holds raised at closing carry no attribution
- **Where:** `deal.service.ts:375`. `assertNoDoubleSale(db, {...})` is called without `{ byUserId, byPersonId }`, although `input.byUserId` is in scope.
- **Failure (G1):** the hold from a refused close has `raisedByUserId: null`, and its `DOUBLE_SALE_HOLD_RAISED` events have `authorisedByPersonId: null`. That is the main path, and it is the record R6-H-5 needs in order to tell who may not clear the hold.
- **Round 6:** not fixed, and R6-H-5 depends on it.
- **Minimal fix:** pass `{ byUserId: input.byUserId, byPersonId }` from `close`.

### H-14. Medium. At integration, H's real-database evidence is gone and the integrated close has no real test
- **Where:** `src/test-support/double-sale-suite.ts:35-36` creates a Deal with H's stub fields only. G's Deal requires `offerPriceMinor`, `currency` and `stateChangedAt`. `deal.service.test.ts:13-21` replaces H's check with a mock.
- **Failure:** with `TITLE_TEST_URL` set to my mongod, `double-sale.mongo.test.ts` gives **20 failed, 3 passed of 23** on `9fad621`. H's report says 23/23 on `b77a65c`. Every failure is a Prisma validation error from the stale helper. The FakePrisma run still passes because the fake does not enforce required fields. So nothing proves the integrated `close` against H's real check on a real database.
- **Round 6:** not fixed.
- **Minimal fix:** give the helper G's required fields. Add one test of `close` with the real check, on both runners.

### H-15. Low. A hold and its Unit History entries are not written atomically
- **Where:** `double-sale.ts:405-452`. The hold is created on the global client, then the events are appended one by one. On a retry, the existing hold is reused (`double-sale.ts:393-394`) and the events are never written.
- **Failure:** a transient error after `create` leaves a permanent hold with no `DOUBLE_SALE_HOLD_RAISED` on either Unit's history, so the history never shows it. The close still blocks.
- **Minimal fix:** write the hold and its events in one transaction on the global client, or append the missing events, idempotently by `sourceRef`, whenever a hold is reused.

### H-16. Low. Identity numbers that differ only in leading zeros inside a group do not match
- **Where:** `title-match-rules.ts:230-235`.
- **Failure (P5b):** `SO-0012-3456` vs `SO 12 3456` passes. (Spaces, case and dashes are handled: P5.)
- **Minimal fix:** also compare a key with leading zeros stripped from each digit group, as a "cannot be ruled out" match.

## Question 1: misses. REJECT

19 of the probe rows are misses (the "PASSES" rows above, apart from P19 and P20, which are by design). The ideas in the brief map to them as follows:
- Different parcel formats: P8, P8b, P16 (H-10). Simpler variants, such as `HD/045/012` vs `HD-45-12` and two descriptions with the same numbers, are caught by `normaliseIdKey` and SAME_DESCRIPTION.
- Swapped coordinates: P1. Another datum or degrees-minutes: P2, P3, P3b (H-9).
- A transliterated owner with no ID: P4, P4b (H-7).
- The same passport with different formatting: caught (P5). A leading-zero variant is missed: P5b (H-16).
- The same Unit relisted through a new SalesInventoryItem: `Deal.unitId` is copied from the Listing (`deal.service.ts:134`), so SAME_UNIT still sees every earlier deal. **But the resale test is wrong** (H-1, P6 and P6b), and the closed-buyer clearance is too loose (H-8, P13).
- A Unit with no chain in another Company of the same client: inside the Company, a Unit with no chain is refused, but one with an **empty** chain is not (H-2). Across Companies nothing is compared (P19). ADR-022 makes that a privacy decision, so I record it as a known limit, not a defect.
- Concurrent closings on one Unit: **no miss found, and I did not run a concurrency probe.** Two deals cannot both be in CLOSING on one Unit: closing needs the Listing UNDER_OFFER (`deal-rules.ts` `listingMoveFor`), the Listing move is a compare-and-set (`listing.service.ts:147-155`), and a Unit has one open Listing at a time (`listing.service.ts:65-68`, `inventory-item.service.ts:60-63`). If a race did leave two deals in CLOSING (`createListing` is count-then-create, `listing.service.ts:67-68`), each would see the other as LIVE and block. The protection is F's Listing CAS, not H's check, and the check runs outside the closing transaction (`deal.service.ts:374-394`). **Condition:** re-run SAME_UNIT inside the closing transaction, or add a write G's closing transaction makes on a per-Unit row, so that the guarantee does not rest on the Listing.

| Miss | Fixed by round 6? |
|---|---|
| H-1 resale and seller | No (made worse by the closing append) |
| H-2 empty chain | No |
| H-3 edit to evade | No |
| H-5 P11 | Yes |
| H-5 P12 | Only if built as "whatever the dates", for any owner position |
| H-7 names | No |
| H-8 stale clearance | No |
| H-9 coordinates | No |
| H-10 plots | No |
| H-11 one Building | Partly (unit-number normalisation) |
| H-16 identity numbers | No |

## Question 2: fail-closed. ACCEPT WITH CONDITIONS
- **A DB error blocks.** Any error other than `DoubleSaleBlocked` propagates from `close` before `transition` runs (`deal.service.ts:376-377`). G's test "an error from the check that is not a block is not swallowed" covers this. No hold or record is written in that case.
- **A field never written (null versus isSet).** No query in `double-sale.ts` filters on a nullable field. `isCleared` (`double-sale.ts:386`) requires both values positively. On the real mongod, Prisma fills a missing enum field with its default (M1: precision reads `DAY`; M2: status reads `OPEN`), so a hold with no status still blocks, and a link with no precision still compares.
- **A malformed row.** A deal row missing G's required fields, or holding an unknown `state` value, now makes Prisma throw (the raw-row case in H's mongo test fails with `PrismaClientKnownRequestError`). `SalesDealState` is an enum at integration, not H's string. The close is refused with a 500, but **no hold and no CLOSE_BLOCKED event are recorded**, and every check that reaches that Unit's deals (including as a counterpart) throws as well.
- **An unknown deal state counts as live** in `dealStanding` (`title-match-rules.ts:275-280`). At integration that path is only reachable through G's enum, so in practice an unknown value throws (see above).
- **Conditions:** catch a read failure in `findDoubleSaleHits` and raise a hold of kind `CHECK_FAILED` (written outside the transaction), so the refusal leaves a record. Fix H-14, so that this is proven on the real database again.

## Question 3: holds. REJECT
- **Bypassed?** Every path to CLOSED goes through `close` (`transition` is not exported; `deal-rules.ts` allows CLOSED only from CLOSING), and I's handover refuses a sale that is not CLOSED (`unit-handover-source.ts:26-27`). The hold cannot be skipped. It can be **evaded** before it is raised (H-2, H-3), and its money can be moved under it (H-4).
- **Cleared by retrying?** No. P18: the same hold still blocks after the hits are edited away. A changed set of hits raises a new hold, and the old OPEN hold keeps blocking (`double-sale.ts:388`, `395-397`). Correct.
- **Cleared without attribution?** `resolvedByUserId` is required (`double-sale.ts:476`, `TitleController.ts:311`), but the resolver's Person can be forged and anyone can clear their own hold (H-6). A clearance given on one set of facts survives a change in those facts (H-8). Holds raised by G's close carry no raiser (H-13).
- **Written outside G's rollback?** Yes. G calls the check before and outside its transaction (`deal.service.ts:374-394`). When given a transaction client, `holdClient` (`double-sale.ts:358-363`) switches to the global client, and H's "keeps the hold when the caller's transaction rolls back" case passes on FakePrisma. G1 confirms that a refused close leaves the hold and a `CLOSE_BLOCKED` DealEvent.
- **Retrievable and printable?** Yes: `GET /holds`, `GET /holds/:holdId`, and `GET /holds/:holdId/print` (`text/plain`, or `?format=json`) in `TitleController.ts:259-301`. The record is a snapshot (`double-sale.ts:334-347`), and `renderHoldText` prints both parties, both chains and the dated deal events. A gap: the printed resolution names the user and Person ids only, not names (`double-sale.ts:558`).

## Question 4: the score. REJECT
- **Deterministic:** yes. `scoreTitleChain` is pure and reads no clock, links are sorted by sequence, and evidence order does not change any check. One time-dependent input: a Document soft-deleted later lowers the live score (`title-chain.service.ts:371`). That is intended, and the hold keeps the score it had when raised.
- **Explainable:** yes. 12 named checks, one weight table summing to 100 (`title-completeness.ts:29-42`), and a sentence for every check that is not met.
- **Gamed:** yes. One document behind many evidence rows, a duplicated witness and a future-dated tax receipt give 100/100 (H-12). That is what H's own report calls "the one thing this score must not do".

## Question 5: money. ACCEPT WITH CONDITIONS
- **A blocked close never moves the deposit.** `transition(..., settleDeposit)` runs only after the check passes (`deal.service.ts:394`). G1: after a refused close, Buyer Deposits Held is still 25000, Owed to Sellers is 0, and the deal is still CLOSING with `depositOutcome` null. G's own test asserts the same.
- **Condition (H-4):** while the hold is open, `forfeit` moves the deposit to the seller (G2). `fallThrough` refunds it, which is correct.

## Checklist items not covered above
- **Structure and precedent:** the hold-outside-transaction and compare-and-set patterns follow G's and PM's precedents. The new core Document service (H-12 in RUN-DECISIONS) is a new pattern, recorded there.
- **The four verbs:** chains, links, evidence and holds are save and display only. Links and evidence have no update or delete. Hold resolution is a one-time CAS update (`double-sale.ts:486-498`), which fits the append-only rule. The chain's identifiers are **edited in place** (H-3).
- **Gated in the interface only:** no. The block is in the service, not the route.
- **New dependencies:** none (`crypto` is Node core).

**Count: 16 defects** (critical 2: H-1, H-2; high 6: H-3 to H-8; medium 6: H-9 to H-14; low 2: H-15, H-16).
