# Brief 14 D: PM Reservation, the holding deposit, and the lease minimum

**Branch:** sukaan-api `spike/b14-d`, cut from `eab3ecb` (the tip the brief names as `phase-0/boundaries`; note that the local `phase-0/boundaries` ref in the `b13-p21` clone still points at `fcf7f55`, so the branch was cut from the commit, not the ref). **Tip:** `20f5b93`, pushed to `origin/spike/b14-d`. Six commits (`5f7674f` the build, `a8ce456` the loader fix, `6adb5b1` a test date, `0174474` the characterisation fixture, `31121d1` ledger review F1, `20f5b93` ledger review F2 to F5), named files only. Not landed. Gates on `6adb5b1`: tsc, architecture, full vitest, live mongo green; golden master 31/31 on `0174474`. The gates on `20f5b93` are the last run in section 3.
**Shape copied:** the Real Estate Deal module, by pattern only: `src/areas/sales/deal-rules.ts`, `deal-posting-plans.ts`, `deal.service.ts`, `src/controller/admin/sales/DealController.ts`, `src/routes/admin/sales/Deal.Routes.ts`, `src/services/books/sales-deposit-accounts.ts`. PM imports nothing from `src/areas/sales`. The PM analogues followed for layering are the Lease controller and routes and `AutomationSettingsController.ts`.
**Ledger review:** NEEDED. This is money code (a new liability account, two new journal sources, two new Cash & Bank references, a receipt and a refund posting). The orchestrator arranges the Opus review before landing.
**Screens:** none. API only; the endpoints a screen would use are listed at the end.

## 1. What was built (part D, "safe now", with each "Default proposed" applied)

### The record (R10-D1 (a), D4, D8)
- `Reservation` (`pm_reservations`) and `ReservationEvent` (`pm_reservation_events`, append-only), area pm, registered in `src/architecture/area-register.ts`. A new enum `PmReservationState { HELD, REFUNDED }`. Nothing renamed; no existing model changed except two new fields on `CompanySettings` (below).
- The prospective tenant is a core **Person** (`personId`), never a Tenant or a login (D4). The Tenant role is created on conversion, which is not built.
- Every reservation carries a deposit: `depositMinor` integer minor units (ADR-010), more than zero, no upper limit (D8). The hold-until date is required (D3).
- Every change is a named transition, compare-and-set on `state` + `version`, with a `ReservationEvent` in the same transaction (dated, attributed, with `facts`). `UnitStatus` gains no value (D2, ADR-018): the hold is shown beside the status by the API's derived `holdLive` flag.

### The hold (R10-D2, D1 default (a))
- While a reservation is live (HELD and hold-until not yet passed), the Unit refuses **other people's leases for the held dates**: a lease for anyone whose Tenant Persons do not include the reserving Person, starting on or before the hold-until day, is refused with HTTP 400 `The unit is reserved for someone else until YYYY-MM-DD; ...`. A lease starting after the hold-until day is not refused. The reserving Person's own lease is allowed and leaves the reservation untouched (its conversion is D6, not built).
- The check is in the **service layer**, `runCreateLeaseTransaction` (outside and inside the transaction, as the active-lease count is), and also in `changeLeaseUnit` and `swapLeaseUnits` (a lease moved onto a held Unit is a lease on it). The route's manager Building check stays as it is.
- **PENDING leases are untouched** (D1 default (a)): a PENDING lease still holds nothing, and availability still counts ACTIVE only. Only the new Reservation record holds.
- A second reservation on a Unit with a live hold is refused (one live hold per Unit). A reservation on a Unit that has an ACTIVE lease is *not* refused: reserving a Unit for after the current tenant leaves is a business choice, and D2 says what the hold refuses, not what refuses a hold. Flagged below as a question.

