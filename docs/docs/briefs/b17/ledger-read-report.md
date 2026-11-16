# Brief 17: ledger read on rulings 2 and 3

Friday 13 November 2026. Read only: nothing was changed, built, run or committed.

- API read at `C:\dev\sukaan-wt\b15-int` (`phase-0/boundaries` @ 65a58c3). API paths below are relative to its `src/`.
- Web read at `C:\dev\sukaan-wt\b13-land-web` (`phase-0/screens` @ 4e10b07). Web paths are prefixed WEB.
- `copyData.js` was not opened.
- Read first: CONTEXT.md and the decision records, ADR-002, 007, 009, 010, 023, 045 and 046 in full. I also read `docs/briefs/b16/p3m-report.md` and the Question 1 and F5 sections of `docs/briefs/b16/p3a-ledger-review.md`.

---

## Question 1 (ruling 3): does the Company's own $52,000 in 2060 appear anywhere as money owed to a third party?

**Verdict: NO.** The $52,000 appears only as a balance on account 2060 in the Company's own books. No owner statement, owner ledger, owner portal, payout run, payables report or message presents it as owed to a named person, an owner or a seller row. No payout or settlement run can pay it out. The Company's own Person cannot be a row in any owners list, owner statement run or payables list.

Two small wording points are listed under 1.4. Neither names a third party.

### 1.1 What writes 2060

- 2060 is created on first use as a LIABILITY with `systemKey: null` and no Cash & Bank link: `services/books/sales-deposit-accounts.ts:23, 33-44`.
- Only the sales deal writes to it:
  - FORFEIT posts Dr 2050 / Cr 2060 (`areas/sales/deal.service.ts:363-371`).
  - APPLY at close posts the same (`deal.service.ts:372-380`).
  - The plans are in `areas/sales/deal-posting-plans.ts:47-63`.
- The 2060 line carries only `unitId` and a memo. It has no `ownerId`, `supplierId` or seller party (`deal-posting-plans.ts:51`).
- No other code references the account. A search for `SALES_DEPOSIT_ACCOUNTS`, `OWED_TO_SELLERS` and `sales-owed-to-sellers` outside tests finds only the two files above.

### 1.2 Every place checked

