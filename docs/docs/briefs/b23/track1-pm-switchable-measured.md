# Track 1: Property Management made sellable on its own, measured

**It is above four days: 48h15, which is six days. The narrowest cut that still sells an
association-only company is 36h, four and a half days. So I have stopped, as you asked.**

Measured 16 November 2026 by reading code: API `spike/b19-int` at `8cc4784`, web `spike/b21-ui` at
`7087237`. **Nothing is built and no source file was changed.** No test, server or demo was run.
Route counts come from the router's own recorded list
(`src/routes/admin/__fixtures__/pm-routes-at-b12-integration.json`, 448 keys); model reads come from
a scan of every non-test file under `src`; web counts come from a scan of 1,136 web files. Every hour
is a judgment from the size of the neighbouring code. Where a count is a guess it says "estimated,
not counted".

A day is eight hours, as in Track A (19h30 was "two and a half days").

## The answer in one table

| # | Part | Hours | What was counted |
|---|---|---|---|
| A1 | The capability becomes switchable: catalogue, the types, `setEntitlement`, the three defaults in section 6 | 2h30 | 8 non-test files name the switched-capability types |
| A2 | The gate on the admin and manager routes | 2h00 | 124 routes: 14 route files gated whole (18 routers), 5 mixed files gated route by route |
| A3 | The proof that an off company reaches no PM route | 2h30 | `module-switch-proof.test.ts` identifies a route's module by its file. Five PM files are mixed, so it has to learn to do it by route |
| A4 | The three portals, and a read that tells a non-admin login what the company holds | 2h30 | Tenant 14 routes, owner 11, manager 3 of its own; 1 new route |
| A5 | The seven scheduled jobs stop for an off company | 2h00 | 7 of the 9 jobs in `registry.ts` are PM's; plus the job list and run-now routes |
| A6 | Handover into PM, the building's Businesses read | 1h00 | `handoverModules` gates sales and assoc and lets `to: "pm"` through ungated |
| A7 | Pinned tests that change by design | 1h30 | 8 cases in 6 files, section 7 |
| A8 | The curtain on shared reads: both dashboards, the building report, SMS recipients, alerts, system start | 3h30 | 7 handlers. Estimated, not counted |
| A9 | PM's traces hidden in the audit log and message logs | 2h00 | 10 audit types and 2 message types by my reading; the completeness test scans one area folder and PM's code is not in one |
| A10 | The data: the entitlement row every company should already hold | 3h00 | 0 rows exist; one script, a dry run, a count |
| | **API** | **22h30** | |
| W1 | `module-access-api` and `ModuleGuard` learn a third module, for every login type | 1h30 | Both hard-code `"assoc" \| "sales"`; the read is admin-only |
| W2 | The sidebar, admin and manager | 2h00 | 16 doors each |
| W3 | A typed URL goes back to the dashboard | 2h00 | 98 pages in 46 folders, against assoc's 13 pages in 1 |
| W4 | The dashboards, admin and manager | 3h00 | 12 of the admin dashboard's 14 cards are PM. Estimated, not counted |
| W5 | Building page, unit page, unit form, Businesses step, owner page | 3h30 | 101 PM lines in the two detail views; 29 rent lines in the unit form; 5 owner files |
| W6 | Core screens that call a PM route | 2h30 | 21 files, section 5 |
| W7 | Settings, the automation list, email and PDF templates | 2h00 | Estimated, not counted |
| W8 | Platform staff: the switch screen's third row, the new-company step | 1h00 | 2 files |
| W9 | Tenant and owner portals when PM is off | 1h30 | 17 pages |
| W10 | Module Access: the administrator grants PM to a login | 0h45 | 1 screen |
| W11 | Web tests and the screen guard's baseline | 2h00 | Estimated, not counted |
| | **Web** | **21h45** | |
| D1 | ADR-027 superseded, specification 5.4, a note on the area register | 1h00 | |
| D2 | Landing: both suites, `land.sh`, a ledger review of the gates on money routes | 3h00 | 65 of the 124 gated routes are writes |
| | **Total** | **48h15** | **Six days. Above four.** |

