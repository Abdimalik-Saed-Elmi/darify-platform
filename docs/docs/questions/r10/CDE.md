# Round 10, items C, D and E: questions

Read-only interrogation of sukaan-api `phase-0/boundaries` @ eab3ecb (worktree `C:\dev\sukaan-wt\b13-p21`) and sukaan-web `phase-0/screens` @ ab1e71a (worktree `C:\dev\sukaan-wt\b13-land-web`). API paths are relative to the API worktree. Web paths start with `web:`.

E comes first, as the owner asked.

---

## What is there today

### E. The unit cap

- **No number five is hard-coded for Units. The cap is a plan limit.**
  - `checkPlanLimit(companyId, "units", n)` counts every live Unit in the Company, across all its Buildings (`src/utils/plan-limits.ts:83-95`).
  - With no active Plan, Units are **uncapped**: `NO_PLAN_DEFAULT_MAX_UNITS = UNLIMITED` (`src/utils/plan-limit-rules.ts:24`, `:55-61`).
  - The comment at `plan-limit-rules.ts:8-10` says the *old* behaviour reused the Building cap as a Unit cap, and that this "blocked a Company with one Building of more than five Units". That is exactly the client's symptom.
  - That fix is already in the API's baseline commit (bb33179, the same text on `main`). **So the client's "five" is not produced by this code for Units.** It is one of these:
    - (i) the live system runs older code;
    - (ii) that Company's Plan row has `maxUnits = 5`. Plans are data, editable by platform staff: `src/validation/global/subscription/SubscriptionValidation.ts:14`, `src/services/subscription-plan.service.ts:54`;
    - (iii) it was the **sixth Building**, not the sixth Unit.
- **Five *is* hard-coded for Buildings:**
  - `NO_PLAN_DEFAULT_MAX_BUILDINGS = 5` (`plan-limit-rules.ts:23`);
  - `Company.maxBuildings @default(5)` (`prisma/schema.prisma:30`);
  - the seed's Enterprise plan has `maxBuildings: 5` (`src/prisma/seed.ts:94`);
  - the demo's fallback plan has `maxBuildings: 5` (`src/prisma/demo-company.ts:247`, `:258`);
  - assigning a Plan copies its building cap onto `Company.maxBuildings` (`src/controller/global/billing/MembershipController.ts:136`).
- **Where it is enforced:**
  - Building create: buildings at `src/controller/admin/building/BuildingController.ts:406`, and auto-generated units at `:479`. Both run before the transaction, so no orphan Building is left behind.
  - One unit: `src/controller/admin/building/BuildingUnitController.ts:409`.
  - Bulk units: `BuildingUnitController.ts:778`.
  - Staff: `src/controller/admin/user/CompanyUsers.Controller.ts:438`.
- **What the user sees:**
  - The API answers HTTP 403 `{ error, code: "PLAN_LIMIT_EXCEEDED", limit, current }`.
  - The message is `Plan limit exceeded for units: 3/5. Upgrade your subscription to add more.` (`plan-limits.ts:26-28`).
  - The web shows it in a toast titled "Could not save building" (web: `app/dashboard/admin/buildings/_components/BuildingFormWizard.tsx:404-407`, `:442-447`, via `lib/format-api-error.ts`). It is not bare, but:
    - it says "units" in a system voice;
    - it gives `current` *before* the increment, so adding 10 Units with 3 present reads "3/5";
    - it never names the Plan;
    - it says "upgrade", which a Company admin cannot do. Plan assignment is a platform route (`src/routes/global/billingRoutes.ts:20`).
- **Plans that exist** (`src/prisma/seed.ts:37-110`):

  | Plan | Buildings | Units | Staff logins |
  |---|---|---|---|
  | Starter | 1 | 20 | 2 |
  | Professional | 2 | 120 | 15 |
  | Enterprise | 5 | unlimited | unlimited |
  | No plan | 5 (`Company.maxBuildings`) | unlimited | 2 |

  - The seed **upserts with `update:`** (`seed.ts:142-153`), so re-running it overwrites any plan numbers that platform staff edited.
  - Other caps that are not plans: 500 per auto-generation batch (`BuildingController.ts:470`, web: `building-validation.ts:109`) and 100 per bulk pattern (web: `app/dashboard/admin/units/_components/bulk-unit-utils.ts:55`).

### C. The registration form, +252 and the map