| # | Place | Does the $52,000 show? | How it reads |
|---|---|---|---|
| 1 | **Balance Sheet** (API `services/report/accounting-reports.service.ts:73-87` -> `services/books/financial-statements.ts:152-179`; WEB `app/dashboard/admin/accounting/balance-sheet/page.tsx:124, 150-164`) | Yes | Under the band "Liabilities", one row "2060 Owed to Sellers 52,000.00". It links to the account and is included in "Total liabilities" and the Liabilities KPI card (`page.tsx:83-89`). The CSV export writes `Liabilities, 2060, Owed to Sellers, 52000.00` (`page.tsx:47`). It is an account row only: no person, no "owed to" breakdown. **This is the expected line.** |
| 2 | **Account balances (Trial Balance)** (`accounting-reports.service.ts:177-184` -> `financial-statements.ts:95-126`; WEB `account-balances/page.tsx:71, 220-221`) | Yes | Row "2060 · Owed to Sellers · Liability", credit 52,000.00. The CSV has the same. Account only. |
| 3 | **Chart of Accounts** (`services/books/accounting.service.ts:208-248`; WEB `chart-of-accounts/_components/ChartOfAccounts.tsx:196-209`) | Yes | In the Liabilities group with its balance. "Connected to" reads "Manual Journals only" (`services/books/chart-of-accounts.ts:222`), which is inaccurate (see 1.4). Account only. |
| 4 | **Ledger account history for 2060** (`accounting.service.ts:473-573`; WEB `accounting/_components/AccountHistory.tsx:70-71, 349-359`) | Yes, one line per deal | Each line reads: memo "Deposit applied to the price, owed to the seller" or "Forfeited deposit, owed to the seller", the Unit and Building, and source "sales deposit applied" or "sales deposit forfeit" (WEB `accounting-api.ts:295-296`, no label of its own). **The per-party table is not shown:** `accountParties` returns null because 2060 has no `systemKey` in `PARTY_ACCOUNTS` (`accounting.service.ts:576-584, 624-625`). The `party` column is empty because the line has no `ownerId` or `supplierId` (`:441`). Nothing describes the deal source, so no seller name is looked up (`describeSources` has no sales entry; `SALES_DEPOSIT_*` appears only in `deal.service.ts` and `posting-plans.ts:107-119`). |
| 5 | **Manual Journal account picker** (`accounting.service.ts:376-390`) | Yes, as the balance beside the account name | Account only. |
| 6 | **Books health check** (`accounting-reports.service.ts:205-311`) | No | It checks Cash & Bank, Owner Funds Payable against the Owner Ledger, stock, 2200, 2210, Shop, Tenant Receivable, Owner Receivable and Salary Advances. 2060 is not in it. |
| 7 | **Profit & Loss** (`financial-statements.ts:236-268`) | No | Liabilities never reach it. |
| 8 | **Owner Ledger, owner statement, owner detail** (`services/owner-ledger.service.ts:72-231`; `services/financial/pm-books-adapter.ts:105-116`) | No | The Owner Ledger is `ownerLedgerTransaction` keyed on an owner login (User). Nothing in `areas/sales` writes it. The only `ownerLedger` read in `areas/` is `areas/pm/unit-handover.ts:136`, a rent re-split guard. |
| 9 | **Owner Payments list and Owner Payout** (`controller/admin/owner/OwnerFinanceController.ts:65-150, 389-415`; `services/financial/owner-money.service.ts:66-100`; `services/books/rent-posting-plans.ts:189-200`) | No | A payout debits Owner Funds Payable (2100) for an owner login, limited to that owner's ledger balance (`OwnerFinanceController.ts:410-415`). It cannot touch 2060. |
| 10 | **Owner portal** (`routes/property-owner/PropertyOwner.Routes.ts:28-40`; `controller/property-owner/PropertyOwnerController.ts:93-246`) | No | Keyed on the signed-in owner's Ownerships, leases and Owner Invoices. |
| 11 | **Supplier payables (2200 Owed to Suppliers) and supplier statements** (`chart-of-accounts.ts:72`; `services/supplier/supplier-bill.service.ts:208`) | No | A different account, keyed by `supplierId`. |
| 12 | **Aged payables / payables report** | No such report | A search for aged or payables reports finds none. The only ageing is Tenant Receivable and levy arrears (`areas/assoc/levy-arrears.service.ts:28-38`). |
| 13 | **Seller statement** | No such document | Nothing in API or web produces one. |
| 14 | **Deal list and deal detail** (WEB `app/dashboard/admin/real-estate/deals/_components/DealDetailView.tsx:147-148, 176, 280-281, 350-352, 375, 390-393`; `DealColumns.tsx:72-73`) | Only the deposit amount on its own deal, not a total | "Seller" shows the Company's own name, which is correct: it was the seller. For a closed deal the deposit reads "applied to price on (date)" and the history reads "Deposit $X applied to the price". The word "owed" appears only for a FORFEIT ("forfeited, owed to the seller", `:147`) and in the forfeit confirmation (`:556`). No screen adds up what is owed to sellers. |
| 15 | **Cash & Bank account statement** (`services/report/account-statement.service.ts:35-80`) | No | It shows the receipt into the bank ("Reservation deposit received, held for the buyer", `deal.service.ts:417`), not 2060. |
| 16 | **Dashboards** (`services/report/dashboard-financials.service.ts:77-139`; `controller/admin/dashboard/DashboardController.ts:130-352`) | No | They read rent schedules, invoices, payments and expenses, not the ledger. |
| 17 | **SMS, email, PDF** | No | `areas/sales` sends nothing: no `sendSms`, `sendEmail`, `messaging` or `pdf` call outside tests. Bulk SMS "Owners" goes to owner logins (`services/sms/sms-recipient-resolve.service.ts:89-101`). |
| 18 | **Unit History** (`areas/core/unit-history.service.ts`) | No | No deposit or "owed" wording. |
| 19 | **Association books and owner statements** (`areas/assoc/association-statement.service.ts:113-186`) | No | Association Book only. 2060 is in the Company's Book (`accounting-reports.service.ts:40`, `COMPANY_BOOK`). |

### 1.3 Could anything pay it out, and could the Company's Person appear as a payee or owner row?

- **No payout or settlement run reads 2060.**
  - Owner Payout moves 2100 only (`rent-posting-plans.ts:196-199`).
  - Supplier payouts move 2200.
  - The only way to move 2060 is a Manual Journal (`accounting.service.ts:766-820`). It carries no party field on any line (`:796-801`), so it cannot name a payee. Staff could post Dr 2060 / Cr Bank by hand, and the cash would leave with no named recipient.
  - That is also the route for the reclassification Dr 2060 / Cr the trading account that P3-A recommended (`p3a-ledger-review.md` F5). As P3-A said, a future "pay the seller out of 2060" feature must refuse company-self deals.
