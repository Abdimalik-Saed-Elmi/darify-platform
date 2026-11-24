# The flat-charge automatic raise, measured — before a line of the internet work

Phase 1 item 4. The owner, 15 November 2026: *"measure the cost of the monthly run raising flat
charges by itself… Report it before you start the enum work, and report it as sites and shape, not
hours."* Measured 15 November, read-only. **Hours: not measured, and not estimated.**

## What runs monthly, and where a charge would have to appear

`autoGenerateInvoicesForCompany` (`services/financial/auto-invoice.service.ts:43`), driven by an
**hourly** cron that the job turns into a monthly one per company — a day-of-month and hour gate
and a `autoInvoiceLastRunAt` stamp (`services/jobs/auto-invoice.job.ts:32-72`).

It creates the invoice and then calls `attachPendingUtilityCharges`
(`auto-invoice.service.ts:146`), which only **moves rows that already exist** — unbilled, amount
above zero, period ending before the invoice month. **There is no create anywhere in that file.**
So a flat charge must exist before line 146 runs.

**Two entrances are not gated to once a month**: the "Run now" button and
`POST /financial/invoices/auto-generate` both skip the day and month gates. For rent that is
harmless (the run finds this month's invoice and skips); for a new creation step it means
idempotency has to be real, not assumed.

## What the run already holds, and the three things it lacks

| Needed for a flat charge | In hand? |
|---|---|
| company, unit, **building id**, the **ACTIVE lease** and its **primary tenant** | **Yes** — the loop already reads all of them |
| **which services are flat** | **No.** The flat branch is the literal `type === "WASTE"` (`utility-charge-rules.ts:31`) |
| the **provider serving that building, and its fixed amount** | **No.** The run never reads providers. `inHouseRateReader` already answers it and is what the bulk preview uses |
| the **utilities period** | **Partly.** It has the rent period; `utilitiesPeriodForRent` exists and is used only by the bulk path |
| a number, a document sequence, an audit row | **None needed** — a utility charge has no number and writes no audit row today |

## Counted sites

| Count | What |
|---|---|
| **Files to change: 3 required** | `auto-invoice.service.ts` (one new call site), `utility-charge-rules.ts:31` (a flat-service rule in place of the literal "WASTE"), `utility-charge.service.ts` (treat "no provider for this building" as a skip, not a throw) |
| **Conditionally: 3 more** | the bulk preview's `alreadyCharged` (so the screen and the run keep agreeing), the job's settings flag if you want one, and — **only for internet** — the enum plus 27 non-test files and 4 validation enums |
| **Files to add: 0 to 3** | 0 if the step lives in the run; otherwise one small service and two tests |
| **New queries** | **1 new call, 0 new query shapes** — the existing cached provider reader, once per building |
| **New rows written** | **1 kind**: a `UtilityCharge` per unit per flat service per period |
| **Duplicate guard** | **Already exists**: a partial unique index on company+unit+type+period start, with the range-overlap refusal behind it |
| **Fixtures affected** | 2 pinned route JSONs, the golden-master scenario and its 5 recorded files, and 5 test files |
| **Hours** | **not measured** |

## The smallest shape that works

One rule (`isFlatService`) replacing the literal; one step in the monthly run, placed **above** its
existing guards so it fires for a unit whose invoice already exists and for a rent-free lease; it
reads the utilities period and the providers for the unit's building through the reader the bulk
preview already uses; for each flat provider with a fixed amount it calls the existing
`prepareUtilityCharge` and writes one row; `attachPendingUtilityCharges` then puts it on the
invoice unchanged. Idempotency comes free from the overlap refusal and the partial index, as long
as the step **catches and skips per unit** rather than failing the company.

**There is no second way.** Nothing else in the system raises these rows: the eight scheduled jobs
create no charge of any kind, the bulk utility bill path is the **buying** side (what a supplier
charges us), and the bulk invoice run — which does create charges — is a human pressing a button
per selection.

## Five things to know before you rule

1. **A lease that ENDED mid-period gets no flat charge at all for the month it occupied.** The
   run's filter is active leases only, pinned by its own test. Today a person enters that row by
   hand; an automatic run would simply miss it.
2. **A lease that STARTED mid-period is charged the whole fee.** Nothing in the system apportions a
   flat fee by days, and the house precedent is to **refuse** pro-rata rather than charge whole
   silently (the management charge does exactly that).
3. **A tenant change mid-period charges the previous occupant's month to the new tenant.** The
   lease lookup takes the latest active lease with no reference to the period. That is already true
   of the hand path; an automatic run would make it systematic.
4. **The flat amount is per PROVIDER, not per unit.** There is no per-unit flat amount in the
   schema, so every unit of a building pays the same waste fee — and would pay the same internet
   fee — unless something new is built.
5. **A type-agnostic step would throw "Current reading is required" on every metered unit**, once
   per unit per month. The flat-service rule is not a nicety; it is the thing that keeps your "no
   one types 1 as a reading" rule true.

## And one finding that changes the internet question

**Internet has no home in the invoice.** Every service charge lands in one of three columns —
water, electricity, waste — and the code that places them sends **anything that is not water or
electricity to waste**. So a fourth type added without new columns would not merely vanish from
sums: **it would be reported as waste**, on invoices, in the service reports and in the books'
service income, with nobody told.

That is worse than the silent zero I reported this morning, and it is the strongest argument yet
for your own "no half chain" rule. It does not change the enum's count; it changes what happens if
the columns are skipped.
