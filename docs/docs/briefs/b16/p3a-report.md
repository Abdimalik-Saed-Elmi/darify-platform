# Brief 16, Phase 3, builder P3-A: report

Friday 13 November 2026. API worktree `C:\dev\sukaan-wt\b16-sa`, branch `spike/b16-p3a`, cut from `phase-0/boundaries` @ fac1d3e, pushed. Tip **73f82cb**. Four commits, named files only, under the owner's name, no co-author line.

**Nothing was run.** The worktree has no node_modules, so no tsc, no vitest, no prisma. Every test below was written to fail on the old code and pass on the new, but that is by reading, not by running. The orchestrator's gates are the first real run. What I am least sure of is listed under "Not verified".

**Module copied:** the existing handover and title code themselves (`unit-handover.ts` with its ports, `ownership.service.ts` with its `refuse(code, message, details)`, `title-chain.service.ts` with `resolvePerson`), and for the "one per Company" guard the pattern of `building-roles.ts` (the database refuses the second insert; the loser reads the winner).

## Schema change: NO

No Prisma schema change, no new index, no script. The demo database does not need rebuilding for this. (The demo's existing Dayax data keeps its typed "Hamar Homes" Person, which is an ordinary Person; a fresh run of the story will use the company's own.)

How "one company Person per company" is guaranteed without a new index: the Person is created under an id that is a fixed function of the company's id (a SHA-256 of it, cut to an ObjectId). Every collection already has a unique index on `_id`, so two requests that both find none and both insert collide there; the loser reads the winner's row. It is never looked up by that id (an older Person written by the backfill, origin BACKFILL_COMPANY, is found by its flag and used as it is).

## What changed, file by file

| File | Change |
|---|---|
| `src/areas/core/person.service.ts` | New `ensureCompanySelfPerson(db, { companyId, name })`, `companySelfPersonId(companyId)`, `isCompanySelfPerson(db, companyId, personId)`. Core may not read the Company, so the caller hands the name in. Existing functions untouched. |
| `src/areas/sales/title/title-chain.service.ts` | New type `OwnerRef = PersonRef \| { companySelf: true }`; `AddTitleLinkInput.owner` takes it. New `companySelfOwner(db, companyId)` (reads the Company's name, calls core) and `isCompanySelfRef`. An evidence row's `person` is still a `PersonRef` only. |
| `src/areas/sales/building-title-chain.service.ts` | The building-level chain resolves a `companySelf` owner once and names it by id for every unit (as it already did for a typed owner). |
| `src/validation/admin/sales/TitleValidation.ts` | `ownerRefSchema`: `{ companySelf: true }` alone, or the two existing shapes. `companySelf: true` with a name or a Person id is refused. |
| `src/controller/admin/sales/TitleController.ts` | `addLink` and `createBuildingTitleChains` record the company's Person BEFORE opening their transaction when the body asks for it (so a race is a clean duplicate key, not a write conflict). |
| `src/areas/sales/deal.service.ts` | `resolveSeller`: when no seller is named and the unit's chain ends in the company's own Person who still holds the title, the seller is that Person. Checked before the Ownership rule. A named seller is unchanged. |
| `src/areas/core/ownership.service.ts` | `transferOwnership` takes `sellerPersonId`. No active Ownership is allowed only when that Person is the company's own (checked against core's Person). New refusal `TRANSFER_INSIDE_EARLIER_OWNERSHIP` on that path. The owner-login refusal reworded (code and details kept). |
| `src/areas/core/unit-handover.ts` | `to` may be `"none"` (`HandoverDestination`): no target check, no attach, `attached: null`. The source port's `closedSale` may return `sellerPersonId`, which is passed to the Ownership service and named in the disclosure when there is no Owner on record. `UNKNOWN_TARGET` message names the three choices. |
| `src/areas/sales/unit-handover-source.ts` | Returns the deal's `sellerPersonId`. |
| `src/validation/admin/unit/UnitHandoverValidation.ts` | `to: "pm" \| "assoc" \| "none"`. |
| `src/controller/admin/unit/UnitHandoverController.ts` | The audit description for `"none"`. |

No route was added, removed or re-ordered. `src/routes/admin/module-switch-proof.test.ts` and `pm-routes-characterisation.test.ts` need **no change**. `handoverModules()` already answers `["sales"]` for any `to` that is not `"assoc"`, so `"none"` needs the Real Estate module only. Nothing under `src/services/books/**` and nothing that posts money was touched.

## The six items