- **The Company's Person cannot be an owner row.**
  - It cannot get an owner login: `areas/platform/owner-login/owner-login.service.ts:87` refuses with `PERSON_IS_COMPANY`.
  - It never holds an Ownership. A sale with the Company as seller is allowed only when the unit has no active Ownership (`areas/core/ownership.service.ts:199-228`).
  - It cannot be the buyer (`areas/sales/deal.service.ts:142`).
  - So it is not in the owner lists (users with role PROPERTY_OWNER, `OwnerFinanceController.ts:81-84`), the Owner Service Charge run (Ownerships held by owner logins, `p3m-report.md` 3.1), the Owner Ledger, or the Owner Payments list.
  - The person picker hides it (`areas/core/person-directory.service.ts:77`).
  - In associations it cannot sit on a committee (`areas/assoc/building-attachment.service.ts:163-165`) or pay a levy (`areas/assoc/levy-payments.service.ts:179`). Levy owners come from Ownership (`areas/assoc/levy-run.service.ts:286-306`), which the Company never holds.

### 1.4 Wording to tidy (low; not owed to a third party)

- The Chart of Accounts says 2060 is "Connected to: Manual Journals only" (`chart-of-accounts.ts:209-223`). In fact sales deals post to it. Suggested fix: give 2060 and 2050 their own `connectedTo` text, such as "Sales deals: deposits held, applied or forfeited".
- In 2060's ledger history, lines from company-self deals still say "owed to the seller" (`deal-posting-plans.ts:57, 62`). That is true of the account but misleading for these lines. The F5 record (`sellerIsCompany: true` on the APPLY and FORFEIT DealEvent facts, plus a known-gaps entry) would let a later screen say "the Company's own sale".

---

## Question 2 (ruling 2, the wider check): where else is money charged, or an owner told they owe, because they own a unit or because a unit exists?

Out of scope as instructed: the Owner Service Charge run, New Owner Invoice, the manager's lists and the lease form. Dayax case: Hodan Cumar (flats 1 to 3) and Cali Nuur (4 to 6) own six flats that are in the Association but not in Property Management.

A conflict the owner should see first: **ruling 2 sits against ADR-023 and ADR-007 as written.** ADR-023 says "Every Unit that hasn't been deleted gets an open Mandate". The code does this on every Ownership write (`areas/pm/mandate/mandate.service.ts:283-286`). So the six flats each carry a Management Mandate, the record that is meant to say "a service was agreed", because someone owns them. That is finding B1. Changing an accepted ADR is the owner's decision, not mine. If the builder's predicate is "has an open Mandate", Hodan and Cali pass it.

### (A) Money can be wrongly charged: 3 findings

**A1. Expense "Charge to owner" (Owner Charge on the Owner Ledger).**
- Where:
  - `controller/admin/expense/ExpenseController.ts:547-557`: `assertOwnerToCharge` checks only that the unit has an active Ownership.
  - `services/owner-charge.service.ts:18-30, 88-91, 124-139`: posts `OWNER_CHARGE` to the unit's live owner.
  - `services/owner-ledger-rules.ts:61`.
  - WEB `app/dashboard/admin/financial/expenses/_components/ExpenseForm.tsx:245, 421`; `maintenance/_components/MaintenanceCostSection.tsx:176`.
- Assumed: owning the unit is enough to be billed for work on it. No Property Management role, Mandate or building attachment is read.
- Who: any expense on flats 1 to 6 with the box ticked (a repair, say) is debited to Hodan's or Cali's Owner Ledger and to Owner Funds Payable. They have no rent to net it against, so their balance goes negative: the books then say they owe the Company.
- Severity: money wrongly charged. It needs a staff tick, but nothing refuses it.
- Fix: in an attached building, refuse when the unit has no PM role in force (`UNIT_NOT_IN_PROPERTY_MANAGEMENT`), using the builder's helper. A building with no attachment stays as today.

**A2. Supply usage "Charge to Owner".**
- Where:
  - `services/stock/supply-usage-rules.ts:28-31`: offered when the unit has an owner.
  - `services/stock/supply-usage-rules.ts:39-56`.
  - `services/stock/supply-usage.service.ts:170-207`: posts `OWNER_CHARGE` to the active owner.
  - Booked Dr Owner Funds Payable at `:230-231`.
  - WEB `app/dashboard/admin/inventory/_components/RecordUsageForm.tsx:146-172, 322-326`.
- Assumed: the same as A1.
- Who: stock used on flats 1 to 6 and charged is debited to Hodan or Cali.
- Severity: money wrongly charged.
- Fix: the same refusal as A1, in `canChargeUsageToOwner` and `planUsageOwnerCharge`, so the form never offers the box.

