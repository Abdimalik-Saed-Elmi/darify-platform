# Ledger review — the platform's own money (items 2 to 5, landed 16 November 2026)

Reviewer: an agent that did not write this code. Worktree `/c/dev/sukaan-wt/b15-int`, branch
`spike/b19-int` at `91b1d9f`. Every "proved" below was proved by a temporary vitest file under
`src/`, run with `npx vitest run`, and deleted again; no source file was changed.

The four landed test files all pass (37 tests). Every defect below is live **underneath** a green
suite.

---

## 1. WORST: the path that actually charges a company ignores the pinned version, the discount and the extra-building charge

**What breaks.** `computeBilling` is described as "the ONE calculation of what a company pays".
It is not the calculation that takes the money. The two live routes that raise a subscription charge
read `company.currentPlan.monthlyPrice` — the mutable plan mirror row that `changePlanPricing`
overwrites — and read nothing else:

- `/c/dev/sukaan-wt/b15-int/src/controller/global/billing/MembershipController.ts:243`
  (`createSubscriptionPaymentIntent`, routed at `src/routes/global/billingRoutes.ts:24`)
- `/c/dev/sukaan-wt/b15-int/src/controller/global/billing/PlatformWaafiPayController.ts:44`
  (`paySubscriptionWaafi`, routed at `src/routes/global/billingRoutes.ts:26`)

Both are in the `billing` area, both are live, and neither reads `SubscriptionPlanVersion`,
`CompanyOverride` or `computeBilling`. So the whole versioning and override machinery protects only
what the screens *say*; it does not protect what the company is *charged*.

**The inputs that break it.** Company pinned to version 1 at 100, with a granted 50 % discount;
the plan is then re-priced to 200 (a legitimate `changePlanPricing`). `companyBillingPicture` says
the company pays **50**. `POST /api/v1/global/.../:id/subscription-payment` creates a
`PlatformPayment` for **200** — four times the agreed figure, and on the WaafiPay route it is money
actually requested from the client.

**Proved.** Yes.

```
F: picture says 50   charged 200
```

This is simultaneously three rule breaches: a price change moved an existing company's bill; the
granted discount was ignored; and there are two calculations of what a company pays, with the one
that takes money being the unprotected one.

---

## 2. A price change moves the bill of every company whose membership has no pinned version — and the seeder makes exactly those

**What breaks.** `companyBillingPicture` falls back to the live plan row when there is no pin
(`src/services/company-override.service.ts:266-284`, the same fallback in the dashboard at
`src/services/platform-dashboard.service.ts:120-128`), and `changePlanPricing` overwrites that live
row (`src/services/subscription-plan.service.ts:228-239`). An unpinned company therefore re-prices
itself the moment anybody changes the plan's price. The fallback's own comment calls itself "the
honest fallback"; it is honest about the *price list* and silent about the *rule*.

**Who is unpinned.** `src/prisma/seed.ts:231` (`assignStarterTrialToCompanies`) creates the
membership with `planId` and no `planVersionId`, even though the same seeder created a v1 row 70
lines earlier for precisely this reason (`src/prisma/seed.ts:177-190`). So every company the seeder
put on a plan is unpinned. Any plan that existed before item 2 has no version row at all, and
nothing backfills either the versions or the pins — there is no backfill script in the tree.

**The inputs that break it.** Membership with `planVersionId: null` on a plan at 100;
`changePlanPricing(plan, { monthlyPrice: 200, reason: "2027 price list" })`.

**Proved.** Yes.

```
A before/after: 100 200
```

Related, same file: `putPlanPricing` answers with `companiesStillOnOlderPricing:
full.companiesOnPlan` (`src/controller/global/subscription/PlansController.ts:131`). For unpinned
companies that number says the opposite of the truth — they are the ones who *did* just move.

---

## 3. A renewal silently re-pins a company to the newest version — no person, no reason, no date

**What breaks.** `createMembershipPeriod` pins to "the newest version at this moment"
(`src/services/membership.service.ts:76-89`). It is called not only when a company joins but on
every renewal: `extendMembershipPeriod` (`:106-134`) and `handleSubscriptionPaymentCompleted`
(`:233-248`), the latter fired automatically from `markSubscriptionPaymentPaid`
(`MembershipController.ts:282`) and from the WaafiPay callback
(`PlatformWaafiPayController.ts:177`). So the month rolling over, or a payment landing, moves the
company to today's price. The owner's rule is "existing companies stay on the version they joined
on **until somebody moves them, deliberately, with a date**". A payment callback is not somebody.

**The inputs that break it.** Company joined on v1 at 100; the plan is re-priced to 200; the
company's month runs on (`extendMembershipPeriod`, or any recorded subscription payment).

**Proved.** Yes.

```
B: 100 (joined)  100 (after the price change)  200 (after the renewal)
```

No audit row, no reason and no actor accompanies that move, unlike `movePlanVersion`, which demands
all three.

---

## 4. The dashboard total does not agree with the sum of the single-company reads

Two independent divergences, both proved.

**(a) The two reads choose a different membership.** `companyBillingPicture` prefers
`company.currentMembershipId` (`src/services/company-override.service.ts:250-254`); the dashboard
ignores it and takes the membership with the latest `startDate`
(`src/services/platform-dashboard.service.ts:85-89`). `assignPlanToCompany` accepts a
`startDate` (`src/validation/global/subscription/SubscriptionValidation.ts:80`), so a *backdated*
plan assignment makes the current membership not the latest one, and the two reads price the company
on different versions.

Inputs: join on v1 (start 1 Nov) at 100, re-price to 200, then assign again backdated to 1 June.

```
C: single read 200   dashboard 100
```

Sharper form of the same mechanism, not separately proved: assign plan A, then assign plan B
backdated. The dashboard then prices the company on **plan A's** version while printing **plan B's**
name, because neither read checks that the pinned version's `planId` matches
`company.currentPlanId`.

**(b) Revoked overrides are filtered in the database, not by the rule.** The dashboard queries
`companyOverride.findMany({ where: { revokedAt: null } })`
(`src/services/platform-dashboard.service.ts:69`) and only then calls `overrideIsLive`. The
single-company read loads all of them and lets `overrideIsLive` decide
(`company-override.service.ts:256, 286`), which treats an override revoked *after* the asked-about
date as live (`:151`). For any `at` earlier than a revocation the two disagree, and
`platformDashboard(at)` takes an arbitrary date.

Inputs: a 40-off override granted 1 Jan, revoked 10 Nov; both reads asked about 5 Nov.

```
C2: single read 60   dashboard 100
```

The file that commits (b) is the one carrying a 12-line comment warning against deciding liveness in
the database ("NOT REVOKED IS NOT A QUESTION FOR THE DATABASE",
`company-override.service.ts:54-66`). The same comment's Mongo point also applies: only
`grantOverride` writes `revokedAt: null` explicitly, so any override row ever created by another
route or by hand will have the field *missing*, and `{ revokedAt: null }` does not match a missing
field on mongod — such an override silently disappears from the dashboard while still reducing the
company's own screen.

---

## 5. "Recurring revenue last month" and "change on last month" are not last month's figures