**The narrow cut, 36h.** It serves one case only: a company that has never held Property Management,
with administrator logins and no managers. It drops A8, A9 and W7 (7h30), cuts the portals to a
plain refusal (2h30 less across A4 and W9), drops W10 (0h45) and the manager half of W2 and W4
(1h30). It leaves a company that once held PM and was switched off still seeing its old rent figures
on shared screens. It is still above four days.

**Why the first figure was low.** "Two to four days" assumed one module wider. It is not the same
shape. Association Management is 13 pages in one folder behind one layout, 4 route files gated
whole, and a Book of its own. Property Management is 98 pages in 46 folders, sits inside 5 route
files it shares with the books, and posts into the company's own Book.

## 1. The routes: 124 are Property Management's, 305 are core, 19 need your ruling

Of the 448 admin routes with no gate:

| | Routes | Reads | Writes |
|---|---|---|---|
| Property Management | **124** | 59 | 65 |
| Ambiguous, counted as PM until you rule | **19** | 10 | 9 |
| Core, never sold | **305** | 132 | 173 |

**Property Management, 124, by area:**

| Area | Routes |
|---|---|
| Leases (under a unit, under a tenant, by id, lease tenants, lease documents) | 18 |
| Rent schedules | 5 |
| Reservations | 7 |
| Tenants (and tenant documents) | 9 |
| Rent: invoices and payments (`financial/invoices` 15, `financial/payments` 9, payment context 1, WaafiPay availability 1) | 26 |
| Service bills (`financial/utility-charges`: a charge needs a lease and a tenant) | 7 |
| Owner money (owner invoices 11, their payments 5, owner payments 1, and 7 of the 14 `/owners` routes: ledger, summary, top-up, payout, deposit, withdraw, service charge) | 24 |
| Management mandate and fees (`units/:id/assignment`, `units/:id/fee-settings`, `unit-assignments`) | 5 |
| PM building attachment (`/pm/buildings`) | 5 |
| The books' views of tenants (`accounting/tenant-balances`, `tenant-receivable`, `split-problems`, `payments/:id/split`) | 4 |
| Reports (11 under `/reports`, 1 under `/reports/communication`) | 12 |
| Settings: lease terms | 2 |

**Core, 305:** Money & Books 60, Register 63 (buildings, units, unit types, facilities, owners,
ownerships), the building report 4, Reports 8, Staff 44, Communication 11, System 50, Shop & Stock
47, Services 17, the dashboard 1.

**How each ambiguous one was decided.**

- **`financial` (62 routes in one file plus 1 beside it).** Split by what the record is. Invoices,
  payments, utility charges and owner invoices are rent and owner money: 50 PM. Cash & Bank accounts,
  payment methods and bank deposits are the books: 13 core. This matches your own sidebar, which puts
  Invoices and Payments under Property Management and Cash under Money & Books.
- **Expenses (13).** Core. The area register files `Expense` and `ExpenseCategory` under `pm`, but
  your sidebar has them under Money & Books, payroll and supplier bills post through them, and an
  association pays costs too. Where the register and your list disagree I followed your list.
- **`/owners` (14).** Split 7 and 7. The owner register (list, create, read, edit, delete, their
  units, bulk ownership) is core, because an association is made of owners. The owner's ledger,
  payouts and service charge are PM.
- **Facilities (6) and unit types (6).** Core. Track A's first count listed facilities as PM; the
  register and ADR-005 make a facility a fact about a building.
- **Utilities.** Split. Utility companies and bulk utility bills (17) are the separate Services line
  (ADR-011), not a module, so core. Service bills (7) and the Meter Readings report need a lease, so
  PM.
- **The building report (4: `buildings/:id/report`, `branches/:id/report`, `branches/:id/reports`
  ×2).** Core, because the building page calls it, but it returns occupancy and active leases. It is
  in A8.
