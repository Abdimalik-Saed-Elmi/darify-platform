# Round 10 rulings, grilled against what is built

**Date:** 2026-11-11. **Read-only.** Rulings: `docs/questions/PHASE-0-answers-round-10.md`.
**Built code read:** D `spike/b14-d` @ 20f5b93 (`C:\dev\sukaan-wt\b14-d`); H+E `spike/b14-h` @ b25bda5 (`C:\dev\sukaan-wt\b14-h`, landing 40fc430 with G8); G8 on `phase-0/boundaries` @ e81a8ec; web C on `phase-0/screens` @ 46af7e6 (read through `c-report.md`; web free-text zone fields read in `C:\dev\sukaan-wt\b13-land-web`).
**Note:** the `grill-with-docs` skill is not installed in this session, so its method (the GRILL-BRIEF format) was followed by hand. Nothing here re-asks a ruling. Where a ruling and built code disagree, that disagreement is the question.

## What is there today (short)
- **A Reservation has no start date.** It has `holdUntil` only (`b14-d prisma/schema.prisma:4814-4850`). A hold refuses another person's lease that starts on or before `holdUntil` (`reservation-rules.ts:171-177`). Creating a reservation never looks at leases (`d-report.md` §1, decision 4.6).
- **One HELD per Unit** is enforced natively: `Reservation_companyId_unitId_key` on `{companyId, unitId}` where `state = "HELD"` (`src/lib/partial-unique-indexes.ts:55-61`). A lapsed, unrefunded hold blocks a new reservation (`UnitHasHeldDeposit`, `reservation.service.ts:145,252`). States are only `HELD | REFUNDED`.
- **A lease's security deposit is not an account balance on the Lease.** It is billed on an Invoice (`includesSecurityDeposit`, `securityDepositAmount`, `schema.prisma:1981-1987`), posted Dr Rent Receivable / Cr Security Deposits Held 2000 (`rent-posting-plans.ts:76-80`), and paid by Payments. "Held" is computed from the Payments' SECURITY_DEPOSIT splits (`deposit-settlement.service.ts:57-78`). "Covered" means a deposit Invoice exists (`security-deposit-invoice.service.ts:8-25`). A move-out applies it with a non-cash Payment, `fromSecurityDeposit` (Dr 2000 / Cr Rent Receivable, `rent-posting-plans.ts:120-126`).
- **The sales forfeit** is Dr Buyer Deposits Held 2050 / Cr Owed to Sellers 2060: a pooled liability with a Unit dimension and no seller party (`areas/sales/deal-posting-plans.ts:8,47-58`; `sales-deposit-accounts.ts:21-24`). PM's owner payable is a different account, Owner Funds Payable 2100, which carries `ownerId` and feeds the Owner Ledger (`chart-of-accounts.ts:70`).
- **Lease frequency:** `PaymentFrequency` includes WEEKLY, and `rent-schedule.service.ts:88-90` still generates "legacy weekly" calendar-week schedules. D's minimum also accepts `DAYS` (`lease-minimum-rules.ts:15,24,63`).
- **Zone:** `Company.timezone` is a required free-text String (`schema.prisma:25`). It is written by platform staff (`CompanyValidation.ts:31`) and by company admins (`CompanyProfileController.ts:30`). The web has three free-text inputs (`CompanyProfilePanel.tsx:357`, `companies/new/page.tsx:790`, `companies/[id]/edit/page.tsx:724`). `isKnownTimeZone` accepts anything ICU accepts, including `EAT`, `GMT`, `+03:00` and `africa/mogadishu` (`business-timezone.ts:24-31`; checked on Node 22). `Intl.supportedValuesOf("timeZone")` gives 417 names, with Africa/Mogadishu but without `UTC`.
- **Coordinates:** the title chain stores `latitude`, `longitude`, `coordinateAccuracyM` and `coordinateDecimals` (`schema.prisma:4496-4502`). It counts a reading as evidence at 4 or more decimals with accuracy, if any, of 15 m or better (`title-match-rules.ts:26,89-101`). C's picker writes six decimals as text into the unchanged `CoordinateFields`, and reports zoom only through an `onPinZoom` callback (`c-report.md` §3).

## Questions