**What breaks.** `recurringLastMonth` re-uses the *current* `rows` and only filters by
`createdAt < monthStart` (`src/services/platform-dashboard.service.ts:157-162`). Every input inside
those rows is evaluated at `at`: today's overrides, today's building counts, today's pinned prices.
The comment claims "every input is dated; it is an honest figure" — it is not. A discount granted
this month is applied retroactively to last month's total, so the one money figure the owner allowed
on the screen reports a fall in revenue as no change at all.

**The inputs.** One company created 1 Feb, paying 100; `discount_amount 40` granted 10 Nov.
Expected: this month 60, last month 100, change −40.

**Proved.** Yes.

```
H: this month 60   last month 60   change 0
```

---

## 6. A negative `extra_buildings` override bills a company for buildings it does not have, and prints an allowance of −1

**What breaks.** `grantOverride` rejects zero and non-integers but not negatives
(`src/services/company-override.service.ts:103-104`), and the schema has no `min`
(`src/validation/global/subscription/OverrideValidation.ts:13`:
`buildings: z.coerce.number().int().optional()`). `computeBilling` then adds the negative to the
allowance (`company-override.service.ts:203`), so the allowance can fall below the plan's and even
below zero — where `-1` is the stored sentinel for *unlimited* everywhere else in this codebase.

**The inputs.** Plan with 5 buildings at 20 each over; company holds 3 buildings; grant
`extra_buildings: -6` (a plausible typo for "6").

**Proved.** Yes.

```
D: allowance -1, unlimited false, over 4, extraBuildingCharge 80, pays 180, buildingsUsed 3
```

Three things wrong at once: the company is billed for 4 extra buildings while holding 3 in total; a
screen reading `buildingAllowance` prints `-1`, which the owner forbids and which every other reader
takes as "Unlimited"; and the company's entitlement was reduced, which the "nothing reduces what a
paying company can do" rule only tolerates as a deliberate decision — a typo is not one, and nothing
here asks twice.

---

## 7. Billing's two halves disagree about what a company's building allowance is

**What breaks.** Buildings are enforced by `checkPlanLimit` (`src/utils/plan-limits.ts:79-91`) over
`resolvePlanLimits` (`src/utils/plan-limit-rules.ts:88-104`), which reads **the live plan row** and
**no override at all**. Both files are mapped to the `billing` area
(`src/architecture/code-area-map.ts:126`). Consequences:

- a company granted `extra_buildings: 3` is still refused its sixth building, because the grant only
  ever raised the *billing* allowance;
- lowering `maxBuildings` in a price change immediately reduces what every existing company on that
  plan can do, pinned version or not — the pin protects the bill and not the capability;
- conversely, `extraBuildingCharge` is nearly unreachable for a company with an active plan, because
  the limit check refuses the building that would have triggered it.

**Proved.** Read, not executed — the three statements follow directly from the two files above
(`resolvePlanLimits` takes only `company.maxBuildings` and `company.currentPlan`, and is called
nowhere with an override).

**And units are still counted.** `checkPlanLimit("units")` enforces `plan.maxUnits`
(`plan-limits.ts:93-104`), and the seeded Starter plan carries `maxUnits: 20`, Growth `120`
(`src/prisma/seed.ts:45, 71`). "Units are free, and they are never counted" is therefore false for
every seeded company, and `maxUnits` can no longer be changed through the Plans service at all — so
a Starter company hits a 20-unit wall with no screen that can lift it. The comment at
`src/services/subscription-plan.service.ts:24-26` ("nothing here reads or writes it") is true of
pricing and misleading about the system: `maxUnits` is not inert, it is a cap.

---

## 8. `movePlanVersion` is an edit with no record of what it moved from, and no date

The one deliberate move overwrites `CompanyMembership.planVersionId`
(`src/services/subscription-plan.service.ts:262`); the audit row carries `newData` only, with no
previous version id and no `companyId` (`src/controller/global/subscription/PlansController.ts:
147-150`). After a move, what the company used to pay is unrecoverable from the record, and the move
takes effect immediately — the owner's "with a date" has no field. `reason` is discarded inside the
service (`void reason`, `:261`) and survives only because the controller writes it; a second caller
of this service would lose it silently. Read, not executed.

---

## 9. Rounding: one-cent errors exist, caused by Float money, not by the three `round2` calls compounding

`computeBilling` rounds three times (`src/services/company-override.service.ts:205, 207, 208`) plus
once at the end (`:209`). I compared it against single-rounding integer-cent arithmetic over a
1,200-case grid of realistic prices, per-building rates, overage counts, percentages and amounts.

**Worst difference: 1 cent.** `monthlyPrice 19.99`, 50 % off → the code gives **9.99**, exact
half-up gives **10.00** (9.995 is not representable as a Float, so `Math.round(999.4999…)` goes
down). I found no case where the three roundings compounded beyond a cent; by construction the bound
is about 1.5 cents.

So: not a compounding defect, but a Float defect, in new money code, which is what ADR-010 exists to
prevent. ADR-010's words name `assoc`, `sales` and `books`, so `billing` is outside its letter —
`SubscriptionPlan.monthlyPrice` and friends are `Float` in the schema (`prisma/schema.prisma:
2725-2729, 2767-2771, 2805-2807`). Worth a ruling before the subscription invoice of section 1 is
built on top of it, because an invoice disagreeing with the dashboard by a cent is the kind of thing
clients notice.

---

## 10. Smaller, still real

- **`membershipsOnPlan` counts months, not companies.** `subscription-plan.service.ts:95, 106`
  groups every `CompanyMembership` row, and a renewal creates one per month, including for deleted
  companies. `companiesOnPlan` (by `currentPlanId`, deleted excluded) is the correct figure and sits
  next to it, unlabelled. Rule 3's screen can print either.
- **`extendMembershipSchema` accepts `months` (1-24) and the code discards it.**
  `SubscriptionValidation.ts:85` versus `membership.service.ts:62` (`addMonths(startDate, 1)`,
  always). Platform staff asking for 12 months get one, with a 200 and no complaint. Exactly the
  fault the owner cut "Business type" for: a field that changes nothing.
- **`createPlatformPayment` applies the promo a second time.** Callers pass the already-discounted
  `finalAmount` (`MembershipController.ts:243-253`, `PlatformWaafiPayController.ts:44-54`), and
  `createPlatformPayment` then recomputes `discountApplied` on that net figure and stores it as the
  payment's `discountAmount` plus a `PromoCodeUsage` row
  (`src/services/platform-payment.service.ts:79-88, 110-118`). 100 at 50 % off is stored as "amount
  50, discount 25", which reconciles to a gross of 75 that never existed. Read, not executed.
- **A promo code is a second discount mechanism** outside `CompanyOverride`, with its own arithmetic
  (`src/services/promo-code.service.ts:80, 100`). It clamps correctly and never goes below zero, but
  "discounts are overrides on a company" now has two answers.
- **No unlimited flag for staff logins.** `unlimitedBuildings` exists; nothing equivalent exists for
  staff, and the dashboard hands out `staffAllowance: pinned?.maxStaffUsers ?? 0` raw
  (`platform-dashboard.service.ts:148`), as does `BillingPicture.pinned.maxStaffUsers`
  (`company-override.service.ts:162`). Since logins are unlimited on every plan, that value is `-1`
  for everybody, and the "-1 on a client's screen" defect the Plans work was meant to kill has no
  server-side guard on this field. Suspected: I did not read the web repo, so I cannot say whether a
  screen prints it today.
