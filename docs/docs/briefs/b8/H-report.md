# Brief 8, section H: the title evidence chain and double-sale detection

**Branch:** `spike/b8-h-title-evidence` (sukaan-api), from `spike/three-lines-base` @ `9043585`. **Tip:** `b77a65c` (pushed, one commit).
**Worktree:** `C:\dev\sukaan-wt\b8-h`. **Mongod:** 127.0.0.1:27147, dbpath `C:\dev\sukaan-wt\.mongo-b8-h` (stopped at the end).
**Contract:** BRIEF-8-contracts.md §1–§4 and Amendment 1 (A1–A9), applied before the first commit.

## Done when

| Brief 8 H "done when" | Status | Proof |
|---|---|---|
| A second sale of the same unit is **refused with a record naming the first** | **Done** | `assertNoDoubleSale` throws `DoubleSaleBlocked`; the hold's `SAME_UNIT` match has key `SAME_UNIT:<first deal id>`, names the first deal, its state and its buyer, and the printed record shows both buyers. The first deal is blocked by the second as well. |
| A **near-miss on coordinates** is caught | **Done** | 3 m apart caught (`distanceM ≈ 3`, radius 15 m), 500 m apart not; 14 m caught, 16 m not; two fixes each recording 20 m accuracy caught at 35 m (radius widened to 40 m). |
| The **completeness score** is computed and exposed | **Done** | `GET /admin/sales/title/chains/:chainId/completeness` (and on every chain read): score /100, grade, all 12 checks with weight, earned and what is missing in words. Empty 0, partial 45 / 70 / 75, full 100. Weights in one table, `COMPLETENESS_WEIGHTS`. |
| Covered by tests **including the awkward cases** | **Done** | 20 double-sale and chain cases run **twice**: on FakePrisma (always) and on a real mongod through the real Prisma client, plus 3 mongo-only cases for rows with fields never written (**23/23** on the mongod). Plus 13 matching-rule tests, 6 score tests and an HTTP-handler test. See Tests. |

The brief's awkward cases, each a named test in `src/test-support/double-sale-suite.ts`:

- a second sale of the same Unit refused, with a record naming the first;
- coordinates 3 m apart caught and 500 m apart not;
- the same plot under two descriptions (`"Plot No. 012" + "Plot 12, Block C, Hodan district"` vs `"Hodan - block 'C', plot no. 12"`), and **not** plot 12 in Wadajir;
- the same prior owner under two Person rows sharing a national ID (`"SO-0012 3456"` and `"so00123456"`), giving up two plots 12 days apart;
- a resolved hold allowing closing (CLEARED), and an UPHELD one keeping it blocked;
- a retried close still blocked: same hold, one row, **still blocked after the other deal is withdrawn**;
- completeness on an empty, a partial and a full chain.

And the ones I added because they are where this goes wrong:

- a Unit already **sold** (closed deal) whose chain never shows that buyer: refused; a genuine **resale** (the closed deal's buyer is on the chain as the current owner): allowed;
- withdrawn deals ignored;
- a shared owner with dates years apart: not matched; a shared owner with **no dates** on one side: matched ("cannot be ruled out");
- flats in one Building: not matched on coordinates, plot number or a common developer;
- a Unit with **no chain at all**: refused (`NO_TITLE_CHAIN`);
- a new hit after a CLEARED resolution raises a **new** hold;
- **the hold survives the caller's rolled-back transaction** (G will call this inside its closing transaction);
- the hold is written to **both** Units' history.

## What was built

### The chain (`src/areas/sales/title/title-chain.service.ts`)

- **`TitleChain`** (`sales_title_chains`), one per Unit: unitId, propertyId (from the Unit, ADR-006), addressId (a core Address), plotNumber, parcelNumber, plotDescription, latitude, longitude, coordinateAccuracyM.
- **`TitleLink`** (`sales_title_links`): owners in sequence (1 = oldest known, last = the seller), each a **core Person**, with acquiredOn / relinquishedOn, each with a **precision** (DAY, MONTH, YEAR: elders' accounts are often dated to the year), and how it was acquired.
- **`TitleEvidence`** (`sales_title_evidence`): sale deed, witness, elders' approval, municipal approval, tax receipt, coordinate survey, identity document, other. On the chain or behind one link. A witness, elder or official is a **core Person** (identity numbers on the Person: idType, nationalId, passportNumber). The file is a **core Document**. This is sales' own attachment row, exactly as ADR-014 prescribes.
- Every write appends a **Unit Event** (`TITLE_EVIDENCE_RECORDED`, module `sales`) through the core service, with `authorisedByPersonId` set from the signed-in user's Person (ADR-044). A change of location is recorded with the values before and after, so a location edited after a hold is visible.
- Nothing is deleted. There are no delete or edit endpoints for links and evidence; a correction is a new row.

### Double-sale detection (`src/areas/sales/double-sale.ts`, the contract's file)

`assertNoDoubleSale(db, { companyId, dealId }, opts?)` → returns the (cleared) hits, or throws **`DoubleSaleBlocked`** (a `ConflictError`, 409) carrying `.hold` (and `.holds`, every hold that blocks).

| Match kind | Rule | Basis of the threshold |
|---|---|---|
| `SAME_UNIT` | another deal on the Unit that is live (any state not known to be dead), or **closed** to a buyer the chain never shows receiving title, or closed to this same buyer | none; unknown states count as live |
| `SAME_COORDINATES` | within **15 m**, or within the sum of the two readings' recorded accuracies, capped at **50 m** | phone GPS ≈ 5 m (95%) open sky, 10–20 m among buildings; two independent fixes of one point differ by up to √2 of that. A 20 × 20 m plot keeps neighbours' readings mostly apart. |
| `SAME_PLOT` | the same parcel number; the same plot number unless both name a district and the districts differ; or the same set of numbers in the descriptions with words that contain one another or overlap ≥ 50% | normalisation: case, diacritics, punctuation, leading zeros, English and Somali marker words (plot, parcel, no., dhul, lambar, degmada, xaafadda, block, …). The district is the Address `locality`; the city counts only when no district is named (every plot in Mogadishu shares the city). |
| `SAME_ADDRESS` | the same Address row, or two Addresses whose line/street/locality/city normalise to the same text | — |
| `SHARED_PRIOR_OWNER` | an owner on both chains, being the same Person **or two Persons sharing a normalised national ID or passport number**, with an acquired or a gave-up date within **30 days** (+31 days per side dated only to the month, +366 per side dated only to the year), **or with dates that cannot rule it out** | informal deeds are loosely dated; the Company's own Person is excluded (it is on every chain the Company sold). |
| `NO_TITLE_CHAIN` | the Unit has no chain, so three checks could not run | err toward refusing |

- **Units in the same Building are not compared on the chain-overlap checks**: flats in one block share coordinates, plot and Address by nature, and the developer is a prior owner of all of them. `SAME_UNIT` still applies to each flat. Round 6 candidate R6-H-5.
- Comparison is against **every other chain of the Company**, whether or not its Unit is on sale, because a second chain claiming the same land is a conflict in itself. Each match then names the deals on that Unit, if any ("That unit is in deal X (RESERVATION) to Buyer Y", or "That unit is in no live or closed sale").
- A Company's chains are read **in one pass, seven queries however many chains** (`loadTitleChainViews`), and compared in memory.

### On a hit

- **It blocks.** It never warns and carries on. The message says what matched and against which deal or chain.
- It writes a **`DoubleSaleHold`** (`sales_title_holds`) with: every match (kind, key, a one-sentence summary, the detail, the counterpart Unit, chain and deals), and a **self-contained printable record**: this sale (deal, buyer, seller = current owner on the chain, chain with owners and dates and its score) and each other side (Unit, chain, every deal with its buyer and dated state changes). It is a snapshot, so it reads the same after the records change.
- It writes `DOUBLE_SALE_HOLD_RAISED` to **the sold Unit's history and every matched Unit's history**.
- **The hold survives the caller's transaction.** When `db` is a transaction client, the hold is written through the global client, so G's rolled-back closing still leaves the record. (`opts.holdDb` overrides.)
- **It fails closed.** A hold lifts the block only when it is positively `RESOLVED` and `CLEARED`; any other hold blocks, including one whose resolution fields were never written. No query filters on a nullable field (orchestrator note 3: on MongoDB `{ x: null }` does not match a missing field), every nullable field of a hold is written explicitly on create, and a deal row with an unknown or missing state counts as live. Three mongo-only tests insert raw rows to prove it: an OPEN hold with no resolution fields blocks; a hold with no status at all refuses the close; a second deal written outside the app is a live sale.
- **Retrying never clears it.** The hold's identity is (deal, sha256 of its sorted match keys), unique in the schema; a retried close finds the same hold and throws again, and a concurrent duplicate collapses onto it. An open hold blocks **even when its hits have gone** (the other deal withdrawn): only a person can say the conflict is over.
- **Resolution** (`resolveDoubleSaleHold`, `POST /holds/:holdId/resolve`): outcome `CLEARED` (not a double sale: those match keys stop blocking this deal) or `UPHELD` (it is: the deal stays blocked permanently); a note of at least 20 characters saying what the parties established; the business date (not in the future, not before the hold); the signed-in user and their Person. A hold is resolved once and never again. Writes `DOUBLE_SALE_HOLD_RESOLVED` to Unit History.
- A **new** hit after a CLEARED resolution (say a third buyer) raises a new hold.

### The API (`/api/v1/admin/sales/title`, behind authenticate, the read-only lock, ADMIN and the sales module switch)

| | |
|---|---|
| `GET /rules` | the weights and thresholds in force |
| `POST`/`GET /units/:unitId/chain` | open / read a Unit's chain (with completeness) |
| `GET`/`PATCH /chains/:chainId` | read / change how the plot is identified |
| `POST /chains/:chainId/links` | the next owner: `{ owner: { personId } \| { identity: {...} }, acquiredOn, acquiredOnPrecision, relinquishedOn, ... }` |
| `POST /chains/:chainId/evidence` | JSON with an existing `documentId`, or **multipart with `file`**: stored through `uploadFile` (Spaces) and recorded through the core Document service, linked to the Unit |
| `GET /chains/:chainId/completeness` | score, grade, checks, missing |
| `GET /deals/:dealId/double-sale` | preview: what a close would match; raises nothing |
| `POST /deals/:dealId/double-sale` | the closing check: 200 when clear, **409 `DOUBLE_SALE_BLOCKED` with the hold** |
| `GET /holds`, `GET /holds/:holdId` | list (status, unitId, dealId) / read |
| `GET /holds/:holdId/print` | **plain text to print and take to the parties**; `?format=json` gives `{ text, record }` |
| `POST /holds/:holdId/resolve` | the only way a hold is lifted |

**No PDF.** The API has no PDF template route: its one PDF generator, `src/utils/pdfGenerator.ts`, is dead code that section A deletes (R5-A3-5), and the templates live in sukaan-web. So the hold is printable text plus the structured `record`, which a sukaan-web template can render to PDF the way the owner statement is. The brief allowed this ("otherwise structured output").

## For section G: the interface

```ts
import { assertNoDoubleSale, DoubleSaleBlocked } from "@/areas/sales/double-sale";
await assertNoDoubleSale(tx, { companyId, dealId });   // throws DoubleSaleBlocked (409) with .hold
```

- Safe to call inside the closing transaction: the hold is written outside it.
- It reads `Deal { id, companyId, unitId, buyerPersonId, state }` and `DealEvent { dealId, fromState, toState, occurredAt }`, contract fields only, from my stub. **`state` is compared as an upper-case string.** Dead states recognised: `WITHDRAWN, CANCELLED, CANCELED, FALLEN_THROUGH, FELL_THROUGH, FORFEITED, REJECTED, EXPIRED, LAPSED, DECLINED, ABANDONED, TERMINATED, VOID, VOIDED, RETURNED`; closed: `CLOSED, COMPLETED, SOLD`; **anything else is live**. If G names a dead state differently, it must be added to `DEAD_DEAL_STATES`, or that deal will keep blocking others (the safe direction).
- **At integration, G's end-to-end sale test will be refused with `NO_TITLE_CHAIN`** unless it opens a title chain for the Unit (one call to `createTitleChain`) or resolves the hold. That is the behaviour I chose (R6-H-4), not a bug.
- A resale needs the earlier closed deal's buyer on the chain. **Nothing appends that link at closing yet**: G's close (or I's handover) should call `addTitleLink(tx, { companyId, titleChainId, owner: { personId: buyerPersonId }, acquiredOn: closedOn })` and set the seller's `relinquishedOn`. Until then the next resale of that Unit is held for a person to clear. Named here so it is not lost.

## Reuse (R5)

**Reused unchanged**

| File | Lines | For |
|---|---:|---|
| `src/areas/core/person.service.ts` | 148 | `createPerson` for every owner, witness, elder; `findPersonIdByLogin` for `authorisedByPersonId` |
| `src/lib/digitalocean-spaces.ts` | 542 | `uploadFile`, every evidence file (its fallback when Spaces is unconfigured) |
| `src/middlewares/uploadMiddleware.ts` | 111 | `singleFileUpload` (multer) |
| `src/utils/errors.ts` | 60 | `ConflictError` (base of `DoubleSaleBlocked`), `NotFoundError`, `ValidationError` |
| `src/utils/company-context.ts` | 10 | `getCompanyIdOrRespond` |
| `src/lib/prisma.ts` | 34 | the client, and the hold's escape from a caller's transaction |
| `src/utils/logger.ts` | 204 | |
| `src/areas/core/address/address.ts` | 55 | the Address field set |
| `src/test-support/fake-prisma.ts` | 735 | the in-memory runs of the suite |
| core models `Unit`, `Property`, `Address`, `Person`, `Document`, `UnitEvent` | — | no field added to any of them |
| `scripts/golden-master/*` (`run.ts` 289, `compare.ts` 162) and the orchestrator's `base-steps` / `t2-seed` | 451 | the golden master |
| **Total reused unchanged** | **2,350** | |

**Extended**

| File | Change | For |
|---|---|---|
| `src/areas/core/unit-history.service.ts` (241) | +45 −1: `appendUnitEvent`, the one core writer for a Module's own dated events (period types still go through `recordSourceStates`) | title evidence and hold events |
| `prisma/schema.prisma`, `UnitEventType` | +6: `TITLE_EVIDENCE_RECORDED`, `DOUBLE_SALE_HOLD_RAISED`, `DOUBLE_SALE_HOLD_RESOLVED` | |
| `src/areas/core/address/address.service.ts` (63) | +15 −5: `createAddressTx` generalised from `createBuildingAddressTx`, which now calls it (same values, same key order: golden master identical) | a plot's own Address |
| `src/architecture/area-register.ts`, `code-area-map.ts`, `src/routes/admin/index.ts` | +8, +9, +5, each in a `----- brief 8 section H -----` block | |
| **Total extended** | **+88 −6** | |

**Lifted:** none. Nothing in pm was needed.

**Copied from another section (dropped at integration):** `src/middlewares/module-switch.ts` (36) and its test (35), **byte-identical to section F's commit `bb120a0`**. F owns the sales switch; I write against its `requireModule("sales")`. (I had first written my own with the same idea; I replaced it with F's on finding F's, so there is one.)

**New**

| File | Lines | What |
|---|---:|---|
| `src/areas/sales/double-sale.ts` | 554 | detection, holds, resolution, printing (the contract's file) |
| `src/areas/sales/title/title-chain.service.ts` | 380 | the chain, links, evidence, batched loading |
| `src/areas/sales/title/title-match-rules.ts` | 280 | pure: thresholds, distance, normalisation, matching |
| `src/areas/sales/title/title-completeness.ts` | 210 | pure: the score and its weights |
| `src/areas/core/document/document.service.ts` | 56 | **core**: `recordDocument`, `findCompanyDocument`. ADR-014's core Document service did not exist; the Unit upload handlers write `prisma.document.create` inline. Not repointed tonight (it would touch PM and core handlers for no gain). G should use this for the signed papers. |
| `src/controller/admin/sales/TitleController.ts` | 327 | HTTP |
| `src/validation/admin/sales/TitleValidation.ts` | 81 | zod |
| `src/routes/admin/sales/Title.Routes.ts` | 41 | routes |
| `prisma/schema.prisma` section H block | 146 | 4 models, 5 enums (+ the G stub, 30 lines) |
| **Total new, non-test** | **2,075** | |
| Tests: suite 357, FakePrisma runner 21, mongo runner 53, match rules 102, completeness 79, controller 106 | 718 | |

Everything new is about the new domain: evidence, matching, holds. The machinery (identity, files, storage, addresses, history, errors, auth, the switch) is reused or extended.

## Golden master and architecture test

- **Golden master: 31/31 identical** to the orchestrator's `base-steps` (9043585, `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts --from-seed t2-seed`), run the same way on my mongod: `h-c1` during the work (31/31), and **`h-c5` on the exact committed tree: 31/31 identical, compare exit 0**, run 08:34-08:36 holding `.gm-slot-2`, released afterwards. Compare files in `C:\dev\sukaan-wt\b8-h\golden-master-out\`. The run reports the new models as side-range models (`TitleChain, TitleLink, TitleEvidence, DoubleSaleHold, Deal, DealEvent`): none is written by the scenario.
- **Two gate runs on the same tree failed on load and are not counted.** `h-c4` stopped at S02 (a change of Owner) with the same error: `Failed to create ownership`, the ownership transaction ran 20,156 ms against a 20,000 ms limit. `h-c3` was 28/31: Step P10's bulk payment failed one row with Prisma's `Transaction already closed ... timeout for this transaction was 20000 ms, however 21007 ms passed`: a PM interactive transaction ran past its 20 s limit on the saturated machine. The three differing files (`payments.json`, `transcript.json`, `manifest.json`) are exactly that one missing payment and its knock-on (one `updatedAt` rank). Nothing in this branch is on that path; I re-ran rather than argue it. **Worth a line of its own for round 6: under load, PM's bulk payment fails a row on the 20 s transaction timeout, which a client on a slow day would also see.**
- **Architecture test: 55/55.** `tsc --noEmit` clean.
- **Full suite (`npx vitest run`) on the near-final tree: 1,024 passed, 2 failed, 25 skipped.** Both failures were 5-second timeouts under the saturated machine (`src/areas/core/ownership-single-writer.test.ts`, `src/services/books/stock-postings.service.test.ts`), not assertions; re-run alone they pass **10/10**. Neither touches sales.
- **Slots and load.** After the orchestrator's 07:50 note I stopped a golden-master run I had started without a slot (and killed its orphaned process), and ran the final one holding `.gm-slot-*`, released afterwards. No `git stash` used.
- Contract A3: every cross-area reference is a plain `String @db.ObjectId`, no `@relation`; `mirror-snapshot.json` untouched. Unit is read with an explicit select of `id, unitNumber, buildingId, propertyId` only. A4: no raw `db.collection` in module code (the mongo test's cleanup uses `$runCommandRaw`, test-only).

## Tests

| File | Cases | Runs on |
|---|---:|---|
| `src/test-support/double-sale-suite.ts` via `src/areas/sales/double-sale.test.ts` | 20 | FakePrisma (schema mode: `@@unique` and defaults enforced), always |
| the same suite via `src/areas/sales/double-sale.mongo.test.ts`, plus 3 cases on raw rows with fields never written | 23 | **a real mongod through the real Prisma client** when `TITLE_TEST_URL` is set; **23/23** on 27147 |
| `src/areas/sales/title/title-match-rules.test.ts` | 13 | pure |
| `src/areas/sales/title/title-completeness.test.ts` | 6 | pure |
| `src/controller/admin/sales/TitleController.test.ts` | 1 (end to end through the handlers: chain, owners, evidence by id and by multipart upload, score, preview, 409, print, retry, resolve, 200) | FakePrisma |

Run the mongo half: `TITLE_TEST_URL='mongodb://127.0.0.1:27147/?replicaSet=rs0&directConnection=true' npx vitest run src/areas/sales/double-sale.mongo.test.ts`.

Two things the tests found and I fixed: the city leaked into the district comparison, so plot 12 in Hodan matched plot 12 in Wadajir through "Mogadishu"; and the first mongo run timed out at 5 s per case under the machine's load, which is what made me batch the chain loading (it had been several queries per chain).

## RUN-DECISIONS

- H-RD-1. Golden-master baseline: the orchestrator's `base-steps` and `t2-seed`, not my own (as instructed at 06:40); I stopped my own base run.
- H-RD-2. One title chain per Unit (`@@unique unitId`); a second is refused (409).
- H-RD-3. Links and evidence are append-only: no edit or delete endpoints. A change of the plot's identification is allowed and recorded with before and after in Unit History.
- H-RD-4. The hold is written outside the caller's transaction (global client) so a rolled-back close still leaves it.
- H-RD-5. A hold's identity is (deal, sha256 of sorted match keys), `@@unique`; a retry or a concurrent close reuses it.
- H-RD-6. Counterparts are every other chain of the Company, read in one batched pass and compared in memory; no geo index (Phase 1 if a Company has thousands of chains).
- H-RD-7. The G stub's `state` is a String; unknown states count as live.
- H-RD-8. Holds are not numbered (no `SALES_*` kind in DocumentNumberCounter); the hold id is the reference.
- H-RD-9. No PDF: printable text and the structured record (no API PDF route exists; templates are in sukaan-web).
- H-RD-10. The module switch is F's `ENABLED_MODULES` gate, copied byte-identically.
- H-RD-11. No AuditLog row: the hold (attributed and dated) and the Unit Events are the record.
- H-RD-12. A new core Document service (`recordDocument`, `findCompanyDocument`); the existing inline Unit upload handlers are not repointed.
- H-RD-13. National ID and passport number are compared as one set of identity numbers; values under 4 characters and placeholders (N/A, NONE, 0000, …) are ignored.
- H-RD-14. The Company's own Person (`isCompanySelf`) is excluded from the shared-owner check.
- H-RD-15. A resolution note is at least 20 characters; the resolution date is not in the future and not more than a day before the hold.
- H-RD-16. An UPHELD hold blocks that deal permanently; a CLEARED one clears exactly its match keys for that deal.
- H-RD-18. A hold blocks unless it is RESOLVED and CLEARED (fail closed on any missing field).
- H-RD-17. Evidence counts toward the score only when backed by a stored Document that is not deleted; a witness counts only with an identity number on their Person **and** a stored identity document.

## Round 6 candidates

All user-visible: a buyer sees the score, and staff see a refused close.

**R6-H-1. The location radius.** Default **15 m**, widened to the sum of the two readings' recorded accuracies, capped at **50 m**. Options: 10 m (fewer false blocks between neighbours, misses two poor readings of one plot); 25 m (catches more poor readings; neighbouring 20 m plots start matching). If wrong: too small misses a double sale whose readings were taken at different corners of the plot (a 20 m plot's corners are up to 28 m apart: **a reading at the gate and one at the far corner are not caught at 15 m**); too large holds neighbours' sales for a phone call. A rule on *where* to take the reading (the centre, or the gate) would matter more than the number.

**R6-H-2. "The same or close date" for a shared prior owner.** Default **30 days**, plus 31 days per side dated to the month and 366 per side dated to the year; **no dates = match**. If wrong: a wider window holds a developer's legitimate sales of separate plots in one season; a narrower one misses a re-sale weeks later. **And the brief's own rule misses the classic case:** an owner who sells the same plot to A in 2015 and to B in 2023 has dates 8 years apart, so `SHARED_PRIOR_OWNER` does not fire; only coordinates, plot or Address catch it. Option: flag any shared owner who **gave up** title in both chains, whatever the dates (more holds for anyone who has sold two plots).

**R6-H-3. The completeness weights and grades.** Default, sum 100:

| Check | Weight | Why |
|---|---:|---|
| Current owner recorded | 10 | without it there is no seller |
| A prior owner recorded | 10 | the seller's title must have a source |
| Every owner dated | 10 | dates are what overlap is judged on |
| No gap or overlap > 31 days | 5 | continuity; loosely dated deeds earn the rest anyway |
| Every owner has an ID or passport number | 10 | the only way the same human under two rows is caught |
| A document behind every transfer | 10 | the deed is the primary evidence |
| ≥ 2 identified witnesses per transfer, with ID documents | 10 | customary practice; witnesses are who a dispute calls |
| Elders' approval with a document | 10 | customary authority over land in the absence of a registry |
| Municipal approval with a document | 10 | the nearest thing to registration that exists |
| A tax receipt since the current owner acquired it | 5 | shows possession and recognition, not title |
| Coordinates (≤ 15 m when accuracy known) | 5 | identify the land, prove nothing about title |
| Plot number, parcel number or Address | 5 | the same |

Grades: ≥ 80 WELL_EVIDENCED, ≥ 50 PARTLY, ≥ 1 POORLY, 0 NO_EVIDENCE. **This needs someone who has done conveyancing in Mogadishu**: in particular whether elders' approval and municipal approval are really equal, and whether a notary's stamp (not modelled; it would be `OTHER` today) belongs in the table. If the weights are wrong, buyers are told a title is better or worse evidenced than it is, which is the one thing this score must not do.

**R6-H-4. A Unit with no title chain cannot close.** Default: refuse (`NO_TITLE_CHAIN`), resolvable by a person. Option: allow, with three of the four checks skipped. If wrong: every sale without a chain needs a resolution (a phone call, a note), and **G's end-to-end test is refused at integration** until it opens a chain.

**R6-H-5. Units in one Building are not compared on location, plot, Address or shared owner.** Default as stated, because flats share all four and a developer owns all of them. If wrong: the same flat recorded as two Unit rows in one Building with different numbers (`3A` and `3-A`) is caught only by `SAME_UNIT`, which compares Unit ids, so **it is not caught**. Option: normalise unit numbers within a Building and match those.

**R6-H-6. A plot's own Address.** ADR-029's amendment says a Unit with its own address "is a new decision". Default: a chain may name an Address, created through core `createAddressTx` and never merged with a look-alike. Options: Address on the Unit (a core field), or no Address for plots (description only).

**R6-H-7. Who may resolve a hold.** Default: any Company ADMIN (the existing admin route), attributed and dated. Options: a different person from whoever raised the deal; two people; platform staff for an UPHELD. If wrong: one person can clear their own double sale with one note.

**R6-H-8. Witnesses' identity documents are stored public-read.** The existing `uploadFile` sets `ACL: 'public-read'` on every object (`digitalocean-spaces.ts`). Tonight that applies to scans of witnesses' and owners' ID cards, which is real people's personal data once this is used. Options: a private ACL with signed URLs for title evidence (`generateSignedUrl` exists), or for every upload. This touches the client's real data, so it is not mine to change silently; I reused the service unchanged as instructed.

**R6-H-9. What a CLEARED resolution covers.** Default: exactly its match keys, for that deal, permanently: a coordinate match between two chains stays cleared if either chain's coordinates are later edited. Option: re-raise if the matched values change. If wrong: an edit after clearance could hide a second conflict on the same pair of chains.

**R6-H-10. One plot number with no district on one side matches.** "Plot 12" matches any plot 12 in the Company when one side names no district (err toward refusing). If wrong: Companies that record bare plot numbers get frequent holds.

## What in the brief is wrong, or needs saying

1. **"Per-company module switches" are not built.** The Entitlement store is reserved for step 12 and no route checks one. F found the same and wrote `ENABLED_MODULES` (deployment-wide, not per Company); B wrote a per-Company stand-in (`MODULE_ENTITLEMENT_OVERRIDES`, `src/middlewares/module-access.ts`). **Integration has two switches with the same function name in two files**; B's is the closer one to ADR-027/043 (per Company, read-only state). I follow F's because F owns sales.
2. **"The PDF templates" are not in the API.** The API's only PDF code is the dead `pdfGenerator.ts`. The hold is structured output for a sukaan-web template.
3. **There was no core Document service** to "go through": Unit uploads call `uploadFile` and `prisma.document.create` inline. I added the core service (56 lines) rather than a sales one.
4. **ADR-014 says a core Document links to Property and Person; the schema has neither** (only Building, Unit, and pm's tenant and lease). Evidence about a person is therefore reached through `TitleEvidence.personId`, not the Document. Adding the fields would show in frozen responses (ADR-018) and was not needed.
5. **The step 7 backfill's rebuild check reads every Unit Event.** If it were re-run after sales events exist, it would meet types it does not fold. It runs once, before any sales code is live, so this is a note, not a defect.

## Amendment 1: what it made me redo

- A9: register lines moved under a `----- brief 8 section H -----` marker (had used `=====`).
- A2: explicit code-map lines for the controller, validation, controller test and the switch (I had relied on nothing; they would have been unchecked).
- A3: already plain ObjectIds and physical Unit fields; nothing to redo. A1 (InventoryItem rename): I stub only G's Deal and DealEvent, so nothing to redo.
- Separately, on finding F's committed switch, I replaced mine with F's.

## Timeline note

No commit until 09:12: I held the commit for a golden master that was identical on the exact tree, and two such runs were defeated by machine load (above). Then the API rate limit stopped every agent at about 08:40 to 09:11. The one commit, `b77a65c`, carries everything in this report; nothing is missing from it.

## Finished

Mongod on 27147 stopped; port confirmed closed. Nothing written to `RUN-DECISIONS.md`, `PHASE-0-questions-round-6.md` or `BRIEF-8-progress.md`. No commit to the docs repo.
