# Track A: the three commercial measurements

Measured 16 November 2026 against what landed last night: API `spike/b19-int` at `91b1d9f`, web
`spike/b21-ui` at `10114de`. **Nothing here is built and no source file was changed.** Every count
was made in the code today; where a figure is a guess it says "estimated, not counted".

| # | What | Hours | Routes added | New screens | Existing screens changed | Waits on |
|---|---|---|---|---|---|---|
| 1 | A price on a module, and charging for the modules held | **10h45** | 0 | 0 | 4 | nothing |
| 2 | The add-on catalogue | **14h** counted (machinery and Shop & Stock). About **24h** with messaging and a third, both estimated, not counted | 1 | 0 | 3 | 1 for the price; two answers below |
| 3 | Subscription invoicing with lines | **19h30** | 6 | 2 | 3 | 1 for the lines |
| | **Together** | **44h15** counted, about **54h** with the two uncounted add-ons | 7 | 2 | | |

By your 13:20 section 5, measures 1 and 2 are small enough to go first. **Measure 3 is two and a
half days, and one item outside the three is larger than any of them, so those two are yours to
choose.**

## Read these four first

**1. Property Management cannot be switched off, so an association-only company cannot be sold
today.** `catalogue.ts` holds three modules and marks `pm` as `switched: false`; `setEntitlement`
refuses it by name ("Property Management is not switched in Phase 0 (ADR-027)"). Two modules have a
gate: 72 routes on assoc and sales. The other **448 admin routes carry no module gate at all**, and
a test pins that ("no other admin route carries a module gate"). So "an association-only client
sees nothing else" is true of the sidebar's two switched lines and false of everything PM. This is
not inside any of the three numbers. At least 70 of the 448 are plainly PM (leases, tenants, rent
schedules, reservations, maintenance, facilities, utilities), 63 more sit under `financial` where
rent invoices and the books are mixed, and the manager, tenant and owner portals are PM throughout.
**Two to four days, estimated, not counted.** Until it is done, measure 1 charges every company
for PM, because every company holds it.

**2. "Messaging" is on your add-on list and "Communication" is on your never-sold list.** Rule 1
says Communication comes with any module. The sidebar's Communication section is two entries, SMS
and Messages. If the messaging add-on is those screens, rule 1 and section 3 contradict each other.
If it is something narrower (bulk sends, a paid SMS allowance), I need the sentence before it can be
counted.