- **`nearOrOverAllowance` includes every company with no plan.** `buildingAllowance` is 0 for them
  and the filter is `buildings >= allowance - 1` (`platform-dashboard.service.ts:215`), so the
  upsell list opens with companies that pay nothing. Noise on the one list the owner says pays for
  the rest.

---

## Does platform billing touch a company's books?

**Nothing wrong here.** No `JournalEntry`, `JournalLine`, `LedgerAccount`, `Account` or company
`Invoice` is read or written anywhere in the platform billing code — not in the three reviewed
services, not in `platform-payment.service.ts`, not in `promo-code.service.ts`, not in the
`global/billing` or `global/subscription` controllers. The rule is machine-enforced, not merely
observed: `billing: ["kernel", "platform"]` in `src/architecture/areas.ts:65`, with
`src/architecture/areas.ts:111` denying every other target. The building count and the failed-job
list are asked through platform ports
(`src/areas/platform/ports/building-count.ts`, `.../job-failures.ts`), and the comments record that
the check refused the direct reads twice. The single recorded `billing -> books` edge is
`PlatformWaafiPayController.ts -> waafipay.service.ts`
(`src/architecture/known-code-violations.ts:61`) — the payment rail, not a posting. Separately worth
the owner's eye: that route exists at all, while PLATFORM.md section 8 says "no card payments, no
gateway, no automatic collection from companies". It predates last night's work.

## Does `cancelInvoice` refuse before any write, and is the reason the one that reaches the books?

**Nothing wrong here, on both counts, and I checked the ways round it.**
`src/controller/admin/financial/InvoiceController.ts:1020-1030` trims and refuses before the
transaction opens at `:1033`; everything before it is a read. The reason is handed to
`syncInvoiceBooks` (`:1040-1045`), which passes it to `reverseJournalEntry` with `??`, so a supplied
reason always beats the `"Invoice cancelled"` fallback
(`src/services/financial/rent-postings.service.ts:178`), and `reverseEntry` stores it on the
reversing entry and on the original (`src/services/books/books.service.ts:630, 639`). The
`updateInvoice` route cannot reach `CANCELLED` (it refuses a cancelled invoice at
`InvoiceController.ts:596` and passes `cancelled = false` to `computeInvoiceStatus`, which is the
only producer of that status, `src/services/financial/account-ledger.service.ts:131-141`), and
`deleteInvoice` is a 409. `cancelInvoice` is the only door, and it is shut.

---

## Are the tests honest?

Four of them would still pass with the rule broken. Named, with what they assert instead:

1. `src/services/subscription-plan.service.test.ts:60` — "**RULE 2: a price change appends a version
   and does NOT move what a company already pays**". It never computes what the company pays. It
   asserts that a field (`membership.planVersionId`) is unchanged. Defects 1, 2 and 3 all leave that
   field unchanged at the moment it is read, and all three move the bill. An honest version calls
   `companyBillingPicture` before and after and compares `effectiveMonthly` — that is exactly the
   test that fails today (defect 2).
2. `src/services/company-override.service.test.ts:208` — "**falls back to the plan's own prices when
   a membership has no pinned version, and says so**". This is the archetype of asserting what the
   code does: it pins the fallback as intended behaviour and never asks the next question, which is
   what happens to that company when the plan is re-priced. Four extra lines would have caught
   defect 2.
3. `src/services/platform-dashboard.service.test.ts:66` — "**adds up what every company pays, using
   the same arithmetic as their own screen**". It compares the total with a hand-computed 240 and
   never calls `companyBillingPicture`, so it cannot see either divergence in defect 4. There is
   also no dashboard case with an override of any kind, which is why the `revokedAt: null` query has
   never been exercised.
4. `src/services/subscription-plan.service.test.ts:132` — "**a company joining after a price change
   is pinned to the NEW version**". True and desirable for a *join*; it is the same function the
   *renewal* calls, so it reads as blessing defect 3. Nothing distinguishes the two cases anywhere
   in the suite.

The override service's arithmetic cases (`:136-193`) and the four `invoice-cancel-reason` cases are
honest: they assert amounts and the words handed on, not internals. Gaps rather than dishonesty in
`computeBilling`'s coverage: no case has two overrides of the same kind, a negative
`extra_buildings`, an override starting or ending exactly at `at` on the `endsOn` boundary, or a
fractional price. Two 60 % discounts sum to 120 %, clamp to 100 % and give the company the service
free (`company-override.service.ts:199, 208`); I class that as a hazard rather than a defect, since
the clamp honours "never below zero" and two humans with two reasons granted them — but nothing
anywhere warns that percentages add.

---

## State of the worktree

My temporary test file is deleted. `git status` is **not** clean, and was not when I arrived:
`src/architecture/known-money-writers.ts`, `src/architecture/money-writers.ts`,
`src/services/utility/utility-charge.service.ts` and an untracked
`src/services/utility/utility-charge-pm-role.test.ts` were being written during my run (timestamps
15:40 and 15:44, utility-charge PM role work). They are not mine, and I left them exactly as they
were. Nothing of mine remains in the tree, and I committed and pushed nothing.

---

*Reviewed: `src/services/subscription-plan.service.ts`, `src/services/company-override.service.ts`,
`src/services/platform-dashboard.service.ts`, `cancelInvoice` in
`src/controller/admin/financial/InvoiceController.ts`, their four test files, and the paths they
reach or are reached by: `src/services/membership.service.ts`,
`src/services/platform-payment.service.ts`, `src/services/promo-code.service.ts`,
`src/controller/global/billing/*`, `src/controller/global/subscription/*`,
`src/validation/global/subscription/*`, `src/utils/plan-limit*.ts`,
`src/areas/platform/ports/building-count.ts`, `src/prisma/seed.ts`, the architecture area rules and
the relevant `prisma/schema.prisma` models. Run on Claude Opus 5.*

---

# Review of the charge-path fix, 16 November 2026

**Verdict: FAIL.** The fix to finding 1 is right where it aims, and I verified it on both routes. It
fails on what it leaves behind: one population it makes unchargeable with no route out, and two
places where a price nobody agreed is still minted. All three are small changes away from a PASS.

Reviewed against the five uncommitted files in `/c/dev/sukaan-wt/b15-int`
(`MembershipController.ts`, `PlatformWaafiPayController.ts`, `seed.ts`, `membership.service.ts`,
`charge-path.test.ts`). I rebuilt the cases myself in a temporary test file, since deleted. The
architecture, money-writers and unmapped-files gates are green with the change, as are the four
suites from last night's review and the six new cases.

## 1. Is finding 1 fixed? Yes, on both routes, for all three cases I proved

Confirmed by my own cases, not by the new tests:

- **Re-price.** Pinned at 100, plan re-priced to 200: the payment is raised at 100.
- **Discount.** Pinned at 100 with a 50 % override and the plan at 200: `PlatformPayment.amount` is
  **50**, and on the WaafiPay route `initiatePlatformPurchase` is asked for **50**, not 200.
- **Extra buildings at the pinned rate.** 7 buildings on a 5-building allowance, with the plan's rate
  re-priced from 20 to 999: charged 140, i.e. two over at the pinned 20.
- **WaafiPay, which the new tests do not cover at all:** `paySubscriptionWaafi` behaves correctly on
  the discount case above and on the refusal (409, no `PlatformPayment`, no
  `PlatformWaafiPayTransaction`, the gateway never called).

