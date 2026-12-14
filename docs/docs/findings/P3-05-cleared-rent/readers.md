# P3-05 (#170): every reader of a Unit's Rent, before a cleared Rent is stored as null

Owner ruling, 13 Dec 2026 (#170): a cleared Rent is stored as **null**, meaning that period is not offered.
Only an explicit **0** means free. This list was made before any code changed, at `origin/main` a89750b8.

## Method

- Every non-test line in `apps/` and `packages/` that names one of the five Rents (`monthlyRent`, `dailyRent`,
  `weeklyRent`, `biAnnualRent`, `annualRent`), the columns (`monthly_rent` ...), `RENTAL_PROFILE_FIELDS`, or a
  RentalProfile reader (`readRentalProfile(s)`, `rentalValuesFor`, `attachRentalFields`, `pickRentalValues`).
  229 lines in 25 files; the readers are below, the writers and types are left out.
- A search for a Rent coerced to 0 (`<rent> ?? 0`, `<rent> || 0`, `Number(<row>.<rent>)`) in `apps/`, `packages/`
  and `scripts/`: **no hit**.
- Invoices, payments, the ledger and the rent schedule read the **Lease's** `rentAmount`, never a Unit's Rent
  (`PaymentController.ts:1274`, `InvoiceController.ts:807`, `bulk-invoice-generate.service.ts:641`,
  `rent-periods.ts:117`, `rent-schedule.service.ts:455`). No API code copies a Unit's Rent into a Lease.
- **Null is not a new value.** A create that omits a Rent already stores null (`Float?`, no default). On the
  comparator fixture (`sukaan_b23_test`, read-only, 48 Units): monthlyRent null on 6 Units, annualRent null on 6,
  dailyRent, weeklyRent and biAnnualRent null on all 48; no Rent is 0. Every reader below already gets null today.
  #170 only routes the cleared form (`""`, and `null` on `defaultMonthlyRent`) to that existing state.

## Readers

| # | Area | file:line | What it does with null | Verdict |
|---|------|-----------|------------------------|---------|
| 1 | Invoices | (none) | No invoice, payment or ledger path reads a Unit's Rent. | No effect on money |
| 2 | Report: occupancy and vacancy | `apps/api/src/services/report/occupancy-vacancy.service.ts:111` | `rentAmount: activeLease?.rentAmount ?? profile.monthlyRent`. Null passes through as `rentAmount: null` (the row type is `number \| null`, line 25). | Safe |
| 2a | (its screen) | `apps/web/app/dashboard/admin/reports/occupancy-vacancy/page.tsx:47` | `rentAmount != null ? formatMoney(...) : "—"`. | Safe: shows "—" |
| 3 | Owner unit assignments (list) | `apps/api/src/controller/admin/owner/UnitAssignmentController.ts:310` | `monthlyRent: rentalValuesFor(...).monthlyRent`, returned as is. | Safe: passes null |
| 4 | Owner unit assignments (unassigned units) | `apps/api/src/controller/admin/owner/UnitAssignmentController.ts:506` | Same, returned as is. | Safe |
| 5 | Owner unit assignment (one unit) | `apps/api/src/controller/admin/owner/UnitAssignmentController.ts:739` | `monthlyRent: rental.monthlyRent`, returned as is. | Safe |
| 5a | (its screen) | `apps/web/app/dashboard/admin/unit-assignments/[unitId]/page.tsx:331` | `monthlyRent != null ? formatMoney(...) : ...`. | Safe |
| 6 | Utility: billable units | `apps/api/src/services/utility/utility-unit.service.ts:443` | Reads the ADR-018 mirror column `unit.monthlyRent`, returned as is (type `number \| null`, line 351). Utility charges do not use it. | Safe |
| 7 | RentalProfile mirror check (backfill) | `apps/api/src/areas/pm/rental-profile/rental-profile-backfill.ts:86, 114, 153` | `pickRentalValues` maps a missing value to null and `rentalValuesEqual` treats null and undefined as equal (`rental-profile.service.ts:96, 107`). The PUT writes the same null to the Unit and its RentalProfile, so the check stays clean. | Safe |
| 8 | RentalProfile readers (the source of truth) | `apps/api/src/areas/pm/rental-profile/rental-profile.service.ts:94-101, 133-137` | `pickRentalValues`: `row.monthlyRent ?? null`. Null in, null out. | Safe |
| 9 | Management Charge resolution | `apps/api/src/services/service-charge-rate.service.ts:37`, `OwnerProfileController.ts:358, 485` | Reads only `serviceChargeOverride`, never a Rent. | Not a Rent reader |
| 10 | Unit lists and the Unit record (NestJS unit module) | `apps/api/src/areas/core/unit/presentation/unit.response.ts` | No Rent logic. The Unit row is returned whole, null as null. | Safe |
| 11 | Unit list, admin | `apps/web/app/dashboard/admin/units/_components/Column.tsx:236` | `rent != null ? <amount> : <NaCell />`. | Safe: shows N/A |
| 12 | Unit list, building manager | `apps/web/app/dashboard/building_manager/units/_components/Column.tsx:130` | Same. | Safe |
| 13 | Unit detail | `apps/web/app/dashboard/admin/units/_components/UnitDetailView.tsx:234, 369, 611-619` | `lease?.rentAmount ?? unit.monthlyRent ?? null`, then `formatCurrency`, which returns "—" for null (`types.ts:364`). | Safe |
| 14 | Unit edit form (load) | `apps/web/app/dashboard/admin/units/_components/types.ts:345-350` | `unit.<rent> != null ? String(...) : ""`. A null Rent loads as an empty field. | Safe |
| 15 | Lease form: unit picker and rent prefill | `apps/web/app/dashboard/admin/leases/_components/LeaseForm.tsx:410, 440` | The label shows the rent only when `!= null`. The prefill is skipped when `!selectedUnit?.monthlyRent`, so it is skipped for null and for 0, as today. The Lease's rent is typed by hand and checked `> 0` (line 498). | Safe: no change |
| 16 | Bulk create preview | `apps/web/app/dashboard/admin/units/_components/BulkUnitCreateForm.tsx:665` | `row.monthlyRent != null ? formatMoney(...) : "—"`. | Safe |
| 17 | Utility units screen (type) | `apps/web/app/dashboard/utility/_components/units/types.ts:14` | `monthlyRent: number \| null`. | Safe |
| 18 | Listings (sales) | `apps/api/src/areas/sales/listing.service.ts`, `inventory-item.service.ts` | No Unit Rent read. A listing's price is the sales item's own. | Not a Rent reader |
| 19 | PM: rental unit role, handover, reservations | `apps/api/src/areas/pm/rental-unit.service.ts`, `unit-handover.ts`, `reservation/*` | No Unit Rent read. The rulings' "zero-rent handover" check is on the Lease's rent. | Not a Rent reader |
| 20 | Dashboard | (none) | No dashboard service or screen reads a Unit's Rent. | Not a Rent reader |
| 21 | Demo seed | `apps/api/src/prisma/demo-company.ts:429, 1402` | Writes numbers; it reads none. | Not a reader |

## Result

No reader breaks on null and no reader changes a money amount: **no invoice amount can change**. Null was already
stored for any Rent a create left out, and every reader handled it, as the fixture shows. There is no blocker.

## The frontend unit form (#170 asks for a decision)

**Chosen: keep it, and rely on the API.** The web forms never send `""` for a Rent:

- The unit wizard (`apps/web/app/dashboard/admin/units/_components/types.ts:299-312`): a blank daily, weekly,
  bi-annual or annual Rent is sent as **null**; a blank monthly Rent is left out, and the form requires it
  (`unit-validation.ts:115`).
- The table create (`unit-table-utils.ts:176-183`), the bulk create (`bulk-unit-utils.ts:104-111, 133-138,
  191-199, 216-221`) and the building wizard's `defaultMonthlyRent` (`buildings/_components/types.ts:332`) leave a
  blank Rent out.

So no web screen changes behaviour. The `""` that #170 is about comes from other clients (a form-encoded body, an
import, a script), and the API now stores it as null. Changing the web forms would add nothing to this ruling.
