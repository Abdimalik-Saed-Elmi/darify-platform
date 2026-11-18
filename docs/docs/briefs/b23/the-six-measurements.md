# The six measurements — 18 November 2026

The owner's 14:00 note: *"Measure before building anything whose size is not known, and bring me the
number rather than starting something large — the named-link reservation, the token swap, the Person
reading, the quota tool, the payroll gate, the platform invoice."*

Six read-only measurements, run in parallel, nothing started. `TO-OWNER.md` carries the summary and
the decisions. This file keeps the evidence, because the next person to pick any of these up should
not have to measure it again. Every file:line below was reported with its anchor; I have spot-checked
the ones the conclusions rest on and marked the two I corrected.

---

## 1. Named-link reservation — 10 to 14 days, 6 to 8 of them money lane

**What exists.** `createReservation` (`src/areas/pm/reservation/reservation.service.ts:204-207`)
requires a `personId` resolving to a live Person of the company (`findPerson`, `:133-140`). It will
not take a name. The record is created **HELD together with its Cash & Bank row and journal entry in
one transaction** (`:262-302`) — there is no unpaid or pending state (`reservation-rules.ts:23`).
Routes are all admin-only; **there is no PM reservation screen on the web at all**, so the "send
link" button has no screen to sit on.

**The token pattern to reuse.** `UserInvitation` (`prisma/schema.prisma:4075-4092`):
`crypto.randomBytes(32)`, SHA-256 stored, 72-hour TTL, single-use by compare-and-set on `acceptedAt`
inside the transaction (`user-invitation.service.ts:148-152`), and a `STILL_OPEN` filter that already
handles Mongo's missing-versus-null. Public routes `GET /auth/invitation/:token` and
`POST .../accept` behind `authLimiter`. **A new model is needed** — `userId` and `email` are required
there and a prospect has neither.

**Why it is not small: no unauthenticated payment exists anywhere.** `initiatePurchase` has exactly
one caller, inside `initiateInvoiceWaafiPayment`, reached only from a staff route or the tenant
portal (both authenticated). `WaafiPayTransaction.invoiceId` and `tenantId` are **both required**
(`schema.prisma:3146-3147`). `PAYMENT_RAIL_KIND` has one kind and `paymentRailKindOf` **throws by
design** the moment a second exists (`payment-rail-port.ts:116-124`). The three public mounts are
provider callbacks, not ways to pay.

**The risk.** Money taken from a stranger for a reservation that cannot then be made: the reservation
is refused on another HELD deposit, an active lease, the unit not being in PM, or closed books — all
checked **after** the money moved. `reversePurchase` exists but is only called from the staff refund;
nothing reverses automatically. On the rent rail this class of problem took several ledger rounds,
and there an Invoice still exists to hold the money.

**The two decisions, with what the code implies.** Link life: 72 hours is the only durable token, and
`holdFrom` may not be in the past (`reservation-rules.ts:178`), so the life is the shorter of the TTL
and the move-in date. Release: today an unpaid link holds nothing. The cheap reading — the link
reserves nothing until paid, first payer wins, expiry is the release — costs nothing. Making the link
hold the unit needs a pre-HELD state and **seven `assertUnitNotHeldForOthers` call sites** in
`lease.service.ts` (332, 415, 883, 913, 973, 1071, 1072): add 1.5 to 2 days.

> **The 4-to-5-day version:** the page shows the unit and terms, staff record the deposit as today.
> No money path. Everything except who types the payment.

---

## 2. The token swap — 10 live files, and the tokens did their job

**Values:** one file, `app/globals.css`. **12 direct declarations** (`:168-174` light, `:341-348`
dark) — but **13 more hold navy or gold as literals** and will not follow: four chart duplicates
(`:310-311`, `:410-411`) copying `--navy-lift` and `--gold` **by value**, the rail gradient and active
pill (`:265-266`, `:272-273`, with no dark override), and five navy-tinted text tokens. **So the swap
is 25 declarations, not 12.** 22 further declarations alias the tokens with `var()` and follow free.