`effectiveMonthly` excludes `setupPrice`, which is right for a `SUBSCRIPTION` payment.

## 2. The refusal's hole: a plan with no version row cannot be charged, and nothing can pin it

**This is why the verdict is FAIL.** The guard fires on `picture.plan.version === null`, which is
true both for an unpinned membership *and* for every company on a plan that has **no version row at
all**. Every plan that existed before item 2 is in that state, because `seedPlans` skips a plan that
already exists without creating a version (`src/prisma/seed.ts:146-153`), and the only two paths that
ever write a `SubscriptionPlanVersion` are `createPlan` and `changePlanPricing`
(`src/services/subscription-plan.service.ts:153, 214`) - there is no "record version 1" route in
`src/routes/global/plansRoutes.ts`.

The way out is barred: `changePlanPricing` refuses to mint a version at the prices the plan already
has (`NO_CHANGE`, `subscription-plan.service.ts:210`) and refuses a retired plan outright
(`PLAN_RETIRED`, `:202`), while `movePlanVersion` needs a version that does not exist
(`VERSION_NOT_FOUND`, `:257`). `PUT /:id/pricing` is also the wrong instrument: it would record a
price change that did not happen.

Proved:

```
H1: intent 409 NO_PINNED_PRICE   waafi 409   mint v1 -> NO_CHANGE   versions 0
```

The seed change does not close this. `assignStarterTrialToCompanies` only pins memberships it
creates, and only for companies with **no** plan (`seed.ts:212-216`); every membership already
unpinned by an earlier run stays unpinned, and no backfill exists anywhere in the tree.

**What this costs if it lands as is.** Subscription charging stops for the whole pre-existing
population, days before item 5 invoices them. And it can take a company's screens away: uncharged,
so unpaid, so the membership runs out, and `processExpiredMemberships` sets `company.isActive = false`
when `autoDisableOnExpiry` is on (`src/services/membership.service.ts:224-231`). That setting
defaults to `false` (`prisma/schema.prisma:1313`), so this is a loaded gun rather than a firing one -
but it is the "nothing reduces what a paying company can do without a person deciding it" rule,
reached by a chain that starts in this fix.

**To change:** land a backfill with it - mint version 1 for every plan that has none, from the plan's
current prices, with a reason that says it records what already stood; then pin every unpinned
membership to its plan's version. Or, equivalently, add an explicit "record the current prices as
version 1" action and let `changePlanPricing` mint rather than refuse when a plan has no version.
Either one is small, and either one makes the 409 a statement about data somebody can fix instead of
a dead end.

## 3. The renewal fix: right for renewals and for a plan change, wrong in two places

**It holds where it was aimed.** A renewal through `extendMembershipPeriod` and through
`handleSubscriptionPaymentCompleted` carries the pin forward; a deliberate `movePlanVersion` survives
the next renewal, because the carry-forward reads the latest pinned membership on the plan. A company
that legitimately changes plan through `assignPlanToCompany` gets the newest version of the **new**
plan, because the lookup is scoped by `planId` - the case you asked about is correct.

**Hole (a): the same plan sold again takes the price it had last time.** The lookup is "any pinned
membership this company ever held on this plan" (`membership.service.ts:88-97`), not "the membership
it holds now". A company that leaves a plan and is later sold it again is pinned to its old version.

```
H2: pinned p1v1 (the 2024 version), charged 100, when today's price is 200
```

That is a new defect introduced by the fix, and it cuts both ways: after a price rise the resale is
undercharged, and after a price cut the returning client is charged **above** the current list price,
with nobody having decided either number. **To change:** carry the pin forward only from the
company's current membership - read `company.currentMembershipId` (or the membership whose period
abuts now) and use its pin only when its `planId` matches; otherwise take the newest version.

**Hole (b): a renewal still mints a pin for an unpinned company, at today's price.** When there is no
pin to carry, the code falls back to "the newest version" - so the month rolling over, or any
recorded payment, resolves a `NO_PINNED_PRICE` refusal by inventing exactly the number the charge
path just refused to guess.

```
H3: charge refused 409 NO_PINNED_PRICE -> renewal pins v2 -> charged 500
```

Pre-existing behaviour, not a regression, but it undercuts this fix's own stance: one half refuses to
guess and the other half guesses. **To change:** when a company already holds a membership on this
plan and it is unpinned, leave the pin null and let a person pin it. "Newest" is only honest for a
company that has never been on the plan.

**Smaller, same question.** `recordManualPayment` (`MembershipController.ts:200-226`) still records
any amount a person types for an unpinned company. I do not count that as a hole - a person decided
the number and the audit says who - but the 409 is a guard on two routes, not a property of the
system. And neither route checks that the pinned version belongs to `company.currentPlanId`; the
charge now rests on that pin, so one cross-plan pin would charge another plan's price under this
plan's name. One line of defence worth having while you are in there.

## 4. Are the six new cases honest? Yes, with one coverage gap

They assert the amount actually written to `PlatformPayment` and compare it with
`companyBillingPicture`, rather than asserting an internal field - which is the exact failing I named
in four of last night's tests. Two are better than they needed to be: the extra-buildings case moves
the plan's rate to 999 against a pinned 20, so it cannot pass by coincidence, and the refusal case
asserts that **nothing** was written. None of the six would pass with the rule broken.

The gap: all six drive `createSubscriptionPaymentIntent`. `paySubscriptionWaafi` - the route that
asks a client for money - has no case, though it carries the same thirty lines. I verified it by hand
(the discount case and the refusal, including that the gateway is never called), so this is missing
coverage rather than an unproven claim; it should be two cases in that file before it lands, because
the next person to edit that block has nothing holding them.

## 5. Books, and anything that reduces what a paying company can do

No books model is touched: the two controllers import `companyBillingPicture`, which is in the same
`billing` area, and the architecture gate agrees (17/17 green, as are money-writers and
unmapped-files). Nothing in the three changes posts, reverses or reads a `JournalEntry`,
`LedgerAccount`, `Account` or company `Invoice`.

The one reduction is the one in section 2: a population that cannot be charged, and the auto-disable
chain that can turn "not charged" into "switched off" without a person. Close that and the answer to
this question is clean.

*Verdict: FAIL - land a backfill or a mint-version-1 action, carry the pin forward from the current
membership only, do not mint a pin for an unpinned renewal, add the two WaafiPay cases, and it lands.
Reviewed on Claude Opus 5.*

---

# Re-review of the charge-path fix, 16 November 2026

**Verdict: FAIL**, on one block of five lines. Hole 1 is shut and the backfill works. Hole 3 is shut
for the first renewal and reopens on the second, and closing it introduced a worse regression than
the one it closed: **a pinned company is re-pinned to today's price on its second renewal**, which is
finding 3 back in force for every company within two months. Everything else I checked is sound, and
the remedy is to read the current membership by its id.

Rebuilt every case myself in two temporary test files, since deleted. `src/architecture` is green
with the change (12 files, 174 tests).

## 1. Are the three holes shut?