- **Building form** (web: `app/dashboard/admin/buildings/_components/BuildingFormWizard.tsx`, 1308 lines):
  - Free-text Location, Street, City, State and Postal Code (`:840-900`).
  - A Country select of 14 names plus "Other" (`constants.ts:1-16`, `:903-918`), already defaulting to "Somalia" (`types.ts:148`, `:193`).
  - Free-text Manager Phone, with no country code (`:1011-1017`).
  - A **second copy** of the form's types sits under `app/dashboard/building_manager/buildings/_components/types.ts:148`.
  - The branch pages have their own country list (`app/dashboard/admin/branch/new/page.tsx:43`).
- **No coordinates on a Building:**
  - `Address` (core, ADR-029) has no latitude or longitude (`prisma/schema.prisma:694-715`), and neither does `Building`.
  - Only `TitleChain` has them (`schema.prisma:4495-4500`).
- **Countries are stored as free-text names:** `Company.country String` (`schema.prisma:18`), `Address.country String?` (`:705`).
- **+252 is spread across the code:**
  - Phone placeholders in several dialogs (web: `ReceiptSendDialog.tsx:394`, `ReminderDialog.tsx:856-860`).
  - The payment form says "252 prefix added automatically" (web: `RecordPaymentForm.tsx:577`).
  - The API's SMS and WhatsApp normalisers assume Somalia: `0…` and `61…` become `252…` (`src/services/sms/hormuud.client.ts:126-128`, `src/services/integration/whatsapp-web.service.ts:618-619`).
- **Title-chain coordinates today:**
  - They are typed into two text fields plus an optional accuracy (web: `app/dashboard/admin/real-estate/titles/_components/CoordinateFields.tsx`). Its own header says "No latitude or longitude input exists in the app" (`:3`).
  - The API checks:
    - that latitude and longitude come together and are in range;
    - that the accuracy is not negative;
    - that the reading lies inside the Company's country, which has a box **only for Somalia** (`src/areas/sales/title/title-chain.service.ts:80-97`, `title-match-rules.ts:453-467`).
  - It records `coordinateDecimals`, taken from the value as typed or as sent (`title-chain.service.ts:104-114`, `title-match-rules.ts:401-414`).
  - **Round 7 N-1:** a reading counts as location evidence only with ≥ 4 decimals and a stated accuracy ≤ 15 m (`title-match-rules.ts:18-26`, `:89-107`).
  - A location match **blocks a sale closing** with a DoubleSaleHold (`src/areas/sales/double-sale.ts:8`, `:24-27`).
- **Map:**
  - `leaflet` and `react-leaflet` are already dependencies of the web, unused (web: `package.json:56`, `:74`).
  - There is no Content-Security-Policy anywhere (web: `next.config.ts`, `proxy.ts`), so nothing blocks tiles today.
  - The service worker ignores other origins (web: `public/sw.js:45`), so map tiles are never cached for offline use.

### D. Reservation and the lease minimum

- **The real estate reservation** (`src/areas/sales/deal-rules.ts:1-40`):
  - States: OFFER → RESERVATION (deposit RECEIVE) → CLOSING → CLOSED (APPLY), with the exits WITHDRAWN/FALLEN_THROUGH (REFUND) and FORFEITED (FORFEIT).
  - Every move is named by a person and checked against the state it was read in. **None is ever inferred, and there is no expiry.**
  - The Deal holds `buyerPersonId`, `depositMinor` (integer minor units), the deposit account, `depositOutcome` and the dates (`schema.prisma:4146-4170`).
- **Its money** (`src/areas/sales/deal-posting-plans.ts:6-13`):
  - Receipt: Dr Cash & Bank / Cr Buyer Deposits Held (2050).
  - Refund: the reverse.
  - Forfeit or apply: Dr Held / Cr Owed to Sellers (2060). Never income (R6-G-1).
  - Both accounts are created on first use and are **not** in DEFAULT_CHART, which keeps the golden master unchanged (`src/services/books/sales-deposit-accounts.ts:1-24`).
  - The posting is the module-neutral held-deposit plan that PM's Security Deposit also uses (`src/services/books/deposit-posting-plans.ts:1-18`).