- **The dashboard (1).** Core, and the same: it returns tenant, lease and payment figures.
- **Staff assignment.** `StaffAssignment` is registered under `pm` and is how every manager is
  scoped to buildings for stock, the shop and expenses too. Core in practice. It must not be gated.

**The 19 for you:**

- **Maintenance, 18** (6 by id, 5 under a building, 5 under the legacy branch alias, 2 reports).
  Your sidebar puts Maintenance under Letting, and the register files it under `pm`. But
  `MaintenanceRequest` holds no lease and no tenant, only a building and a unit, and an association
  maintains shared parts. Counted as PM. If you rule it core, the route count drops to 124 and the
  expense form and stock usage form stop needing a change; the hours move by about 0h30.
- **The Service Profit report, 1.** Its income side is tenant invoices. Counted as PM.

The full list of the 143 is at the end.

## 2. The gate: 2h for the lines, 2h30 for the proof

The middleware exists and `requireModule("pm")` would have the same call shape. Three things make it
more than a line per file.

**Five files are mixed.** Fourteen route files are PM throughout and take one `router.use` each, as
assoc's do. `Financial.Routes.ts` (49 of 62), `Owner.Routes.ts` (7 of 14), `Accounting.Routes.ts`
(4 of 28), `Report.Routes.ts` (11 of 18, or 14 with the ambiguous three) and the communication
reports (1 of 5) need the gate route by route.

**The manager comes free.** `Manager.Routes.ts` mounts the same router objects, so a gate inside a
route file covers both. About 262 routes reach a manager (246 counted through the shared routers,
16 in three manager-only routers); 106 of them are PM, 14 ambiguous.

**The proof is built for whole files.** `module-switch-proof.test.ts` decides which module owns a
route by which file it came from. That breaks on the five mixed files.

**One thing the gate must not do.** It must stay at the door. Creating a unit writes a
`RentalProfile` and opens a `ManagementMandate`, both PM records, and a unit without a rental
profile is refused on read. If a check for PM is ever put inside those writers, an association-only
company cannot create a unit.

## 3. The portals

**Manager.** Nothing at sign-in knows what a company holds. A manager at a company without PM signs
in and lands on a dashboard built from tenants, leases and maintenance, and 16 of its sidebar doors
lead to PM. After gating, those answer 403. What survives for them is the register of
their buildings, Shop & Stock, expenses, cash, SMS and users: 126 of the shared routes.

**The manager is also where the gate bites every company, not just this one.** Layer 2 lets a login
into a module with no grant row only if it is an administrator. Put `requireModule("pm")` on a route
as it stands and every manager at every company is refused on every PM route the day it ships.
Track A found the same for add-ons. PM needs its own default: a manager is in unless an
administrator takes them out.

**Tenant.** All 14 routes are PM. A tenant login at a company without PM has nothing to open.

**Owner.** This one is not simple. An ownership requires an owner login, so an association-only
company has owner logins by construction. The owner portal is 11 routes: 2 list their units (core);
the dashboard, financials, 2 maintenance, 4 owner-invoice and 1 PDF route are PM. It shows nothing of
the association.

**Rulings needed.** What a manager, a tenant and an owner each see at a company without PM. "Back to
your own dashboard" does not work when the dashboard is the thing that is off. I costed a plain
sentence at sign-in for tenant and manager, and an owner portal reduced to My Units.

## 4. The core that must survive: nothing breaks on the API, and 34 files read PM

This is the risk you asked for, and it has two halves.

**For a company that never held PM, no core route breaks.** I looked for a core handler that would
throw without PM data and found none: every read is a `find`, a `count` or an `aggregate`, and they
come back empty. That holds only while the gate stays on the routes (section 2).

**34 core files name a true PM model** (leaving out expenses and staff assignment, which are core in
practice). Counted from the scan:

| Core area | Files | What they read |
|---|---|---|
| Dashboard | 1 | maintenance ×6, leases ×2, tenants, payments |
| Register | 6 | `BuildingController` (leases, maintenance), `BuildingUnitController`, `UnitCompanyController` (lease), the unit's rental profile, ownership creation (tenant), ownership occupancy (lease) |
| Money & Books | 9 | `ExpenseController` (maintenance), the owner charge and two expense services (owner ledger), the Cash & Bank ledger (payments, invoices), deposit settlement, cash posting, `accounting.service` (invoices, payments, owner ledger), supplier bills (utility charges, invoices, tenants) |
| The books' port | 1 | `pm-books-adapter.ts`, the one designed crossing: 13 PM models |
| Reports | 2 | Service Profit, and a tenant lookup in the report controller |
| Communication | 7 | recipients are resolved from tenants and leases; alerts from rent schedules; the delivery report from invoices and payments |
| System | 2 | `CompanyUsers.Controller` (tenants ×5, to make a tenant login), the manager's scope |
| Shop & Stock | 3 | the shop sells to a tenant on account; stock usage is booked to a maintenance job |
| Services | 3 | utility reminders go to tenants |

**For a company that held PM and was switched off, those 34 are 34 places the curtain has a gap.**
The dashboard still counts its tenants. SMS still offers them as recipients. The audit log still
lists its leases. A8 and A9 close the ones a person would meet first; they do not close all 34.

**The books cannot be curtained at all.** An association's money sits in its own Book
(`bookRef: "assoc:…"`), so switching assoc off hides it cleanly. PM posts into the company's own
Book. Rent income, deposits held and owner balances are lines in the same Profit & Loss and Balance
Sheet as everything else, and hiding them would unbalance it. **Ruling needed:** I assumed the books
are never curtained, and a company that stops holding PM keeps its history there.

## 5. The screens

**The sidebar.** The "Property Management" heading holds four groups. Register (Properties, Units,
Unit Types, Owners) is core and has to stay, so the heading cannot simply go; the register needs a
home. Going: Unit Assignment, Letting (4), Rent & charges (3), Owners (2) and the Reports group
called Property (6). That is 16 doors for an administrator and 16 for a manager. The manager's
sidebar is a fixed list with no module logic at all today, because only administrators can ask what
the company holds.

**A typed URL.** Assoc and Real Estate each live in one folder, so one layout guards each. PM's 98
pages (49 admin, 49 manager re-exports) are in 46 folders mixed in with core ones. One guard keyed
on a list of path prefixes, placed in the two portal layouts, is cheaper than 46 layout files. The
existing guard sends everyone to `/dashboard/admin`, which is wrong for a manager.

**The dashboard.** Of its 14 cards, 12 are PM: Outstanding (twice), Occupied, Vacant, Tenants, Total
collected, Rent collected, Security deposit, Services collected (twice), Net income, Pending
maintenance, plus the Income chart and "Where the units stand". Total units, the buildings list and
Recent expenses survive. It also calls `reports/dashboard-financials`, which would now answer 403.
**An association-only company's dashboard is nearly empty, and what goes on it instead is a design
decision, not a hiding job.** The 3h covers hiding, not designing.

**The building page.** The Businesses section already drops a line the company cannot open; PM is
hard-coded as always on in `building-businesses.ts` and `businesses-state.ts`, one line each. The
detail view carries occupancy, rent and maintenance. The unit form asks for monthly rent and a
deposit.

**The reports index.** 14 cards. Six are PM (Rent Collection, Meter Readings, Occupancy & Vacancy,
Maintenance Cost Analysis, Tenant History, Tenant Statement). The list has a filter for in-house
utility already, so this is one more condition.

**Core screens that call a PM route, 21 files.** Fifteen found by scanning for literal API paths
(a lower bound: paths built from variables are not seen), 4 in accounting and 2 dashboards found by
search:

- Users, new and edit: the tenant picker for a tenant login.
- Messages, compose: recipients from `/tenants`.
- Shop: selling to a tenant on account, 2 files.
- Owner page: ledger tab, service charge, fee settings, summary, bulk assign, 5 files.
- Expense form and stock usage form: the link to a maintenance job.
- Reports: the shared tenant filter, and the Service Profit page.
- Accounting: the tenant receivable panel, the split problems alert, system start, and their API file.
- The branch report page, and both dashboards.

**What would still say Property Management after all of it** (W7, estimated, not counted): General
settings is mostly PM preferences (rent reminders, auto-invoice, billing period, lease terms); the
Automation screen lists seven PM jobs; the email and PDF templates are invoices, receipts and leases.

## 6. The data: three defaults, each of which switches PM off for everybody

`pm` has no Entitlement rows because the one writer refuses it. ADR-027 said every company would be
given one, dated from its creation; ADR-043 named the source, `grandfathered`. That backfill was
never built (the catalogue's own comment says so).

Assoc and sales fail closed in three places. Each is right for a module nobody holds yet and wrong
for one every paying company holds:

| Layer | Today's rule | What it does to PM on the day the gate ships |
|---|---|---|
| 0, the deployment | `ENABLED_MODULES` unset means no module is released | PM off for every company unless the variable is changed on every deployment first |
| 1, the company | No Entitlement row means never entitled | PM off for every company: none has a row |
| 2, the login | No grant row means administrators only | PM off for every manager |

**So what has to exist before one company can be marked as not holding it:**

1. A rule for PM at layer 0. I assumed PM is always released.
2. A `grandfathered`, `active` row for every existing company, written by a script with a dry run
   and a count, before any gate is deployed. This is ADR-027's own unbuilt step.
3. A reading for "no row" in the meantime. Your 05:10 ruling decides it: nothing reduces what a
   paying company can do without a person deciding. Item 1 read the withdrawn `read_only` as full
   for the same reason. I assumed that for PM alone, no row reads as on until the count shows no
   company is without one, and then the exception is deleted.
4. The manager default at layer 2.
5. `setEntitlement` accepting `pm`, so platform staff can write `suspended` with a reason and a name.
6. A decision on what a new company holds. Creating a company writes no entitlement today.

I could not count the companies or managers this touches. That needs the production database.

## 7. Pinned tests and frozen responses

**Tests that change by design: 8 cases in 6 API files, counted, and 1 web file.**

| File | Case | Becomes |
|---|---|---|
| `catalogue.test.ts` | "pm is catalogued but not switched (ADR-027)" | inverted |
| `entitlement.service.test.ts` | two cases that refuse `pm` by name | `pm` is settable and logged |
| `module-switch.test.ts` | handover `to: "pm"` passes ungated | gated on PM |
| `module-switch-proof.test.ts` | "no other admin route carries a module gate: PM's routes have the same chain as before" | inverted, with the PM sweep beside it |
| `module-switch-proof.test.ts` | the 72-route listing | stays 72 for the two; PM's 124 or 143 listed beside it |
| `building-businesses.test.ts` | "PM is always full" | PM follows the switch |
| `pm-routes-characterisation.test.ts` | the header: "for a Company with no Entitlement rows" | the company holds PM |
| `lib/module-off-means-gone.test.ts` (web) | six cases over two modules | three modules |

**Frozen responses (ADR-018) that move for a company that holds PM: none of the 448.** The gate
either lets a request through untouched or refuses it, and the recorded company is an administrator
who holds PM. Track A warned of re-recording for Shop & Stock; here the record should stay
byte-identical, and a single differing answer means the gate is wrong. The golden master's 31
scenarios call controllers directly and never meet the gate.

Three responses outside the 448 move by design: the module-access read gains a third module, the
building's Businesses read stops answering PM as unswitched, and the platform's entitlement read
gains a row. If A8 trims the dashboard and building report for an off company, their answers for an
on company must still not move.

## What I need from you before any of it is built

1. **Go or no go at six days**, or the narrow cut at four and a half.
2. **Maintenance**: Property Management's, or core? (18 routes)
3. **The three defaults in section 6**, above all: no row reads as on until every company has one.
4. **The portals**: what a manager, a tenant and an owner see at a company without PM.
5. **The books are never curtained.**
6. **The dashboard** for a company with no Property Management: hide the 12 cards and leave it
   sparse, or design what an association sees first.
7. **A new company**: which lines it holds on the day it is created.

## The 143 routes

**Ambiguous: maintenance (18)**

`GET /maintenance-requests`, `POST /maintenance-requests`, `GET /maintenance-requests/:maintenanceId/costs`, `GET /maintenance-requests/:maintenanceId`, `PUT /maintenance-requests/:maintenanceId`, `DELETE /maintenance-requests/:maintenanceId`, `GET /buildings/:buildingId/maintenance-requests`, `POST /buildings/:buildingId/maintenance-requests`, `GET /buildings/:buildingId/maintenance-requests/:maintenanceId`, `PUT /buildings/:buildingId/maintenance-requests/:maintenanceId`, `DELETE /buildings/:buildingId/maintenance-requests/:maintenanceId`, `GET /branches/:branchId/maintenance-requests`, `POST /branches/:branchId/maintenance-requests`, `GET /branches/:branchId/maintenance-requests/:maintenanceId`, `PUT /branches/:branchId/maintenance-requests/:maintenanceId`, `DELETE /branches/:branchId/maintenance-requests/:maintenanceId`, `GET /reports/maintenance-summary`, `GET /reports/maintenance-costs`

**Ambiguous: service profit report (1)**

`GET /reports/utility-profit`

**PM building attachment (5)**

`GET /pm/buildings/:buildingId/attachments`, `POST /pm/buildings/:buildingId/attachment`, `POST /pm/buildings/:buildingId/attachment/units`, `POST /pm/buildings/:buildingId/attachment/end`, `POST /pm/buildings/:buildingId/attachment/start`

**books views of tenants (4)**

`GET /accounting/tenant-balances`, `GET /accounting/tenant-receivable`, `GET /accounting/split-problems`, `POST /accounting/payments/:paymentId/split`

**leases (18)**

`GET /units/:unitId/leases`, `POST /units/:unitId/leases`, `GET /tenants/:tenantId/leases`, `GET /leases/:leaseId/lease-tenants`, `POST /leases/:leaseId/lease-tenants`, `GET /leases/:leaseId/documents`, `POST /leases/:leaseId/documents`, `PUT /lease-tenants/:leaseTenantId`, `DELETE /lease-tenants/:leaseTenantId`, `GET /leases`, `POST /leases/swap-units`, `GET /leases/:leaseId`, `PUT /leases/:leaseId/unit`, `POST /leases/:leaseId/terminate`, `PATCH /leases/:leaseId/archive`, `PATCH /leases/:leaseId/unarchive`, `PUT /leases/:leaseId`, `DELETE /leases/:leaseId`

**management mandate and fees (5)**

`GET /units/:unitId/assignment`, `PUT /units/:unitId/assignment`, `GET /units/:unitId/fee-settings`, `PUT /units/:unitId/fee-settings`, `GET /unit-assignments`

**owner money (owner invoices, ledger, payouts) (24)**

`GET /owners/:ownerId/ledger`, `GET /owners/:ownerId/summary`, `PUT /owners/:ownerId/units/:unitId/service-charge`, `POST /owners/:ownerId/top-up`, `POST /owners/:ownerId/payout`, `POST /owners/:ownerId/deposit`, `POST /owners/:ownerId/withdraw`, `GET /financial/owner-payments`, `GET /financial/owner-invoices/kpis`, `GET /financial/owner-invoices/draft`, `GET /financial/owner-invoices/generate/preview`, `POST /financial/owner-invoices/generate`, `GET /financial/owner-invoices`, `POST /financial/owner-invoices`, `GET /financial/owner-invoices/:ownerInvoiceId`, `POST /financial/owner-invoices/:ownerInvoiceId/cancel`, `POST /financial/owner-invoices/:ownerInvoiceId/payments`, `GET /financial/owner-invoices/:ownerInvoiceId/message-context`, `POST /financial/owner-invoices/:ownerInvoiceId/send`, `GET /financial/owner-invoice-payments`, `GET /financial/owner-invoice-payments/:paymentId`, `POST /financial/owner-invoice-payments/:paymentId/cancel`, `GET /financial/owner-invoice-payments/:paymentId/message-context`, `POST /financial/owner-invoice-payments/:paymentId/send`

**rent schedules (5)**

`POST /leases/:leaseId/schedules/regenerate`, `GET /leases/:leaseId/schedules`, `POST /leases/:leaseId/schedules`, `PUT /rent-schedules/:scheduleId`, `DELETE /rent-schedules/:scheduleId`

**rent: invoices and payments (26)**

`GET /financial/invoices/kpis`, `GET /financial/invoices/bulk-generate/preview`, `POST /financial/invoices/bulk-generate`, `POST /financial/invoices/auto-generate`, `GET /financial/invoices`, `POST /financial/invoices`, `GET /financial/invoices/:invoiceId`, `PUT /financial/invoices/:invoiceId`, `GET /financial/invoices/:invoiceId/reminder-context`, `POST /financial/invoices/:invoiceId/send-reminder`, `POST /financial/invoices/:invoiceId/cancel`, `DELETE /financial/invoices/:invoiceId`, `POST /financial/invoices/:invoiceId/pay-waafi`, `GET /financial/invoices/:invoiceId/waafi-status/:referenceId`, `POST /financial/invoices/:invoiceId/waafi-cancel/:referenceId`, `GET /financial/waafipay/availability`, `GET /financial/payments`, `POST /financial/payments/bulk`, `POST /financial/payments`, `GET /financial/payments/:paymentId`, `POST /financial/payments/:paymentId/cancel`, `DELETE /financial/payments/:paymentId`, `GET /financial/payments/:paymentId/receipt-context`, `POST /financial/payments/:paymentId/send-receipt`, `POST /financial/payments/:paymentId/refund-waafi`, `GET /financial/tenants/:tenantId/payment-context`

**reports (12)**

`GET /reports/dashboard-financials`, `GET /reports/rent-collection`, `GET /reports/occupancy-vacancy`, `GET /reports/tenant-history`, `GET /reports/tenant-statement`, `GET /reports/monthly-income`, `GET /reports/overdue`, `GET /reports/outstanding`, `GET /reports/occupancy`, `GET /reports/lease-analytics`, `GET /reports/building-performance`, `GET /reports/communication/rent-reminder-effectiveness`

**reservations (7)**

`GET /units/:unitId/reservations`, `POST /units/:unitId/reservations`, `GET /reservations`, `GET /reservations/:reservationId`, `POST /reservations/:reservationId/refund`, `POST /reservations/:reservationId/convert`, `POST /reservations/:reservationId/forfeit`

**service bills (utility charges on a lease) (7)**

`GET /financial/utility-charges/units`, `GET /financial/utility-charges/report`, `GET /financial/utility-charges`, `POST /financial/utility-charges/bulk`, `POST /financial/utility-charges/invoice-pending`, `POST /financial/utility-charges`, `DELETE /financial/utility-charges/:chargeId`

**settings: lease terms (2)**

`GET /settings/lease-terms`, `PUT /settings/lease-terms`

**tenants (9)**

`GET /tenants/:tenantId/documents`, `POST /tenants/:tenantId/documents`, `GET /tenants`, `POST /tenants`, `POST /tenants/import`, `POST /tenants/:tenantId/create-user`, `GET /tenants/:tenantId`, `PUT /tenants/:tenantId`, `DELETE /tenants/:tenantId`

---

Measured by Claude (a Claude Code agent), on the model Fable 5.2 (`claude-fable-5-2`).