| Hole | Verdict | Evidence |
|---|---|---|
| 1. Version-less plan unchargeable | **Shut** | v1 recorded at the plan's own 100, numbered **1**, membership pinned, charge raised at 100 |
| 2. Re-sale resurrects the old pin | **Shut** | left Growth, Growth re-priced 100→200, re-sold: pinned to v2 |
| 3. Unpinned renewal mints a pin | **First renewal only** | renewal 1 keeps null; renewal 2 mints v2 and the 409 self-heals into a charge of 500 |

The version-numbering defect your own case caught is fixed correctly: a version-less plan's first row
is 1, not 2.

## 2. What closing them broke — the reason for the FAIL

`src/services/membership.service.ts:99-105`:

```ts
const current = await db.companyMembership.findFirst({
  where: { companyId: input.companyId, company: { currentMembershipId: { not: null } } },
  select: { id: true, planId: true, planVersionId: true },
});
const company = await db.company.findFirst({ where: { id: input.companyId }, select: { currentMembershipId: true } });
const onNow = current && company?.currentMembershipId === current.id ? current : null;
```

This never fetches the current membership. It fetches **an arbitrary** membership of the company —
`findFirst` with no `orderBy`, filtered only by "this company has *some* current membership" — and
then asks whether that row happens to be the current one. With one membership row it is, which is why
your cases pass. With two or more it is the first-inserted row, so `onNow` is null,
`renewingTheSamePlan` is false, and the code falls through to "the newest version".

Three proved consequences:

```
4a: pinned at v1=100, plan re-priced to 200, three renewals -> pins [v1, v2, v2], picture 200
3b: unpinned company, second renewal -> pin minted at v2, charge 201, amount 500
4b: currentMembershipId null, one pinned membership, renewal -> re-pinned to v2 (200)
```

- **4a is the headline rule failing again.** The first renewal carries the pin; every renewal after
  that re-prices the company to today's list. Memberships are monthly
  (`membership.service.ts:62`, `addMonths(startDate, 1)`), so a company is on today's price by its
  second month. This is worse than the original finding 3, because it looks fixed: the first renewal,
  which is what the tests exercise, behaves correctly.
- **4b answers your own question.** A company whose `currentMembershipId` is null or stale renews
  onto today's price on its *first* renewal. That state is reachable:
  `src/prisma/purge-company-data.ts:138` sets it null for every company, and legacy rows predate the
  field.
- **3b undoes the point of the 409.** The refusal exists so nobody guesses; the second renewal
  guesses, and then the charge goes through at the guessed price.

**To change.** Read the membership by id, and treat "no current membership but a membership on this
plan" as a renewal rather than a sale:

```ts
const company = await db.company.findFirst({ where: { id: input.companyId }, select: { currentMembershipId: true } });
const onNow = company?.currentMembershipId
  ? await db.companyMembership.findFirst({
      where: { id: company.currentMembershipId, companyId: input.companyId },
      select: { id: true, planId: true, planVersionId: true },
    })
  : await db.companyMembership.findFirst({
      where: { companyId: input.companyId },
      orderBy: { startDate: "desc" },
      select: { id: true, planId: true, planVersionId: true },
    });
```

The rest of the block (same-plan check, null carried forward as null) is right and should stay. Note
that your "a deliberate move survives two renewals" behaviour passes today only by coincidence — the
moved-to version happens to be the newest one — so it will not warn you about this.

## 3. The version-1 door is wider than its own comment

The comment says "re-pricing it at its own current prices is not a no-op - it is the act of writing
down what it already costs". The code never checks that the prices submitted *are* the plan's current
prices: when `versionCount === 0` the comparison is skipped entirely
(`src/services/subscription-plan.service.ts:223-231`), and the plan's mirror row is then overwritten
with whatever was sent (`:246-258`). Proved:

```
1b: version-less plan at 100, submitted 999 -> version 1 recorded at 999, plan row now 999
1c: RETIRED version-less plan at 100, submitted 777 -> version 1 at 777, plan row 777, still retired
```

So a retired plan **can** be re-priced, through this door, once — contradicting the comment at
`:203-204` and the claim that a retired plan "may not be RE-priced". For a retired plan this is the
whole of the harm: its remaining companies get pinned, by the backfill or by hand, to a number
somebody typed today rather than the one they were sold.

**To change:** when `hasNoVersion`, require the submitted pricing to equal the plan's current
pricing, and refuse otherwise with a message that says "record the current prices as version 1 first,
then re-price". That is one `if`, it makes the door exactly as wide as its comment, and it closes the
retired-plan path.

Checked and **nothing wrong**: a plan that *has* versions still refuses a true no-op re-price
(`NO_CHANGE`, proved), and `version = versionCount === 0 ? 1 : currentVersion + 1` is right.

Not as described: **neither refusal message names the way out.** `PLAN_RETIRED` still reads "its
price cannot be changed. Create a new plan instead." (`:206`) and `NO_CHANGE` still reads "This plan
already has those prices and allowances" (`:231`). Only the new `NO_PINNED_PRICE` message points
anywhere. The two messages an operator will actually hit while digging out a legacy plan are
unchanged.

## 4. The backfill script: correct as it runs, two things before a person runs it

Executed it against a seeded world, twice. It does what it says: one v1 minted at the plan's own
price, the version-less plan's companies pinned to it, an unpinned membership on a versioned plan
pinned to that plan's oldest version, a membership on a soft-deleted plan left alone with a printed
line, and the second run genuinely idempotent — "Recorded 0 plan version(s) and pinned 0
membership(s)", with no duplicate rows and no changed pins. The dry run prints every line it would
write, and the assumption is printed rather than buried. That part is good.

**(a) It will probably find nothing on real data.** `where: { planVersionId: null }`
(`scripts/backfill-plan-versions.ts:74-78`) is the Mongo trap this repo has documented twice: a field
that was never written is *missing*, not null, and the project's own idiom for it is
`OR: [{ x: null }, { x: { isSet: false } }]` — used in `src/prisma/seed.ts:216` for
`currentPlanId`, and explained at length in `src/services/company-override.service.ts:54-66`. The
legacy memberships this script exists to fix are exactly the rows where the field was never written
(the old `assignStarterTrialToCompanies` omitted it). On mongod the script may report "0 membership(s)
to pin" and the operator will conclude there is nothing to do. A unit test cannot catch this — the
in-memory client treats missing as null — which is why it needs the idiom rather than a case.

**(b) It pins by position rather than by date, and that decides money.** An unpinned membership on a
plan that already has versions is pinned to version **1**, even when it began after a later version
was in force. Proved: a membership starting 2026-07-01 on a plan whose v2 (effective 2026-06-01) is
200 was pinned to v1 at **100** — a permanent half-price nobody granted. The script already reads
`startDate` and could read `effectiveFrom`: take the newest version with
`effectiveFrom <= startDate`, and fall back to the oldest only when there is none (the genuine
pre-version case, which is the one the printed assumption is about).

**(c) `--dry` is not parsed.** Only `--write` is read (`:26`), so `--dry --write` writes. The
docstring invites `--dry` as "the default". One line.

## 5. Are the four new cases honest?

Three of the four would pass with the rule broken, and the fourth passes for the wrong reason.

1. "**a plan with no version at all can record version 1 of what it already costs**" asserts
   `monthlyPrice: 75`, which is also the plan's own price, so it cannot distinguish recording from
   re-pricing. My 1b breaks the rule and this case still passes. Submit 999 and assert the refusal.