**3. There is an older billing back end that charges the wrong price.** `PlatformPayment` is not an
invoice, but two routes create a pending one as if it were:
`POST /global/companies/:id/subscription-payment` and `.../pay-subscription-waafi`. Both charge
`company.currentPlan.monthlyPrice`, the plan's price today. Not the pinned version, no extra
buildings, no overrides. That breaks rule 3 in code that is live. Neither has a caller in the web
(the only web call into those routes is the wizard's assign-plan), so nobody is being charged by
them, but they are reachable. Beside them: a WaafiPay gateway controller (your section 8 says no
gateway), promo codes (a second way to discount, against rule 4), and `autoDisableOnExpiry` in
`membership.service.ts`, a setting that defaults to off and, when on, has a scheduled job disable a
company by itself.

**4. A leftover from last night.** `ModuleSwitchPage.tsx` line 185 labels a toggle that is off as
"Read only". The state is withdrawn; the word is still on the platform's own screen. Five minutes.

---

## 1. A price on a module: 10h45

**The shape measured.** The plan becomes the price list. Each plan version carries, beside what it
has now, one price per sellable thing: `pm`, `assoc`, `sales`, and each add-on key. A company's
bill is the price of each thing it holds, plus buildings over the allowance, minus its overrides.

**Yes, the versioning makes this cheaper, by about six hours (the saving is estimated, not
counted).** A module price needs four things your rule 3 demands: a snapshot per change with who,
when and why; a pin on the company; a deliberate move with a date; and a screen that asks for the
reason. All four landed last night for the plan: `SubscriptionPlanVersion`,
`CompanyMembership.planVersionId`, `PUT /plans/memberships/:membershipId/version`, and
`PlanPricingDialog`. If module prices ride on the same snapshot they inherit all four, and no new
table, pin, route or dialog is needed. Built separately it would be last night's item 2 again
(8h45) plus a second pin to keep in step with the first. Riding on the version it is 3h of schema
and screen.

**How your five rules land**

| Rule | Cost | Why |
|---|---|---|
| The core is never sold | 0 | The catalogue has no key for Money & Books, Reports, Staff, Communication or System, so there is nothing to put a price on |
| Buildings counted once | 0, plus one test | `countBuildingsFor` counts `Building` rows. A building in two modules is one row with two attachment rows (`PmBuildingAttachment`, `AssocBuildingAttachment`) |
| A price is a version | 0 new machinery | Inherited, as above |
| A discount is an override | 0 | `CompanyOverride` is untouched; `computeBilling` already applies it last |
| Off is gone | 0 | A thing that is off is not held, so it has no line |

**Sites that change, counted**

| Where | Files | Sites |
|---|---|---|
| `prisma/schema.prisma`: one embedded price type, one field on the version, one mirror on the plan | 1 | 3 |
| `subscription-plan.service.ts` (the type, create, the snapshot, the reads) | 1 | 7 |
| `SubscriptionValidation.ts` | 1 | 3 |
| `PlansController.ts` | 1 | 1 |
| `company-override.service.ts`: `computeBilling` takes what is held and returns lines; the picture reads entitlements | 1 | 7 |
| `platform-dashboard.service.ts` (it builds the same inputs for every company) | 1 | 4 |
| `seed.ts`, `demo-company.ts` | 2 | 5 |
| Web: `plans-api`, `PlanPricingDialog`, `PlansPage`, the wizard page, `sale-sentence.ts`, `overrides-api`, `OverridesPanel`, `platform-dashboard-api`, `PlatformDashboardPage` | 9 | 21 |
| **Total** | **17** | **51** |

Routes added: **0**. The 14 plan routes and the billing read carry it. Screens changed: **4**
(Plans, the wizard's Plan step, the company page's billing panel, the dashboard). New screens: 0.

Tests: three API files hold 32 cases today (13, 10, 9) and the web has one file for the sentence.
About 18 new cases across those four files (the 18 is estimated, not counted).

| Piece | Hours | Reasoning |
|---|---|---|
| Schema, the snapshot, validation | 1h30 | Last night's "schema and the version rule" was 2h30 from nothing; this adds one field group to it |
| `computeBilling` with lines, the picture, the dashboard's batch | 2h00 | One function, two callers, one new batched read |
| Plans screen: price rows in the dialog and the list | 1h30 | Half of last night's 3h15 screen; the dialog exists |
| Wizard: choose modules at the sale, and the sentence names them | 2h00 | `sale-sentence.ts` repeats the arithmetic on the web, so it changes too |
| Company page shows the lines | 0h45 | |
| Seeds and the demo company | 0h30 | |
| Tests, about 18 cases | 1h30 | |
| Money review by an agent that did not write it | 1h00 | Your rule; `computeBilling` is the one calculation |

**One question inside it.** There is one pin per company, on the whole price list. A company that
adds a module a year later pays that module's price on the version it is pinned to, not today's. If
"the version they bought" should be per module, the pin moves onto the entitlement: about 3h more,
estimated, not counted.

## 2. The add-on catalogue: 14h counted

**The model: nothing new.** This is the finding. An add-on is an `Entitlement` row.

| Needed | Already there |
|---|---|
| A record per company per add-on | `Entitlement.capability` is a free string key |
| Where it came from | `EntitlementSource.add_on` is in the enum, and has **0** writers today |
| On and off, with who and why | `setEntitlement` and `EntitlementChange`, reason required |
| Two states, off is gone | `currentUse` |
| The route to switch it | `PUT /global/entitlements/companies/:companyId/:capability` |
| The screen to switch it | Company Modules. It draws whatever the API lists, so add-ons appear as a second group |
| A small, closed list | `MODULE_CATALOGUE` is a constant in code. A sixth add-on is a code change with a test, which is your ruling enforced by the type checker |
| Its price, versioned | Measure 1's price by key |

So it reuses **both**: the entitlement store for the record, and the module switch for the gate.
There is no catalogue screen to build, because a list of three to five that only changes in code
needs none; the price is typed on the Plans screen and the switch is on Company Modules.

**What is new, once (7h)**

| Piece | Files | Hours |
|---|---|---|
| Add-on rows in the catalogue; the key type widens (it is named in 8 files) | 8 | 1h00 |
| `setEntitlement`, the describe and current-use reads accept add-on keys | 1 | 0h45 |
| `requireAddon`: the same gate without the per-user grant. `checkModuleAccess` already has the option; without it every manager loses the add-on, because a user with no grant row is let in only if they are an admin | 2 | 0h30 |
| A read for managers. Today only admins can ask what the company holds | 1 new route | 0h45 |
| Web: `module-access-api` and `ModuleGuard` (it hard-codes the two modules), the sidebar for admin and manager, the switch screen's second group | 4 | 2h30 |
| Tests | | 1h30 |

**What each add-on costs: Shop & Stock, counted (7h)**

| Surface | Count |
|---|---|
| Admin routes to gate | **47** in 3 mounts (`/pos` 24, `/inventory` 20, `/units-of-measure` 3), plus 1 report route |
| Manager mounts | 2 |
| Web pages | **30** (15 admin, 15 building manager), behind 4 new layout guards; 2 report pages and 1 report-list entry |
| Sidebar blocks | 2 |
| Files outside Shop & Stock that link into it | 5 on the web (maintenance costs, unit history and its API file, the buildings table, accounting) |
| API code outside it that reads stock | 3 files (maintenance costing, the PM building attachment, the books) |
| Pinned tests that change by design | The PM route record: 47 of its 448 answers. The "no other admin route carries a gate" case. Both re-recorded with your words in the header |
| Existing companies | Every one uses it free today. Each needs a `grandfathered` entitlement written before the gate ships, or shipping takes it away, which your 05:10 ruling forbids. One script |

Gates 1h, the outside readers 1h30, sidebar and guards 1h, links 1h, pinned tests 1h30, new tests
1h.

**Stock is not only the shop.** The architecture lets pm, assoc and sales all import `stock`, and
maintenance costing draws on it. With the add-on off, a maintenance job cannot record the parts it
used. Either the add-on is the shop alone and stock stays core, or maintenance loses that field
when it is off. That is a ruling; the 1h30 above covers either.

**Messaging: about 5h, estimated, not counted,** because of the contradiction at the top. What
exists: 11 admin routes in 4 mounts (`sms` 5, `messages` 3, `communication` 2, `chat` 1), one
manager mount, 3 pages, and **11 files that send an SMS from some other flow**. If off must also
silence those, add 2h.

**The third: about 5h, estimated, not counted,** taken as the average of the other two.

## 3. Subscription invoicing with lines: 19h30

**What landed makes this cheaper than PLATFORM.md section 1 expected.**
`companyBillingPicture(companyId, at)` already returns, for one company at one moment, the pinned
prices, the live overrides with their reasons, the buildings counted and the allowance. An invoice
is that picture, stored. Generation is a write and not a calculation, which is also what makes
"the count at the moment it was raised, stored on the invoice" free: nothing ever reads the count
again.

**And per-module lines cost almost nothing extra here**, provided measure 1 goes first. The lines
come out of `computeBilling`. The invoice stores a list where a per-plan invoice would have stored
three columns. I put the difference at one hour (estimated, not counted).

**Your two rules**

| Rule | How it holds |
|---|---|
| Never through a company's ledger or chart of accounts | Already enforced by a gate. `areas.ts` allows `billing` to import `kernel` and `platform` only. An invoice service that imported the books engine would fail the architecture suite before it landed. Cost: one line mapping the new files to billing |
| The building count is stored | A field on the invoice, written once. One test: add a building afterwards, the invoice does not move. A second: change the price afterwards, the same |

**The model (new).** One `PlatformInvoice`: company, period, number, raised by and when, due date,
plan version, **buildings counted**, allowance, the lines (kind, key, description, quantity, unit
price, amount, and the override a discount came from), totals, and a void with its own reason.
Lines are embedded, so they cannot drift from their invoice. `PlatformPayment` gains one field
pointing at the invoice; it already has amount, method, reference and date. Paid, due and overdue
are worked out from the payments and the due date, never stored.

**Counted**

| | |
|---|---|
| New API files | 5 (service, its test, controller, routes, validation) |
| Edited API files | 5 (schema, the global router, the area map, the dashboard service and its test) |
| Routes added | **6**: list, one invoice, raise for a period, raise for one company, record a payment, void |
| New screens | **2**: the invoice list with "raise this month's", and one invoice with its lines and payments |
| Changed screens | **3**: the company page (its invoices), the dashboard (the money block), the sidebar (one entry) |
| Older sites that change | **4**: the two routes that charge the wrong price, mark-paid, and the seven-day "overdue" guess that feeds a frozen response |

| Piece | Hours | Reasoning |
|---|---|---|
| Model, embedded lines, the payment link, numbering | 1h30 | The same weight as last night's override model |
| Raise one and raise all (safe to run twice), states, payment, void | 3h30 | The arithmetic exists; this is rules and refusals |
| Controller, routes, validation, area map | 1h30 | |
| Tests, about 22 cases | 2h30 | Stored count, stored price, twice-run, part payment, overdue, void, lines sum to the total |
| The list screen and the raise dialog | 3h00 | The Plans screen was 3h15 |
| The invoice screen: lines, payments, void, print | 3h00 | |
| The company page's panel | 1h00 | The overrides panel was 1h30 |
| The dashboard's money block, both halves | 1h30 | Last night's own figure was 1h for the web half |
| Close the two older routes | 0h30 | They refuse and point at the invoice |
| Money review by an agent that did not write it | 1h30 | |

**Not in the number, each estimated, not counted:** a scheduled monthly raise in place of the button
(1h30; a person pressing it fits your "a person decides"), a PDF or an email to the company (3h),
a page where the company sees its own invoices (4h). **Not ruled, so not costed:** a module
switched on mid-month (I assumed no part-month charge: the invoice bills what is held on the day it
is raised), whether a company in trial is invoiced, and what happens to promo codes.

---

## If you wanted it in half

About 23 hours in place of 44. **Add-ons wait a week.**

- **Keep measure 1 without the wizard change: 8h45.** Platform staff pick a company's modules on
  the Company Modules screen after creating it, as they do today.
- **Keep measure 3, trimmed: 14h.** Cut the separate invoice screen (the list opens a row to show
  its lines and take a payment), the company page's panel, print, and the dashboard's money block.
  Keep the model, raising, payment, void, every test and the review.
- **Cut measure 2 whole: 14h.** It is the safest cut. Nothing can be invoiced for an add-on until 1
  and 3 exist, Shop & Stock is on for every company today, and two of its three members are not
  defined yet.

What I would not cut at any size: the review of the money code, the two stored-figure tests, and
closing the two routes that charge today's price.

---

Built by one subagent working alone, on Fable 5.2 (`claude-fable-5-2`). No second agent reviewed it; the counts are its own.