- **A1** built. One function, safe twice at once, hidden from `GET /admin/persons` (the existing `pickable` filter; tested).
- **A2** built on both paths. The reads needed nothing: `links[].owner.isCompanySelf` was already in the chain response (it was always false).
- **A3** built. The double-sale skip at `double-sale.ts:604` was read for both directions and needed no change: it skips when EITHER side's owner is the company, so it covers (i) both flats still held by the company, which used to match on the two acquisition dates being close, and (ii) the company having given up title on the sold sibling, which used to match on "gave up title on one chain". The prior owner (owner 1 on both chains of one building) was already skipped. `SELLER_NOT_TITLE_HOLDER` does not fire because the deal's seller IS the last link's Person (same id). Tested with a control: the same flats with an ordinary Person are still held.
- **A4** built. Every other refusal is kept, including the buyer's owner login.
- **A5** built as `to: "none"`. **What I found about later ticks:** the Association tick (`assoc/building-attachment.service.ts` `attachAssocBuilding`, then `association.service.ts` `changeMembership`) checks the building, that each unit is a live unit of that building, the quotas, and the unit's own ASSOC_UNIT periods. The Property Management tick (`pm/building-attachment.service.ts` `attachPmBuilding`, then `attachRentalUnit`) checks the building, the units and the unit's own PM_RENTAL_UNIT periods. Neither reads Ownership, the sales role or any other business's role. So a unit with an owner and no role is accepted by both. Tested on the fake for PM, and on the real database for both (see below).
- **A6** done: "The buyer has no owner login yet. A unit can only belong to someone who has one." The web dialog adds its own instruction and button after it.

## Tests (all new; none run)

`src/areas/core/person-company-self.test.ts` (FakePrisma)
- records an organisation, flagged, named after the company; a second call returns the same and writes nothing, and does not rename; one per company; uses the backfill's Person when one exists; the id is fixed, an ObjectId, not the company's id; the loser of a race returns the winner's Person; another error is not swallowed and a nameless company is refused; it stays out of the Persons list; `isCompanySelfPerson` is true only for the live one in its own company.

`src/areas/core/person-company-self.mongo.test.ts` (real mongod, `TIER2_INDEX_TEST_URL`; skipped otherwise)
- eight calls at once outside a transaction, five rounds: one row, all eight get the same id. Two transactions at once: at least one commits, one row. A backfill Person is kept. This is the only proof of the race; the fake does not hold `_id` unique.

`src/controller/admin/sales/TitleController.company-self.test.ts` (FakePrisma, through the handlers)
- add-owner with `companySelf: true` puts the company's Person on the chain and both chain reads mark it; a second unit makes no second Person; a typed owner is unchanged; `companySelf: true` with a name or an id is 400 and writes nothing; a witness cannot be the company; the building-level call gives three flats one company Person and one prior owner (two Persons in all, not six); a second building uses the same Person; the mixed body is 400 on the building call.

`src/areas/sales/deal-company-seller.test.ts` (FakePrisma)
- an offer with no seller and no Ownership names the company; naming it outright works; the title holder wins over a stand-in owner record; an ordinary Person of the same name is still refused "Name the seller…"; refused once the company gave the title up; a unit with one owner and an ordinary holder is unchanged.
- the close's check: first close, no match; second and third close after siblings were sold, no match; the same flats with an ordinary holder ARE held (`SHARED_PRIOR_OWNER`) before and after; a deal naming someone else on a company-held flat is still `SELLER_NOT_TITLE_HOLDER`.

`src/routes/admin/unit/unit-handover-company-seller.test.ts` (FakePrisma, real sales port and real Ownership service, stub pm target, no listener)
- company seller, no Ownership, `to: "none"`: buyer's Ownership from the transfer date, nothing ended, sales role ended and kept, no other role, disclosure names the company, history grouped "to none"; a later PM attach takes the flat; `to: "pm"` works the same way; the buyer without a login is refused with the new sentence, same code and details, and nothing is written; an earlier owner's period must end by the transfer date.
- an ordinary seller with no Ownership is still `NO_RECORDED_SELLER` for both targets; so is a sale with no seller, another company's own Person, and a deleted company Person.
- `"none"` for an ordinary sale ends the seller and starts the buyer; `FUTURE_TRANSFER`, `TRANSFER_BEFORE_SELLER`, `SALE_NOT_CLOSED`, `NOT_IN_SALES` are kept; an unwired target is `UNKNOWN_TARGET`; the body schema takes `"none"`.

