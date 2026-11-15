# Internet as a service — the audit the owner asked for before a line is written

Read-only audit, 15 November 2026, 08:05 to 08:15, against `C:\dev\sukaan-wt\b15-int`
(API) and `C:\dev\sukaan-wt\b13-land-web` (web). **No file was changed.** Every claim
below carries its file and line so the next person can check it rather than trust it.

## 1. Waste management is charged **flat**, and the flat path is first-class

`src/services/utility/utility-charge-rules.ts:24-63`, `priceUtilityCharge` — the only
place a service charge amount is computed:

- `:31-41` — for `WASTE` it returns `previousReading: null, currentReading: null,
  unitsUsed: null, ratePerUnit: null` and the amount is the provider's `fixedAmount`,
  rounded. **No reading is taken or required.**
- `:43-61` — every other type demands a rate and a current reading, and refuses without one.

It is a designed mode, not a hack:

- `prisma/schema.prisma:130-131` — `/// WASTE only: flat fee per billing period (no meter readings)` `fixedAmount Float?`
- `schema.prisma:2053-2068` — the charge model's own doc: *"priced from Meter Readings (electricity, water) or a flat fee (waste)"*; every reading field is nullable
- `src/services/utility/bulk-utility-bill-rules.ts:59-61, 124-136, 158-165` — the bulk path prices flat services without usage
- `src/services/financial/bulk-invoice-generate.service.ts:474-477` — the monthly run skips the previous reading for a flat type
- `src/validation/admin/financial/FinancialValidation.ts:80-88` — *"a current Meter Reading for electricity/water, nothing for waste (flat fee)"*

**Answer to his question: a flat monthly service already exists, in the data model and in
the billing run. Internet rides the road waste rides.**

## 2. The chain, link by link — **every link exists**

| # | Link | State | Evidence |
|---|---|---|---|
| 1 | Provider recorded, with a type | **Exists** | `schema.prisma:120-163` (`UtilityCompany`: `type`, `ratePerUnit`, `fixedAmount`, `assignedBuildingIds`, `isOwnCompanyUtility`, `supplierId`); CRUD at `src/controller/admin/utility/UtilityCompanyController.ts`, routed `src/routes/admin/index.ts:195` |
| 2 | Attached to a building / unit / tenant | **Exists — building for the service, unit for the charge** | `schema.prisma:134` `assignedBuildingIds`; the serving rule `utility-charge.service.ts:112` (empty list = every building); the charge carries `companyId, unitId, leaseId, tenantId` (`schema.prisma:2074-2077`); the tenant is **derived** from the unit's active lease (`utility-charge.service.ts:356-359`, `utility-customer-rules.ts:20-27`). **No subscription model exists** — no `UnitService`, `LeaseService` or `TenantService` |
| 3 | A monthly charge raised | **Exists, four entry points** | single `POST /financial/utility-charges` (`UtilityChargeController.ts:258-277`); bulk `:280-336` (max 500 rows, 207 on partial); on invoice create (`InvoiceController.ts:424-450`); the monthly bulk run (`bulk-invoice-generate.service.ts:592-612`). Period chosen by `utilitiesPeriodForRent` (`utility-charge-rules.ts:141-155`) |
| 4 | Reaching the tenant's invoice | **Exists, two routes, one pure rule** | `placeUtilityCharge` (`utility-charge-rules.ts:81-100`): join the period's rent invoice only if nothing is paid on it, else a service-only invoice (`utility-charge.service.ts:207-271`, `isUtilityOnly: true`). New rent invoices pull pending charges in (`attachPendingUtilityCharges`, `:281-327`) |
| 5 | The payment and the ledger | **Exists** | allocation `services/financial/charges.ts:172-221`; over-allocation refused inside the transaction (`rent-postings.service.ts:391-415`); journal `rent-posting-plans.ts:63,82` → `Dr RENT_RECEIVABLE / Cr UTILITY_INCOME`; account `chart-of-accounts.ts:81` — code 4300 "Service Income", **one account for every service type** |

**One caveat that is true today, for waste, and would be true for internet:** a flat charge
is not raised by itself. `auto-invoice.service.ts:124-147` only *attaches* charges already
entered; it never creates them. A row per unit per period is still entered by hand or by a
bulk run.

## 3. Whose bill: the tenant, always

- `utility-charge.service.ts:356-359` — `"Unit has no active lease with a tenant to bill"`;
  `:362` — `"Services can only be billed on the unit's active lease"`
- `utility-customer-rules.ts:1-5` — *"Every Utility Bill goes to a Tenant of a managed Unit…
  There are no outside customers."*
- `utility-charge-rules.ts:5-7` — an owner-occupier lease, which has no rent invoices, still
  gets the charge **as the lease's tenant**, on a service-only invoice