**Proper use:** 69 direct `var(--navy*|--gold*)` references in 16 files; 222 `*-primary` classes in
66; **91 of 1,153 `.ts/.tsx` files consume the brand tokens somehow.**

**Bypasses:** 63 literals in 12 files, of which 8 are exact token values. **27 of the 45 on the admin
dashboard are inside two drawn pictures** (the Hero skyline, the Buildings illustrations) whose own
comment says they keep their gradient — so **the real residue is 31 literals in 9 files**: 13 in the
rail and top bar, 18 on the dashboard.

**Clean:** `app/auth` has no hex literals at all; `components/ui` and `components/business-kit` have
none; **e-mail and PDF templates use their own palette and the swap cannot reach them — which is
right**, since those are the documents the client sends their own customers.

**Not in the number:** the PWA blue `#0078f0`/`#002888` across 6 files (`app/layout.tsx`,
`manifest.ts`, `loading.tsx`, `public/manifest.json`, `browserconfig.xml`,
`scripts/generate-pwa-icons.mjs`) and **23 logo/icon images**. `tailwind.config.js`'s palette is dead
(Tailwind 4, no `@config`, `bg-gold` has 0 uses).

**Names or meanings: meanings.** `--navy` is `--primary`, `--ring`, `--chart-1` and the link colour,
and in dark mode it is a light blue `#4a9edc`. `--gold` does three jobs: an accent, a selected state,
and the chart category "Vacant, available to let". A rename is mechanical (69 refs + 14
`--ink-on-navy*`) but it is part of the job. The measured contrast ratios in the comments
(`globals.css:238-285, 339-353, 395`) are all for the navy values and need re-measuring.

**Target, from `docs/ui/platform-console.html`:** `--g #0F6B5F`, `--g2 #0C5A50`, `--gl #E8F4F1`,
`--mint #6FD6C3`, `--ink #0B1420`, `--ink2 #15222E`; active pill
`linear-gradient(90deg,#0F6B5F,#157f70)`; the logo uses `#0F6B5F` and `#0B1420`. **Three gaps it does
not settle: no gold equivalent, a flat rail rather than a gradient, and no dark-mode values.**

---

## 3. `Person` as it exists — his expectation was wrong

`Person` is at `schema.prisma:1675-1708`, collection `core_persons`, **core** by
`area-register.ts:44`, per-company (`companyId` required), **every identity field optional including
the name**. No `@@unique` in the schema; two partial unique indexes exist only as raw indexes created
by `scripts/phase0-step5-person-up.ts:67-71` (one Person per login; one company-self per company) —
**a database where that script has not run does not have them.**

**Thirteen models link to it**, including `Tenant.personId`, `Ownership.personId`,
`ManagementMandate.representativePersonId`, `UnitEvent.personIds[]`, `TitleLink.ownerPersonId`
(required), `Levy.personId` (required), `LevyPayment.personId` (required),
`AssocCommitteeMember.personId` (required), `Reservation.personId` (required) — **and
`Deal.buyerPersonId`, which is required, and `Deal.sellerPersonId`, set on every offer.**

**So buyers and sellers already point at one Person.** `openOffer` refuses without one
(`deal.service.ts:137-145`); `resolveSeller` (`:166-198`) takes a Person id, the company's own
Person, or the unit's single recorded owner, and otherwise refuses: *"Name the seller: the unit does
not have exactly one owner on record."* **No model stores a buyer or seller as a name string.**

**What does not link:**

- **Owner money.** `OwnerLedgerTransaction.ownerId`, `OwnerInvoice.ownerId` (with
  `@@unique([ownerId, periodKey])`), `OwnerInvoicePayment.ownerId`, `JournalLine.ownerId` (the books
  dimension), `InventoryUsage.ownerId` — all the **login** id.