**A3. Holding-deposit reservation on any live unit.**
- Where:
  - `areas/pm/reservation/reservation.service.ts:203-225`: `createReservation` checks the unit exists, the scope, no other hold and no lease on the dates. It reads no PM role or Mandate.
  - On forfeit, `:614-633` posts to 2080 "Forfeited Holding Deposits, owed to owners" and names the owners holding the unit that day in the event facts (`:599-605, 632`).
- Assumed: a unit can be let merely because it exists. This is the sibling of the lease form the builder is fixing.
- Who: a prospective tenant can be made to pay a holding deposit for flat 1, which the Company has no mandate to let. If it is forfeited, the books record it as owed to Hodan. If it converts, it runs into the lease refusal only after the money has been taken.
- Severity: money wrongly charged (to the prospective tenant).
- Fix: put the same `UNIT_NOT_IN_PROPERTY_MANAGEMENT` refusal at the top of `createReservation`. Also filter the reservation unit picker the same way as the lease picker.

### (B) Wrongly shown or counted: 7 findings

**B1. A Management Mandate is created because an Ownership exists.**
- Where:
  - `areas/pm/mandate/mandate.service.ts:283-286`: the Ownership observer calls `syncMandatesForUnit` on every Ownership write.
  - Fee rows hang under it (`:233-239`).
  - The rent Service Fee reads it (`services/owner-ledger.service.ts:182-188`).
  - Decided in ADR-023 and ADR-007, and noted in `p3m-report.md` 3.3.
- Assumed: owning means managed. It charges nothing on its own, because fees are taken only from rent and rent needs a lease. But it records an agreement that was never made.
- Who: all six flats show an open Mandate with Hodan or Cali as Representative Owner.
- Severity: wrongly shown. It becomes money wrongly charged if any check uses "open Mandate" as its predicate.
- Fix: owner ruling needed. Either do not open a Mandate where the unit has no PM role in an attached building, or mark such Mandates `origin: backfill_assumed`-style so no money path accepts them as agreement.

**B2. Owner Payments screen (PM owner money).**
- Where: `controller/admin/owner/OwnerFinanceController.ts:81-147`.
- Assumed: every owner login is a PM owner. Its unit count is all of the owner's Ownerships (`:109, :146`).
- Who: Hodan and Cali listed with $0.00 and "3 units" each. After A1 or A2 they would be listed with a negative balance.
- Severity: wrongly shown, harmless today.
- Fix: list owners with a PM role in force on at least one unit, or with a non-zero Owner Ledger.

**B3. Owner portal home.**
- Where:
  - `controller/property-owner/PropertyOwnerController.ts:204-214, 226-227` (occupancy and unit counts over all owned units).
  - `services/report/property-owner-financials.service.ts:40-52, 126-146`.
  - WEB `app/dashboard/property_owner/page.tsx:142` ("Vacant" chart) and `:262-300` ("Rent receivables", one row per unit).
- Assumed: every owned unit is a rental unit under management.
- Who: Hodan sees three "Vacant" flats and rent rows of $0.00 for flats nobody lets for her.
- Severity: wrongly shown, no money.
- Fix: count and list only units with a PM role in force in attached buildings, or label the others "Not in Property Management".

**B4. Admin dashboard owner and unit counts.**
- Where:
  - `controller/admin/dashboard/DashboardController.ts:145-153` (`propertyOwners` counts every owner login).
  - The unit and vacancy tiles at `:145-147, :236, :242-252` (from `p3m-report.md` section 4).
- Assumed: owners and units are PM customers.
- Who: Hodan and Cali are counted. The six flats count as vacant, so Dayax reads 4 of 10 occupied.
- Severity: wrongly counted, harmless.
- Fix: count PM units and owners separately from the register in attached buildings.

**B5. Occupancy, vacancy, building report and building performance.**
- Where:
  - `services/report/occupancy-vacancy.service.ts:41-97`: lists all live units as vacant, with an asking rent from the RentalProfile at `:95`.
  - `services/report/occupancy.service.ts:32-52, 192`.
  - `services/report/building-performance.service.ts:32-35, 69`.
  - `controller/admin/building/BuildingController.ts:959, 996-999`.
  - Already listed in `p3m-report.md` section 4. I confirmed the first three, not re-reviewed.
- Assumed: a unit in the building is a rentable unit.
- Who: the six flats are reported as vacant rental stock with an asking rent.
- Severity: wrongly shown or counted.
- Fix: the same unit predicate as B4.