2. "**a retired plan can still record version 1 … but it still cannot be RE-priced**" tests the
   *second* call, after v1 exists. The door itself is untested, so 1c (a retired plan re-priced at
   777 through the version-1 door) passes it.
3. "**an UNPINNED company's renewal does not quietly mint a pin**" renews once. 3b (the second
   renewal) passes it.
4. "**RE-SELLING a plan takes today's price**" hand-sets `currentMembershipId = null` — a state a
   real re-sale never produces, because `assignPlanToCompany` points it at the new membership. It
   passes for the same reason 4b fails: a null current membership falls through to "newest". The
   behaviour is right (my case 2 proves it with two real `createMembershipPeriod` calls), but this
   case is not what proves it.

The systematic blind spot in all twelve: **every renewal case renews exactly once**. One extra
`extendMembershipPeriod` in the two renewal cases would have caught the regression in section 2
before it reached me.

## 6. Books, and reducing what a paying company can do

Nothing in these changes reads or writes a `JournalEntry`, `JournalLine`, `LedgerAccount`, `Account`
or company `Invoice`; the architecture, money-writers and unmapped-files gates are green with the new
script and the new imports. The script is outside `src/` and so outside the area map — worth knowing,
not worth blocking.

The auto-disable chain I raised last time is mitigated for any plan a person can now record. What
replaced it is worse in kind though smaller in blast radius: after two renewals the company is not
*unbillable*, it is billed the **wrong** amount, silently. That is the one thing this whole piece of
work exists to prevent, so it has to be fixed before it lands.

*Verdict: FAIL — fix `membership.service.ts:99-105` to read the current membership by id (and treat a
null `currentMembershipId` as a renewal on the latest membership), narrow the version-1 door to the
plan's own prices, use the `isSet: false` idiom and date-matching in the backfill, and add a second
renewal to the two renewal cases. Reviewed on Claude Opus 5.*

---

# Third review of the charge-path fix, 16 November 2026

**Verdict: FAIL**, on one line of the new rule, and it is the rule rather than the lookup this time.
The lookup is fixed, the door is tight, the backfill is right. But "has the previous membership
ended" treats the most ordinary renewal there is — **a client who pays after their month runs out** —
as a re-sale, and silently re-prices them. Everything else I tried held.

Rebuilt the proofs in two temporary test files, since deleted. `charge-path.test.ts`, the
architecture gate and money-writers are green with the change (44 tests in the three suites I ran).

## 1. The three proofs, rebuilt: all three pass

```
1a: three renewals -> pins [v1, v1, v1], charged 100, picture 100
1b: unpinned, three renewals -> [null, null, null], charge 409 NO_PINNED_PRICE, nothing written
1c: currentMembershipId cleared, membership still running -> renewed on its own pin (v1)
```

The lookup now does what it says: fetched by `company.currentMembershipId`, with the latest
membership by `startDate` as the stand-in. The `findFirst` that matched by luck is gone.

## 2. What the ended/running rule breaks: paying late

`src/services/membership.service.ts` (`stillRunning`) requires the previous membership to be
`ACTIVE`/`EXPIRING_SOON` **and** its `endDate` not to have passed. A monthly membership's endDate
passes before the renewal is paid in every case where the client is not early, and
`deriveMembershipStatus` returns `EXPIRED` the moment `endDate < now`
(`src/utils/company-access.ts:22-24`), with `processExpiredMemberships` writing that status from a
scheduled job. So both halves of the condition fail for a late payer, and the renewal falls through
to "the newest version".

Proved, twice, on the two paths production actually uses:

```
2a: period ended 3 days ago (EXPIRED), client pays, extendMembershipPeriod
    -> re-pinned to v2 and CHARGED 200 where the company agreed 100
2b: period ended 1 day ago, status still ACTIVE, handleSubscriptionPaymentCompleted on a PAID row
    -> re-pinned to v2
```

2b matters most: the stored status was still `ACTIVE`, so this is not about the expiry job running.
The day the period ends, the pin is lost, and the next payment prices the company at today's list.
That is finding 3 again, through the ordinary door — and the owner's rule is explicit that the move
needs "somebody… deliberately, with a date". A client paying a day late is not somebody deciding
anything.

**What to change.** "Has it ended" is the wrong discriminator, because every monthly membership ends
before it is renewed. Two options, in order of preference:

1. **Stop guessing: tell the function which it is.** `createMembershipPeriod` is both "renew" and
   "sell" with nothing saying which, so it infers. Give it `intent: "renew" | "sell"`:
   `extendMembershipPeriod` and `handleSubscriptionPaymentCompleted` pass `"renew"`,
   `assignPlanToCompany` passes `"sell"`. The caller always knows, and the heuristic disappears.
2. **If the inference stays, test for a deliberate end, not for a lapse:** carry the pin forward when
   the previous membership is on the same plan and its status is not `CANCELLED`. A cancellation is a
   decision; a month running out is a calendar.

If you want a limit on how long a lapse may be bridged, make it explicit — and when it is exceeded,
**do not mint today's price**: leave the pin null and let the existing 409 ask a person. That is this
system's own stance everywhere else, and it is the one your own comment argues for.