- **What PM has:**
  - No reservation.
  - `UnitStatus` is AVAILABLE, OCCUPIED or MAINTENANCE (`schema.prisma:399-403`).
  - **A Lease is created PENDING by default** (`src/services/lease.service.ts:196`).
  - The availability check counts **ACTIVE leases only** (`lease.service.ts:163-171`, `:268-271`; `src/utils/occupancy.ts:29-30`), so a unit can carry any number of PENDING leases for different tenants. A future-dated PENDING lease is already an unenforced reservation, with no deposit.
  - PM's Security Deposit is invoiced. It goes through Tenant Receivable (1100) into Security Deposits Held (2000) (`src/services/books/chart-of-accounts.ts:63`, `:69`).
  - `Tenant.userId` and `Tenant.personId` are both optional (`schema.prisma:1516-1519`).
- **Lease minimum: there is no explicit duration rule.** The minimum is implicit:
  - every length is a whole number of months, at least 1: `billingPeriodMonths`, `leasePeriodMonths` and `numberOfMonths` are each `.min(1)` (`src/validation/admin/lease/LeaseValidation.ts:55`, `:65-66`, `:112`, `:123-124`); web `min={1}` (`LeaseForm.tsx:759`, `LeaseEditClient.tsx:606`, `:627`);
  - `PaymentFrequency` has no DAILY (`schema.prisma:564-571`);
  - `rentAmount` is monthly rent, multiplied by period months (`src/utils/lease-period.ts:98-111`).
  - Units already carry a `dailyRent` price (ADR-005; `src/areas/pm/rental-profile/rental-profile.service.ts:43`).
  - PM preferences live in `CompanySettings` (`schema.prisma:245-256`).

---

## Questions

### E: the unit cap

**R10-E1. Was the failure the sixth Unit or the sixth Building, and on which system?**
- Evidence: there is no Unit cap of five in the code, and none with no Plan (`plan-limit-rules.ts:24`). Buildings are capped at five (`:23`, `schema.prisma:30`, `seed.ts:94`). The old Unit-equals-Building-cap bug is described as already fixed (`plan-limit-rules.ts:8-10`).
- Options:
  - (a) the live system is behind the baseline;
  - (b) that Company's Plan has `maxUnits` = 5;
  - (c) it was the sixth Building.
- **Default proposed:** treat all three as possible. Before changing numbers, read the Company's `currentPlan` and the exact error text from the screenshot or the log. Fix the message (E4) whichever it was.
- **If wrong:** cheap. A wrong guess only means the numbers change in the wrong row.
- *Does not block.*

**R10-E2. What should the plan numbers be?**
- Evidence: the plan table above (`seed.ts:37-110`). Even Enterprise allows only 5 Buildings. The fallback with no Plan allows 5 Buildings, unlimited Units and 2 staff.
- Options:
  - (a) keep the present numbers;
  - (b) Starter 3 Buildings / 100 Units, Professional 15 / 600, Enterprise unlimited / unlimited, no Plan unchanged;
  - (c) the owner names the numbers.
- **Default proposed:** (b) until the owner names numbers. This is a commercial decision.
- **If wrong:** cheap. The numbers are data, but see E3.
- *Does not block* the error fix. *Blocks E* for the numbers.

**R10-E3. Where should a change of plan numbers be made: the seed, or platform data?**
- Evidence: the seed's upsert `update:` overwrites every plan's numbers on each run (`seed.ts:142-153`). Platform staff can also edit plans (`SubscriptionValidation.ts:14`).
- Options:
  - (a) edit the seed;
  - (b) a one-off data change, with the seed changed to `create`-only so it never overwrites a live plan.
- **Default proposed:** (b).
- **If wrong:** a later seed run silently resets limits that a customer was sold.
- *Does not block.*

**R10-E4. What should the refusal say, and who does it send the person to?**
- Evidence:
  - The message is `plan-limits.ts:26-28`, and its count is before the increment.
  - Plan assignment is platform-only (`billingRoutes.ts:20`, ADR-027).
  - The message text is a value in a response that ADR-018 freezes.
- Options:
  - (a) keep it as it is;
  - (b) "Your Starter plan allows 20 units. You have 18 and this adds 10. Contact Sukaan support to move to a larger plan.", keeping `code`, `limit` and `current` as they are and adding the plan name and the requested count.
- **Default proposed:** (b). The changed text is recorded as a deliberate ADR-018 exception, because H already rewords refusals.
- **If wrong:** cheap. It is text.
- *Does not block.*