**R10-R1. A Reservation has no dates of its own except `holdUntil`. What are "the reservation's dates" that must not overlap the live lease?**
- **Evidence:** schema `:4823` (holdUntil only). The hold is live from the moment it is created (`reservation-rules.ts:160-162`). With an ACTIVE lease running today, a hold from today to `holdUntil` always overlaps it. Under the ruling as written, every reservation on a let Unit would be refused, which empties "MAY be reserved". Separately, extending the current lease's `endDate` is not checked against a hold: F1's `assertLeaseUpdateAllowed` runs only when the status becomes ACTIVE or `startDate` moves (`d-report.md` §3a). So the sitting tenant can extend straight over a reservation.
- **Options:**
  - (a) Add `holdFrom`, the intended move-in date. The reservation covers `holdFrom` to `holdUntil`. It is refused if that range overlaps an ACTIVE lease's start to end, where the end is `moveOutDate ?? endDate`. An open-ended ACTIVE lease always overlaps. A lease extension into the held range is refused.
  - (b) No new date: "overlap" means `holdUntil` must fall after the live lease's end. The hold still runs from today.
  - (c) The hold starts when the live lease ends, computed rather than stored.
- **Default proposed:** (a). PENDING leases stay outside the overlap test (D1(a) stands), and there is no "notice" state in code (`LeaseStatus`, schema `:563-570`), so the end date is what counts.
- **If wrong:** cheap now, because no screen exists. Once reservations exist, a new required date needs a backfill.
- *Blocks D (the R10-D2 rule).*

**R10-R2. "One live hold per unit": is D's rule, one unrefunded HELD per Unit, what was meant?**
- **Evidence:** a partial index cannot test "today ≤ holdUntil" (`d-ledger-review.md` F2; `partial-unique-indexes.ts:55-61`). So a lapsed hold whose deposit is not yet refunded blocks a new reservation, while leases are freed at the date (D3(b)).
- **Options:**
  - (a) Keep it. "Live" for the index means "deposit still held". Refund or forfeit the old one first.
  - (b) Add a LAPSED state, set by the daily job or by the next write after `holdUntil`, and index HELD only. The deposit sits in LAPSED until it is refunded or forfeited.
- **Default proposed:** (a). Nothing moves on its own (D3(b)). The money stays visible, and the person clearing it is the one who chooses refund or forfeit.
- **If wrong:** (b) later is a state-enum addition plus a one-off update. Cheap.
- *Does not block.*

**R10-R3. The owner's reason ("a rule enforced only in code loses to a race") also covers a reservation racing a lease. D records that race as an accepted gap. Close it now?**
- **Evidence:** `d-report.md` §3a, "Accepted gap: a reservation racing a lease creation is not closed by this index". The lease's own active-lease count has the same shape. R1's overlap rule would be code-only too.
- **Options:**
  - (a) A per-Unit guard document that lease create, lease activate or extend, and reservation create all write inside their transactions, which forces a write conflict.
  - (b) Record it as a named gap in `EXISTING-DEFECTS.md`.
- **Default proposed:** (a). It is the owner's stated principle, and it costs about a day.
- **If wrong:** (a) is harmless if over-built. (b) leaves the double-let race open.
- *Does not block the landing of D as built. Blocks R1's rule.*

**R10-R4. D6: what exactly is "the lease's security deposit" that the holding deposit transfers into?**
- **Evidence:** the deposit lives on an Invoice plus Payments (see "today"). A bare journal Dr 2070 / Cr 2000 would leave two problems:
  - `securityDepositHeld` would read 0 at move-out (`deposit-settlement.service.ts:57-78`), so the money would vanish from the refund;
  - `isSecurityDepositCovered` would be false, so the rent run would bill the deposit again (`bulk-invoice-generate.service.ts:346-347`).
- **Options:**
  - (a) One non-cash Payment on the lease's deposit Invoice, flagged `fromHoldingDeposit` and posted Dr Holding Deposits Held 2070 / Cr Rent Receivable. This is the mirror of `fromSecurityDeposit`. The deposit Invoice is issued first if missing.
  - (b) A direct Dr 2070 / Cr 2000 journal, and teach both readers about it.
- **Default proposed:** (a). It uses the path every deposit already takes.
  - Up to the lease's `securityDeposit` is transferred.
  - Any excess stays HELD on the reservation and is refunded. The ruling forbids refunding and re-taking the transferred part, not the surplus.
  - A shortfall stays due on the deposit Invoice.
  - A lease with no security deposit cannot take a transfer; its whole holding deposit is the excess.