Checked and **nothing wrong**: a `CANCELLED` membership re-sold the same plan at the same price is
unharmed (proved); `!onNow.endDate` is dead defensive code, since `CompanyMembership.endDate` is
non-nullable in the schema; a cancelled-but-still-running membership (the S6 "keeps access until the
paid period ends" state) is treated as a sale, which is consistent with the stated rule.

One small thing while you are in that function: the by-id read is
`findFirst({ where: { id: company.currentMembershipId } })` with no `companyId`, so a pointer that
ever ends up on another company's membership would hand over that company's pin. Add
`companyId: input.companyId`.

## 3. The narrowed door: shut, and I could not get round it

```
3a: version-less plan at 100, submitted 777 -> RECORD_VERSION_ONE_FIRST (409), 0 versions written,
    plan row still 100
3b: version-less plan whose currentVersion says 5 -> records version 1, then a real re-price is 2
3c: a price written by arithmetic ((19.99*3)/3) submitted as 19.99 -> accepted
```

I went looking for the Float-equality bypass I warned about and could not build one that matters:
`(19.99*3)/3 === 19.99` holds, and nothing writes a plan price except zod-coerced input from the
form, so a stored price that cannot be typed back does not arise today. A price produced by
arithmetic in some future migration would lock the plan out with `RECORD_VERSION_ONE_FIRST` and no
way round it, so comparing rounded cents would be cheap insurance — but as the code stands, **nothing
wrong here**. `putPlanPricing` maps the new code to its 409 through `error.statusCode`, and no other
route writes plan prices (`subscriptionPlan.update` appears only in this service, for identity,
pricing, retire and unretire).

## 4. The backfill, run dry then written twice

Behaviour is right and the second write is a genuine no-op:

```
WRITE 1: Recorded 1 plan version(s) and pinned 4 membership(s)
WRITE 2: "Legacy: has 1 version(s) already" ... Recorded 0 plan version(s) and pinned 0 membership(s)
```

Both of my earlier points are closed, and I checked each specifically: a membership whose
`planVersionId` key was **never written** is now found and pinned (the `isSet: false` idiom works),
and the July membership is pinned to **v2 at 200**, the version in force when it started, not to v1 —
with the "older than every recorded version" note appearing only on the row that genuinely is.

**One defect left, in the part the operator relies on: the dry run under-reports itself.** The
version list is read from the database *after* the minting loop, so in dry mode a version-less plan
has no versions to match against, and its memberships print:

```
DRY:    membership m1: its plan old has no version and none was minted - left alone
        Would record 1 plan version(s) and pin 2 membership(s).
WRITE:  membership m1 (company c1): would pin to v1 at 75 ...
        Recorded 1 plan version(s) and pinned 4 membership(s).
```

The rehearsal says it will leave the most important rows alone and pin two; the performance pins
four. Since the whole safety story is "run it dry first and read the lines", that has to match: hold
the would-be version 1 in memory (plan's own prices, `effectiveFrom` now) and use it for both modes.
`--dry` is still unparsed, so `--dry --write` writes; one line.

## 5. Your new cases: the renewal ones pass while the real renewal is broken

- "**keeps the joined price across three renewals**", "**an unpinned company stays unpinned across
  three renewals**" and "**keeps the joined price when currentMembershipId has been cleared**" all
  call `createMembershipPeriod` directly with no `startDate`, against a previous membership whose
  `endDate` is a month in the future and whose status is `ACTIVE`. That is the one branch where the
  new rule holds. None of them goes through `extendMembershipPeriod` or
  `handleSubscriptionPaymentCompleted` — the two callers that renew in production — and none has a
  period that has ended. So all three pass while 2a and 2b are broken. The blind spot moved from
  "renews once" to "renews early"; add one case with `endDate` in the past, driven through
  `extendMembershipPeriod`, and one through `handleSubscriptionPaymentCompleted`.
- "**the version-1 door takes the plan's own prices and nothing else**" (777 on a retired
  version-less plan, asserting nothing was written) is the case I asked for, and it is honest. So is
  the re-sale case now that it cancels the membership rather than only clearing the pointer, and the
  retired-plan pair.

*Verdict: FAIL — make the renewal/sale distinction explicit at the caller (or test for `CANCELLED`
rather than for a passed `endDate`), scope the by-id membership read to the company, make the
backfill's dry run report what the write will do, and add the two late-payment renewal cases.
Everything else in this pass is sound. Reviewed on Claude Opus 5.*

---

# Fourth review of the charge-path fix, 16 November 2026

**Verdict: FAIL**, on two guards missing from one controller — not on the intent change, which is
right. Stating the intent fixed the rule: a client paying late, by three days or by four hundred,
keeps the price they agreed, on both of the callers production actually uses. What is left is the
expensive direction you asked about: **`assignPlanToCompany` says `sell` unconditionally, so
re-picking the plan a company is already on silently re-prices it**, and a plan with no recorded
version can still be sold, which manufactures a fresh unchargeable company.

Rebuilt everything in two temporary test files, since deleted. `charge-path.test.ts` and the
architecture gate are green with the change.

## 1. Both late-payment proofs: closed

```
1a: period ended 3 days ago, EXPIRED, extendMembershipPeriod -> pin v1, charged 100
1b: period ended 370 days ago, handleSubscriptionPaymentCompleted on a PAID row -> pin v1
1c: the same company CANCELLED and sold again -> v2, today's price
```

Both of my failing cases from the third pass now pass, through the real callers rather than through
the service. `"renew"` carries the pin — including a null — with no reference to status or dates, and
`"sell"` takes today's version. The parameter being required is the right call: this is the first
version of this block that cannot be wrong by accident.

## 2. A `sell` where a renewal is meant: one route, and it moves money

`assignPlanToCompany` (`src/controller/global/billing/MembershipController.ts:132-139`) always passes
`intent: "sell"`. That is correct for a plan change and wrong for the case the same screen supports:
re-assigning the plan the company is **already on**. `assignPlanSchema` takes a `startDate`
(`src/validation/global/subscription/SubscriptionValidation.ts:80`), so "assign again with a
corrected start date" is a supported action, and it is indistinguishable from a re-sale.

```
2a: company on Growth v1 at 100, Growth re-priced to 200,
    POST assign-plan { planId: "p1" } -> 200 OK, new membership pinned to v2, CHARGED 200
```

A person acted, but nobody decided a price change: the screen says "assign plan", the audit row says
`PLAN_ASSIGNED`, and the company's bill doubled. The owner's rule wants the version move to be the
deliberate act, which `movePlanVersion` already is.

**To change:** in `assignPlanToCompany`, when the company's current membership is already on the
requested plan, do not sell. Either refuse (`ALREADY_ON_THIS_PLAN`, pointing at extend for a period
and at the version screen for a price), or require an explicit `takeTodaysPrice: true` in the body
and put it in the audit row. One `if`, and it closes the last silent re-price I can find.

**The other call sites are right.** `extendMembershipPeriod` → `renew` covers
`handleSubscriptionPaymentCompleted` and the extend route; passing a *different* `planId` to the
extend route still takes today's version, because `carryForward` also requires the same plan — a plan
change through the renewal door behaves as a sale, which is correct. The expiry job creates no
periods. `src/prisma/seed.ts:245` and `src/prisma/demo-company.ts:279` create memberships directly,
bypassing the service and its parameter; both pin correctly today, and both are sales, but they are
the two places a future edit could reintroduce an unpinned row.

One loose end, cosmetic: `src/services/subscription-plan.service.test.ts:141` still calls
`createMembershipPeriod` with **no intent**. `tsconfig.json` excludes `src/**/*.test.ts`, so tsc
never saw it; at runtime the missing intent behaves as a sale, which is what that case asserts, so it
passes. Harmless today, and a reminder that the required parameter is guaranteed only where tsc
looks.

## 3. Does a carried-forward null leave anyone the backfill cannot reach?

Two, and only one of them matters.

**(a) A sale can still create an unchargeable company — after the backfill has run.** A plan with no
recorded version can be assigned:

```
3a: assign a version-less plan -> 200 OK, membership pinned to null, first charge -> 409 NO_PINNED_PRICE
```

The owner's own rule for the Plans screen is that "a plan with no price and no allowance is a valid
draft that cannot be assigned to a company" (PLATFORM.md section 6). The same reasoning applies
exactly here: a plan that cannot price a company should not be sellable to one. **To change:** refuse
in `assignPlanToCompany` when the plan has no version, with the message the pricing door already
has. Without it, the backfill is a one-off that the sale screen can undo.

**(b) A company on a soft-deleted plan can never be pinned.** Proved: the charge is 409 and the
backfill skips the plan by design (`isDeleted: false`), while `changePlanPricing` also filters
`isDeleted: false`, so no version can ever be recorded for it. Recovery is to sell them a live plan,
which works. No live route creates soft-deleted plans any more — there is no DELETE — so this is
legacy data only. Worth a line in the runbook rather than code.

Everything else the backfill reaches, including rows whose `planVersionId` key was never written.

## 4. The dry run: its numbers now match the write

```
DRY 1:  "Would record 1 plan version(s) and pin 4 membership(s)" - each row named, with version and price
DRY 2:  identical, and nothing in the data changed
WRITE:  "Recorded 1 plan version(s) and pinned 4 membership(s)"
AGAIN:  "Legacy: has 1 version(s) already" ... "Recorded 0 ... pinned 0"
```

4 rehearsed, 4 performed, idempotent on a second write, and I checked that every pin written is a
real version row — the stood-in id (`"(the v1 this run would mint)"`, `effectiveFrom` epoch) never
reaches the database. The stand-in is only used for plans that have no other versions, so it cannot
displace a real version in the date match either.

One cosmetic difference between the two modes: because the stand-in is dated at the epoch and the
real row at `new Date()`, the dry listing omits the "(older than every recorded version…)" note that
the write prints for the same rows. Same decision, different sentence; date the stand-in `new Date()`
and the rehearsal reads exactly like the performance.

## 5. Your four new cases: honest about the service, silent about the wiring

None asserts something false, and the late-payment pair is the case I asked for. But all three
renewal cases call `createMembershipPeriod(..., intent: "renew")` **directly**. The change under
review is that *callers* state the intent, and no case drives `extendMembershipPeriod` or
`handleSubscriptionPaymentCompleted`. If a caller regressed to `"sell"` — or a new caller omitted it
— every one of the twenty cases would still pass, and tsc does not read test files, so nothing else
is holding it either. My 1a and 1b are the two cases that would: one through
`extendMembershipPeriod`, one through `handleSubscriptionPaymentCompleted` with a `PAID` row. Add
them, and this suite finally covers the path rather than the arithmetic.

The "CANCELLED company sold the same plan again" case now proves only that `sell` takes today's
price, which the comment admits; that is fine, but it is no longer evidence about cancellation.

*Verdict: FAIL — guard `assignPlanToCompany` against selling a plan the company is already on, and
against selling a plan with no recorded version; move two renewal cases onto the real callers. The
intent change itself, the pin rule and the backfill are sound. Reviewed on Claude Opus 5.*

---

# Fifth review of the charge-path fix, 16 November 2026

**Verdict: FAIL**, on one line — and it is the same one-click re-price as last pass, standing behind
a null pointer. Both guards work as written, the wizard case you most expected to have broken is
fine, and the version-less refusal is clean. But `ALREADY_ON_THIS_PLAN` asks
`company.currentMembershipId` while the pin rule it protects falls back to the latest membership by
date, so **a company whose pointer is null is re-priced by an assign with no refusal at all**. The
guard also now blocks one genuine sale, and its message names only half the way out.

Rebuilt everything through the route, in a temporary test file since deleted. `charge-path.test.ts`
and the architecture gate are green.

## 1. Both proofs, rebuilt through `assignPlanToCompany`

```
1a: company on v1 at 100, plan re-priced to 200, POST assign-plan {planId: p1}
    -> 409 ALREADY_ON_THIS_PLAN, still ONE membership, charged 100
1b: version-less plan -> 409 PLAN_HAS_NO_VERSION, 0 memberships, company.currentPlanId untouched
```

Both refusals write nothing, which is what I checked after the message: no membership row, no
`currentPlanId`, no `maxBuildings` write, no audit row. Declining to add `takeTodaysPrice` was the
right call — the deliberate route exists and the message points at it.

## 2. What the guards break

**The wizard is safe.** A brand-new company with no membership is still sold its plan, pinned to the
version on sale, and chargeable:

```
2a: assign on a company with no membership -> 200, pinned v1, charged 100
```

**A→B→A is safe.** Assigning a different plan and later returning to the first is allowed and takes
today's version (`2c: [200, 200, 200]`, pinned to v2).

**The hole: a stale or null `currentMembershipId`.** The guard reads
`company.currentMembershipId ? … : null` (`src/controller/global/billing/MembershipController.ts`
around the `onNow` read). `createMembershipPeriod`, whose pin rule the guard exists to protect, uses
`currentMembershipId` **or**, when it is null, the latest membership by `startDate`. The two
disagree, so:

```
2b: live pinned membership on p1 at 100, currentMembershipId null, plan re-priced to 200
    POST assign-plan {planId: p1} -> 200 ALLOWED, new membership pinned to v2, CHARGED 200
```

That is the fourth pass's defect intact, reachable because `src/prisma/purge-company-data.ts:138`
nulls that pointer for every company, and legacy rows predate it. **To change:** give the guard the
same fallback as the service — when `currentMembershipId` is null, read the latest membership by
`startDate` — and scope the by-id read with `companyId: company.id` while you are there. Better
still, export one helper that answers "the membership this company is on" and have both the guard and
the service call it, because two readings of "current" is what produced this.

## 3. Is `ALREADY_ON_THIS_PLAN` reachable where a person genuinely needs a new period?

Yes, twice, and one of them is a sale you intend to allow.

```
3a: CANCELLED membership on p1, plan re-priced, assign p1 again -> 409 ALREADY_ON_THIS_PLAN
3b: EXPIRED membership on p1, assign p1 -> 409; extend route -> 200, pinned v1, charged 100
```

- **A lapsed client continuing** has a path, and it is the right one: the extend route gives them a
  new period at the price they agreed (3b, proved end to end).
- **A cancelled client being re-sold the same plan at today's price** has no single path. It is
  exactly the case your own suite says takes today's price — "a CANCELLED company being sold the same
  plan again takes today's price" — which passes only because it calls the service directly. Through
  the route it is refused.

The two-step is defensible and leaves a better record than a sale would: extend for the period, then
move the version for the price, with a reason. What is missing is that the refusal names only the
second step. **To change:** name both in the message — the extend route for another period on the
same plan, the version route for a deliberate price move. That is the whole of the fix; do not add a
fourth inference about `CANCELLED` to the service, which would undo last pass's gain.

While the message is being edited: it now points staff at
`PUT /plans/memberships/:membershipId/version`, which makes that route load-bearing — and its audit
row still records `newData` only, with no previous version id and no `companyId`
(`src/controller/global/subscription/PlansController.ts:147-150`, my first review's finding 8). The
sanctioned way to move a price should record what it moved from.

## 4. Anything else in these seven files that moves a price without a person and a reason?

Nothing new on prices. I re-walked all seven:

- `changePlanPricing` overwrites the plan's mirror row, which still moves what an **unpinned**
  company's picture says — but the charge path refuses those companies, so no money moves. Safe as
  it stands, and worth remembering as the reason the 409 must not be softened.
- `createPlatformPayment` still applies a promo a second time to an already-discounted amount
  (`src/services/platform-payment.service.ts:79-88`), so `discountAmount` on the row reconciles to a
  gross that never existed. The figure charged is now the picture's, so this is a record defect, not
  a pricing one. Already on your queue as finding 10.
- `assignPlanToCompany` still writes `company.maxBuildings = plan.maxBuildings` when the new plan's
  allowance is not unlimited. Not a price, but it is the one place in these files that can **reduce
  what a paying company can do**, with no reason recorded; and the limit check reads that field
  rather than the pinned version (my finding 7, queued).
- `extendMembershipSchema` still accepts `months` (1-24) and `extendMembershipPeriod` still grants
  one (finding 10, queued). Not a price move, but it is the route this review now recommends to
  staff, so it is worth closing with the rest.

*Verdict: FAIL — give `ALREADY_ON_THIS_PLAN` the same "membership it is on" reading as the pin rule
(ideally one shared helper), and name the extend route in the refusal alongside the version route.
Everything else in this pass holds: the guards refuse without writing, the wizard still sells, A→B→A
still works, and a lapsed company's path is proved end to end. Reviewed on Claude Opus 5.*