**R10-E5. Is the unit limit counted across the whole Company or per Building?**
- Evidence: it counts every Unit in the Company (`plan-limits.ts:87-89`). The plan table's "Units: 20" reads as a Company-wide total. The client's sentence ("registering a building fails beyond five units") could be read either way.
- Options:
  - (a) Company-wide;
  - (b) per Building.
- **Default proposed:** (a), as built.
- **If wrong:** moderate. Per Building changes what every plan means commercially.
- *Does not block.*

### C: the registration form and the map

**R10-C1. Which forms count as "the registration form"?**
- Evidence:
  - The building wizard, plus its building-manager copy (web: `building_manager/buildings/_components/types.ts:148`).
  - The branch pages, with their own list (web: `branch/new/page.tsx:43`).
  - Tenant registration (web: `TenantRegistrationForm.tsx:433`).
  - The new-owner and new-company pages, which have phone fields.
- Options:
  - (a) the building wizard only;
  - (b) one shared country and phone component, used by every form above.
- **Default proposed:** (b) for the component. The map goes on the building wizard (both copies) and the title chain only.
- **If wrong:** cheap.
- *Does not block.*

**R10-C2. Should a country be stored as its name, as today, or as a country code?**
- Evidence:
  - The stored fields are free-text names (`schema.prisma:18`, `:705`).
  - The title check matches names through aliases (`title-match-rules.ts:456`).
  - The responses are frozen (ADR-018).
- Options:
  - (a) keep storing the English name, with a full list keyed internally by ISO-2 code;
  - (b) store the ISO code.
- **Default proposed:** (a), and drop "Other".
- **If wrong:** expensive after real data. Names drift ("Somaliland", "Soomaaliya"), and every country rule then needs aliases.
- *Does not block.*

**R10-C3. A Building's default country: always Somalia, or the Company's country?**
- Evidence: hard-coded "Somalia" (web: `types.ts:148`). `Company.country` is required (`schema.prisma:18`).
- **Default proposed:** the Company's country, and Somalia when it is unset.
- **If wrong:** cheap.
- *Does not block.*

**R10-C4. How should a phone be stored once +252 is filled in?**
- Evidence: the API's SMS and WhatsApp normalisers turn any `0…` into `252…` (`hormuud.client.ts:126-128`, `whatsapp-web.service.ts:618-619`), so a Kenyan number entered locally becomes a wrong Somali one.
- Options:
  - (a) store the full international form (`+25261…`), with the code following the chosen country;
  - (b) keep the code and the national number apart.
- **Default proposed:** (a). Changing the country changes the code only while the number is empty. Existing numbers are untouched.
- **If wrong:** moderate. A split field means a migration later.
- *Does not block.*

**R10-C5. Where is a Building's pin kept, and may it appear in the existing Building responses?**
- Evidence: neither Address nor Building has coordinates (`schema.prisma:694-715`). ADR-029 makes Address the core record. ADR-018 freezes the Building responses, and the edit form must read the pin back.
- Options:
  - (a) on Address, added to the Building response as a recorded ADR-018 exception;
  - (b) on Address, read through a new endpoint, with the old responses unchanged;
  - (c) on Building.
- **Default proposed:** (b).
- **If wrong:** moderate before real data, expensive after.
- *Blocks C* (the building half only).

**R10-C6. A pin always has more than four decimals. Does that make it location evidence?**
- Evidence: round 7 N-1 asks for ≥ 4 decimals, *or* a stated accuracy within 15 m (`title-match-rules.ts:18-26`). A pin dropped while zoomed out to the whole country is kilometres off, yet it carries about 14 decimals and would pass. The rule is met in form, not in substance, so it is **not "closed naturally" by a pin**.
- Options:
  - (a) record the decimals as the pin gives them;
  - (b) the picker records the precision that the zoom level justifies, plus an accuracy in metres from the map scale. Below street zoom, about 17, the reading is kept but does not count as evidence.
- **Default proposed:** (b).
- **If wrong:** expensive. A false location match blocks closings with DoubleSaleHolds (`double-sale.ts:24-27`). A missed match is the expensive direction named in round 7 (R7-SA-11).
- *Blocks C* (the title-chain use).

**R10-C7. Should a search result place the pin?**
- Evidence: a place search returns one centre point for a landmark. Two plots both "pinned at Bakara Market" become identical coordinates, a SAME_COORDINATES match, and a hold (`double-sale.ts:8`).
- Options:
  - (a) the search places the pin;
  - (b) the search only moves the map, and the person taps to place the pin.