### Expiry (R10-D3 default (b))
- Nothing moves on its own. At the hold-until date the record stays HELD, `holdLive` turns false, and the Unit is free. A person then refunds the money (`POST /reservations/:id/refund`). No job, no automatic refund.
- "Today" is the Company's own calendar day: `Company.timezone` through `getZonedParts` (item G's rule), falling back to `Africa/Mogadishu` when the zone is missing or not a real IANA name (G2's default reading). `holdUntil` is stored as UTC midnight of the calendar date, the frame core and assoc already use.

### The holding deposit (R10-D5 default (b))
- A new liability **Holding Deposits Held (2070)**, `src/services/books/holding-deposit-accounts.ts`, created on first use per Company with its own unique key, NOT in `DEFAULT_CHART` (so the golden master's charts are unchanged), exactly as `sales-deposit-accounts.ts` does. Its kind is asserted LIABILITY; a held deposit can never be credited to income.
- Receipt: `Dr Cash & Bank / Cr Holding Deposits Held`. Refund: the reverse. Both through the books' existing held-deposit plans (`deposit-posting-plans.ts`), the existing rails (`withCashAndBankTransaction` + `postCashAndBank` + strict `postJournalEntry`), `assertBooksOpenFor` first. Lines carry the Unit and Building dimensions. No new books crossing: pm already posts through these functions.
- New constants: `JOURNAL_SOURCE.HOLDING_DEPOSIT_RECEIVED` / `HOLDING_DEPOSIT_REFUND` (sourceId = Reservation.id) and `CASH_AND_BANK_REFERENCE.HOLDING_DEPOSIT` / `HOLDING_DEPOSIT_REFUND`. Neither is in `DESCRIBED_SOURCE_TYPES`, so, like the sales deposit types, the accounting screens show them as a bare link (no describer needed).
- A refund may name a different Cash & Bank Account (`refundAccountId`); it requires funds, as the Deal's does.

### The lease minimum (R10-D9 default (a), D10)
- `CompanySettings.minimumLeaseLength Int @default(1)` and `minimumLeaseUnit String @default("MONTHS")` (DAYS allowed). Default one month. A company admin changes it on its own endpoint, `GET/PUT /admin/settings/lease-terms`, so the automation settings answer keeps its frozen shape.
- Checked on the Lease's **dates only** (`src/areas/pm/lease-minimum/`): a lease with an end date must end on or after start + minimum (end inclusive, as `leaseAnchoredPeriod` reads periods; a start on the 31st clamps). An open-ended lease has nothing to check. Billing stays monthly; daily letting is not built.
- Applied in the service on **create** and in the controller on an **update that sets `startDate` or `endDate`** (a renewal or extension, which ADR-012 reads as `LEASE_RENEWED`), unless the same request ends the lease. A lease whose dates are not being set is never re-checked (D10). Applied to lettings (`occupantType TENANT`); an owner-occupier's lease is not a term the Company sells. The settings row is read, never created, by the lease path, so the golden master gains no document.

## 2. Left out, by decision (their endpoints do not exist)
- **Conversion of the deposit into the lease (D6):** no transition, no plan, no endpoint. The reserving Person's lease can be made; the reservation stays HELD with its money until a person refunds it.
- **Forfeit (D7, waits on A):** no transition, no plan, no endpoint. `PmReservationState` has only HELD and REFUNDED.
- **Daily letting (D9 (b)):** no DAILY frequency, no daily invoicing. Only the minimum-length setting.
- **Changing the hold-until date** of a live reservation: not asked for; a wrong date is refunded and re-made.

## 3. Gates

### Runs so far (orchestrator, on `5f7674f`, 11:11 to 11:18)
- node_modules copy, `prisma generate`: ok. **tsc: exit 0, 0 errors. Architecture: 8 files, 135/135.**
- New unit suites: 19 pass, **8 fail** in `reservation.service.test.ts`, all on one cause: `loadReservation` guarded the id with a 24-hex regex and the in-memory client issues sequential ids, so every refund and read answered "Reservation not found". Fixed in `a8ce456` (the loader now matches `loadDeal`, no shape guard). The lease-minimum rules: 4/4; the reservation rules: 10/10.
- Full vitest: 173 files, 1802 tests: **1677 pass, 10 fail** = the 8 above + the 2 PM route characterisation cases (the seven new routes were not yet in its fixture: the recorder's output path was POSIX and Node resolved it against the drive root, so the merge never ran; fixed in `batch2.sh`).
- **Live mongo: 17/17 files, 143/143**, including `reservation.service.mongo.test.ts` (4/4: receipt and refund balance on real MongoDB, concurrent refunds move the money once, the real Lease writer refuses the hold and the short term).
- Golden master: did not run. My in-flight edit of `batch2.sh` (the recorder path) shifted bytes under the orchestrator's running instance ("unexpected fi"). The file parses cleanly now; nothing in `batch2.sh` is edited while a run is live.

### My runs
- `a8ce456` (batch 1, 11:25): tsc 0 errors; architecture 135/135; new suites 26/27 + 4 skipped (mongo-gated). The one failure was a test bug (the refund dated 20 Nov with the clock at 7 Nov; the rule rightly refuses a change dated in the future). Fixed in `6adb5b1`.
- `6adb5b1` (batch 2, 11:41 to 11:47, one hold):
  - **tsc: exit 0, 0 errors.**
  - **Architecture: 8 files, 135/135.**
  - **PM route characterisation:** re-recorded; 430 previously recorded routes byte-identical (0 differ, 0 missing), 7 new appended (`GET/POST /units/:unitId/reservations`, `GET /reservations`, `GET /reservations/:reservationId`, `POST /reservations/:reservationId/refund`, `GET/PUT /settings/lease-terms`). Committed as `0174474`.
  - **Full vitest: 173 files, 157 passed, 16 skipped; 1802 tests, 1687 passed, 115 skipped, 0 failed.**
  - **Live mongo (27243, `.mongo-b14-d`): 17/17 files, 143/143 tests**, including `reservation.service.mongo.test.ts` 4/4.
  - **Golden master:** first attempt failed before the scenario: my `gm-run.sh` had dropped P2-1's `GM_BEFORE_EXERCISE` hook (`scripts/phase0-through-step9-with-8.ts`), so the pre-step-9 t2-seed had no RentalProfiles and S05 answered 500. Hook restored in `gm-run.sh` (`GM_BEFORE_EXERCISE=scripts/phase0-through-step9-with-8.ts`, overridable by `GM_HOOK`); the re-run (`batch2.sh gm`) was queued at 11:49 but was stopped by the session's memory-pressure reaper while still polling for the slot (held by another agent from 11:50), and per that notice was not restarted. **The golden master has therefore NOT yet been shown 31/31 on this branch.** To run it (one hold, about 3 minutes once the slot is free): `bash C:\dev\sukaan-wt\.b14-d-scripts\batch2.sh gm`; result in `C:\dev\sukaan-wt\.b14-d-scripts\gm\b14-d.compare.txt` (expect `cmp=0`, 31 files identical) and `gm\b14-d.log`. The code under test is `6adb5b1` (`0174474` changed only the test fixture). Expected effect: none (12-month scenario leases, no reservations in the scenario, the account is created on first use, the settings row is read without create).
  - mongod stopped, port 27243 closed, slot released at 11:47:28.

### What stood before the first run

None of the five gates has run on the committed tree. What happened:
- The run slot (`C:\dev\sukaan-wt\.b13-run-slot`) was held by other Brief 14 agents from 09:24; my batch-1 script (node_modules copy, `prisma generate`, tsc, architecture, new unit tests) took it at 10:15 and again at 10:20, but its `robocopy` failed both times (Git Bash turned `/E` into a path; fixed with `MSYS_NO_PATHCONV`), so no node_modules existed and tsc, architecture and vitest all failed on missing modules only.
- The corrected run was queued behind the slot at 11:01 and was then stopped by the session's memory-pressure reaper while still polling (the slot holder was `b14-g8`'s mongod and vitest). Per that notice it was not restarted. No process of mine is left running; port 27243 was never opened; the slot was never leaked.
- `src/routes/admin/__fixtures__/pm-routes-at-b12-integration.json` has NOT been updated yet, so `pm-routes-characterisation.test.ts` will fail on the seven new routes until batch 2 records and appends them (the merge helper proves every old entry byte-identical and refuses otherwise).

To run them, in order, each under the slot (both scripts take it themselves, poll 5 s, give up after 60 min, release on exit, and stop mongod):
1. `bash C:\dev\sukaan-wt\.b14-d-scripts\batch1.sh` (node_modules copy from b13-p21, `prisma generate`, `tsc --noEmit`, `vitest run src/architecture`, the new unit suites). Logs: `C:\dev\sukaan-wt\.b14-d-scripts\gates\batch1.*`.
2. `bash C:\dev\sukaan-wt\.b14-d-scripts\batch2.sh` (characterisation re-record + fixture merge, full vitest, mongod on 27243 at `C:\dev\sukaan-wt\.mongo-b14-d`, every `*.mongo.test.ts` suite, the golden master against `three-base/golden-master-out/base-steps`, expected 31/31 identical). Logs: `gates\batch2.*`, `gm\b14-d.compare.txt`. Steps can be run singly: `batch2.sh char|vitest|mongo|gm`.
3. Commit the fixture change (`git add src/routes/admin/__fixtures__/pm-routes-at-b12-integration.json`) and any fix tsc asks for.

Expected golden-master effect: none. The scenario's leases are twelve months (above the one-month default), no reservation exists in it, the new account is created only on first use, and the lease path reads the settings row without creating it.

### The gates on `20f5b93` (after the ledger-review fixes): NOT YET RUN
The single hold (`batch2.sh all`: tsc, architecture, characterisation re-record and merge check, full vitest, mongo suites on 27243, golden master, mongod down) was queued at 15:52 behind the orchestrator's slot and was stopped by the session's memory-pressure reaper while still polling; per that notice it was not restarted. To run it: `bash C:\dev\sukaan-wt\.b14-d-scripts\batch2.sh all` (one hold, about 7 minutes once the slot is free; results in `gates\batch2.*` and `gm\b14-d.compare.txt`). What changed since the green run on `6adb5b1`/`0174474`: `lease.service.ts` (`assertLeaseUpdateAllowed`), `LeaseController.ts` (calls it; one import removed), `reservation.service.ts` (F2 semantics, F4, F5), `reservation-rules.ts` (`UnitHasHeldDeposit`), `partial-unique-indexes.ts` (+1 index) and its mongo test, `source-port.ts` (+2 types), `pm-books-adapter.ts` (describer), `ports.test.ts` (pin 16 → 18), and the three reservation test files. None of these touch the golden-master scenario's paths (no reservations in it; the index is not built by the step-9 hook); the expected delta is still none.

### Golden master on `0174474` (orchestrator's run): **31/31 files identical, `cmp=0`** (`C:\dev\sukaan-wt\.b14-d-scripts\gm\b14-d.compare.txt`). The one earlier failure was the missing step-9 hook, since restored in `gm-run.sh`.

## 3a. The ledger review (`docs/briefs/b14/d-ledger-review.md`, Opus): ACCEPTED WITH FINDINGS, closed as follows
- **F1 (hold on update):** `assertLeaseUpdateAllowed` in `lease.service.ts`, called by `updateLease` before and inside its transaction. Another person's PENDING lease can no longer go ACTIVE, nor move its start, onto the held dates; a date change is checked against the minimum unless the lease is being ended. Tested in `reservation-lease-hold.test.ts` (in-memory, real Lease writers) and on real MongoDB.
- **F2 (race):** a native partial unique index, `Reservation_companyId_unitId_key` on `pm_reservations {companyId, unitId}` where `state = "HELD"`, added to `PARTIAL_UNIQUE_INDEXES` (built by `scripts/indexes-up.ts`; the index mongo test covers it). **Why it is not "live":** a partial filter expression is a predicate on the document alone; "holdUntil has not passed" compares with today, which no index can hold. So the index covers every HELD record, and the service says the same thing: a Unit whose lapsed reservation still holds its deposit takes **no new reservation** until that deposit is refunded (`UnitHasHeldDeposit`, 400), while **leases** are freed at the date exactly as before (D3 (b)). A duplicate key from the index is answered as that rule. Proven with two concurrent creates on real MongoDB. **Accepted gap (unchanged):** a reservation racing a lease creation is not closed by this index; the Lease's own active-lease count has the same shape.
- **F3 (describers):** `HOLDING_DEPOSIT_RECEIVED` and `HOLDING_DEPOSIT_REFUND` are in `DESCRIBED_SOURCE_TYPES` and the pm describer (`parentId` = the Unit, so the history's "View" opens from it); the `ports.test.ts` count pin moved 16 → 18. **For the owner:** the 2070 parties view (who each held balance is owed to) needs a `systemKey` and a Person party kind in `PARTY_ACCOUNTS`, a port extension; the sales deposit accounts have the same gap. Applied as the orchestrator's default; put to the owner.
- **F4:** `companyId` on the three in-transaction queries. **F5:** a null posting plan now throws, so cash can never move without its entry.
- **Tests the review named:** a successful refund from another Account asserting the journal's cash line is that Account's; change-unit and swap against a hold; cross-Company scoping; the minimum term on update; the 2070 kind guard. F6 (concurrent first use of 2070) and F7 (a same-named custom account) stand as inherited from the sales precedent; F8 (refund without `requireActive`) matches the Deal and is for the owner to confirm.

## 4. Decisions taken (two safe options, the smaller taken)
1. The lease-terms settings controller lives in `src/controller/admin/lease/` (pm), not `src/controller/admin/setting/` (mapped platform): platform may not read pm's rule.
2. PM's layer-4 record scope (`src/areas/pm/record-scope.ts`) is a pm-owned copy of sales' by pattern, module `"pm"`; a plot fails closed for a Building-scoped caller. Layers 1 to 3: pm has no module switch (ADR-027), so none is added; the admin router's `requireWritableCompany` and ADMIN role stand.
3. Reservation creation and deposit receipt are one transaction and one endpoint (D8: no reservation without a deposit), unlike the Deal's two steps (offer, then reserve).
4. The owner-occupier branch of the hold check treats the lease as someone else's (it names no prospective tenant); it does not read `Ownership.personId`, which the frozen-response `omit` hides.
5. The PM route characterisation (`pm-routes-characterisation.test.ts`) pins the exact PM route set, so the seven new routes were recorded and **appended** to its fixture; every previously recorded route is proven byte-identical by the merge helper (`C:\dev\sukaan-wt\.b14-d-scripts\merge-fixture.py`).
6. A new reservation is not refused by an ACTIVE lease on the Unit (see "The hold"). Question for the owner.
7. Account code 2070 for Holding Deposits Held (2000 Security Deposits Held, 2050/2060 are sales').

## 5. Defects and gaps found
- **Race on "one live hold per Unit":** two simultaneous reservations of one Unit could both pass the pre-check; the in-transaction re-check narrows it but MongoDB has no partial unique index for "HELD and live". The Lease's active-count has the same shape. A native partial index (`{unitId, state}` where state = HELD) via the raw index script (ADR-001) would close it; not added here.
- `src/controller/admin/setting/**` is mapped platform while its contents are PM preferences (the area register's own note on CompanySettings says so). Not changed.

## 6. What is next
- Run the gates (section 3, steps 1 to 3) and fix whatever tsc or the suites ask for; the code has not yet been compiled against the generated client.
- Opus ledger review of: `holding-deposit-accounts.ts`, `reservation-posting-plans.ts`, the money paths in `reservation.service.ts`, and the two constants files.
- Owner answers: D6 (conversion posting), D7 (forfeit destination, after A), D9 (b), and the question in 4.6.
- Screens (after the API lands): see the endpoint list.

## 7. Endpoints a screen would use
| Purpose | Endpoint | Body / query |
|---|---|---|
| Reserve a Unit | `POST /api/v1/admin/units/:unitId/reservations` | `{ personId, holdUntil: "YYYY-MM-DD", depositMinor, moneyAccountId, paymentMethodId?, occurredAt?, note? }` → 201 the record with `holdLive` |
| The Unit's reservations (its live hold first) | `GET /api/v1/admin/units/:unitId/reservations?live=true` | |
| All reservations | `GET /api/v1/admin/reservations?unitId=&personId=&state=HELD|REFUNDED&live=` | newest first |
| One reservation with its events | `GET /api/v1/admin/reservations/:reservationId` | |
| Refund the holding deposit | `POST /api/v1/admin/reservations/:reservationId/refund` | `{ refundAccountId?, occurredAt?, note? }`; 409 once refunded |
| Read the minimum lease term | `GET /api/v1/admin/settings/lease-terms` | → `{ minimumLeaseLength, minimumLeaseUnit }` |
| Change it | `PUT /api/v1/admin/settings/lease-terms` | `{ minimumLeaseLength, minimumLeaseUnit: "MONTHS"|"DAYS" }` |
Refusals: 400 `{ success:false, error }` for a rule (hold, deposit, date, minimum term, money), 404 for a record out of scope or missing, 409 for an illegal or raced transition. The lease endpoints answer 400 with the hold or minimum message.

## 8. What the brief got wrong
- It names `phase-0/boundaries @ eab3ecb`; the local ref is at `fcf7f55` and `eab3ecb` is `spike/b13-p21-7a`'s tip. Cut from the commit as instructed.