- **If wrong:** ledger rework on every converted reservation. Ledger review either way.
- *Blocks D6.*

**R10-R5. D6: what triggers the conversion?**
- **Evidence:** today the reserving Person's own lease is allowed and the reservation is left HELD with its money (`d-report.md` §1, §2).
- **Options:**
  - (a) An explicit "Convert to lease" action on the reservation, naming that Person's lease on the same Unit. A new state, CONVERTED, is added to the index's exclusion.
  - (b) Automatic when the reserving Person's lease is created or goes ACTIVE.
- **Default proposed:** (a). Money never moves as a side effect of a lease form.
- **If wrong:** cheap. (b) can call (a) later.
- *Blocks D6.*

**R10-R6. D7: which account, and which owner?**
- **Evidence:** read literally, "the same rule as the sales deposit" is a pooled liability, Owed to Sellers 2060, with no party (`deal-posting-plans.ts:47-58`). PM's owner payable is 2100 with `ownerId`, which reaches owner statements and payouts. A Unit with no Ownership, including `BACKFILL_ASSUMED` (ADR-023), has no owner, and its rent today posts to Company RENT_INCOME (`rent-posting-plans.ts:77-79`).
- **Options:**
  - (a) A new pooled liability, "Forfeited Holding Deposits, owed to owners" (2080), with a Unit dimension and created on first use. The Owner holding the Unit on the forfeit date is named in the event `facts` only. It is not in the Owner Ledger until A.
  - (b) Owner Funds Payable 2100 for that Owner. Forfeit is refused when the Unit has no Owner.
  - (c) Do not build forfeit until A lands.
- **Default proposed:** (a). It holds for no-Owner Units, never credits income, and moving it to 2100 after A is one transfer journal.
- **If wrong:** if (b) was meant, re-posting 2080 to 2100 per owner. Small before data.
- *Blocks D7 only.*

**R10-R7. D9 says the setting "does not give daily letting". D built a DAYS unit. Keep it?**
- **Evidence:** `lease-minimum-rules.ts:15,24,63` allows a minimum of 1 to 3660 days, so "1 day" with monthly billing passes. "Leases are whole months" is also not quite the code: WEEKLY legacy schedules exist (`rent-schedule.service.ts:88-90`), and the new one-month default now refuses a weekly lease shorter than a month, which was accepted before.
- **Options:**
  - (a) MONTHS only. Remove DAYS before D lands, and describe the setting as "the shortest lease, in whole months; rent is billed monthly".
  - (b) Keep DAYS, with the description saying it does not bill daily.
- **Default proposed:** (a). It is free now and a migration later.
- **If wrong:** re-adding DAYS is one enum value.
- *Blocks D's landing (wording and enum).*

**R10-R8. "Defaults to Africa/Mogadishu": the value at registration, or what an invalid stored zone is read as? The built code does three different things.**
- **Evidence:** the three built behaviours:
  - the handover refuses an invalid zone with COMPANY_TIMEZONE_INVALID (`unit-handover.ts:201-205`);
  - auto-invoice bills on Mogadishu and writes a job error line (`auto-invoice.job.ts:41`);
  - D's reservation falls back silently (`d-report.md` §1).
  Three jobs still fall back to "UTC" (`g8-report.md` §5).
- **Options:**
  - (a) Registration default only. A one-off survey sets every existing missing or invalid zone to Africa/Mogadishu, recorded per Company. After that, validation makes an invalid zone impossible, and readers keep the Mogadishu fallback only as a logged guard.
  - (b) Keep the runtime fallback as the rule for ever.
- **Default proposed:** (a). It also makes the handover refusal unreachable, so the three behaviours collapse to one.
- **If wrong:** cheap. No data exists (ADR-049).
- *Blocks the G-wide build.*