`src/areas/core/unit-handover.mongo.test.ts` (existing file, two cases appended; real mongod, the REAL wiring including pm's listener)
- company seller, no Ownership, `to: "none"`; then the Association takes the unit through `changeMembership` and Property Management through `attachRentalUnit`.
- an ordinary seller with no Ownership is refused and the database is byte-identical.

## What the orchestrator must run

1. `npm ci` (or link node_modules), `npx prisma generate`, `npx tsc --noEmit`.
2. `npx vitest run src/areas/core/person-company-self.test.ts src/controller/admin/sales/TitleController.company-self.test.ts src/areas/sales/deal-company-seller.test.ts src/routes/admin/unit/unit-handover-company-seller.test.ts`
3. The neighbours that share the changed code: `src/areas/sales/deal.service.test.ts`, `src/areas/sales/double-sale.test.ts`, `src/controller/admin/sales/TitleController.test.ts`, `src/areas/core/unit-handover.business-day.test.ts`, `src/routes/admin/module-switch-proof.test.ts`, `src/middlewares/module-switch.test.ts`, and the architecture tests (`src/architecture/`).
4. With a local replica-set mongod: `TIER2_INDEX_TEST_URL=… npx vitest run src/areas/core/person-company-self.mongo.test.ts src/areas/core/unit-handover.mongo.test.ts src/areas/platform/owner-login/owner-login.mongo.test.ts`.
5. The golden master (expected unchanged, 28/31: no existing response changed for existing data).
6. To prove fail-then-pass, run step 2's files against fac1d3e's sources: they must fail (the new exports do not exist there, and the behaviour tests fail on `NO_RECORDED_SELLER`, "Name the seller" and the hold).

## Not verified (ranked by how likely each is to bite)

1. **Types.** No compiler ran. The places I would look first: the zod output of `ownerRefSchema` flowing into `OwnerRef` (the two ordinary shapes now carry an optional `companySelf?: false`); `input.to === HANDOVER_TO_NONE ? null : ports.targets[input.to]` narrowing; `person.create` with an explicit `id`.
2. **FakePrisma behaviour my tests lean on** and that I only read: a create with an explicit `id`; `isSet: false`; mutating a seeded row through `fake.all()`; the building-level title chain service on the fake (no earlier test drives it there).
3. **`expect(await kindsOf(...)).toEqual(["SHARED_PRIOR_OWNER"])`** in the control case assumes exactly one match per sibling chain, as the Dayax run reported (nine matches for nine siblings). If the fake produces a second kind, the control needs loosening, not the code.
4. **Inside a transaction, a race on the company's Person** fails one of the two requests with MongoDB's write conflict rather than returning the winner. The two HTTP paths avoid it by recording the Person before their transaction. A script or job that first asks for it inside a transaction, twice at once, would see one failure; nothing is written twice.
5. **pm's real listener with nothing ended** (`afterOwnershipChange` with `transfer.ended = []`) is only exercised by the mongo test.

## Things that are true and that the owner should know

- **The company is not given an Ownership row.** It is the title holder and the seller, nothing more. Before the handover a company-owned flat has NO owner on record: owner screens, the association roster and anything keyed on Ownership show it as unowned. That is the smallest change and it is honest about what is recorded, but it is not "the company owns ten flats" on any owner screen. A building-level owner was out of scope.
- **Money, not touched, but worth a look by the ledger reviewer.** When a deal closes, the buyer's deposit is posted as "owed to the seller" (`deal-posting-plans.ts`, existing behaviour). When the seller is the company itself, the books then show the company owing itself the deposit, per flat. This was already so in the Dayax run (the typed "Hamar Homes" was the seller). It is the "posting of sale proceeds" that was ruled out of scope; I changed nothing and stopped there.
- **Title completeness.** The score's check "Every owner has a national ID or passport number" will say "No identity number for: <company name>", because the company's Person has none. Not changed (it is a score, not a refusal).
- **The web cannot read the company's Person through `/persons`** (404, as before). Its name comes from the chain read. Said in the contract.
- **A soft-deleted company Person** is treated as absent everywhere here. If one is ever deleted that was created by this code, the next `ensure` meets its own fixed id and fails rather than making a second. Nothing in the product deletes it today that I found; I did not check the Person deletion service line by line.

## Questions for the owner

1. Should a company-owned flat show the company as its owner on the owner screens before it is sold (which needs the building-level owner or an Ownership without a login, both ruled out here), or is "title holder and seller only" enough for the demo?
2. When the company sells its own flat, where should the deposit and the price go in the books? Today the deposit sits in "owed to sellers" against the company itself.
3. Should the company itself count as "identified" in the title completeness score, without a national ID?
4. `TRANSFER_INSIDE_EARLIER_OWNERSHIP` is a new refusal I added on the new path so that two ownerships can never cover one day. A unit whose earlier owner was switched off with no end date is refused by it and the message's advice (choose a later date) will not help. Keep it, or let the office through?
5. Joint buyers with `to: "none"` are allowed by the handover itself (pm's listener still refuses them while pm manages the unit). Wanted, or should "none" refuse joint buyers as Property Management does?

## Left undone

- No run of anything (above).
- Nothing on the web.
- Defects 2, 4, 5, 6, 7 of the Dayax report are other builders' (no buyer picker, the association bank account, deal dates, ownership start dates, budgets). The story's March still cannot be DATED in March until defect 5 is fixed: with this change the March handover and the "none" target work, but the sales themselves are still dated the day they are clicked, so Real Estate still cannot end on 31 March.

---

# Second round: the ledger review and the first real run (Friday 13 November 2026)

Branch tip now **4f9bda9** (three more commits on 73f82cb, pushed). Still nothing run by me: no node_modules. The orchestrator's first run found two of my test files failing; both were my fixtures, not the code (below). Schema change: still NO.

## The two failing test files
- `deal-company-seller.test.ts`, all ten "Choose the buyer": my helper created Persons on the fake with its own ids ("id0001"), and the offer refuses any id that is not 24 hex characters before it looks the Person up. The helper now gives each Person an ObjectId, as `deal.service.test.ts` does. No code change.
- `unit-handover-company-seller.test.ts`, `DETACH_BEFORE_ATTACH` where I expected `TRANSFER_BEFORE_SELLER`: **the code is right and the test was wrong.** For every target (pm, assoc, none) the handover ends the sales role first and changes the Ownership second. My fixture put the flat into sales on 15 January and then asked for a transfer on 10 January, so the sales role's own rule answered first ("The sales inventory role cannot end before it began."), exactly as it would for pm or assoc. "none" does not differ from them. The test now asserts that, and reaches `TRANSFER_BEFORE_SELLER` with a date on which the flat was in sales but the seller's ownership had not begun. Whether "The sales inventory role cannot end before it began." is plain enough for an office user is a wording question for the owner; it is the existing sentence of `unit-roles.ts`, shared by all three businesses, and I did not change it.

## Review items fixed
- **F2 (High).** `resolveSeller` (deal.service.ts) now reads the Ownerships first and looks for a company title holder only when there are none. `transferOwnership` refuses with `SELLER_NOT_RECORDED_OWNER` (409) when the sale's seller is the company's own Person and the unit has an active Ownership. The "stand-in owner" test is inverted. The reviewer's scenario is tested at both ends: the offer (Faarax's active Ownership, chain "Faarax from 2019", a company link appended: the offer names Faarax and the close's check answers `SELLER_NOT_TITLE_HOLDER`) and the handover (a closed deal naming the company on Faarax's flat is refused for `none` and `pm`, his Ownership untouched, the flat still in sales). The reviewer's wider, optional refusal (any named seller who is not a recorded owner) is NOT built: it changes existing sales and I could not run the existing handover tests against it.
- **F3 (Medium).** Each check sits where that area already reads the Person row, so no import was added: the buyer in `sales/deal.service.ts` `findPerson` (a seller may still be the company), the prospective tenant in `pm/reservation/reservation.service.ts` `findPerson`, committee members in `assoc/building-attachment.service.ts` `assertLivePersons` (the tick and the later committee change), the payer in `assoc/levy-payments.service.ts` `recordLevyPayment` (refused before anything is written; no posting code changed).
- **F4 (Medium), in part.**
  - Built: the link's Unit Event facts carry `ownerIsCompanySelf: true`, whether the company was given by the flag or by its Person id.
  - Built: the administrator-only rule in the service, with the existing record-scope mechanism (a caller whose scope is a list of buildings is refused `NOT_COMPANY_ADMIN`). The two routes were already administrator-only (`authorize(UserRole.ADMIN)` in `src/routes/admin/index.ts`), so nothing changes for anyone today.
  - **NOT built: the audit row.** The title routes write no audit row at all and use no audit helper (`TitleController.ts` says so: what happens is written to the Unit's history). A helper exists elsewhere (`createAuditLog`), but an audit row here would need an entity type, and the module's audit entity types are a registered list (`catalogue.ts` `auditEntityTypes`: inventory item, listing, building attachment; nothing for title). That is a new entry in a governed list, so by the coordinator's rule I did not add it. **For the owner's list:** should a title-chain change (or only "the company itself") write an audit row, under which entity type?
- **F8 (Low).** A deleted company Person now answers `COMPANY_PERSON_DELETED` (409, plain words), from the first read and from the duplicate-key path; it is not restored silently (somebody deleted it). The "oldest first" comment is corrected. Item 3 of F8 (the Person can be created by a caller who is then refused) is left: harmless, as the reviewer says.

## New error codes
`SELLER_NOT_RECORDED_OWNER` (handover, 409), `COMPANY_PERSON_DELETED` (title owner calls, 409), `NOT_COMPANY_ADMIN` (title owner calls, 403, unreachable today), `COMMITTEE_PERSON_IS_COMPANY` (400), `PAYER_IS_COMPANY` (400). Two refusals without a code, as their neighbours: "The company itself cannot be the buyer", "The company itself cannot be the prospective tenant". All in the contract, section 7.

## Test files changed in this round
- `src/areas/sales/deal-company-seller.test.ts` (fixture ids; F2 inverted and the reviewer's scenario; F3 buyer)
- `src/routes/admin/unit/unit-handover-company-seller.test.ts` (the date case; F2 handover)
- `src/areas/core/person-company-self.test.ts` (F8)
- `src/controller/admin/sales/TitleController.company-self.test.ts` (F4 facts, F4 scope, F8 over HTTP)
- `src/areas/pm/reservation/reservation.service.test.ts` (F3, three lines in an existing case)
- `src/areas/assoc/building-attachment.bulk.test.ts` (F3, one new case)
- `src/areas/assoc/levy-payments.service.test.ts` (F3, one new case)

Run these seven, plus `deal.service.test.ts`, `double-sale.test.ts`, `TitleController.test.ts` and the architecture tests.

## Not verified in this round
- Types again (no compiler): the two new error classes carry `readonly code`; `resolveOwner` now returns `isCompanySelf`.
- The levy test uses the fake WITHOUT the schema; I seed `isCompanySelf: true` by hand and the check is `=== true`, so persons seeded without the field are unaffected.
- The reservation case assumes the person is looked up before the hold dates are checked, as the neighbouring "was not found" assertion already does.

## Known gaps, left on purpose
- **F5:** account 2060 "Owed to Sellers" holds the deposits applied or forfeited on the company's own sales; they are the company's money, to be reclassified by the trading profit-and-loss run. No `sellerIsCompany` fact is stored on the deal events. Any future "pay the seller" feature must refuse company-self deals.
- **F6:** `TRANSFER_INSIDE_EARLIER_OWNERSHIP` still refuses an earlier inactive Ownership that has no end date, and its advice (a later date) does not help there. Also: between an earlier owner's end and the buyer's start a company-held flat has no owner, so a levy run over those days levies nobody for it.
- **F7:** `to: "none"` on a unit still in Property Management or an association is recorded as "into no other business" although that role continues.
- **F9:** nothing to do; the golden master run confirms it.
- **F10, the rest:** no `close()` test pins the two journal entries of a company-seller deal; "none" on a unit with an open PM role is untested; the only proof of the race is the mongo test.
- **F2's optional part** and **F4's audit row**, as above.

---

# Third round: F11 (Friday 13 November 2026)

Branch tip **89428a1** (one commit on 4f9bda9, pushed). Not run by me.

- **F11 (Medium), fixed.** `resolveSeller` (deal.service.ts), in the branch where the seller is NAMED: when the named Person is the company's own and the unit has an active Ownership, the offer is refused: "The company itself cannot be the seller: this unit has an owner on record. Name that owner as the seller, or correct the owner on record first." (400, a `DealRuleError`, no code, as every other offer refusal). So the close can no longer apply the deposit and write the buyer onto the chain for a sale the handover would then refuse. The handover's `SELLER_NOT_RECORDED_OWNER` stays as the second line (a deal made before this fix, or an Ownership recorded after the offer).
- **Test:** one new case in `src/areas/sales/deal-company-seller.test.ts`: refused on a flat whose chain ends in the company and on one whose chain ends in the owner, no Deal or DealEvent written; naming the recorded owner is unchanged; naming the company on a flat with no owner on record, or with only an ENDED Ownership, is still accepted.
- **Still open by the same reasoning, not built:** an Ownership recorded AFTER a company-seller offer was opened is caught only at the handover, after the close has moved the deposit. Checking again at the close would mean touching the closing path; say if it is wanted.
- No new error code. Contract section 7 has the new sentence.
