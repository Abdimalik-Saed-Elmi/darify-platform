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