- `rent-posting-plans.ts:49,82` — service income is *"always the Company's, even on an
  Owner's Unit"*, posted with no owner dimension, unlike rent at `:77-79`

Two owner-side charges exist and **neither has a service-type dimension**: the owner service
charge (`schema.prisma:2202-2273`, a rate per unit — `service-charge-rate.service.ts:46-50`)
and association levies (`schema.prisma:4267-4299`, an apportioned budget). Billing a
building-wide internet charge to owners would be a **new rule**, which the owner said he
would not have.

## 4. The list is an enum in code, and the types are six money columns

`prisma/schema.prisma:114-118`:

```prisma
enum UtilityType { ELECTRICITY WATER WASTE }
```

Not company-editable: the only runtime catalogue is the **provider**, whose `type` is
constrained to the enum (`UtilityValidation.ts:3`). The codebase has the per-company
catalogue pattern elsewhere — `model UnitType`, `schema.prisma:819-841` — so this was a
choice.

**The part that matters more than the enum.** The three types are three *columns*, twice:

- `schema.prisma:2002-2004` — `Invoice.waterAmount`, `electricityAmount`, `wasteAmount`
- `schema.prisma:2126-2128` — `FinancialPayment.allocatedWater`, `allocatedElectricity`, `allocatedWaste`
- `schema.prisma:865-866` — `Unit.electricityMeterSerial`, `waterMeterSerial`

### Measured cost (i): adding the one value so that it bills

| | Count |
|---|---|
| API code lines naming the three types | **173 across 34 files** (excluding the demo seed) |
| Web code lines | **192 across 41 files** (incl. the client mirror `lib/charges.ts`, 34 lines, and three `<SelectItem>` options in `UtilityCompanyForm.tsx:385,391,397`) |
| Test files | 40 |
| Recorded fixtures to re-record | `pm-routes-at-b12-integration.json`, `pm-routes-at-9fad621.json`, plus `scripts/golden-master/scenario.ts` |
| `.max(3)` caps encoding "there are exactly three" | **3** — `FinancialValidation.ts:99,173,437` |
| Validation enums | 5 |
| Gates on the literal `"WASTE"` | **3** — `utility-charge-rules.ts:31` (would demand a reading), `UtilityCompanyController.ts:58-61` (**silently drops `fixedAmount` for any other type**, so the provider could never be given a monthly price), `bulk-utility-bill-rules.ts:23` |
| New ledger accounts | **0** |
| Data migration | **0** (MongoDB via Prisma: a new nullable field needs no backfill) |

**Two things that are not line counts:**

- **A decision: ADR-018 frozen responses** (`src/lib/prisma-client-options.ts:16-52`). The
  two new money fields either change frozen response shapes — breaking the two fixtures — or
  go into `FROZEN_RESPONSE_OMIT`, in which case roughly thirty read sites must name the
  field explicitly or read it as `undefined`.
- **The risk: four sites fail to compile; the rest fail silently.** Only the four
  `Record<UtilityType, …>` sites break the build. Every `WATER + ELECTRICITY + WASTE` sum —
  `rent-posting-plans.ts:63`, `charges.ts` (21 sites), `collected-income.service.ts:71-88`,
  `gateway-overpayment-survey.ts` (12), `payment-allocation.service.ts:138-151` and the rest —
  compiles and quietly leaves internet money out of totals, reports and the ledger.

### Measured cost (ii): making the list company-managed

- **365 call sites across 75 files** (173 API + 192 web), of which 18 are definition sites
  (unions, arrays, `Record<>`s, label maps) and 5 are validation enums that would become
  database lookups — a new failure mode on seven endpoints
- 1 new model with CRUD and routes (copy `UnitType`), 1 migration over two collections, one
  of them the high-volume charges
- **The six money columns become rows**, which rewrites `ChargeAmounts` — called *"the books'
  input contract"* at `charge-heads.ts:1-9` — consumed 21 times in `charges.ts` alone and
  mirrored again in the web app's `lib/charges.ts`

## 5. The recommendation, which is his to accept

The chain is whole, so his stop condition is not triggered — but "add Internet now either
way" collides with his own *"no half chain"* and *"a half-built money path is worse than an
unstarted one"* once the shape is known. Adding the enum value alone produces his failure
one layer deeper: the charge is recorded and then vanishes from the invoice total and the
ledger, with nothing failing to compile.

If he says go, the order is: the enum value, the two nullable fields and their ADR-018
entry; the three caps and five validation enums; the three `"WASTE"` gates rewritten to ask
*is this service flat?* rather than *is this waste?* — which the provider's own data already
answers; then every sum audited one at a time with the ledger reviewer; then the two
fixtures re-recorded and the golden master re-run. The sites are counted. **The hours are
not measured, and were not guessed.**