- **Default proposed:** (b).
- **If wrong:** false holds on real sales.
- *Blocks C* (the title-chain use).

**R10-C8. Should a Building's pin pre-fill the title chains of its Units?**
- Evidence: there is one chain per Unit (`schema.prisma:4482-4515`). Every flat in one block would share one point, so every flat's sale would match its neighbours within 15 m.
- Options:
  - (a) pre-fill every Unit;
  - (b) pre-fill only plots (ADR-006);
  - (c) never pre-fill.
- **Default proposed:** (c). The picker opens *centred* on the Building's pin, but places nothing.
- **If wrong:** a hold on every flat sale in a block.
- *Does not block.*

**R10-C9. "No key and costs nothing": are the OpenStreetMap usage terms acceptable, and should search go through our API?**
- Evidence:
  - The OSM tile policy requires attribution, an identifying Referer, and no bulk or offline prefetch, and it offers no service guarantee.
  - The public Nominatim search policy allows at most one request a second, forbids search-as-you-type, requires an identifying User-Agent, and expects results to be cached.
  - Somali street coverage is thin.
  - There is no CSP today (web: `next.config.ts`). A future one would need the tile and search origins.
- Options:
  - (a) tiles and search straight from the browser;
  - (b) tiles from the browser with attribution, and search proxied through the API with a cache, search on Enter, a one-per-second limit and our User-Agent, with both URLs as configuration so a paid or self-hosted provider can be swapped in.
- **Default proposed:** (b).
- **If wrong:** cheap while the URLs are configuration. Heavy use on the public servers can get the app blocked.
- *Does not block.*

**R10-C10. When the map cannot load (offline, or a poor connection), can the person still type coordinates?**
- Evidence: tiles are never cached (web: `public/sw.js:45`). Typed entry exists today (web: `CoordinateFields.tsx`).
- **Default proposed:** yes. Typed latitude, longitude and accuracy stay available beside the map, and keep today's precision rules.
- **If wrong:** cheap.
- *Does not block.*

### D: reservation and the lease minimum

**R10-D1. A Lease is created PENDING, and PENDING does not hold the Unit. Is a reservation a new record, or should PENDING leases hold the Unit?**
- Evidence: the PENDING default (`lease.service.ts:196`). Availability counts ACTIVE leases only (`lease.service.ts:163-171`, `occupancy.ts:29-30`), so two tenants can each hold a PENDING lease on one Unit today. A builder has already answered "no hold" silently.
- Options:
  - (a) a new Reservation record, while PENDING leases stay as they are;
  - (b) (a), and a PENDING lease also blocks other people's leases for its dates;
  - (c) no new record: a PENDING lease plus a deposit becomes the reservation.
- **Default proposed:** (a). (b) changes existing behaviour under the golden master, so it goes to the owner.
- **If wrong:** moderate. Real leases made in the meantime may double-book a Unit.
- *Blocks D.*

**R10-D2. While a reservation is live, is the Unit refused to everyone else?**
- **Default proposed:** yes. A lease or reservation for anyone else is refused for the held dates, and a lease for the reserving person is that reservation's conversion. `UnitStatus` gets no new value, because the cache's enum appears in frozen responses (ADR-018, `schema.prisma:399-403`). The reservation is shown beside the status instead.
- **If wrong:** cheap before release.
- *Does not block.*

**R10-D3. What happens when a reservation reaches its hold-until date?**
- Evidence: real estate has no expiry and never moves a state on its own (`deal-rules.ts:16-19`).
- Options:
  - (a) it expires by itself, and the money is refunded automatically;
  - (b) it stops holding the Unit at the date, and a person then refunds or forfeits the money;
  - (c) it holds until a person acts.
- **Default proposed:** (b). The hold-until date is required. "Today" follows item G's company-timezone rule.
- **If wrong:** automatic money movement is hard to undo.
- *Does not block.*

**R10-D4. Who is the prospective tenant: a Person, or a Tenant record?**
- Evidence: real estate uses `buyerPersonId` (`schema.prisma:4146`). `Tenant.userId` is optional (`schema.prisma:1516`). ADR-003 and ADR-026 apply.
- **Default proposed:** a core Person. The Tenant record is created on conversion, and no login is needed.
- **If wrong:** moderate. It touches B's Person work.
- *Does not block.*