- **The unit owner is a `User` first.** `Ownership.ownerId` is a required relation to `User`;
  `personId` sits beside it and is optional. A buyer with no owner login cannot complete a purchase:
  `BUYER_HAS_NO_OWNER_LOGIN`, labelled a *"TEMPORARY GATE"* at `ownership.service.ts:246-257`, and
  its own comment says it waits on exactly this re-keying.
- **Building-level owner, association head owner, building-level seller: no field anywhere.**
- **Staff.** *"No staff member has a Person"* (`ownership.service.ts:66`).

**The thin record.** The tenant rule is `TenantValidation.ts:50-58` — one of `userId`, `displayName`,
`contactPhone`, `contactEmail`, `nationalId`, `passportNumber` — **enforced only in zod**, on create
and bulk import, and **not repeated in `tenantUpdateSchema`**. Person creation is **stricter and
different on each of its seven paths**: `POST /admin/persons` demands a name AND a phone or email
(`person-directory.service.ts:147-150`), the sales title chain demands a name only, `syncTenantPerson`
demands nothing, core `createPerson` demands nothing. **Five places to loosen**, plus a decision on
the owner-login name requirement.

**The merge trail: there is none.** No model, table or collection for suspected duplicates, and no
merge code. `likelyDuplicates` (`person-directory.service.ts:119-131`) matches **exact phone,
national ID or passport only — not name, not email**, runs on **one** creation path, and is returned
as a warning plus `AuditLog.metadata.possibleDuplicates`, which nothing queries. The backfill's
`step5-candidate-log.json` is gitignored, holds only ADR-024 owner-occupier candidates, and the local
copies have **0 entries**. On the web there is no persons page and no merge screen.

**Size.** Buyer 0 models, seller 0, unit owner 0 (the field exists). **Owner money: 5 models, 4
creator files, 10 books posting-plan files carrying `ownerId`**; three of the five are in
`MONEY_MODELS` (`money-writers.ts:64-72`). Backfill is safe without name matching — login to Person
is one-to-one through the partial unique index, as `phase0-step6-ownership-up.ts:49-50` already does.
**Sales money is unaffected**: sales journal lines carry `unitId` only, so "Owed to Sellers" is not
keyed per seller.

---

## 4. The quota tool — about 36 hours, and two of three rules already exist

`ParticipationQuota`, collection `assoc_quotas`, `schema.prisma:4348-4367`: one row per unit per
association per schedule **version**, `@@unique([associationId, version, unitId])`, with
`effectiveFrom`/`effectiveTo`. `QUOTA_WHOLE = 10_000` (`quota-rules.ts:26`). **No field records how a
figure was reached** — no basis, no input, no remainder holder.

**One writer:** `changeMembership` (`association.service.ts:197-268`, writes at 255 and 257), reached
by four doors (create association, change membership, building tick, unit handover). The input is
**always a whole schedule** covering every attached unit plus one `effectiveFrom` — never one row.

**Already true, against expectation:** effective dating (a change writes a new version and closes the
old rows), and the one-operation balanced save (the sum is checked at `quota-rules.ts:54`, re-proved
from the stored rows at `association.service.ts:264-266`, and again by the levy run at
`levy-apportionment.ts:83`). **No migration of existing rows is needed.**

**The negative-quota claim, corrected — mine, not his.** `quota-rules.ts:45` refuses
`basisPoints < 1 || > QUOTA_WHOLE` and has since the file's first commits (`83201f1`, `688b4b0`, both
7 November). I ran his pair through the rule: **−2000 and 12000 sum to exactly 10000 and the service
returns two failures, one per unit.** His principle holds — the sum check alone passes that pair — but
my comment and test header saying it *"passed every check there was"* were false and are corrected
(`e332c1b`). **Three inconsistencies do remain:** the request schema allows zero while the service
refuses it (**the service wins; whether a unit may hold no share is his call**); the schema's comment
credits the sum check with catching an over-10000 row when the range rule does it; and
`UnitHandoverValidation.ts:11` still has no minimum (the 17 November pass missed it).