**R10-R9. "Locked once the books have their first posting": what counts as the first posting, who may change the zone before it, and what about a Company already posted with a bad zone?**
- **Evidence:** G2(a) said "as the Books Start Date already is". That is not so: the Books Start Date can be changed after postings, with checks (`books-start-change.service.ts:99-113`). Two write paths exist, platform and company admin (see "today"). G8's refusal tells the user "Correct it in the Company settings" (`unit-handover.ts:204`), which a lock would forbid.
- **Options:**
  - (a) The lock trigger is the Company's first JournalEntry of any book, PM or association. Both write paths refuse once locked. Before that, both may set it. R8's survey corrects existing bad zones once, to the zone they were already read in, so nothing moves. After the lock, only a recorded developer correction can change it.
  - (b) As (a), but platform staff may change it after the lock, with an audit line.
- **Default proposed:** (a), with the handover sentence reworded to "contact support".
- **If wrong:** (b) can be added later. A lock that never existed cannot be added back after months move.
- *Blocks the G-wide build.*

**R10-R10. Which "real timezone list"?**
- **Evidence:** `isKnownTimeZone` accepts aliases and offsets (see "today"). `Intl.supportedValuesOf` has no `UTC`. The browser's and the API's ICU versions can differ. C's `lib/countries.ts` carries a dial code and a map centre per country, but no zone (`c-report.md` §2).
- **Options:**
  - (a) The API serves the list: `Intl.supportedValuesOf("timeZone")` plus `UTC`. Names are stored exact-case and canonical, and aliases, abbreviations and offsets are refused. The web shows a searchable select fed by the API. The country preselects its zone (Somalia → Africa/Mogadishu).
  - (b) A fixed list committed in the repo.
- **Default proposed:** (a).
- **If wrong:** cheap.
- *Blocks the zone screen, not the API rule.*

**R10-R11. The heading says "G1 to G3", but the bullets settle only G1 and G2. Is G3(a) adopted: every calendar day stored as UTC midnight, with the Books Start Date moving from 21:00Z to 00:00Z? And does G4(a) apply?**
- **Evidence:**
  - GH.md G3 and G4.
  - The Books Start Date is set at zone midnight (`journal-rules.ts:112`).
  - Retiring `BUSINESS_TZ` reaches callers with no Company in hand: `books.service.ts:122-124` `businessDay(date)`, `ReportValidation.ts:222,243,320`, and `billing-month-attribution.ts:14-16`, whose comment says stored periods are in the writer's process zone.
  - The golden-master seed itself imports `calendarMonthKey` (`src/prisma/demo-company.ts:52`), so the retirement touches the seed. The seed may not change in the same commit as product code (`seed-store.ts:15-16`).
- **Options:**
  - (a) Yes to G3(a) and G4(a): the seed is regenerated, the migration stays dormant, and the Books Start Date move is a declared golden-master difference in its own commit.
  - (b) Keep the Books Start Date at zone midnight as the one exception.
- **Default proposed:** (a).
- **If wrong:** (b) keeps two frames inside the books.
- *Blocks the G-wide build.*

**R10-R12. "Add a leased plot to the demo seed": which seed? And the golden-master change is deliberate, so in what order?**
- **Evidence:** there are two seeds.
  - The golden master seeds `src/prisma/demo-company.ts` (`scripts/golden-master/run.ts:11,114`). It is PM only, has no plots, and never calls the bulk rent run.
  - The three-line demo, `scripts/demo/seed-three-lines.ts` (on `spike/b11-demo` / `b13-guide-seed*`, not on `phase-0/boundaries`), already has Plots 14, 14A, 15, 15A and 19, all sold and none leased (`:16-20`). The web harness already has `@plot` and `@plot-owner` pages (`harness/dom-snapshot.mjs:66,280`).
  So "the demo has no plots" is true only of the golden-master seed.
  - The ids are creation ordinals (`canonical.ts` R1), so a plot inserted mid-seed relabels every later record in its collections.
- **Options:**
  - (a) Append to the end of `demo-company.ts`: one Property, one Plot with no Building, a tenant, a lease, a deposit Invoice and one Payment, company-owned so that no owner invoice runs at baseline code.
    - The seed goes in its own commit, and the baseline is re-captured at pre-H code (eab3ecb).
    - At that code, the occupancy report, meter report and company-wide rent run show their 500s.
    - The H landing then declares their repair as the intended difference.
    - Totals move in the receivables, trial balance, rent collection, outstanding/overdue and dashboards.
    - The web page baseline (9e99c1a) is re-captured too.
  - (b) Add it as a scenario step instead of seed rows.
  - (c) The three-line demo only.