**R10-D5. Which account holds the holding deposit?**
- Evidence: Security Deposits Held is 2000 (`chart-of-accounts.ts:69`). Real estate uses its own liability, created on first use and kept out of DEFAULT_CHART (`sales-deposit-accounts.ts:1-24`).
- Options:
  - (a) Security Deposits Held;
  - (b) a new "Holding Deposits Held" liability, created on first use.
- **Default proposed:** (b).
  - Receipt: Dr Cash & Bank / Cr Holding Deposits Held.
  - Refund: the reverse.
  - Both go through `deposit-posting-plans.ts`, in integer minor units (ADR-010).
- **If wrong:** moderate. Re-classifying posted journals means reversals.
- *Does not block.*

**R10-D6. When the reservation becomes a lease, what does the deposit become?**
- Evidence: PM's deposit and rent are invoiced through Tenant Receivable (1100) (`chart-of-accounts.ts:63`).
- Options:
  - (a) a payment against the new lease's first invoice, security deposit first and then rent: Dr Holding Deposits Held / Cr Tenant Receivable;
  - (b) all of it as the security deposit;
  - (c) refunded, and collected again.
- **Default proposed:** (a).
- **If wrong:** ledger rework on every converted reservation.
- *Blocks D* (conversion). Ledger review.

**R10-D7. Who keeps a forfeited holding deposit?**
- Evidence: in real estate a forfeit goes to the seller as a payable, never to the Company as income (R6-G-1, `deal-posting-plans.ts:11-13`). ADR-046 covers owner money. Item A's "the company owns the building" flag changes the answer.
- Options:
  - (a) the owner, as a payable;
  - (b) the Company, as income;
  - (c) the owner, unless the Company owns the building.
- **Default proposed:** (c) once A lands. Until then, forfeit goes to the owner only.
- **If wrong:** expensive. Income versus a liability to the owner.
- *Blocks D* (forfeit). Waits on A.

**R10-D8. Must every reservation carry a deposit, and is there an upper limit?**
- Evidence: real estate caps its deposit at the price (`deal-rules.ts:132-145`).
- **Default proposed:** required, more than zero, with no upper limit. The amount is shown against one month's rent.
- **If wrong:** cheap.
- *Does not block.*

**R10-D9. "Some companies let by the day": is a minimum-length setting enough, or must daily letting be built?**
- Evidence: leases are whole months only. Rent is monthly, there is no DAILY frequency, and every month field is `min(1)` (`LeaseValidation.ts:55`, `:65-66`; `schema.prisma:564-571`; `lease-period.ts:98-111`). There is no explicit minimum anywhere. Units already have a `dailyRent` price.
- Options:
  - (a) a setting for the minimum length, in days or months, defaulting to one month and checked on start and end dates, with billing still monthly;
  - (b) (a), plus daily rent and daily invoicing.
- **Default proposed:** (a) now. (b) is a separate piece of work: rent runs, proration and the golden master.
- **If wrong:** a company that lets by the day still cannot invoice by the day under (a).
- *Blocks D* (the lease-minimum half), for the owner's reading.

**R10-D10. Where does the setting live, and does it apply to existing leases?**
- **Default proposed:** in `CompanySettings` (`schema.prisma:245-256`), changed by a company admin, applied to new leases and renewals only. Existing leases are never re-checked.
- **If wrong:** cheap.
- *Does not block.*

---

## Safe to build now, and what waits

**Safe now:**
- E: the reworded refusal (E4), and the seed made create-only (E3).
- C: the shared country list and phone component, with +252 following the country (C1-C4 defaults).
- C: the OSM picker itself, on the existing Leaflet dependency, with tap-to-place and search that only moves the map (C7), and typed entry kept as a fallback (C10). Search goes through the API with tile and search URLs as configuration (C9).
- D: the Reservation record for a Person, with a hold-until date. It blocks other people's leases. The receipt and refund post to a new liability created on first use (D2-D5, D8).
- D: the minimum-lease setting, default one month, validation only (D10).

**Waits:**
- C5: where a Building's pin is stored.
- C6: the pin's precision and zoom rule before any title-chain use.
- D1(b): PENDING leases holding the Unit.
- D6: the conversion posting.
- D7: the forfeit destination, which waits on A.
- D9(b): daily letting.
- E2: the plan numbers.
- The owner field on the form: left out until A, per the brief.