**The inputs.** *By area* exists — `Unit.sizeSqm`/`sizeSqft` (`schema.prisma:879-880`), nullable, so
the tool needs a refusal for a unit with no size; **and `bulk-unit-utils.ts:132,192,200,215` on the
web assigns `sizeSqm` from `defaults.sizeSqft` and sends it as `sizeSqft`, so the area figure may not
be trustworthy for bulk-created units.** *By value* does not exist: no unit carries a value or price.
*Equal shares* is free. **The arithmetic is partly built**:
`standingSharesWithDesignatedHolder(parts, residualShareHolder)` (`ownership-shares.ts:42`) turns
integer parts into basis points summing to 10000 with a **named remainder holder** — his rounding
rule, though it gives the leftover by largest remainder rather than "all to the largest unit".

**Rule 3, measured.** Levies **are** snapshotted: the run reads quotas in force on the period's first
day (`levy-run.service.ts:265-274`) and stores `basisPoints`, `ownerWeight`, `unitAmountMinor`,
`unitResidualMinor`, `ownerWeightTotal` on each levy, plus `plannedLevies` on the run, and resumes
from the stored plan. **Nothing re-apportions history, so the standing snapshot rule is honoured.**
What is missing is forward: the only date rule is that a schedule may not start before the latest
one's start, and `association.service.ts` never reads `LevyRun` — **so a back-dated change into an
already-levied period is accepted**, leaving the as-of view disagreeing with what the levies carry.
`RunLevies.tsx` already shows both (`:339` the levy's own basis points, `:514`/`:771` the live total).

**The screen.** There is none. Quotas are typed as percentages in two places
(`AssociationForm.tsx:203-214`, no running total and no client-side sum check;
`BusinessesStep.tsx:593-650` with a running total) and **can be changed nowhere** — nothing on the web
calls `/membership`, and `HandoverDialog.tsx:6` says the quota schedule is "Not built".

**The risk, 65%:** a schedule sums to 10000 across the whole **Association**, not per building. The
building path refuses an association holding outside units (`ASSOCIATION_HAS_OTHER_UNITS`) but
`POST /associations` can create one across buildings. If the tool must serve those, "by area per
building" no longer balances and that is a model decision.

**Money lane:** `ParticipationQuota` is not in `ASSOC_MONEY_MODELS` and the writer is not in
`ASSOC_MONEY_WRITERS` (`money-writers.ts:93, 105-107`) — but a quota decides every levy amount, so
whether the ~16 h of server work queues single-file is his call.

---

## 5. The payroll gate — the catch-up is safe; the money is not

**The mechanism.** `CAPABILITY_KEYS = ["pm", "assoc", "sales"]` (`catalogue.ts:41`) — three keys,
**no `hr` or `payroll`**. `SWITCHED_CAPABILITIES = ["assoc","sales"]` goes through all four layers;
`WRITE_GATED_CAPABILITIES = ["pm"]` is layer 1, writes only. Current use has two states, `full` and
`none`; **a missing row reads as `none`** (`current-use.ts:89`). `endsOn` and `trialEndsOn` reduce
nothing today, so the schema comment at `:4881` is stale.

**Enforcement exists** — `requireModule`/`requirePmForWrites` across 72 pinned routes
(`module-switch-proof.test.ts:224`) and 20 PM mounts, plus service checks and two web guards — **but
nothing enforces anything for payroll**: `adminRoutes.use("/hrm", hrmRoutes)` (`index.ts:226`) has no
gate. `SubscriptionFeatureDefinition` has a seeded `hrm_payroll` key but **no reader outside the
seed**.

**His item 6 answer: the premise is stale and the switch is half exposed.** `setEntitlement` **no
longer refuses `pm` by name** — lifted 16 November 20:30 (`entitlement.service.ts:102-112`), with
`entitlement.service.test.ts:97-99` proving a suspended `pm` succeeds. `catalogue.ts:82-83` still
says `switched: false, writeGated: true`. The write route exists
(`PUT /global/entitlements/companies/:companyId/pm`) but **the GET returns only the switched
capabilities** (`:189`), so the platform screen cannot show it and its type is still
`"assoc" | "sales"`. **Today pm can be switched off only by a hand-made API call.** Two comments still
claim the lifted refusal (`:14-15`, `:212-214`), and `ModuleSwitchPage.tsx:144,185` still says "Read
only" where the code sends `suspended`.

**The surface:** 44 routes in one file (`Hrm.Routes.ts:64-136`, 17 GET / 27 writes), 7 controllers,
3 services, **no jobs**, 19 web pages under one existing `hrm/layout.tsx`, 8 sidebar entries.

**The catch-up is safe under a per-company gate.** Providers register once per process,
unconditionally (`index.ts:53` → `books-module-ports.ts:24` → `hr-books-adapter.ts:261-270`), and
`assertCatchUpKindsCovered` (`catch-up-port.ts:253-270`) reads that process-wide map, never a company.
The catch-up reads payroll through Prisma, not `/hrm`. **The trap is in how the gate is built:** skip
the registration by an env flag and every company's books throw for `PAYROLL_LINE`,
`SALARY_ADVANCE`, `SALARY_ADVANCE_CANCEL` and `ADVANCE_RECOVERY`, and `hrSubledger()` breaks Opening
Balances and the health check; put the check inside `listWaitingPayroll` and a gated company's
paid-but-unposted salary lines are **silently never posted**. **The gate belongs at the route and must
not touch the adapter.**

**The money problem.** An outstanding advance clears only through the payroll pay path
(`PayrollController.ts:437, 721`) or `DELETE /hrm/advances/:id`. With HRM dark, a company with an
advance outstanding has an asset on 1130 that **no screen can clear or explain** — failing his own
test. Four books links point into HRM screens (`accounting-reports.service.ts:315`,
`opening-balances.service.ts:331`, `accounting-api.ts:318,321`) and would bounce silently.

**His three rules:** "at least one line" — **no check exists**, all three can be suspended today.
"Says what disappears" — computable (`building-count.ts:17`, `CompanyController.ts:596,598`; active
leases is one new read), nothing built, and platform reading pm models needs a port per ADR-019.
"Price from the next period" — a monthly boundary exists (`CompanyMembership`,
`membership.service.ts:117-118`) but **no per-capability price does**; `computeBilling` is plan price
plus extra buildings minus discounts and reads no entitlement. **And access changes on the next
request while the price would change next period — a mismatch nobody has decided.**

**The risk, 85%:** the missing-row landmine. A new `hr` key has no row for any company and a missing
row reads `none`, so payroll would vanish for every paying company on deploy unless the backfill runs
first and the gate is layer 1 only, as pm's is.

---

## 6. The platform invoice — about 34 hours; build now, raise later

**The boundary, quoted.** `areas.ts:65`: `billing: ["kernel", "platform"]`; `:107`
`deny("billing", to, "billing reads kernel and platform only (ADR-009; nothing decided otherwise).")`;
`:56-59` records `billing -> core/books` as *"NOT settled by any decision, so the most restrictive
reading is encoded"*. Enforced by `architecture.test.ts:31, 79, 123`, so **loosening the table fails
before any code uses it**. Precedent: `company-override.service.ts:2-5` reads the building count
through a port, its comment recording that the check refused a direct read **twice**.

**What billing has:** `SubscriptionPlan`, `SubscriptionPlanVersion`, `CompanyOverride`,
`CompanyMembership`, `PlatformPayment`, `PromoCode`, `PlatformWaafiPayTransaction`. **Every money
field is `Float`** and only the WaafiPay model has a currency. **There is no invoice model on any
branch.** `PlatformPayment` is a charge and a payment in one row: no invoice link, no number, no
period, no lines, no received-on date separate from `completedAt`.

**Mark-paid is the "Record payment" lie in our own billing.** `MembershipController.ts:359-378`:
an **unconditional** update to PAID with **no status guard**, `req.params.id` never used, **no
amount, method or date accepted**, then `handleSubscriptionPaymentCompleted` → `extendMembershipPeriod`
— so **a second call appends a second membership period**, and a FAILED or CANCELLED payment flips to
PAID. **None of it in a transaction.** The same pair sits in the WaafiPay path
(`PlatformWaafiPayController.ts:223-224`).

**The document, split file by file.** The live system is `components/pdf-html/`, rendered in the
browser by `generatePdf.ts` (html2canvas-pro + jspdf). **There is no server-side renderer**; `pdfkit`
is in the API's package.json and imported nowhere.

- **Import unchanged:** `PdfHeaderLogo.tsx` (draws whatever `context.logoUrl` says, so a Darify
  context gives Darify's logo), `PdfFooter.tsx`, `PdfStatementHeader.tsx`, `helpers.ts`,
  `pdf-logo-size.ts`, the `CompanyPdfContext` **type** only, `generatePdf.ts` (**knows nothing about
  what it prints**), `PrintRoot.tsx`, `useAutoPrint.ts`, `lib/money.ts`.
- **Copy the markup:** `InvoicePdfTemplate.tsx` lines 89-103, 104-158, 192-227, 280-309, 376-417,
  496-540, 427-461, 462-476, 563-577.
- **Coupled, leave behind:** its imports (`:13-31`), rent and charge periods (`:70-78`), the
  billing-periods strip (`:160-190`), **Bill To = `invoice.tenant.*`** (`:239-251`), **Property =
  `unit.building.name`** (`:259-272`), the row builder (`:311-374`), and
  **`useCompanyPdfContext.ts` — which would print the client's logo on our invoice**, breaking his
  rule 1.
- **The cleanest precedent for a new document** is `AssocLevyNoticePdfTemplate.tsx` (82 lines):
  statement header + table + footer, its own data shape, money in minor units.

**Numbering.** `document-numbering.ts` (books, and keyed per company) is a counter row per
`(companyId, kind, period)` with an atomic increment through the caller's transaction, skipping held
numbers and raising P2034 for a retry. **The module cannot be used; the ~60 lines copy.** A
billing-owned counter with no `companyId`, unique on `(kind, period)`, makes "never shared with any
company's" **structural**.

**The receipt** exists three times (tenant, owner invoice, levy), all company-side, splitting the same
way. For his four fields the platform has: amount yes; method only MANUAL/WAAFIPAY/OTHER; date only
as a server-set `completedAt`; **nothing for the invoice it settles or a receipt number.**

**Company-side `Billing`** belongs in the COMPANY → System section (`SidebarRoutes.tsx:515-536`),
reading two new admin GETs scoped by the signed-in user's company, never by a URL id.

**Blocked:** building is not; **raising is.** No plan version has a per-product price, nothing reads
entitlements, and `seed.ts:41-95` still writes Starter/Professional/Enterprise at $99/$199/$399. **A
numbered invoice cannot be quietly unissued.** Also: `QUEUE.md:44` row 3, minor units in platform
billing, is still "next" — an invoice built before it is either born Float and migrated or born in
minor units with a boundary conversion.

**The risk, 70%:** if "issue" ever means *we e-mail it monthly*, there is nothing to render it with.

---

## What the six have in common

Four of the six are **smaller than the shape of the ask** because the thing already half exists —
quotas are effective-dated, levies are snapshotted, buyers already link to a Person, the catch-up
cannot be broken by a route gate. The cost in each is concentrated in **one** place: the payment rail
for the reservation, the owner-money re-key for `Person`, the "next period" price for the gate, the
rate card for the invoice. **Naming that one place is most of what the measurement bought.**