- **Default proposed:** (a). If the baseline-code seed itself throws, capture at H's code, and let `leased-plot.test.ts` stand as the proof of the repair.
- **If wrong:** a second re-baseline, which costs about half a day.
- *Blocks H's landing proof.*

**R10-R13. "Fix the shared weakness": is H's helper plus sweep enough, or must a rule stop the next `building!`?**
- **Evidence:** H replaced the 42 sites with `utils/unit-place.ts`. Its own grep then missed a type cast (F1, HIGH) and `buildingId!` (F2), both found only by the ledger review (`h-ledger-review.md` F1, F2). Nothing prevents a 43rd site.
- **Options:**
  - (a) Add an architecture test forbidding `building!`, `buildingId!` and `NonNullable<…building…>` casts outside `unit-place.ts`.
  - (b) The helper and the sweep, as built.
- **Default proposed:** (a). It costs about an hour.
- **If wrong:** nothing.
- *Does not block.*

**R10-R14. C6: what is the stated zoom, which way does "above" point, and where is it stored?**
- **Evidence:** OSM tiles go to zoom 19. At latitude 2°, one pixel is about 0.6 m at z18 and 1.2 m at z17, so a tap's roughly 20 px slop is about 12 m and 24 m against the 15 m radius (`title-match-rules.ts:17`). Today zoom never reaches the API. The picker writes six decimals into `CoordinateFields`, so the API cannot tell a pin from a typed reading (`c-report.md` §3), and `CoordinateFields` already says "Counts as location evidence".
- **Options:**
  - (a) A pin counts only when it is dropped at zoom 18 or closer ("above" read as "zoomed out further than"). Store `coordinateSource` (TYPED or PIN) and `pinZoom` on the title record, and let the API decide.
  - (b) Convert zoom to metres and write it into the existing `coordinateAccuracyM`, with no schema change. That blurs "the reading's own stated accuracy".
- **Default proposed:** (a), at zoom 18.
- **If wrong:** after real pins exist, an unrecorded zoom cannot be recovered, and those pins become permanently "no evidence".
- *Blocks wiring the picker into the title chain only. Building registration may use the picker now.*

**R10-R15. Plot rates on screen: the same rule in all three places. Does that include the rent run, which then bills a plot's utilities?**
- **Evidence:** "no rates" for a Unit with no Building comes from two places: `UtilityChargeController.ts:134-140` (the utility unit list) and `bulk-invoice-generate.service.ts:446-452` (the rent run preview). `prepareUtilityCharge` uses company-wide providers, those with empty `assignedBuildingIds` (`utility-charge.service.ts`, the `serves` test). The bulk generate step reads the preview's `utilities`, so fixing the "screen" also changes what the rent run bills.
- **Options:**
  - (a) All three call `inHouseRatesForBuilding` with a null Building. Only company-wide providers serve a plot; a provider assigned to particular Buildings never does. The rent run bills plot utilities as a result.
  - (b) Fix the two screens only.
- **Default proposed:** (a), since the owner says billing is right and the screen must match it.
- **If wrong:** cheap. No plot exists in data.
- *Does not block.*

## Rulings: safe to build as written, or not
| Ruling | Verdict |
|---|---|
| Plot utility rates on screen | Safe to build (R15 confirms the rent run follows) |
| Frozen-price message | Safe: approved as built |
| Manager SMS scope | Safe: as built (brief 9's three-arm scope) |
| D2: reserve a leased Unit without overlap | **Needs an answer first** (R1, R3) |
| One live hold, native index | Safe as built, if R2 (a) is what was meant |
| D6: transfer to the security deposit | **Needs an answer first** (R4, R5) |
| D7: forfeit to the owner | **Needs an answer first** (R6) |
| D9: daily letting not now | **Needs an answer first** on the DAYS unit (R7) |
| C6: pin is not evidence by itself | **Needs an answer first** for the title chain (R14). Registration is safe |
| G1-G3: timezone | **Needs an answer first** (R8-R11). G8 as landed stands |
| H1: the shared weakness | Safe. R13 adds a guard |
| H1: a leased plot in the demo seed | **Needs an answer first** on which seed and the baseline order (R12) |
| E1: the unit cap | Safe: the message is built, and the investigation is the owner's |