**B6. Bulk SMS "Owners" scope.**
- Where: `services/sms/sms-recipient-resolve.service.ts:89-101` (every active owner login).
- Assumed: every owner is a PM owner.
- Who: a PM message sent to "Owners" (for example about statements or charges) reaches Hodan and Cali. Staff write the text, so it tells them they owe only if staff say so.
- Severity: wrongly shown, harmless unless the text claims a debt.
- Fix: add a "PM owners" scope, or warn that the scope includes association-only owners.

**B7. Plan unit cap and platform unit counts.**
- Where:
  - `utils/plan-limits.ts:93-104` (every live unit counts toward `maxUnits`).
  - `controller/global/billing/MembershipController.ts:92`.
  - `controller/global/reports/ReportsController.ts:45, 57, 166-167`.
  - `controller/global/company/CompanyController.ts:578-579`.
- Assumed: every unit is a managed unit for the Company's plan.
- Who: the Company, not owners. The six flats count against its plan cap even though the Company only runs the Association there. Plans are a flat price with a cap (`prisma/seed.ts:43, 69, 95`); I found no per-unit price.
- Severity: counted. No owner is charged.
- Fix: an owner commercial ruling. Count by Module entitlement if the cap is meant to be "managed units".

### (C) Checked and correct: 12

1. **Rent runs** (`services/financial/auto-invoice.service.ts:65-74`, `bulk-invoice-generate.service.ts:234-262, 753`) are driven by leases, as `p3m-report.md` 3.2 found. Not re-reviewed.
2. **Service Fee and additional fees** (`services/owner-ledger.service.ts:137-231`) are taken only when rent is collected on a lease, so a lease is the gate. Ownership only decides who receives the rent (`:152-166`), which is right. This is correct once the lease fix and A3 close the entry points.
3. **Utility Charges** are billed on a lease's Invoice to its tenant (`services/utility/utility-charge.service.ts:162-180, 207-259`). The metered-unit list is units with an active lease (`services/utility/utility-unit.service.ts:56-63, 82-131`).
4. **Bulk Utility Bills** (`services/utility/bulk-utility-bill.service.ts`) never reference an owner, tenant or lease. They are the Company's cost and a supplier payable.
5. **Utility Provider portal bills** go to the unit's utility customer, who is a tenant (`controller/utility/UtilityBillController.ts:131-204`).
6. **Association levy runs** (`areas/assoc/levy-run.service.ts:258-307`) levy the units that are members on the period's first day (`AssocUnit` in force) and carry a Participation Quota. Membership is explicit:
   - Units are attached by name with quotas that must sum to exactly 100% (`areas/assoc/association.service.ts:197-267`).
   - The building tick attaches only the units named in `quotas`, all of which must be in the building (`areas/assoc/building-attachment.service.ts:270-291, 350`).
   - So a unit that merely exists in the building is not levied.
   - Levying the owner of a member unit is right: membership is the agreement (ADR-007: "in `assoc`, the Unit's Association membership"). Hodan and Cali are correctly levied.
7. **Levy arrears and the levy SMS reminder** (`areas/assoc/levy-arrears.service.ts:53-98, 122-179`) are built from issued levies only.
8. **Association statements** (`areas/assoc/association-statement.service.ts:113-186`) are built from levies and levy payments only.
9. **Late fees and penalties** do not exist. A search for `lateFee`, `LATE_FEE` and `penalt` in `src` finds nothing.
10. **The Owner Invoice overdue job** (`services/jobs/owner-invoice-overdue.job.ts:61-117`) chases issued Owner Invoices only, so it is correct once the documents are correct. Caveat: any Owner Invoice already raised for Hodan or Cali, or raised by hand through `draftOwnerInvoice` and `createOwnerInvoice` (`services/owner-invoice/owner-invoice.service.ts:317, 387-422`) if the builder's fix does not cover the manual path, will be marked overdue and SMS'd automatically. Please confirm the builder covers New Owner Invoice and the per-unit rate endpoints.
11. **Owner Payout** pays only up to the owner's Owner Ledger balance (`OwnerFinanceController.ts:410-415`). It charges nothing.
12. **Opening balances for owner rent** (`services/books/opening-balances.service.ts:180-209`) come from Invoices. Ownership only decides whose rent it is.

### What I could not verify

- Nothing was run. Everything here is from reading.
- Whether Dayax's $52,000 came from closes (APPLY), forfeits or both. The answer to Question 1 is the same either way. Only the deal screen wording differs (1.2 row 14).
- Whether any expense or supply usage has already been charged to Hodan or Cali in the demo data. A query for `ownerLedgerTransaction` rows of type `OWNER_CHARGE` on flats 1 to 6 would settle it.
